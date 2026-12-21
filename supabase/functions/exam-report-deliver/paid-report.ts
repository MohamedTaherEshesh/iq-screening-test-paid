import {mayUseDevBatchUnlock} from '../_shared/dev-batch-unlock.ts';
import { stagingDb } from '../exam-payment/_shared/staging-db.ts';
import { certificateVerification } from '../exam-payment/_shared/certificate-verify.ts';
import { deliverReportMail, computeDomainStats } from '../exam-payment/_shared/report-mail.ts';
import { renderPaidCertificate, renderPaidReport } from '../_shared/report-worker-client.ts';

export async function deliverPaidReport(db: ReturnType<typeof stagingDb>, paymentId: string, includePdfs = false) {
  const { data: payment, error: paymentError } = await db.from('exam_payments')
    .select('id,state,test_id,candidate_id,report_emailed_at,transaction_id')
    .eq('id', paymentId).maybeSingle();
  if (paymentError) throw new Error('Paid payment query failed');
  if (!payment || payment.report_emailed_at) return false;

  const { data: { user }, error: userErr } = await db.auth.admin.getUserById(payment.candidate_id);
  if (userErr) throw new Error('Candidate lookup failed');
  if (!user?.email || !user.email_confirmed_at) return false;
  const email = user.email.toLowerCase();
  const unlocked = mayUseDevBatchUnlock(email, payment.test_id, payment);
  if ((includePdfs && !unlocked) || (payment.state !== 'paid' && !unlocked)) return false;

  const { data: session, error: sessionError } = await db.from('university_challenge_sessions')
    .select('candidate_name,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag,settings_version,candidate_name_ar,candidate_no')
    .eq('id', payment.test_id).eq('candidate_id', payment.candidate_id).maybeSingle();
  if (sessionError) throw new Error('Paid sitting query failed');
  if (!session || !session.submitted || !session.result) return false;
  const r = session.result as Record<string, unknown>;
  const correct = Number(r.correct);
  const answerKey = (session.answer_key ?? []) as number[];
  const total = answerKey.length;
  if (!Number.isInteger(correct) || correct < 0 || correct > total || total < 1) return false;
  const answersArr = (session.answers ?? []) as (number|null)[];
  const domainsArr = (session.domains ?? []) as string[];
  const domainStats = computeDomainStats(answersArr, domainsArr, answerKey);
  const attempted = domainStats.reduce((s, x) => s + x.attempted, 0);
  const skipped = total - attempted;
  const name = (session.candidate_name as string) || email;
  const lang = session.language === 'ar' ? 'ar' as const : 'en' as const;

  const verification = await certificateVerification(db, String(payment.test_id), session);
  const certBytes = await renderPaidCertificate({name, candidateNo: session.candidate_no, nameAr: session.candidate_name_ar ?? undefined, date: verification.date, correct, total, pctl: 0, iq: 0, lang,
        verifyCode: verification.code, verifyUrl: verification.url, examTag: session.exam_tag as string});
  const delivery = await deliverReportMail({
    email, name, runId: String(payment.test_id), correct, total, attempted, skipped,
    submittedAt: (session.submitted_at as string) || (session.started_at as string) || new Date().toISOString(),
    domainStats, certificateBytes: certBytes, lang, candidateNo: session.candidate_no, examTag: session.exam_tag as string,
    verifyCode: verification.code, verifyUrl: verification.url,
  }, renderPaidReport, payment.id);
  const { error } = await db.from('exam_payments').update({report_emailed_at: new Date().toISOString()})
    .eq('id', payment.id).is('report_emailed_at', null);
  if (error) throw new Error('Paid report sent but status update failed');
  return includePdfs ? { ...delivery, certBytes } : true;
}
