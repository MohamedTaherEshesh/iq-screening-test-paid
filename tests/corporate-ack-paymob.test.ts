// OMS-DEV-083 (acknowledgment email) and OMS-DEV-095 (corporate Paymob checkout): unit tests, no network.
import { assert, assertEquals, assertMatch, assertRejects } from 'jsr:@std/assert@1';
import { paymentMail, requestMail, sendDocumentEmails, type Settings } from '../supabase/functions/corporate-q2c/delivery.ts';
import { callbackEvent, corporatePaymobConfig, createInvoiceIntention, NOTIFY_URL } from '../supabase/functions/corporate-q2c/paymob.ts';
import { PAYMOB_SIGNED_FIELDS } from '../supabase/functions/corporate-q2c/_shared/paymob-sandbox-webhook.ts';
import { money } from '../supabase/functions/corporate-q2c/q2c-pdf.ts';

const settings: Settings = { email_enabled: true, email_reply_to: 'cs@omsaze.com', email_bcc: null, erp_mode: 'internal', erp_url: null,
  erp_auth: 'hmac_sha256', erp_secret_name: 'Q2C_ERP_SECRET', erp_timeout_ms: 5000 };
const ack = { reference: 'SR-2026-0007', company: 'A&B <Co>', created_at: '2026-11-30T09:00:00Z', service_en: 'Assessment', service_ar: 'التقييم', total: 10,
  lines: [{ name_en: 'MindProof Reasoning Score, Manager', name_ar: 'مؤشر MindProof للاستدلال، المديرون', qty: 10 }] };

Deno.test('083 acknowledgment: both languages, company language first, escaped', () => {
  const ar = requestMail(ack, 'ar'), en = requestMail(ack, 'en');
  assertMatch(ar.subject, /^OMSAZE: استلمنا طلب الخدمة SR-2026-0007 \| OMSAZE: we received/);
  assertMatch(en.subject, /^OMSAZE: we received your service request SR-2026-0007 \| /);
  assert(ar.html.indexOf('dir="rtl"') < ar.html.indexOf('dir="ltr"'), 'Arabic first for an Arabic company');
  assert(en.html.indexOf('dir="ltr"') < en.html.indexOf('dir="rtl"'), 'English first for an English company');
  for (const m of [ar, en]) {
    assert(m.html.includes('A&amp;B &lt;Co&gt;') && !m.html.includes('<Co>'), 'escaped');
    assert(m.html.includes('مؤشر MindProof للاستدلال، المديرون') && m.html.includes('MindProof Reasoning Score, Manager'), 'lines in both languages');
    assert(m.html.includes('2026-11-30') && m.html.includes('within 2 working days') && m.html.includes('خلال يومي عمل'));
  }
});

Deno.test('095 payment confirmation: paid in full vs outstanding, both languages', () => {
  const full = paymentMail({ invoice_no: 'INV-2026-000001', company: 'X', amount: 'USD 870.00', outstanding: 'USD 0.00', method: 'paymob', payment_ref: 'PAYMOB-1',
    date: '2026-11-30', paid_in_full: true }, 'en');
  assert(full.html.includes('paid in full') && full.html.includes('تم سداد الفاتورة بالكامل') && full.html.includes('Paymob'));
  const part = paymentMail({ invoice_no: 'INV-2026-000001', company: 'X', amount: 'USD 300.00', outstanding: 'USD 570.00', method: 'bank_transfer', payment_ref: 'NBE-1',
    date: '2026-11-30', paid_in_full: false }, 'ar');
  assert(part.html.includes('USD 570.00') && part.html.includes('تحويل بنكي') && part.subject.startsWith('OMSAZE: استلام دفعة'));
});

Deno.test('worker sends acknowledgment and payment confirmation without attachment, records each once', async () => {
  const done: Record<string, unknown>[] = [], sent: Record<string, any>[] = [];
  const rows = [{ id: 1, kind: 'request_received', doc_no: 'SR-2026-0007', to_email: 'a@t.example', language: 'ar' },
                { id: 2, kind: 'payment_received', doc_no: 'INV-2026-000001/P5', invoice_no: 'INV-2026-000001', to_email: 'ap@t.example', language: 'en' }];
  const rpc = async (fn: string, a: Record<string, unknown>) => {
    if (fn === 'q2c_email_claim') return rows;
    if (fn === 'q2c_request_ack_doc') { assertEquals(a.p_ref, 'SR-2026-0007'); return ack; }
    if (fn === 'q2c_payment_mail_doc') return { invoice_no: 'INV-2026-000001', company: 'X', currency: 'USD', amount_minor: 87000, method: 'paymob',
      payment_ref: 'PAYMOB-1', received_at: '2026-11-30T10:00:00Z', invoice_status: 'paid', total_minor: 87000, paid_minor: 87000 };
    if (fn === 'q2c_email_done') { done.push(a); return { status: a.p_ok ? 'sent' : 'failed' }; }
    throw new Error('unexpected ' + fn);
  };
  const fetcher = (async (_u: string, init: RequestInit) => { sent.push({ h: init.headers, b: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ id: 'r' + sent.length }), { status: 200 }); }) as typeof fetch;
  const out = await sendDocumentEmails({ rpc, fetch: fetcher, env: (n) => ({ RESEND_API_KEY: 'k', OMSAZE_VERIFICATION_FROM: 'OMSAZE <cs@omsaze.com>' } as Record<string, string>)[n],
    pdf: async () => { throw new Error('no PDF for these kinds'); } }, settings, money);
  assertEquals(out.sent, 2);
  assertEquals(done.map((d) => d.p_ok), [true, true]);
  assert(sent.every((s) => !('attachments' in s.b)), 'no attachment');
  assertEquals(sent[0].b.to, ['a@t.example']); assertEquals(sent[0].b.reply_to, 'cs@omsaze.com');
  assertMatch(sent[0].h['idempotency-key'], /^omsaze-q2c-mail-request_received-SR-2026-0007-1$/);
  assert(String(sent[1].b.html).includes('paid in full'));
});

