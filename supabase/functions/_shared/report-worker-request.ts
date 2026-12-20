import { resolveFunctionProject } from './function-project.ts';

export async function invokeWorker(slug: string, payload: unknown, timeout = 25_000): Promise<Response> {
  const { url } = resolveFunctionProject();
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) throw new Error('Report worker service credential unavailable');
  const response = await fetch(`${url}/functions/v1/${slug}`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${slug} returned HTTP ${response.status}`);
  }
  return response;
}

export async function dispatchPaidReport(paymentId: string): Promise<void> {
  const response = await invokeWorker('exam-report-deliver', { paymentId }, 75_000);
  await response.body?.cancel();
}