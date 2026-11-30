// Q2C round 2: email and ERP delivery workers.
//   Unit part: no network, fake database and fake HTTP.
//   Integration part (runs when Q2C_TEST_PG is set): REAL throwaway PostgreSQL with 202611300010 + 202611300012 applied,
//   real PDF rendering, fake HTTP receivers for Resend and the ERP. Never point Q2C_TEST_PG at omsaze-staging.
import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { classify, deliverErp, documentMail, hmacHex, sendDocumentEmails, type Settings } from '../supabase/functions/corporate-q2c/delivery.ts';
import { money, q2cPdf } from '../supabase/functions/corporate-q2c/q2c-pdf.ts';

const base: Settings = { email_enabled: true, email_reply_to: null, email_bcc: null, erp_mode: 'internal', erp_url: null,
  erp_auth: 'hmac_sha256', erp_secret_name: 'Q2C_ERP_SECRET', erp_timeout_ms: 5000 };
const SECRET = 'x'.repeat(40);

Deno.test('classify: 2xx ok, 408/429/5xx retry, other 4xx permanent', () => {
  assertEquals([200, 202, 408, 425, 429, 500, 503, 400, 401, 403, 404, 422].map(classify),
    ['ok', 'ok', 'retry', 'retry', 'retry', 'retry', 'retry', 'permanent', 'permanent', 'permanent', 'permanent', 'permanent']);
});

Deno.test('document mail: English and Arabic, escaped, Arabic subject for Arabic companies', () => {
  const m = documentMail('quotation_sent', { no: 'QTN-261130-ABCDE-R2', company: 'A&B <Co>', amount: 'USD 880.00', date: '2026-12-30', language: 'ar' });
  assertMatch(m.subject, /^عرض سعر من OMSAZE رقم QTN-261130-ABCDE-R2 \| OMSAZE quotation/);
  assert(m.html.includes('A&amp;B &lt;Co&gt;') && !m.html.includes('<Co>'), 'company name escaped');
  assert(m.html.includes('dir="rtl"') && m.html.includes('valid until 2026-12-30'));
  const i = documentMail('invoice_issued', { no: 'INV-2026-000001', company: 'X', amount: 'EGP 1,000.00', date: '2027-01-29', language: 'en' });
  assertEquals(i.subject, 'OMSAZE invoice INV-2026-000001');
  assert(i.html.includes('due on 2027-01-29'));
});

function fakeDb(claim: Record<string, any>[]) {
  const done: Record<string, any>[] = [];
  return { done, rpc: async (fn: string, a: Record<string, unknown>) => {
    if (fn === 'q2c_email_claim' || fn === 'q2c_erp_claim') return claim;
    if (fn === 'q2c_email_done' || fn === 'q2c_erp_done') { done.push(a); return { status: a.p_ok ? 'sent' : a.p_permanent ? 'dead' : 'failed' }; }
    if (fn === 'q2c_erp_post_internal') return 'OMSAZE:SRQ-1:INV-1';
    throw new Error('unexpected ' + fn);
  } };
}
const noPdf = async () => { throw new Error('no pdf'); };

Deno.test('emails: held when switched off; missing sender recorded as retryable failure', async () => {
  const db = fakeDb([{ id: 1, kind: 'invoice_issued', doc_no: 'INV-1', invoice_no: 'INV-1', to_email: 'a@b.co', language: 'en' }]);
  const off = await sendDocumentEmails({ rpc: db.rpc, fetch, env: () => undefined, pdf: noPdf }, { ...base, email_enabled: false }, money);
  assert(off.held && db.done.length === 0);
  const r = await sendDocumentEmails({ rpc: db.rpc, fetch, env: () => undefined, pdf: noPdf }, base, money);
  assertEquals([r.retry, db.done[0].p_ok, db.done[0].p_permanent], [1, false, false]);
  assertMatch(db.done[0].p_error, /Mail sender is not configured/);
});