const env = (o: Record<string, string>) => (n: string) => o[n];
const goodEnv = { OMSAZE_PAYMENTS_MODE: 'sandbox', OMSAZE_CORPORATE_PAYMOB_ENABLED: 'true', PAYMOB_SANDBOX_SECRET_KEY: 'egy_sk_test_abc',
  PAYMOB_SANDBOX_PUBLIC_KEY: 'egy_pk_test_abc', PAYMOB_SANDBOX_INTEGRATION_ID: '4321', PAYMOB_SANDBOX_HMAC_SECRET: 'h'.repeat(32) };
const checkout = { checkout_id: '6f1c2f9e-0000-4000-8000-000000000001', amount_egp_cents: 4350000, invoice_no: 'INV-2026-000001', email: 'ap@t.example', company: 'Nile' };

Deno.test('095 config: sandbox keys only, own switch', () => {
  assert(corporatePaymobConfig(env(goodEnv)).enabled && corporatePaymobConfig(env(goodEnv)).configured);
  assert(!corporatePaymobConfig(env({ ...goodEnv, PAYMOB_SANDBOX_SECRET_KEY: 'egy_sk_live_abc' })).configured, 'live key refused');
  assert(!corporatePaymobConfig(env({ ...goodEnv, OMSAZE_PAYMENTS_MODE: 'live' })).enabled, 'live mode refused');
  assert(!corporatePaymobConfig(env({ ...goodEnv, OMSAZE_CORPORATE_PAYMOB_ENABLED: 'false' })).enabled, 'switch off');
});

Deno.test('095 intention: exact EGP amount, checkout reference, signed callback URL, return page; TEST integration required', async () => {
  const c = corporatePaymobConfig(env(goodEnv));
  let body: any;
  const ok = (live: boolean) => (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ intention_order_id: 555, client_secret: 'egy_csk_test_x', payment_methods: [{ integration_id: 4321, live }] }), { status: 201 }); }) as typeof fetch;
  const it = await createInvoiceIntention(c, checkout, 'https://dev.omsaze.com', ok(false));
  assertEquals(it.orderId, 555);
  assertMatch(it.url, /^https:\/\/accept\.paymob\.com\/unifiedcheckout\/\?publicKey=egy_pk_test_abc&clientSecret=egy_csk_test_x$/);
  assertEquals([body.amount, body.currency, body.items[0].amount, body.special_reference, body.notification_url],
    [4350000, 'EGP', 4350000, checkout.checkout_id, NOTIFY_URL]);
  assertEquals(body.redirection_url, 'https://dev.omsaze.com/services.html?paid=INV-2026-000001');
  await assertRejects(() => createInvoiceIntention(c, checkout, 'https://dev.omsaze.com', ok(true)), Error, 'TEST integration');
  await assertRejects(() => createInvoiceIntention(c, checkout, 'https://omsaze.com', ok(false)), Error, 'Origin');
  await assertRejects(() => createInvoiceIntention(c, { ...checkout, amount_egp_cents: 50 }, 'https://dev.omsaze.com', ok(false)), Error, 'range');
  await assertRejects(() => createInvoiceIntention(corporatePaymobConfig(env({ ...goodEnv, OMSAZE_CORPORATE_PAYMOB_ENABLED: '' })), checkout, 'https://dev.omsaze.com', ok(false)), Error, 'not enabled');
});

async function sign(obj: Record<string, unknown>, secret: string) {
  const get = (p: string) => p.split('.').reduce<any>((v, k) => v?.[k], obj);
  const msg = PAYMOB_SIGNED_FIELDS.map((k) => { const v = get(k); return v === null || v === undefined ? '' : String(v); }).join('');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const txn = (o: Record<string, unknown> = {}) => ({ id: 9001, amount_cents: 4350000, currency: 'EGP', integration_id: 4321, is_live: false, pending: false, success: true,
  error_occured: false, is_refunded: false, is_voided: false, created_at: '2026-11-30T10:00:00', order: { id: 555 }, owner: 1, is_3d_secure: true, is_auth: false,
  is_capture: false, is_standalone_payment: true, has_parent_transaction: false, source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, ...o });

Deno.test('095 callback: valid signed TEST transaction becomes one event; forged, live or malformed refused', async () => {
  const c = corporatePaymobConfig(env(goodEnv));
  const o = txn();
  const ev = await callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: o }), await sign(o, c.hmac));
  assertEquals(ev, { p_txn: 9001, p_order: 555, p_integration: 4321, p_amount: 4350000, p_currency: 'EGP', p_outcome: 'paid' });
  const forged = { ...o, amount_cents: 100 };
  await assertRejects(() => callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: forged }), 'a'.repeat(128)), Error, 'Invalid signature');
  await assertRejects(async () => callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: forged }), await sign(o, c.hmac)), Error, 'Invalid signature');
  const live = txn({ is_live: true });
  await assertRejects(async () => callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: live }), await sign(live, c.hmac)), Error, 'Wrong test transaction');
  const declined = txn({ success: false });
  assertEquals((await callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: declined }), await sign(declined, c.hmac))).p_outcome, 'failed');
  const pend = txn({ pending: true, success: false });
  assertEquals((await callbackEvent(c, JSON.stringify({ type: 'TRANSACTION', obj: pend }), await sign(pend, c.hmac))).p_outcome, 'pending');
  await assertRejects(() => callbackEvent(c, '{"type":"TOKEN"}', null), Error, 'Transaction required');
});
