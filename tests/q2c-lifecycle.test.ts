// OMS-MND-261201-21..28 service request lifecycle: email rendering, input checks and the email worker on a REAL database.
//   Unit part: no network.
//   Integration part (runs when Q2C_TEST_PG is set): a throwaway PostgreSQL on which CMC/tests/OMS-SR-lifecycle.sql has run
//   (every lifecycle email kind is queued there). Fake Resend. Never point Q2C_TEST_PG at omsaze-staging.
import { assert, assertEquals, assertMatch, assertThrows } from 'jsr:@std/assert@1';
import { lifecycleMail, LIFECYCLE_KINDS, sendDocumentEmails, type Settings } from '../supabase/functions/corporate-q2c/delivery.ts';
import { Bad, email, inviteCode, itemCode } from '../supabase/functions/corporate-q2c/validate.ts';
import { money } from '../supabase/functions/corporate-q2c/q2c-pdf.ts';

const SITE = 'https://dev.omsaze.com';
const base: Settings = { email_enabled: true, email_reply_to: null, email_bcc: null, erp_mode: 'internal', erp_url: null,
  erp_auth: 'hmac_sha256', erp_secret_name: 'Q2C_ERP_SECRET', erp_timeout_ms: 5000 };

Deno.test('message email: company language first, message escaped, link to the company page', () => {
  const m = lifecycleMail('message_posted', { reference: 'SRQ-261201-ABCDE', company: 'شركة <ب>', message: { kind: 'message', body: 'Hi <script>x</script>\nline 2' } }, 'ar', SITE);
  assertMatch(m.subject, /^OMSAZE: رسالة جديدة بخصوص طلبكم SRQ-261201-ABCDE \| OMSAZE: new message/);
  assert(m.html.indexOf('dir="rtl"') < m.html.indexOf('dir="ltr"'), 'Arabic block first for an Arabic company');
  assert(!m.html.includes('<script>') && m.html.includes('&lt;script&gt;') && m.html.includes('شركة &lt;ب&gt;'), 'escaped');
  assert(m.html.includes('https://dev.omsaze.com/services.html#company'));
  const q = lifecycleMail('message_posted', { reference: 'SRQ-1', company: 'C', message: { kind: 'question', body: 'How many?' } }, 'en', SITE);
  assertMatch(q.subject, /^OMSAZE: a question about your request SRQ-1 \| /);
});

Deno.test('status and closure emails: wording per status, note shown, closing text', () => {
  const d = lifecycleMail('status_changed', { reference: 'SRQ-1', company: 'C', status: 'delivered', note: 'All seats used' }, 'en', SITE);
  assertMatch(d.subject, /^OMSAZE: your request SRQ-1 is delivered \| OMSAZE: طلبكم SRQ-1 تم تنفيذه$/);
  assert(d.html.includes('All seats used'));
  const r = lifecycleMail('status_changed', { reference: 'SRQ-1', company: 'C', status: 'rejected', note: 'Out of scope' }, 'en', SITE);
  assert(r.subject.includes('was not accepted') && r.html.includes('Out of scope'));
  const c = lifecycleMail('request_closed', { reference: 'SRQ-1', company: 'C', status: 'closed' }, 'ar', SITE);
  assert(c.subject.startsWith('OMSAZE: طلبكم SRQ-1 تم إغلاقه') && c.html.includes('we will reopen it'));
});

Deno.test('assessment invitation: candidate name, code, link with the code, validity date, both languages', () => {
  const m = lifecycleMail('assessment_invite', { company: 'Delta', candidate: 'Ali "A" Hassan', exam_tag: 'manager-reasoning-score', code: 'ABCDEFGH23',
    expires_at: '2027-01-05T10:00:00Z', language: 'en' }, 'en', SITE);
  assertEquals(m.subject, 'Delta: you are invited to the MindProof Manager Reasoning Score | Delta: دعوة لأداء مؤشر MindProof للتفكير الإداري');
  assert(m.html.includes('https://dev.omsaze.com/invite.html?code=ABCDEFGH23') && m.html.includes('2027-01-05') && m.html.includes('Ali &quot;A&quot; Hassan'));
  assert(m.html.includes('OMSAZE Assessments Team'));
});

Deno.test('staff alert: internal, English only, link to the request in the admin page', () => {
  const m = lifecycleMail('staff_alert', { reference: 'SRQ-9', company: 'Delta', what: 'answer', message: { kind: 'answer', body: 'Two sites' } }, 'ar', SITE);
  assertEquals(m.subject, '[OMSAZE SR] SRQ-9: has an answer from the company');
  assert(!m.html.includes('dir="rtl"') && m.html.includes('admin-q2c.html#SRQ-9') && m.html.includes('Two sites'));
  assertThrows(() => lifecycleMail('nope', {}, 'en', SITE));
});

Deno.test('input checks: staff/candidate email, assessment item, invitation code', () => {
  assertEquals(email(' Ali@Cand.Example ', 'Email'), 'ali@cand.example');
  assertThrows(() => email('ali@x', 'Email'), Bad);
  assertThrows(() => email(42, 'Email'), Bad);
  assertEquals(itemCode('mindproof_manager'), 'mindproof_manager');
  assertThrows(() => itemCode("x'; drop"), Bad);
  assertEquals(inviteCode(' abcdefgh23 '), 'ABCDEFGH23');
  assertThrows(() => inviteCode('ABCDEFGHI1'), Bad);   // I and 1 are not in the alphabet
});