Deno.test('ERP webhook: HMAC signature the receiver can verify, idempotency key, no redirects', async () => {
  const db = fakeDb([{ id: 7, kind: 'invoice', doc_no: 'INV-2026-000001', attempts: 1, payload: { invoice_no: 'INV-2026-000001', total_minor: 88000 } }]);
  let seen: { url: string; init: RequestInit } | null = null;
  const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{"erp_ref":"SO-4411"}', { status: 201 }); }) as unknown as typeof fetch;
  const s = { ...base, erp_mode: 'webhook' as const, erp_url: 'https://erp.example.com/in' };
  const r = await deliverErp({ rpc: db.rpc, fetch: f, env: (n) => n === 'Q2C_ERP_SECRET' ? SECRET : undefined, pdf: noPdf, now: () => 1764500000000 }, s);
  assertEquals([r.sent, db.done[0].p_erp_ref], [1, 'SO-4411']);
  const h = seen!.init.headers as Record<string, string>;
  assertEquals(h['x-omsaze-timestamp'], '1764500000');
  assertEquals(h['x-omsaze-signature'], 'sha256=' + await hmacHex(SECRET, `1764500000.${seen!.init.body}`));
  assertEquals(h['idempotency-key'], 'omsaze-erp-invoice-INV-2026-000001');
  assertEquals(seen!.init.redirect, 'error');
  assert(!JSON.stringify(seen!.init).includes(SECRET), 'secret never sent in clear with HMAC');
});

Deno.test('ERP webhook: 503 retries, 400 dead, short secret refused, bearer mode', async () => {
  const row = { id: 8, kind: 'payment', doc_no: 'INV-1/1', attempts: 1, payload: {} };
  for (const [status, expect] of [[503, false], [400, true]] as const) {
    const db = fakeDb([row]);
    const f = (async () => new Response('{"error":"nope"}', { status })) as unknown as typeof fetch;
    await deliverErp({ rpc: db.rpc, fetch: f, env: () => SECRET, pdf: noPdf }, { ...base, erp_mode: 'webhook', erp_url: 'https://erp.example.com/in' });
    assertEquals([db.done[0].p_ok, db.done[0].p_permanent, db.done[0].p_error], [false, expect, `HTTP ${status}: nope`]);
  }
  const db = fakeDb([row]);
  await deliverErp({ rpc: db.rpc, fetch, env: () => 'short', pdf: noPdf }, { ...base, erp_mode: 'webhook', erp_url: 'https://erp.example.com/in' });
  assertMatch(db.done[0].p_error, /Q2C_ERP_SECRET is not set/);
  let auth = '';
  const f = (async (_u: string, i: RequestInit) => { auth = (i.headers as Record<string, string>).authorization; return new Response('{}', { status: 200 }); }) as unknown as typeof fetch;
  await deliverErp({ rpc: fakeDb([row]).rpc, fetch: f, env: () => SECRET, pdf: noPdf }, { ...base, erp_mode: 'webhook', erp_url: 'https://erp.example.com/in', erp_auth: 'bearer' });
  assertEquals(auth, 'Bearer ' + SECRET);
});

Deno.test('ERP: a non-Q2C secret name is refused even if the settings row were changed', async () => {
  const db = fakeDb([{ id: 9, kind: 'invoice', doc_no: 'INV-9', attempts: 1, payload: {} }]);
  let called = false;
  const f = (async () => { called = true; return new Response('{}'); }) as unknown as typeof fetch;
  await deliverErp({ rpc: db.rpc, fetch: f, env: () => SECRET, pdf: noPdf }, { ...base, erp_mode: 'webhook', erp_url: 'https://erp.example.com/in', erp_secret_name: 'SUPABASE_SERVICE_ROLE_KEY' });
  assert(!called && /not allowed/.test(db.done[0].p_error));
});

