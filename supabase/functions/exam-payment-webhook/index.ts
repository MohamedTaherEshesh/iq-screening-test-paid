import {requireStaging,stagingDb} from './_shared/staging-db.ts';
import {paymentTestConfig,paymentTestOutcome} from './_shared/payment-test-contract.ts';
import {verifyPaymobSandboxHmac} from './_shared/paymob-sandbox-webhook.ts';
import {deliverPaidDocuments} from './_shared/paid-document-delivery.ts';

async function sendReportIfNewlyPaid(db: ReturnType<typeof stagingDb>, orderId: number) {
  try {
    const { data: payment } = await db.from('exam_payments')
      .select('state,test_id,candidate_id,report_emailed_at').eq('paymob_order_id', orderId).maybeSingle();
    if (!payment || payment.state !== 'paid' || payment.report_emailed_at) return;
    const { data: { user }, error } = await db.auth.admin.getUserById(payment.candidate_id);
    if (error || !user?.email || !user.email_confirmed_at) return;
    await deliverPaidDocuments(db, payment.test_id, payment.candidate_id, user.email);
  } catch (error) {
    console.error('Auto report email failed', error instanceof Error ? error.name : 'unknown');
  }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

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
  if(state==='paid') EdgeRuntime.waitUntil(sendReportIfNewlyPaid(db, event.order));
  return reply({ok:true,state});
 }catch{return reply({error:'Callback unavailable'},503)}
});