Deno.test('email worker: lifecycle kinds read their content from q2c_lifecycle_mail_doc, no attachment', async () => {
  const done: Record<string, unknown>[] = []; const sent: Record<string, any>[] = [];
  const rpc = async (fn: string, a: Record<string, unknown>) => {
    if (fn === 'q2c_email_claim') return LIFECYCLE_KINDS.map((k, i) => ({ id: i + 1, kind: k, doc_no: 'D' + i, to_email: 'x@y.example', language: 'en' }));
    if (fn === 'q2c_lifecycle_mail_doc') return { kind: a.p_kind, reference: 'SRQ-1', company: 'C', status: 'in_process', what: 'assigned', candidate: 'N', code: 'ABCDEFGH23', exam_tag: 'x' };
    if (fn === 'q2c_email_done') { done.push(a); return { status: a.p_ok ? 'sent' : 'failed' }; }
    throw new Error('unexpected ' + fn);
  };
  const f = (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"id":"m1"}', { status: 200 }); }) as unknown as typeof fetch;
  const out = await sendDocumentEmails({ rpc, fetch: f, env: (n) => ({ RESEND_API_KEY: 'k', OMSAZE_VERIFICATION_FROM: 'f@o.example', Q2C_SITE_URL: 'https://preview.omsaze.com/' } as Record<string, string>)[n],
    pdf: async () => { throw new Error('no pdf for lifecycle'); } }, base, money);
  assertEquals(out.sent, 5);
  assert(sent.every((b) => !b.attachments), 'no attachments');
  assert(sent.some((b) => String(b.html).includes('https://preview.omsaze.com/invite.html?code=')), 'site from Q2C_SITE_URL, trailing slash removed');
});

const PG = Deno.env.get('Q2C_TEST_PG');
Deno.test({ name: 'integration: real DB lifecycle outbox -> every kind rendered and marked sent', ignore: !PG, async fn() {
  if (/supabase\.co|cbklbucvidcutshhmwjy/.test(PG!)) throw new Error('refusing a hosted database');
  const pg = (await import('npm:pg@8.13.1')).default;
  const c = new pg.Client({ connectionString: PG }); await c.connect();
  try {
    const setof = new Map<string, boolean>();
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      if (!setof.has(fn)) setof.set(fn, (await c.query('select bool_or(proretset) r from pg_proc where proname = $1', [fn])).rows[0].r);
      const k = Object.keys(args), call = `public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')})`;
      const v = k.map((x) => (args[x] !== null && typeof args[x] === 'object') ? JSON.stringify(args[x]) : args[x]);
      return (await c.query(setof.get(fn) ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]') v from ${call} x` : `select ${call} v`, v)).rows[0].v;
    };
    // only the lifecycle kinds: park the other queued emails (they need PDFs and are tested elsewhere)
    await c.query(`update public.corporate_email_outbox set next_attempt_at = now() + interval '1 day' where kind not in ('message_posted','status_changed','request_closed','staff_alert','assessment_invite')`);
    const before = (await c.query(`select kind, count(*)::int n from public.corporate_email_outbox where status = 'queued' and kind in ('message_posted','status_changed','request_closed','staff_alert','assessment_invite') group by kind`)).rows;
    assertEquals(before.length, 5, 'all five lifecycle kinds are queued by the database test');
    const mails: Record<string, any>[] = [];
    const f = (async (_u: string, init: RequestInit) => { mails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'r' + mails.length }), { status: 200 }); }) as unknown as typeof fetch;
    const env = (n: string) => ({ RESEND_API_KEY: 're_test', OMSAZE_VERIFICATION_FROM: 'OMSAZE <management@omsaze.com>' } as Record<string, string>)[n];
    let total = 0;
    for (let i = 0; i < 20; i++) {
      const o = await sendDocumentEmails({ rpc, fetch: f, env, pdf: async () => { throw new Error('no pdf'); } }, base, money, 50);
      total += o.sent; assertEquals(o.dead + o.retry, 0, 'no failures');
      if (o.claimed === 0) break;
    }
    const left = (await c.query(`select count(*)::int n from public.corporate_email_outbox where status <> 'sent' and status <> 'cancelled' and kind in ('message_posted','status_changed','request_closed','staff_alert','assessment_invite')`)).rows[0].n;
    assertEquals(left, 0, 'every lifecycle email sent');
    assert(total >= 20, `sent ${total}`);
    assert(mails.some((m) => /^\[OMSAZE SR\] SRQ-[0-9A-Z-]+: was assigned to you$/.test(m.subject)), 'assignment alert rendered from ALERT-assigned-<ref>-<n>');
    assert(mails.some((m) => String(m.subject).includes('دعوة لأداء') && String(m.html).includes('/invite.html?code=')), 'Arabic invitation rendered');
    assert(mails.some((m) => String(m.subject).includes('is closed')), 'closure email rendered');
    assert(mails.every((m) => !m.attachments));
  } finally { await c.end(); }
} });
