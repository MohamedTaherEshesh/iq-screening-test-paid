import {requireStaging,stagingDb} from './_shared/staging-db.ts';
import {paymentTestConfig,paymentTestOutcome} from './_shared/payment-test-contract.ts';
import {verifyPaymobSandboxHmac} from './_shared/paymob-sandbox-webhook.ts';
import {certificatePdfBytes} from './_shared/certificate.ts';
import {certificateVerification} from './_shared/certificate-verify.ts';
import {deliverReportMail, computeDomainStats} from './_shared/report-mail.ts';

// OMS-MND-261129-15 / OMS-MND-261130-06: the report email is claimed first (only one caller can send it), a failed
// send gives the claim back and counts the attempt, and every callback also retries a few earlier failures.
// Before the hardening SQL is applied, claim_report_email does not exist and the old check is used.
type Db = ReturnType<typeof stagingDb>;
async function claim(db: Db, paymentId: string): Promise<boolean> {
  const { data, error } = await db.rpc('claim_report_email', {p_payment_id: paymentId});
  if (!error) return data === true;
  const { data: p } = await db.from('exam_payments').select('state,report_emailed_at').eq('id', paymentId).maybeSingle();
  return !!p && p.state === 'paid' && !p.report_emailed_at;   // legacy behaviour
}
async function giveBack(db: Db, paymentId: string, err: string) {
  const r = await db.rpc('report_email_failed', {p_payment_id: paymentId, p_error: err});
  if (r.error) await db.rpc('release_report_email', {p_payment_id: paymentId});
}
async function sendReportIfNewlyPaid(db: Db, orderId: number) {
  const { data: p } = await db.from('exam_payments').select('id').eq('paymob_order_id', orderId).maybeSingle();
  let id = p?.id as string|undefined;
  if (!id) {   // OMS-DEF-261130-PAY-01: paid on an earlier checkout of the same payment
    const { data: o } = await db.from('exam_payment_orders').select('payment_id').eq('paymob_order_id', orderId).maybeSingle();
    id = o?.payment_id as string|undefined;
  }
  if (id) await sendReport(db, String(id));
}
async function retryDueReports(db: Db) {
  const { data, error } = await db.rpc('report_email_due', {p_limit: 3});
  if (error || !Array.isArray(data)) return;
  for (const id of data) await sendReport(db, String(typeof id === 'object' && id ? Object.values(id)[0] : id));
}
async function sendReport(db: Db, paymentId: string) {
  let claimed = false;
  try {
    const { data: payment } = await db.from('exam_payments')
      .select('id,state,test_id,candidate_id,report_emailed_at')
      .eq('id', paymentId).maybeSingle();
    if (!payment || payment.state !== 'paid' || payment.report_emailed_at) return;
    if (!await claim(db, payment.id)) return;
    claimed = true;

    const { data: { user }, error: userErr } = await db.auth.admin.getUserById(payment.candidate_id);
    if (userErr || !user?.email) throw Error('candidate email not found');
    const email = user.email.toLowerCase();

    const { data: session } = await db.from('university_challenge_sessions')
      .select('candidate_name,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag')
      .eq('id', payment.test_id).maybeSingle();
    if (!session || !session.submitted || !session.result) throw Error('exam result not found');
    const r = session.result as Record<string, unknown>;
    const correct = Number(r.correct);
    const answerKey = (session.answer_key ?? []) as number[];
    const total = answerKey.length;
    if (!Number.isInteger(correct) || correct < 0 || correct > total || total < 1) throw Error('score unavailable');
    const answersArr = (session.answers ?? []) as (number|null)[];
    const domainsArr = (session.domains ?? []) as string[];
    const domainStats = computeDomainStats(answersArr, domainsArr, answerKey);
    const attempted = domainStats.reduce((s, x) => s + x.attempted, 0);
    const skipped = total - attempted;
    const name = (session.candidate_name as string) || email;
    const lang = session.language === 'ar' ? 'ar' as const : 'en' as const;

    const v = await certificateVerification(db, String(payment.test_id), session);
    const certBytes = await certificatePdfBytes({name, date: v.date, correct, total, pctl: 0, iq: 0, lang, verifyCode: v.code, verifyUrl: v.url, examTag: session.exam_tag as string});
    await deliverReportMail({
      email, name, runId: String(payment.test_id), correct, total, attempted, skipped,
      submittedAt: (session.submitted_at as string) || (session.started_at as string) || new Date().toISOString(),
      domainStats, certificateBytes: certBytes, lang, examTag: session.exam_tag as string,
      verifyCode: v.code, verifyUrl: v.url,
    });
    await db.from('exam_payments').update({report_emailed_at: new Date().toISOString()}).eq('id', payment.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'unknown';
    console.error('auto report-email after payment failed', msg);
    if (claimed) await giveBack(db, paymentId, msg);
  }
}

Deno.serve(async req=>{
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 try{
  requireStaging();const config=paymentTestConfig();if(!config.enabled||!config.configured)return reply({error:'Payments disabled'},503);
  const raw=await req.text();if(raw.length>80000)return reply({error:'Payload too large'},413);
  let data;try{data=JSON.parse(raw)}catch{return reply({error:'Invalid payload'},400)}
  if(data?.type!=='TRANSACTION'||!data.obj||typeof data.obj!=='object'||Array.isArray(data.obj))return reply({error:'Transaction required'},400);
  if(!await verifyPaymobSandboxHmac(data.obj,new URL(req.url).searchParams.get('hmac'),config.hmac))return reply({error:'Invalid signature'},401);
  let event;try{event=paymentTestOutcome(data.obj,config.integration)}catch{return reply({error:'Wrong payment data'},422)}
  const db=stagingDb();
  const {data:state,error}=await db.rpc('record_exam_payment_event',{p_txn:event.transaction,p_order:event.order,p_integration:config.integration,p_amount:event.amount,p_currency:'EGP',p_outcome:event.outcome});
  if(error)return reply({error:'Could not record callback'},503);
  if(state==='invalid'||state==='conflict')return reply({error:'Conflicting callback'},409);
  // OMS-DEF-261130-PAY-01: a second successful charge for an already paid exam is kept for refund, not dropped.
  if(state==='duplicate'){console.error('DUPLICATE PAYMENT needs refund: order',event.order,'transaction',event.transaction);return reply({ok:true,state})}
  if(state==='paid') await sendReportIfNewlyPaid(db, event.order);
  await retryDueReports(db);
  return reply({ok:true,state});
 }catch{return reply({error:'Callback unavailable'},503)}
});
