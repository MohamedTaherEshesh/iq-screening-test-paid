// OMS-MND-261129-14: Dynamic Exam Configuration, admin API.
// The admin page (dev.omsaze.com/admin.html, preview.omsaze.com/admin.html) reads and changes each assessment's
// question count, total time, sections, activation and passing score. Prices keep using the existing price
// tables (set_exam_price / current_exam_price) and are shown here read-only.
//
// Security: only the signed-in administrator (the same 30-minute admin token admin-analytics issues after the
// email code, checked here with the same secret and scope) can call anything. Origins: DEV and Preview only
// (Production admin is not enabled). The database validates every value again and refuses a question count the
// bank cannot supply. Nothing sent by the browser is used for an exam already started or booked.
// Deploy: npx supabase functions deploy exam-settings --project-ref cbklbucvidcutshhmwjy  (JWT check stays ON is not
// possible for a browser without a Supabase login, so deploy with --no-verify-jwt; the admin token is the check.)
import { requireStaging, stagingDb, timingSafeEqual } from './_shared/staging-db.ts';
import { resolveVerificationSecret, verificationHash } from './_shared/email-verification.ts';
import { EXAMS, parseChange } from './validate.ts';

const ADMIN_EMAIL = 'mohamedtahereshesh@gmail.com';
const TOKEN_SCOPE = 'omsaze-admin-analytics';
const ALLOWED_ORIGINS = new Set(['https://dev.omsaze.com', 'https://preview.omsaze.com']);

const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
async function tokenOk(raw: string | null, secret: string): Promise<boolean> {
  if (!raw || raw.length > 600) return false;
  const [encoded, sig, ...extra] = raw.split('.');
  if (extra.length || !encoded || !sig) return false;
  if (!timingSafeEqual(sig, await verificationHash(secret, TOKEN_SCOPE, encoded))) return false;
  try {
    const p = JSON.parse(unb64(encoded));
    return p?.v === 1 && p.scope === TOKEN_SCOPE && p.email === ADMIN_EMAIL && Number.isSafeInteger(p.exp) && p.exp * 1000 > Date.now();
  } catch { return false; }
}

function friendly(message: string): string {
  if (/Not enough approved questions/.test(message)) return message.replace(/^.*?(Not enough approved questions)/, '$1');
  if (/must be|required|Unknown/.test(message)) return message;
  return 'The settings could not be saved.';
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  const allowed = ALLOWED_ORIGINS.has(origin);
  const cors: Record<string, string> = allowed ? {
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,x-omsaze-admin-token', 'access-control-max-age': '600',
  } : {};
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'origin', ...cors },
  });
  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (!allowed) return reply({ error: 'Origin not permitted' }, 403);
  try {
    requireStaging();
    const raw = await req.text();
    if (raw.length > 1024) return reply({ error: 'Request too large' }, 413);
    let b: Record<string, unknown>;
    try { b = raw ? JSON.parse(raw) : {}; } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({ error: 'Invalid request' }, 400);
    const secret = await resolveVerificationSecret();
    if (!await tokenOk(req.headers.get('x-omsaze-admin-token'), secret)) return reply({ error: 'Sign-in required or expired.' }, 401);
    const sb = stagingDb();

    if (b.action === 'list') {
      const exams = [];
      for (const exam of EXAMS) {
        const [cur, hist] = await Promise.all([
          sb.rpc('exam_settings_current', { p_exam_tag: exam }),
          sb.rpc('exam_settings_history', { p_exam_tag: exam }),
        ]);
        if (cur.error || hist.error) return reply({ error: 'Exam settings are not available yet (database change not applied).', available: false }, 503);
        const domains = (cur.data?.domains ?? []) as string[];
        const cap = domains.length ? await sb.rpc('exam_bank_capacity', { p_exam_tag: exam, p_domains: domains }) : { data: null };
        exams.push({ exam, current: cur.data, history: hist.data, capacity: cap.data ?? null });
      }
      const audit = await sb.from('exam_settings_audit').select('exam_tag,action,version,old_values,new_values,changed_by,changed_at')
        .order('changed_at', { ascending: false }).limit(100);
      return reply({ available: true, exams, audit: audit.data ?? [], serverNow: new Date().toISOString() });
    }

    if (b.action === 'set') {
      const c = parseChange(b);
      if (typeof c === 'string') return reply({ error: c }, 400);
      const { data, error } = await sb.rpc('exam_settings_set', {
        p_exam_tag: c.exam, p_question_count: c.count, p_duration_seconds: c.seconds, p_active: c.active,
        p_passing_percent: c.passing, p_changed_by: ADMIN_EMAIL, p_note: c.note,
      });
      if (error) return reply({ error: friendly(String(error.message ?? '')) }, 400);
      return reply({ ok: true, result: data });
    }

    if (b.action === 'rollback') {
      const exam = String(b.exam ?? ''); const version = Number(b.version);
      if (!(EXAMS as readonly string[]).includes(exam) || !Number.isInteger(version) || version < 1) return reply({ error: 'Unknown exam or version.' }, 400);
      const { data, error } = await sb.rpc('exam_settings_rollback', { p_exam_tag: exam, p_to_version: version, p_changed_by: ADMIN_EMAIL, p_note: null });
      if (error) return reply({ error: friendly(String(error.message ?? '')) }, 400);
      return reply({ ok: true, result: data });
    }

    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error('exam-settings error', e instanceof Error ? e.message : 'unknown');
    return reply({ error: 'Exam settings unavailable' }, 503);
  }
});
