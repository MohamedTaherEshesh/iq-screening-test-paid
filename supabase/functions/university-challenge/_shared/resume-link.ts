import { resolveVerificationSecret, verificationHash } from './email-verification.ts';
import { stagingDb, timingSafeEqual } from './staging-db.ts';
import { sittingExamName } from './sitting-notice.ts';

type Sitting = { id: string; candidate_id: string; candidate_no: string; exam_tag: string; language: string; resume_token_hash: string };

export async function hashResumeToken(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}

// A domain-separated 256-bit HMAC of the random sitting ID and account
// makes retries reconstruct the same opaque token. The DB stores its digest.
export async function makeResumeToken(id: string, account: string): Promise<string> {
  return verificationHash(await resolveVerificationSecret(),'mindproof-resume-token-v1',id+':'+account);
}

export async function matchingToken(sitting: Sitting): Promise<string|null> {
  const token = await makeResumeToken(sitting.id,sitting.candidate_id);
  return timingSafeEqual(await hashResumeToken(token),sitting.resume_token_hash) ? token : null;
}

export async function deliverStartLinks(db: ReturnType<typeof stagingDb>, sitting: Sitting, email: string, token: string) {
  const apiKey=Deno.env.get('RESEND_API_KEY');
  const from=Deno.env.get('OMSAZE_VERIFICATION_FROM');
  // The provider must support idempotent sends. Leave an unconfigured notice queued.
  if (!apiKey || !from) {console.error('Resume-link mail provider unavailable');return;}
  const recipientHash=await verificationHash(await resolveVerificationSecret(),'mindproof-link-email',email);
  const {data:attempt,error}=await db.rpc('claim_mindproof_link_email',{p_id:sitting.id,p_account:sitting.candidate_id,p_recipient_hash:recipientHash});
  if (error) throw Error('Could not claim start email');
  if (!attempt) return;
  const makeLink = (path:string) => {
    const url=new URL(path,'https://dev.omsaze.com');
    url.searchParams.set('sitting',sitting.id);
    url.searchParams.set('token',token);
    url.searchParams.set('lang',sitting.language==='ar'?'ar':'en');
    return url.toString();
  };
  const ar=sitting.language==='ar';
  const subject=ar?'OMSAZE — روابط جلسة الاختبار':'OMSAZE — Your exam sitting links';
  const message=[sittingExamName(sitting.exam_tag,sitting.language), (ar?'رقم المتقدم ':'Candidate number ')+sitting.candidate_no,
    (ar?'عرض حالة الاختبار ':'View your sitting ')+makeLink('/exam'),
    (ar?'دفع الاختبار ':'Open payment ')+makeLink('/pay'),
    ar?'سجّل الدخول بالبريد الموثّق نفسه.':'Sign in with the same verified account.'].join('\n\n');
  let messageId: string | null = null;
  try {
    const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
      headers:{authorization:'Bearer '+apiKey,'content-type':'application/json','idempotency-key':'mindproof-start-links-'+sitting.id},
      body:JSON.stringify({from,to:[email],subject,text:message})});
    if (r.ok) {
      const data=await r.json();
      if (typeof data.id==='string' && /^[a-z0-9-]{1,128}$/i.test(data.id)) messageId=data.id;
    }
  } catch { /* Reconciliation retries use the same provider idempotency key. */ }
  const {error:recordError}=await db.from('mindproof_sitting_notices')
    .update(messageId?{state:'sent',sent_at:new Date().toISOString(),provider_message_id:messageId}:{state:'failed'})
    .eq('sitting_id',sitting.id).eq('kind','recovery').eq('delivery_attempt_id',attempt);
  if (recordError) throw Error('Could not record start email receipt');
}