// ------------------------------------------------------------------ integration with a real throwaway database
const PG = Deno.env.get('Q2C_TEST_PG');
Deno.test({ name: 'integration: real DB + real PDFs -> Resend gets the PDF after a retry; ERP internal post, requeue and signed webhook', ignore: !PG, async fn() {
  if (/cbklbucvidcutshhmwjy|supabase\.co/.test(PG!)) throw new Error('refusing to run against a hosted database');
  const { default: pg } = await import('npm:pg@8.13.1');
  const c = new pg.Client({ connectionString: PG });
  await c.connect();
  try {
    const sets = new Map<string, boolean>();
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      if (!sets.has(fn)) sets.set(fn, (await c.query('select bool_or(proretset) r from pg_proc where proname = $1', [fn])).rows[0].r);
      const keys = Object.keys(args);
      const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
      const vals = keys.map((k) => (args[k] !== null && typeof args[k] === 'object') ? JSON.stringify(args[k]) : args[k]);
      const sql = sets.get(fn) ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]') v from ${call} x` : `select ${call} v`;
      return (await c.query(sql, vals)).rows[0].v;
    };
    const pdf = async (kind: 'quotation' | 'invoice', no: string, rev: number | null) => {
      const doc = await rpc('q2c_document', { p_kind: kind, p_no: no, p_revision: rev });
      return { doc, bytes: await q2cPdf(doc) };
    };
    const env = (n: string) => ({ RESEND_API_KEY: 're_test', OMSAZE_VERIFICATION_FROM: 'OMSAZE <management@omsaze.com>', Q2C_ERP_SECRET: SECRET } as Record<string, string>)[n];
    const mails: any[] = []; let resendStatus = 503;
    const erpCalls: any[] = []; let erpStatus = 200;
    const f = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (url === 'https://api.resend.com/emails') { mails.push({ body, headers: init.headers }); return new Response(JSON.stringify(resendStatus < 300 ? { id: 'em_' + mails.length } : { message: 'busy' }), { status: resendStatus }); }
      erpCalls.push({ url, body, headers: init.headers });
      return new Response(JSON.stringify({ erp_ref: 'SO-' + body.id }), { status: erpStatus });
    }) as unknown as typeof fetch;
    const s = async () => await rpc('q2c_settings_get', {}) as Settings;

    // 1) first attempt: provider busy -> retry scheduled, audit written
    const r1 = await sendDocumentEmails({ rpc, fetch: f, env, pdf }, await s(), money);
    assert(r1.claimed >= 2, `quotation + invoice emails due (claimed ${r1.claimed})`);
    assertEquals(r1.retry, r1.claimed);
    // 2) make them due again, provider up -> sent with real PDF attachment
    await c.query(`update public.corporate_email_outbox set next_attempt_at = now() - interval '1 second' where status = 'failed'`);
    resendStatus = 200;
    const r2 = await sendDocumentEmails({ rpc, fetch: f, env, pdf }, await s(), money);
    assertEquals(r2.sent, r1.claimed);
    const last = mails.at(-1).body;
    const pdfBytes = Uint8Array.from(atob(last.attachments[0].content), (ch) => ch.charCodeAt(0));
    assertEquals(new TextDecoder().decode(pdfBytes.slice(0, 5)), '%PDF-');
    assertMatch(last.attachments[0].filename, /^OMSAZE-(QTN-\d{6}-[0-9A-F]{5}-R\d+|INV-\d{4}-\d{6})\.pdf$/);
    const keys = mails.map((m) => m.headers['idempotency-key']);
    assertEquals(new Set(keys).size, r1.claimed, 'retry of the same email reuses its idempotency key');
    const audit = (await c.query(`select action, count(*)::int n from public.corporate_q2c_audit where entity = 'email' group by action`)).rows;
    const by = Object.fromEntries(audit.map((a: any) => [a.action, a.n]));
    assert(by.retry_scheduled >= r1.claimed && by.sent >= r1.claimed, 'audit has the retry and the send: ' + JSON.stringify(by));
    // 3) internal ERP posting against the OMSAZE ERP foundation
    const e1 = await deliverErp({ rpc, fetch: f, env, pdf }, await s());
    assert(e1.claimed >= 1 && e1.sent === e1.claimed && erpCalls.length === 0, 'internal mode posts in the database, no HTTP: ' + JSON.stringify(e1));
    const refs = (await c.query(`select erp_ref from public.corporate_erp_outbox where status = 'sent'`)).rows.map((x: any) => x.erp_ref);
    assert(refs.every((x: string) => x.startsWith('OMSAZE:SRQ-')), JSON.stringify(refs));
    // 4) webhook destination: requeue one message and deliver it signed
    const one = (await c.query(`select id from public.corporate_erp_outbox where status = 'sent' order by id limit 1`)).rows[0].id;
    await c.query(`update public.corporate_erp_outbox set status = 'dead' where id = $1`, [one]);
    await rpc('q2c_erp_requeue', { p_id: one, p_by: 'test' });
    await rpc('q2c_settings_set', { p: { erp_mode: 'webhook', erp_url: 'https://erp.example.com/omsaze' }, p_by: 'test' });
    const e2 = await deliverErp({ rpc, fetch: f, env, pdf }, await s());
    assertEquals([e2.sent, erpCalls.length, erpCalls[0].url], [1, 1, 'https://erp.example.com/omsaze']);
    const row = (await c.query(`select status, erp_ref, destination from public.corporate_erp_outbox where id = $1`, [one])).rows[0];
    assertEquals(row, { status: 'sent', erp_ref: 'SO-' + one, destination: 'webhook' });
    console.log(`integration: ${mails.length} Resend calls (${r1.claimed} failed then sent), ${e1.sent} internal ERP posts, 1 signed webhook post`);
  } finally { await c.end(); }
} });
