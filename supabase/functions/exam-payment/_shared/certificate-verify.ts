// OMS-MND-261126-04: verification details printed on the certificate (code + QR link to the public verify page).
// The code comes from public.exam_results (made by the database when the exam is submitted).
// The certificate date is the exam date (submit time), so every copy of a certificate shows the same date.
import { CUSTOM_STAGING_ORIGIN_2, DEV_ASSESSMENT_ORIGIN } from './staging-origins.ts';

export function documentOrigin(): string {
  if (Deno.env.get('OMSAZE_ENVIRONMENT') !== 'dev') return CUSTOM_STAGING_ORIGIN_2;
  const origin = Deno.env.get('OMSAZE_EMAIL_VERIFICATION_ORIGIN');
  if (origin !== DEV_ASSESSMENT_ORIGIN) throw new Error('Invalid DEV document origin');
  return origin;
}

export async function certificateVerification(db: any, testId: string, session: Record<string, unknown> | null) {
  const at = String(session?.submitted_at || session?.started_at || new Date().toISOString());
  const date = /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : new Date().toISOString().slice(0, 10);
  let code: string | undefined;
  try {
    const { data } = await db.from('exam_results').select('verification_code').eq('session_id', testId).maybeSingle();
    if (typeof data?.verification_code === 'string' && /^MP-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(data.verification_code)) code = data.verification_code;
  } catch { /* certificate still works without the QR */ }
  const url = code ? new URL('/verify.html', documentOrigin()) : undefined;
  if (url && code) url.searchParams.set('c', code);
  return { date, code, url: url?.href };
}
