import {requireStaging,stagingDb} from './_shared/staging-db.ts';
import {paymentTestConfig,paymentTestOutcome} from './_shared/payment-test-contract.ts';
import {verifyPaymobSandboxHmac} from './_shared/paymob-sandbox-webhook.ts';
import {certificateVerification} from './_shared/certificate-verify.ts';
import {certificatePdfBytes, certificateEligible, sessionPassMark} from './_shared/certificate.ts';
import {deliverReportMail, computeDomainStats} from './_shared/report-mail.ts';

async function sendReportIfNewlyPaid(db: ReturnType<typeof stagingDb>, orderId: number) {
  let paymentId:string|undefined;
  let claim: string|undefined;
  let sent=false;
  try {
    const { data: payment } = await db.from('exam_payments')
      .select('id,state,test_id,candidate_id,report_emailed_at')
      .eq('paymob_order_id', orderId).maybeSingle();
    if (!payment || payment.state !== 'paid' || payment.report_emailed_at) return;

    paymentId=payment.id;
    const {data, error:claimError}=await db.rpc('mindproof_claim_report_email',{
      p_payment:payment.id,p_candidate:payment.candidate_id,p_resend:false,
    });
    if(claimError){console.error('Could not claim report email after payment');return}
    if(!data)return;
    claim=data;

    const { data: { user }, error: userErr } = await db.auth.admin.getUserById(payment.candidate_id);
    if (userErr || !user?.email) return;
    const email = user.email.toLowerCase();

    const { data: session } = await db.from('university_challenge_sessions')
      .select('candidate_name,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag,settings_version,candidate_name_ar,candidate_no')
      .eq('id', payment.test_id).eq('candidate_id',payment.candidate_id).maybeSingle();
    if (!session || !session.submitted || !session.result) return;
    const r = session.result as Record<string, unknown>;
    const correct = Number(r.correct);
    const answerKey = (session.answer_key ?? []) as number[];
    const total = answerKey.length;
    if (!Number.isInteger(correct) || correct < 0 || correct > total || total < 1) return;
    const answersArr = (session.answers ?? []) as (number|null)[];
    const domainsArr = (session.domains ?? []) as string[];
    const domainStats = computeDomainStats(answersArr, domainsArr, answerKey);
    const attempted = domainStats.reduce((s, x) => s + x.attempted, 0);
    const skipped = total - attempted;
    const name = (session.candidate_name as string) || email;
    const lang = session.language === 'ar' ? 'ar' as const : 'en' as const;

    const verification = await certificateVerification(db, String(payment.test_id), session);
    const eligible = certificateEligible(correct, total, await sessionPassMark(db, session));
    const certBytes = eligible
      ? await certificatePdfBytes({name, candidateNo: session.candidate_no, nameAr: session.candidate_name_ar ?? undefined, date: verification.date, correct, total, pctl: 0, iq: 0, lang,
          verifyCode: verification.code, verifyUrl: verification.url, examTag: session.exam_tag as string})
      : null;
    await deliverReportMail({
      email, name, runId: String(payment.test_id), correct, total, attempted, skipped,
      submittedAt: (session.submitted_at as string) || (session.started_at as string) || new Date().toISOString(),
      domainStats, certificateBytes: certBytes, lang, candidateNo: session.candidate_no, examTag: session.exam_tag as string,
      verifyCode: verification.code, verifyUrl: verification.url,
    });
    sent=true;
  } catch (e) {
    console.error('auto report-email after payment failed', e instanceof Error ? e.message : 'unknown');
  } finally {
    if(claim&&paymentId){
      const {error}=await db.rpc('mindproof_finish_report_email',{p_payment:paymentId,p_claim:claim,p_sent:sent});
      if(error)console.error('Could not record report email outcome');
    }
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
  if(state==='paid') await sendReportIfNewlyPaid(db, event.order);
  return reply({ok:true,state});
 }catch{return reply({error:'Callback unavailable'},503)}
});
