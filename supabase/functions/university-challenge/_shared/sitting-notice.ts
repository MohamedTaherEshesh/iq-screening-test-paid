import { stagingDb } from './staging-db.ts';

type Notice = 'recovery' | 'payment';
type Sitting = { id: string; exam_tag: string; language: string; candidate_no: string };

function sittingMessage(sitting: Sitting, kind: Notice) {
  const ar = sitting.language === 'ar';
  const examNames: Record<string, [string, string]> = {
    'university-cognitive-skills': ['Cognitive Assessment for Universities', 'التقييم المعرفي للجامعات'],
    'university-iq-preparation': ['MindProof Reasoning Score for Universities', 'مؤشر الاستدلال للجامعات'],
    'junior-reasoning-score': ['Junior Reasoning Score', 'مؤشر الاستدلال للناشئين'],
    'junior-cognitive-assessment': ['Junior Cognitive Assessment', 'التقييم المعرفي للناشئين'],
    'manager-reasoning-score': ['Manager Reasoning Score', 'مؤشر الاستدلال للمديرين'],
    'manager-cognitive-assessment': ['Manager Cognitive Assessment', 'التقييم المعرفي للمديرين'],
    'senior-manager-reasoning-score': ['Senior Manager Reasoning Score', 'مؤشر الاستدلال لكبار المديرين'],
    'senior-manager-cognitive-assessment': ['Senior Manager Cognitive Assessment', 'التقييم المعرفي لكبار المديرين'],
    'c-level-reasoning-score': ['C-Level Reasoning Score', 'مؤشر الاستدلال للقيادات التنفيذية'],
    'c-level-cognitive-assessment': ['C-Level Cognitive Assessment', 'التقييم المعرفي للقيادات التنفيذية'],
  };
  const exam = examNames[sitting.exam_tag]?.[ar ? 1 : 0] ?? sitting.exam_tag;
  const dev = Deno.env.get('OMSAZE_ENVIRONMENT') === 'dev';
  const url = new URL(dev ? 'https://dev.omsaze.com/mindproof/' : 'https://staging.omsaze.com/university.html');
  if (dev) url.searchParams.set('candidate', sitting.candidate_no);
  url.searchParams.set('sitting', sitting.id);
  if (kind === 'payment') url.searchParams.set('pay', '1');
  url.searchParams.set('exam', sitting.exam_tag);
  url.searchParams.set('lang', sitting.language);
  const subject = kind === 'recovery'
    ? (ar ? 'رابط استعادة الاختبار' : 'Recover your sitting')
    : (ar ? 'رابط دفع الاختبار' : 'Your sitting payment link');
  return {
    subject: 'OMSAZE — ' + subject,
    text: [exam, (ar ? 'رقم المتقدم ' : 'Candidate number ') + sitting.candidate_no, (ar ? 'رقم الجلسة ' : 'Sitting ID ') + sitting.id,
      ...(dev && kind === 'payment' ? [ar
        ? 'امتحانك متسجّل عندنا. ادخل اللينك ده وسدّد عشان تستلم النتيجة والشهادة.'
        : 'Your exam was submitted. Open this link and pay to receive your result and certificate.'] : []),
      subject + ' ' + url,
      ar ? 'سجّل الدخول بالبريد الإلكتروني نفسه لفتح الرابط.' : 'Sign in with the same verified email to open this link.'].join('\n\n'),
  };
}

export function queueSittingDelivery(db: ReturnType<typeof stagingDb>, sitting: Sitting, email: string | null, kind: Notice) {
  if (!email) return;
  const send = async () => {
    const notice = db.from('mindproof_sitting_notices');
    const { data, error } = await notice.update({ state: 'sending' })
      .eq('sitting_id', sitting.id).eq('kind', kind).eq('state', 'queued')
      .select('sitting_id').maybeSingle();
    if (error) throw Error('Could not claim sitting notice');
    if (!data) return;
    const messageId = 'mindproof-' + kind + '-' + sitting.id;
    const message = sittingMessage(sitting, kind);
    try {
      const provider = Deno.env.get('OMSAZE_VERIFICATION_PROVIDER');
      if (provider === 'gmail') {
        const user = (Deno.env.get('OMSAZE_GMAIL_SENDER') ?? '').trim().toLowerCase();
        const pass = (Deno.env.get('OMSAZE_GMAIL_APP_PASSWORD') ?? '').replace(/\s/g, '');
        if (user !== 'mohamedtahereshesh@gmail.com' || !/^[a-zA-Z0-9]{16}$/.test(pass)) throw Error('Mail configuration unavailable');
        const nodemailer = (await import('npm:nodemailer@10.5.0')).default;
        const transport = nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user,pass},
          connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
        try {
          const sent = await transport.sendMail({...message,from:{name:'OMSAZE',address:user},to:email,messageId:'<'+messageId+'@omsaze.com>'});
          if (!sent.accepted.some(to => String(to).toLowerCase() === email)) throw Error('Sitting notice rejected');
        } finally { transport.close(); }
      } else if (provider === 'resend') {
        const key = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('OMSAZE_VERIFICATION_FROM');
        if (!key || !from) throw Error('Mail configuration unavailable');
        const r = await fetch('https://api.resend.com/emails',{method:'POST',
          headers:{authorization:'Bearer '+key,'content-type':'application/json','idempotency-key':messageId},
          body:JSON.stringify({...message,from,to:[email]}),signal:AbortSignal.timeout(12000)});
        if (!r.ok) throw Error('Sitting notice rejected');
      } else { throw Error('Mail provider unavailable'); }
    } catch {
      // SMTP may accept a message before an error is returned. Retain the failure for reconciliation.
      const { error } = await notice.update({state:'failed'}).eq('sitting_id',sitting.id).eq('kind',kind);
      if (error) console.error('Unable to record sitting notice failure');
      return;
    }
    const { error: recordError } = await notice.update({state:'sent',sent_at:new Date().toISOString()})
      .eq('sitting_id',sitting.id).eq('kind',kind);
    if (recordError) console.error('Unable to record sitting notice receipt');
  };
  return send().catch(() => console.error('Sitting notice dispatch unavailable'));
}
