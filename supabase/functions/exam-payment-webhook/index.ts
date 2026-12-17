import {requireStaging,stagingDb} from './_shared/staging-db.ts';
import {paymentTestConfig,paymentTestOutcome} from './_shared/payment-test-contract.ts';
import {verifyPaymobSandboxHmac} from './_shared/paymob-sandbox-webhook.ts';
import {deliverPaidReport, renderStagingReport} from '../_shared/report-delivery.ts';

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
  if (state === 'paid' && event.outcome === 'paid') {
    try {
      const {data: payment, error: lookupError} = await db.from('exam_payments')
        .select('id').eq('paymob_order_id', event.order).eq('state', 'paid').maybeSingle();
      if (lookupError) throw new Error('Unable to look up the recorded exam payment');
      if (payment) {
        const delivery=await deliverPaidReport(db, payment.id, {renderReport: renderStagingReport});
        if (delivery.sent) console.info('exam report delivery accepted', payment.id, delivery.messageId);
      }
    } catch (e) {
      console.error('auto report delivery failed', e instanceof Error ? e.message : 'unknown');
    }
  }
  return reply({ok:true,state});
 }catch{return reply({error:'Callback unavailable'},503)}
});
