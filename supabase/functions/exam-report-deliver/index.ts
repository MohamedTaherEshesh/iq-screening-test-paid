import { Buffer } from 'node:buffer';
import { authorizeReportWorker, workerReply } from '../_shared/report-worker-auth.ts';
import { isUuid } from '../exam-payment/_shared/email-verification.ts';
import { stagingDb } from '../exam-payment/_shared/staging-db.ts';
import { deliverPaidReport } from './paid-report.ts';

Deno.serve(async req => {
  try {
    const auth = authorizeReportWorker(req);
    if (auth !== 200) return workerReply({ error: 'Worker request denied' }, auth);
    const raw = await req.text();
    if (raw.length > 512) return workerReply({ error: 'Request too large' }, 413);
    const { paymentId, includePdfs } = JSON.parse(raw);
    if (!isUuid(paymentId)) return workerReply({ error: 'Invalid payment reference' }, 400);
    const outcome = await deliverPaidReport(stagingDb(), paymentId, includePdfs === true);
    if (typeof outcome === 'boolean') return workerReply({ sent: outcome });
    return workerReply({
      sent: true,
      subject: outcome.subject,
      report: { filename: outcome.reportFilename, content: Buffer.from(outcome.reportBytes).toString('base64') },
      certificate: { filename: outcome.certFilename, content: Buffer.from(outcome.certBytes).toString('base64') },
    });
  } catch (error) {
    console.error('Paid report delivery failed', error instanceof Error ? error.message : 'unknown');
    return workerReply({ error: 'Paid report delivery unavailable' }, 503);
  }
});