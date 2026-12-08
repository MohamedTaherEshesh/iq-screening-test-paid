// DEV owner settings. Standard is the first approved version; all edits are audited overrides.
import { requireStaging, stagingDb, timingSafeEqual } from './_shared/staging-db.ts';
import { resolveVerificationSecret, verificationHash } from './_shared/email-verification.ts';

const ORIGIN = 'https://dev.omsaze.com';
const ADMIN_EMAIL = 'mohamedtahereshesh@gmail.com';
const SCOPE = 'omsaze-admin-analytics';
const EXAMS = ['university-iq-preparation', 'university-cognitive-skills'] as const;
const FIELDS = 'version,question_count,duration_seconds,domains,active,passing_percent';

async function signedOwner(raw: string | null): Promise<boolean> {
  if (!raw || raw.length > 600) return false;
  const [payload, sig, ...extra] = raw.split('.');
  if (!payload || !sig || extra.length) return false;
  if (!timingSafeEqual(sig, await verificationHash(await resolveVerificationSecret(), SCOPE, payload))) return false;
  try {
    const token = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return token.v === 1 && token.scope === SCOPE && token.email === ADMIN_EMAIL &&
      Number.isSafeInteger(token.exp) && token.exp * 1000 > Date.now();
  } catch { return false; }
}

Deno.serve(async (req) => {
  const allowed = req.headers.get('origin') === ORIGIN;
  const cors = allowed ? {
    'access-control-allow-origin': ORIGIN, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,x-omsaze-admin-token',
  } : {};
  const reply = (body: unknown, status = 200) => Response.json(body, {
    status, headers: { 'cache-control': 'no-store', vary: 'origin', ...cors } as Record<string,string>,
  });
  if (!allowed) return reply({ error: 'Origin not permitted' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors as Record<string,string> });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    requireStaging();
    if (!await signedOwner(req.headers.get('x-omsaze-admin-token'))) return reply({ error: 'Owner sign-in required.' }, 401);
    const raw = await req.text();
    if (raw.length > 1024) return reply({ error: 'Request too large' }, 413);
    let b;
    try { b = JSON.parse(raw); } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({ error: 'Invalid request' }, 400);
    const db = stagingDb();
    async function getExam(exam: string) {
      const [first, last, history] = await Promise.all([
        db.from('exam_settings').select(FIELDS).eq('exam_tag', exam).order('version').limit(1).maybeSingle(),
        db.rpc('exam_settings_current', { p_exam_tag: exam }),
        db.from('exam_settings_audit').select('version,action,old_values,new_values,changed_at,changed_by')
          .eq('exam_tag', exam).order('version', { ascending: false }).limit(100),
      ]);
      if (first.error || last.error || history.error) throw Error('Exam settings unavailable');
      const standard = first.data, current = last.data;
      const override = standard && current && (standard.question_count !== current.question_count ||
        standard.duration_seconds !== current.duration_seconds) ? current : null;
      return { exam, standard, current, override, history: history.data ?? [] };
    }
    if (b.action === 'list') return reply({ exams: await Promise.all(EXAMS.map(getExam)) });
    if (b.action !== 'saveOverride' || !EXAMS.includes(b.exam)) return reply({ error: 'Unsupported exam or action.' }, 400);
    if ('standard' in b || 'current' in b) return reply({ error: 'Standard and Current are read-only.' }, 400);
    if (b.override !== null && (!b.override || typeof b.override.questionCount !== 'number' ||
        typeof b.override.durationMinutes !== 'number')) return reply({ error: 'Enter both override values.' }, 400);
    const settings = await getExam(b.exam);
    if (!settings.standard || !settings.current) return reply({ error: 'This exam has no approved standard.' }, 409);
    if (b.expectedVersion !== settings.current.version) return reply({ error: 'Settings changed. Reload and try again.' }, 409);
    const count = b.override === null ? settings.standard.question_count : b.override.questionCount;
    const seconds = b.override === null ? settings.standard.duration_seconds : b.override.durationMinutes * 60;
    if (!Number.isInteger(count) || count < 10 || count > 300 ||
        !Number.isInteger(seconds) || seconds < 60 || seconds > 21600) {
      return reply({ error: 'Use 10–300 whole questions and 1–360 minutes.' }, 400);
    }
    const result = await db.rpc('exam_settings_set', {
      p_exam_tag: b.exam, p_question_count: count, p_duration_seconds: seconds,
      p_active: settings.current.active, p_passing_percent: settings.current.passing_percent,
      p_changed_by: ADMIN_EMAIL, p_note: b.override === null ? 'DEV: reset override to Standard' : 'DEV: question count or time override',
      p_rolled_back_from: b.override === null ? settings.standard.version : null,
    });
    if (result.error) {
      const error = String(result.error.message ?? '');
      return reply({ error: /Not enough approved questions/.test(error) ? error : 'The override could not be saved.' }, 422);
    }
    return reply({ exam: await getExam(b.exam), unchanged: result.data?.unchanged === true });
  } catch (e) {
    console.error('exam-settings:', e instanceof Error ? e.message : 'unknown');
    return reply({ error: 'Exam settings unavailable.' }, 503);
  }
});
