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
    const sent = await deliverPaidReport(stagingDb(), paymentId);
    return workerReply({ sent });
  } catch (error) {
    console.error('Paid report delivery failed', error instanceof Error ? error.message : 'unknown');
    return workerReply({ error: 'Paid report delivery unavailable' }, 503);
  }
});