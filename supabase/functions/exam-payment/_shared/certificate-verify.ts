// OMS-MND-261126-04: verification details printed on the certificate (code + QR link to the public verify page).
// The code comes from public.exam_results (made by the database when the exam is submitted).
// The certificate date is the exam date (submit time), so every copy of a certificate shows the same date.
const DEFAULT_VERIFY_URL = 'https://staging.omsaze.com/verify.html';

function verificationUrl(code: string | undefined, base: string): string | undefined {
  return code && /^https:\/\/[a-z0-9.-]+\/[\w./-]*$/i.test(base) ? `${base}?c=${code}` : undefined;
}

export async function certificateVerification(db: any, testId: string, session: Record<string, unknown> | null) {
  const at = String(session?.submitted_at || session?.started_at || new Date().toISOString());
  const date = /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : new Date().toISOString().slice(0, 10);
  let code: string | undefined;
  try {
    const { data } = await db.from('exam_results').select('verification_code').eq('session_id', testId).maybeSingle();
    if (typeof data?.verification_code === 'string' && /^MP-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(data.verification_code)) code = data.verification_code;
  } catch { /* certificate still works without the QR */ }
  const base = (Deno.env.get('OMSAZE_CERT_VERIFY_URL') || DEFAULT_VERIFY_URL).trim();
  const url = verificationUrl(code, base);
  return { date, code: url ? code : undefined, url };
}

export async function reportVerification(
  db: any,
  testId: string,
  legacy: { code?: string; url?: string },
): Promise<{ code?: string; url?: string }> {
  const { data, error } = await db.from('exam_results')
    .select('report_verification_code').eq('session_id', testId).maybeSingle();
  // The functions may render before the reviewed database migration is applied.
  if (error?.code === '42703' || error?.code === 'PGRST204') return legacy;
  if (error) throw new Error('Report verification lookup failed');
  const code = data?.report_verification_code;
  // A null key represents a legacy document; preserve its printed code on resend.
  if (code == null) return legacy;
  if (typeof code !== 'string' || !/^RP(-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){4}$/.test(code)) {
    throw new Error('Invalid stored report verification code');
  }
  const base = Deno.env.get('OMSAZE_REPORT_VERIFY_URL')?.trim();
  const url = base && verificationUrl(code, base);
  if (!url) throw new Error('Report verification URL is invalid');
  return { code, url };
}
