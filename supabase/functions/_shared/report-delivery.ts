import { deliverReportMail, computeDomainStats, reportPdfBytes, type ReportMail } from '../exam-payment/_shared/report-mail.ts';
import { certificateVerification } from '../exam-payment/_shared/certificate-verify.ts';
import { certificatePdfBytes } from '../exam-payment/_shared/certificate.ts';
import { notifyOwner } from '../exam-payment/_shared/owner-notify.ts';
import { requireStaging, stagingDb } from '../exam-payment/_shared/staging-db.ts';

type Db = ReturnType<typeof stagingDb>;
type SendResult = { sent: true; messageId: string } | { sent: false; reason: 'already_sent_or_not_paid' };

export class ReportUnavailable extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function readPaidReport(db: Db, testId: string, candidateId: string, email: string) {
  const {data: session, error} = await db.from('university_challenge_sessions')
    .select('candidate_name,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag,candidate_name_ar,candidate_no')
    .eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
  if (error) throw new ReportUnavailable('Could not read the exam result.', 503);
  if (!session?.submitted || !session.result) throw new ReportUnavailable('Exam result not found.', 404);
  const correct = Number((session.result as Record<string, unknown>).correct);
  const answerKey = (session.answer_key ?? []) as number[];
  const total = answerKey.length;
  if (!Number.isInteger(correct) || correct < 0 || correct > total || total < 1) {
    throw new ReportUnavailable('Score unavailable.', 500);
  }
  const domainStats = computeDomainStats((session.answers ?? []) as (number|null)[], (session.domains ?? []) as string[], answerKey);
  const attempted = domainStats.reduce((sum, domain) => sum + domain.attempted, 0);
  const verification = await certificateVerification(db, testId, session);
  const report: ReportMail = {
    email, name: session.candidate_name || email, runId: testId, correct, total, attempted, skipped: total - attempted,
    submittedAt: session.submitted_at || session.started_at || new Date().toISOString(),
    domainStats, lang: session.language === 'ar' ? 'ar' : 'en', candidateNo: session.candidate_no,
    examTag: session.exam_tag, verifyCode: verification.code, verifyUrl: verification.url,
  };
  return {report, session, verification};
}

export async function deliverPaidReport(db: Db, paymentId: string, {force = false, renderReport = reportPdfBytes} = {}): Promise<SendResult> {
  const noDelivery = {sent: false, reason: 'already_sent_or_not_paid'} as const;
  const {data: payment, error: lookupError} = await db.from('exam_payments')
    .select('test_id,candidate_id,report_emailed_at').eq('id', paymentId).eq('state', 'paid').maybeSingle();
  if (lookupError) throw new Error('Unable to read the payment for delivery');
  if (!payment || (payment.report_emailed_at && !force)) return noDelivery;
  const isResend = Boolean(payment.report_emailed_at);
  let stamp: string | undefined;

  try {
    const {data, error} = await db.auth.admin.getUserById(payment.candidate_id);
    const email = data?.user?.email?.trim().toLowerCase();
    if (error || !email || !data.user.email_confirmed_at) throw new Error('Verified candidate email is unavailable');
    const {report, session, verification} = await readPaidReport(db, payment.test_id, payment.candidate_id, email);
    const certificateBytes = await certificatePdfBytes({
      name: report.name, candidateNo: report.candidateNo, nameAr: session.candidate_name_ar ?? undefined,
      date: verification.date, correct: report.correct, total: report.total, pctl: 0, iq: 0, lang: report.lang,
      verifyCode: verification.code, verifyUrl: verification.url, examTag: report.examTag,
    });
    // Render before acquiring the mail claim. An edge-runtime CPU termination during
    // rendering must not leave an unsent payment permanently marked as emailed.
    const reportBytes = await renderReport(report);
    if (!isResend) {
      const now = new Date().toISOString();
      const {data: claimed, error: claimError} = await db.from('exam_payments')
        .update({report_emailed_at: now}).eq('id', paymentId).eq('state', 'paid')
        .is('report_emailed_at', null).select('id').maybeSingle();
      if (claimError) throw new Error('Unable to claim report delivery');
      if (!claimed) return noDelivery;
      stamp = now;
    } else {
      const {data: paid, error: stateError} = await db.from('exam_payments')
        .select('id').eq('id', paymentId).eq('state', 'paid').maybeSingle();
      if (stateError) throw new Error('Unable to recheck the payment for delivery');
      if (!paid) return noDelivery;
    }
    const messageId = await deliverReportMail({...report, certificateBytes}, reportBytes);
    return {sent: true, messageId};
  } catch (error) {
    if (stamp) {
      const {data: released, error: releaseError} = await db.from('exam_payments')
        .update({report_emailed_at: null}).eq('id', paymentId).eq('report_emailed_at', stamp).select('id').maybeSingle();
      if (releaseError || !released) console.error('Unable to release the report delivery claim', paymentId);
    }
    try {
      await notifyOwner(
        'OMSAZE staging - report delivery failed',
        '<p>Report delivery failed for payment <b>' + paymentId + '</b>.</p>',
      );
    } catch { /* Owner notification is best effort. */ }
    throw error;
  }
}

// The webhook keeps its own CPU budget for payment and mail. A separate worker
// shapes and draws the report while the callback awaits the PDF over HTTPS.
export async function renderStagingReport(report: ReportMail): Promise<Uint8Array> {
  requireStaging();
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret) throw new Error('Report renderer authentication is unavailable');
  const origin = Deno.env.get('SUPABASE_URL')!.replace(/\/$/, '');
  const response = await fetch(origin + '/functions/v1/exam-report-render', {
    method: 'POST',
    headers: {'content-type': 'application/json', authorization: 'Bearer ' + secret},
    body: JSON.stringify(report),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok || response.headers.get('content-type') !== 'application/pdf') {
    throw new Error('Private report renderer failed: HTTP ' + response.status);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Invalid report PDF');
  return bytes;
}
