import { deliverReportMail } from '../exam-payment/_shared/report-mail.ts';
import { decodePdf, serveExamDelivery } from '../_shared/exam-delivery-worker.ts';

serveExamDelivery('deliver', async (db, job, update) => {
  if (!job.payload) throw new Error('Rendered documents unavailable');
  const {data: paid, error: paymentError} = await db.from('exam_payments')
    .select('id').eq('id', job.payment_id).eq('state', 'paid').maybeSingle();
  if (paymentError || !paid) throw new Error('Paid payment unavailable');
  const {report, reportPdf, certificatePdf} = job.payload;
  const messageId = await deliverReportMail(
    {...report, certificateBytes: decodePdf(certificatePdf)}, decodePdf(reportPdf),
    {
      key: job.sitting_id + (job.status === 'sent' ? '-resend-' + Date.parse(job.resend_requested_at!) : '-initial'),
      beforeSmtpSend: () => update({smtp_started: true}),
    },
  );
  const {data, error} = await db.rpc('finish_exam_mail', {
    p_sitting: job.sitting_id, p_lease: job.lease_id, p_message_id: messageId,
  });
  if (error || data !== true) throw new Error('Unable to record accepted mail');
});
