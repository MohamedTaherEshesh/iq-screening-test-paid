import { certificatePdfBytes } from '../exam-payment/_shared/certificate.ts';
import { encodePdf, serveExamDelivery } from '../_shared/exam-delivery-worker.ts';
import { readPaidReport, renderStagingReport } from '../_shared/report-delivery.ts';

serveExamDelivery('render', async (db, job, update) => {
  const {data: payment, error: paymentError} = await db.from('exam_payments')
    .select('candidate_id').eq('id', job.payment_id).eq('state', 'paid').maybeSingle();
  if (paymentError || !payment) throw new Error('Paid payment unavailable');
  const {data, error} = await db.auth.admin.getUserById(payment.candidate_id);
  const email = data?.user?.email?.trim().toLowerCase();
  if (error || !email || !data.user.email_confirmed_at) throw new Error('Verified email unavailable');

  const {report, session, verification} = await readPaidReport(db, job.sitting_id, payment.candidate_id, email);
  const certificate = await certificatePdfBytes({
    name: report.name, candidateNo: report.candidateNo, nameAr: session.candidate_name_ar ?? undefined,
    date: verification.date, correct: report.correct, total: report.total, pctl: 0, iq: 0,
    lang: report.lang, verifyCode: verification.code, verifyUrl: verification.url, examTag: report.examTag,
  });
  const reportPdf = await renderStagingReport(report);
  await update({
    payload: {report, reportPdf: encodePdf(reportPdf), certificatePdf: encodePdf(certificate)},
    status: 'rendered', rendered_at: new Date().toISOString(), attempts: 0,
    lease_id: null, lease_until: null, last_error: null,
  });
});
