import { timingSafeEqual, stagingDb } from '../exam-payment/_shared/staging-db.ts';
import { dispatchPaidReport } from '../_shared/report-worker-request.ts';
import { resolveFunctionProject } from '../_shared/function-project.ts';

type Job = {
  id: string;
  candidateId: string;
  paymentId: string;
  claimKey: string;
  generation: string;
  language: string;
  examTag: string;
  candidateNo: string;
  kind: 'paid-ready' | 'interrupted' | 'submission-notice' | 'submission' | 'documents';
  state: string;
};

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
const noticeCopy = {
  'paid-ready': ['Your paid assessment is ready','اختبارك المدفوع جاهز','Open your assessment','افتح اختبارك'],
  'interrupted': ['Continue your assessment','تابع اختبارك','Continue from your saved question','تابع من السؤال المحفوظ'],
  'submission-notice': ['We received your assessment','استلمنا اختبارك','Check processing or open your documents','تابع تجهيز مستنداتك أو افتحها'],
} as const;

async function sendRecovery(db: ReturnType<typeof stagingDb>, job: Job, secret: string) {
  if (job.kind === 'submission' || job.kind === 'documents') throw Error('Unexpected recovery job');
  const purpose = {'paid-ready':'PAID_READY',interrupted:'IN_PROGRESS','submission-notice':'SUBMITTING'}[job.kind];
  if (job.state !== purpose && !(purpose==='SUBMITTING' && job.state==='COMPLETED')) return;
  const {data:{user},error} = await db.auth.admin.getUserById(job.candidateId);
  if (error || !user?.email_confirmed_at || !user.email) throw Error('Recovery recipient unavailable');
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const token = hex(await crypto.subtle.sign('HMAC',key,encoder.encode('mindproof-recovery:'+job.generation)));
  const hash = hex(await crypto.subtle.digest('SHA-256',encoder.encode(token)));
  const link = await db.rpc('mindproof_issue_official_link',{
    p_id:job.id,p_candidate:job.candidateId,p_hash:hash,p_purpose:purpose,
  });
  if (link.error) throw Error('Unable to issue recovery link');
  if (!link.data) return;

  const ar = job.language==='ar';
  const copy = noticeCopy[job.kind];
  const url = new URL('https://dev.omsaze.com/mindproof/');
  url.search = new URLSearchParams({sitting:job.id,exam:job.examTag,lang:ar?'ar':'en'}).toString();
  url.hash = new URLSearchParams({token}).toString();
  const message = {
    subject:'OMSAZE — '+copy[ar?1:0],
    text:[
      (ar?'رقم المتقدم: ':'Candidate number: ')+job.candidateNo,
      copy[ar?3:2]+': '+url,
      ar?'يُستخدم الرابط مرة واحدة خلال ٣٠ دقيقة. سجّل الدخول بالبريد الموثّق نفسه.':
        'This link can be used once within 30 minutes. Sign in with the same verified email.',
    ].join('\n\n'),
  };
  const messageId = 'mindproof-lifecycle-'+job.generation;
  const provider = Deno.env.get('OMSAZE_VERIFICATION_PROVIDER');
  if (provider==='resend') {
    const apiKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('OMSAZE_VERIFICATION_FROM');
    if (!apiKey || !from) throw Error('Recovery mail configuration unavailable');
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{authorization:'Bearer '+apiKey,'content-type':'application/json','idempotency-key':messageId},
      body:JSON.stringify({...message,from,to:[user.email]}),signal:AbortSignal.timeout(12000),
    });
    await response.body?.cancel();
    if (!response.ok) throw Error('Recovery mail rejected');
    return;
  }
  if (provider!=='gmail') throw Error('Recovery mail provider unavailable');
  const gmailUser = Deno.env.get('OMSAZE_GMAIL_SENDER')?.trim().toLowerCase();
  const pass = Deno.env.get('OMSAZE_GMAIL_APP_PASSWORD')?.replace(/\s/g,'');
  if (gmailUser!=='mohamedtahereshesh@gmail.com' || !pass || !/^[a-zA-Z0-9]{16}$/.test(pass))
    throw Error('Recovery mail configuration unavailable');
  const nodemailer = (await import('npm:nodemailer@10.5.0')).default;
  const transport = nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,
    auth:{user:gmailUser,pass},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,
    tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
  try {
    const result = await transport.sendMail({...message,from:{name:'OMSAZE',address:gmailUser},to:user.email,
      messageId:'<'+messageId+'@omsaze.com>'});
    if (!result.accepted.some(address=>String(address).toLowerCase()===user.email!.toLowerCase()))
      throw Error('Recovery mail rejected');
  } finally {
    transport.close();
  }
}

Deno.serve(async req => {
  if (req.method!=='POST') return new Response(null,{status:405});
  try {
    const secret = Deno.env.get('OMSAZE_LIFECYCLE_WORKER_SECRET');
    if (Deno.env.get('OMSAZE_ENVIRONMENT')!=='dev' ||
        resolveFunctionProject().projectRef!=='rluubfkzsjglbjalogar' || !secret ||
        !timingSafeEqual(req.headers.get('x-omsaze-lifecycle-worker') ?? '',secret))
      return new Response(null,{status:403});
    const db = stagingDb();
    const claim = await db.rpc('mindproof_claim_official_job');
    if (claim.error) throw Error('Lifecycle job claim failed');
    if (!claim.data) return new Response(null,{status:204});
    const job = claim.data as Job;
    let ok = false;
    try {
      if (job.kind==='submission') {
        const score = await db.rpc('mindproof_complete_official',{p_id:job.id});
        if (score.error || !['ok','replayed'].includes(score.data?.status)) throw Error('Scoring failed');
      } else if (job.kind==='documents') {
        await dispatchPaidReport(job.paymentId);
        const receipt = await db.from('exam_payments').select('report_emailed_at,state').eq('id',job.paymentId).single();
        if (receipt.error || (receipt.data.state==='paid' && !receipt.data.report_emailed_at))
          throw Error('Document receipt pending');
      } else {
        await sendRecovery(db,job,secret);
      }
      ok = true;
    } catch {
      console.error('Lifecycle job failed',job.kind);
    }
    const result = await db.rpc('mindproof_finish_official_job',{
      p_id:job.id,p_kind:job.kind,p_claim:job.claimKey,p_ok:ok,
    });
    return new Response(null,{status:result.error || !ok ? 503 : 204});
  } catch {
    return new Response(null,{status:503});
  }
});
