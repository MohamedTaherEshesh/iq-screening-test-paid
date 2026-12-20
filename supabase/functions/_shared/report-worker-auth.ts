import { requireStaging, timingSafeEqual } from '../exam-payment/_shared/staging-db.ts';

export function authorizeReportWorker(req: Request): number {
  if (req.method !== 'POST') return 405;
  requireStaging();
  if (Deno.env.get('OMSAZE_ENVIRONMENT') !== 'dev') return 403;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  return key && timingSafeEqual(req.headers.get('authorization') || '', 'Bearer ' + key) ? 200 : 401;
}

export function workerReply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}