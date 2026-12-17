import { isUuid } from '../exam-payment/_shared/email-verification.ts';
import { requireStaging, stagingDb } from '../exam-payment/_shared/staging-db.ts';
import { type ReportMail } from '../exam-payment/_shared/report-mail.ts';

export type DeliveryPayload = {
  report: ReportMail;
  reportPdf: string;
  certificatePdf: string;
};

type Db = ReturnType<typeof stagingDb>;
type Job = {
  sitting_id: string;
  payment_id: string;
  status: string;
  resend_requested_at: string | null;
  lease_id: string;
  payload: DeliveryPayload | null;
};

export function serveExamDelivery(
  phase: 'render' | 'deliver',
  work: (db: Db, job: Job, update: (values: Record<string, unknown>) => Promise<void>) => Promise<void>,
) {
  Deno.serve(async (request) => {
    if (request.method !== 'POST') return new Response(null, {status: 405});
    try {
      requireStaging();
      const token = request.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      if (!token) return new Response(null, {status: 401});
      const body = await request.text();
      if (body.length > 128) return new Response(null, {status: 400});
      let sittingId: unknown;
      try { sittingId = JSON.parse(body)?.sittingId; } catch { return new Response(null, {status: 400}); }
      if (!isUuid(sittingId)) return new Response(null, {status: 400});
      const db = stagingDb();
      const {data: job, error} = await db.rpc('claim_exam_deliverable', {
        p_sitting: sittingId, p_phase: phase, p_token: token,
      }).maybeSingle<Job>();
      if (error) throw error;
      if (!job) return new Response(null, {status: 204});
      const update = async (values: Record<string, unknown>) => {
        const {data, error} = await db.from('exam_deliverables').update(values)
          .eq('sitting_id', sittingId).eq('lease_id', job.lease_id).select('sitting_id').maybeSingle();
        if (error || !data) throw new Error('Unable to update the active delivery claim');
      };
      try {
        await work(db, job, update);
        return new Response(null, {status: 204});
      } catch (error) {
        console.error('Exam delivery worker failed', phase, sittingId,
          error instanceof Error ? error.name : 'Error');
        // SMTP has no idempotency API. If the provider might already have
        // accepted the mail, stop automatic retries for manual reconciliation.
        const {data: state, error: readError} = await db.from('exam_deliverables')
          .select('smtp_started').eq('sitting_id', sittingId).eq('lease_id', job.lease_id).maybeSingle();
        if (readError) throw readError;
        if (state) await update({
          status: job.status === 'sent' ? 'sent' : 'failed',
          last_error: state.smtp_started ? 'SMTP acceptance unconfirmed' : phase + ' failed',
          ...(state.smtp_started ? {attempts: 3} : {}),
          lease_id: null, lease_until: null,
        });
        return new Response(null, {status: 503});
      }
    } catch {
      return new Response(null, {status: 503});
    }
  });
}

export function encodePdf(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function decodePdf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}
