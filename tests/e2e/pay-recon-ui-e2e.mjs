// OMS-DEV-083 / 095 / 098 local UI end-to-end: the real company portal (services.html) and admin page (admin-q2c.html) from
// omsaze-corporate, driven in Chromium, English and Arabic, desktop and phone width. Calls to corporate-q2c are answered by the
// REAL database functions on a DISPOSABLE PostgreSQL (never omsaze-staging). Paymob is simulated: the checkout page is a local
// stand-in and the signed callback is replaced by the database call the edge function makes after verifying the signature.
// Usage: PGURL=postgres://postgres@/db?host=/tmp/omsaze-pg&port=55432 SITE=/home/user/omsaze-corporate OUT=<dir> NODE_PATH=<dir with pg> node tests/e2e/pay-recon-ui-e2e.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/pay-recon-e2e'; fs.mkdirSync(OUT, { recursive: true });
const db = new Client({ connectionString: process.env.PGURL }); await db.connect();
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.r;
const log = []; const step = (s) => { log.push(s); console.log(s); };
const BY = 'admin@omsaze (e2e)';

// ---- seed: Arabic company with an issued USD invoice
const reg = await one(`select public.corporate_register($1::jsonb) r`, [JSON.stringify({ org_type: 'enterprise', company_name: 'شركة الدلتا للتدريب', country: 'EG', contact_name: 'Mona Adel',
  email: 'hr@delta-e2e.example', phone: '+20 1000000000', consent: 'yes' })]);
await db.query(`update public.corporate_accounts set status='active', tax_no='310-555-120', address='12 Tahrir St', billing_email='ap@delta-e2e.example', language='ar' where reference=$1`, [reg.reference]);
const code = (await one(`select public.corporate_request_code($1,'hr@delta-e2e.example') r`, [reg.reference])).code;
const TOK = (await one(`select public.corporate_verify_code($1,'hr@delta-e2e.example',$2) r`, [reg.reference, code])).token;
await db.query(`insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
  select 'Price_Manager_MindProof_Reasoning_Score','manager-reasoning-score','USD',2500,now()-interval '1 day','seed','individual'
  where not exists (select 1 from public.exam_prices where exam_tag='manager-reasoning-score' and price_type='individual')`);
await db.query(`select public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'seed')`);
await db.query(`select public.fx_rate_record('USD','EGP',50.00,'sell','CBE-manual',null, now()-interval '1 hour','seed')`);
const REQ = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":12}}') r`, [TOK])).reference;
const ack = await one(`select to_jsonb(o) r from public.corporate_email_outbox o where kind='request_received' and doc_no=$1`, [REQ]);
if (!ack || ack.language !== 'ar' || ack.to_email !== 'hr@delta-e2e.example') throw new Error('083 acknowledgment not queued in Arabic');
step(`PASS UI 083 request ${REQ} submitted: acknowledgment queued to the company admin in Arabic`);
const Q = await one(`select public.q2c_quote_create($1,'{"currency":"USD"}','seed') r`, [REQ]);
await db.query(`select public.q2c_quote_send($1,'seed')`, [Q.quote_no]);
await db.query(`select public.corporate_quote_accept($1,$2,1,'Mona Adel','HR')`, [TOK, Q.quote_no]);
const INV = (await one(`select public.q2c_invoice_issue($1,'seed','e2e: PO waived') r`, [Q.quote_no])).invoice_no;
step(`seed: company ${reg.reference}, invoice ${INV}`);

// ---- transport: what corporate-q2c does, against the real database functions
let ORDER = 990000;
async function api(b, h) {
  const ct = h['x-omsaze-company-token'];
  if (ct) switch (b.action) {
    case 'view': return one(`select public.corporate_q2c_view($1) r`, [ct]);
    case 'payInvoice': {
      const s = await one(`select public.corporate_invoice_checkout_start($1,$2) r`, [ct, b.invoice_no]);
      if (s.reuse) return { checkoutUrl: s.checkout_url, amountEgpCents: s.amount_egp_cents, reused: true };
      const a = await one(`select public.q2c_checkout_attach($1,$2,4321,$3) r`, [s.checkout_id, ++ORDER, `https://accept.paymob.com/unifiedcheckout/?publicKey=pk_test_e2e&clientSecret=csk_test_${ORDER}`]);
      return { checkoutUrl: a.checkout_url, amountEgpCents: a.amount_egp_cents, reused: false };
    }
    case 'checkoutStatus': return one(`select public.corporate_invoice_checkout_status($1,$2) r`, [ct, b.invoice_no]);
  }
  switch (b.action) {
    case 'overview': return { available: true, ...(await one(`select public.q2c_admin_overview() r`)), audit: [] };
    case 'delivery': return one(`select public.q2c_delivery_overview() r`);
    case 'reconciliation': return { report: await one(`select public.q2c_reconciliation($1::date,$2::date) r`, [b.from, b.to]), overview: await one(`select public.q2c_reconciliation_overview() r`) };
    case 'bankImport': return one(`select public.q2c_bank_lines_import($1::jsonb,$2) r`, [JSON.stringify(b.lines), BY]);
    case 'bankMatch': return one(`select public.q2c_bank_match($1,$2,$3) r`, [b.line, b.payment, BY]);
    case 'bankIgnore': return one(`select public.q2c_bank_ignore($1,$2,$3) r`, [b.line, BY, b.note]);
    case 'bankUnmatch': return one(`select public.q2c_bank_unmatch($1,$2,$3) r`, [b.line, BY, b.note]);
    case 'reconSignOff': return one(`select public.q2c_reconciliation_sign_off($1::date,$2::date,$3,$4) r`, [b.from, b.to, BY, b.note ?? null]);
    case 'reconExport': return one(`select public.q2c_reconciliation_export($1) r`, [b.run]);
  }
  throw new Error('Unknown action');
}

// ---- site + browser
const srv = spawn('python3', ['-m', 'http.server', '8766', '--bind', '127.0.0.1'], { cwd: process.env.SITE, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const errors = [];
async function context(viewport) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.route('https://accept.paymob.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Paymob sandbox (stand-in)</title><h1>Paymob sandbox checkout (local stand-in)</h1>' }));
  await ctx.route('**/functions/v1/corporate-q2c', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch {}
    try { return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(await api(body, req.headers())) }); }
    catch (e) { return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: String(e.message).replace(/^.*ERROR:\s*/, '') }) }); }
  });
  await ctx.route('**/rest/v1/rpc/corporate_portal', async (route) => {
    const b = JSON.parse(route.request().postData()); route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(await one(`select public.corporate_portal($1) r`, [b.p_token])) });
  });
  await ctx.addInitScript(([tok]) => {
    sessionStorage.setItem('omsaze-admin-analytics', JSON.stringify({ token: 'e2e.admin', exp: Date.now() + 3600e3 }));
    if (location.pathname.endsWith('services.html')) sessionStorage.setItem('omsaze-company-session', JSON.stringify({ token: tok, exp: Date.now() + 3600e3 }));
  }, [TOK]);
  return ctx;
}
const desk = await context({ width: 1280, height: 900 }), phone = await context({ width: 390, height: 844 });
const company = await desk.newPage(), admin = await desk.newPage(), mob = await phone.newPage();
for (const p of [company, admin, mob]) p.on('pageerror', (e) => errors.push(e.message));
const C = 'http://127.0.0.1:8766/services.html', A = 'http://127.0.0.1:8766/admin-q2c.html';
const shot = async (p, n) => { await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); };
const expect = (ok, label) => { if (!ok) throw new Error('FAIL ' + label); step('PASS ' + label); };

// 095 company pays online
await company.goto(C); await company.waitForSelector(`[data-act=pay][data-no="${INV}"]`);
await shot(company, '01-company-invoice-pay-button-en');
await Promise.all([company.waitForURL(/accept\.paymob\.com/), company.click(`[data-act=pay][data-no="${INV}"]`)]);
const ck = await one(`select to_jsonb(k) r from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id=k.invoice_id where i.invoice_no=$1`, [INV]);
const inv = await one(`select to_jsonb(i) r from public.corporate_invoices i where invoice_no=$1`, [INV]);
expect(ck.status === 'ready' && Number(ck.amount_egp_cents) === Math.round(inv.total_minor * 50), `UI 095 Pay online opens Paymob sandbox for EGP ${(ck.amount_egp_cents / 100).toFixed(2)} (= USD ${(inv.total_minor / 100).toFixed(2)} x 50.00 CBE)`);
await shot(company, '02-paymob-sandbox-stand-in');
// second click from another tab reuses the same checkout
const again = await api({ action: 'payInvoice', invoice_no: INV }, { 'x-omsaze-company-token': TOK });
expect(again.reused === true, 'UI 095 a second click reuses the open checkout (no second payment)');
// Paymob confirms (signed callback -> database), browser comes back
await company.goto(`${C}?paid=${INV}`);
await company.waitForSelector('#q2cApp .form-status', { timeout: 8000 });
const t1 = await company.textContent('#q2cApp .form-status');
expect(/Confirming your payment/.test(t1), 'UI 095 return page waits for the signed confirmation');
expect(await one(`select public.q2c_checkout_event(5550001,$1,4321,$2,'EGP','paid') r`, [ck.paymob_order_id, ck.amount_egp_cents]) === 'paid', 'UI 095 Paymob callback books the payment');
await company.waitForFunction(() => /Payment received/.test(document.querySelector('#q2cApp .form-status')?.textContent || ''), null, { timeout: 15000 });
expect(!(await company.$(`[data-act=pay][data-no="${INV}"]`)), 'UI 095 invoice shows paid, Pay online button gone');
await shot(company, '03-company-payment-received-en');
expect(await one(`select public.q2c_checkout_event(5550001,$1,4321,$2,'EGP','paid') r`, [ck.paymob_order_id, ck.amount_egp_cents]) === 'duplicate', 'UI 095 repeated callback is a duplicate');
expect(Number(await one(`select count(*) r from public.corporate_invoice_payments p join public.corporate_invoices i on i.id=p.invoice_id where i.invoice_no=$1`, [INV])) === 1, 'UI 095 exactly one payment booked');
expect(!!(await one(`select id r from public.corporate_email_outbox where kind='payment_received' and invoice_no=$1 and language='ar'`, [INV])), 'UI 095 payment confirmation email queued in Arabic');

// Arabic + phone: second invoice for the same company, partly paid by bank, then Pay online for the rest
const REQ2 = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":5}}') r`, [TOK])).reference;
const Q2 = await one(`select public.q2c_quote_create($1,'{"currency":"USD"}','seed') r`, [REQ2]);
await db.query(`select public.q2c_quote_send($1,'seed')`, [Q2.quote_no]); await db.query(`select public.corporate_quote_accept($1,$2,1,'Mona Adel','HR')`, [TOK, Q2.quote_no]);
const INV2 = (await one(`select public.q2c_invoice_issue($1,'seed','e2e') r`, [Q2.quote_no])).invoice_no;
await db.query(`select public.q2c_invoice_record_payment($1, 3000, 'bank_transfer', 'NBE-E2E-77', now(), 'seed')`, [INV2]);
await mob.goto(C); await mob.evaluate(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; });
await mob.waitForSelector(`[data-act=pay][data-no="${INV2}"]`);
expect((await mob.textContent(`[data-act=pay][data-no="${INV2}"]`)).includes('ادفع إلكترونيًا'), 'UI 095 Arabic label on phone width');
const wide = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
await shot(mob, '04-company-invoices-ar-phone');
if (wide > 1) console.log('wide roots:', JSON.stringify(await mob.evaluate(() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(), p = e.parentElement.getBoundingClientRect(); return r.width > innerWidth + 1 && p.width <= innerWidth + 1; }).map(e => { const cs = getComputedStyle(e), pcs = getComputedStyle(e.parentElement); return `${e.tagName}.${(e.className||'').toString()}#${e.id} W${Math.round(e.getBoundingClientRect().width)} disp:${cs.display} minw:${cs.minWidth} parent:${e.parentElement.tagName}.${e.parentElement.className} pdisp:${pcs.display} cols:${pcs.gridTemplateColumns}`; }))));
expect(wide <= 1, `UI 095 phone width: no page-wide horizontal scroll (overflow ${wide}px; tables scroll inside their box)`);
await Promise.all([mob.waitForURL(/accept\.paymob\.com/), mob.click(`[data-act=pay][data-no="${INV2}"]`)]);
const ck2 = await one(`select to_jsonb(k) r from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id=k.invoice_id where i.invoice_no=$1 and k.status='ready'`, [INV2]);
const inv2 = await one(`select to_jsonb(i) r from public.corporate_invoices i where invoice_no=$1`, [INV2]);
expect(Number(ck2.invoice_amount_minor) === inv2.total_minor - 3000, 'UI 095 checkout is for the outstanding amount after the bank transfer');

// 098 admin reconciliation
await admin.goto(A); await admin.waitForSelector('#reconPeriod');
let ex = await admin.textContent('#q2cAdmin');
expect(/R5/.test(ex), 'UI 098 bank transfer NBE-E2E-77 not on the statement is listed (R5)');
await shot(admin, '05-admin-reconciliation-before');
await admin.click('[data-act=bankAdd]'); await admin.waitForSelector('#q2cDialog[open]');
const today = new Date().toISOString().slice(0, 10);
await admin.fill('#q2cDlgForm textarea[name=l]', `${today}, 30.00, USD, NBE-E2E-77, Delta transfer\n${today}, 12.34, EGP, INT-E2E-1, Bank interest`);
await admin.click('#q2cDlgForm button[value=ok]'); await admin.waitForSelector('#q2cDialog:not([open])', { state: 'attached' });
await admin.waitForSelector('#q2cAdmin .form-status.ok');
expect(/2 line\(s\) added, 0 duplicate\(s\) skipped, 1 matched automatically/.test(await admin.textContent('#q2cAdmin .form-status.ok')), 'UI 098 statement pasted: 2 lines, transfer matched automatically');
ex = await admin.textContent('#q2cAdmin');
expect(!/R5/.test(ex) && /R6/.test(ex), 'UI 098 R5 cleared; unrelated credit shown as R6');
await admin.click('[data-act=bankIgnore]'); await admin.waitForSelector('#q2cDialog[open]');
await admin.fill('#q2cDlgForm input[name=n]', 'Bank interest, not a customer payment');
await admin.click('#q2cDlgForm button[value=ok]'); await admin.waitForFunction(() => !/R6/.test(document.querySelector('#q2cAdmin')?.textContent || ''), null, { timeout: 10000 });
expect(true, 'UI 098 bank interest line ignored with a reason (R6 cleared)');
await admin.click('[data-act=signOff]'); await admin.waitForSelector('#q2cDialog[open]');
await admin.fill('#q2cDlgForm textarea[name=n]', 'E2E period: open Paymob checkout for INV2 is expected');
await admin.click('#q2cDlgForm button[value=ok]');
await admin.waitForFunction(() => /Period signed off|error|failed|required/i.test(document.querySelector('#q2cAdmin .form-status')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
step('status after sign-off: ' + (await admin.textContent('#q2cAdmin .form-status')));
expect(/Period signed off/.test(await admin.textContent('#q2cAdmin .form-status.ok')), 'UI 098 period signed off');
const [dl] = await Promise.all([admin.waitForEvent('download'), admin.click('[data-act=reconExport]')]);
await dl.saveAs(`${OUT}/reconciliation-export.json`);
const exp = JSON.parse(fs.readFileSync(`${OUT}/reconciliation-export.json`, 'utf8'));
expect(exp.schema === 'omsaze-erp-reconciliation-v1' && exp.payments.some((p) => p.payment_ref === 'NBE-E2E-77' && p.bank_line), 'UI 098 export (ERP interface v1) downloaded with the bank line behind the transfer');
await shot(admin, '06-admin-reconciliation-after');
const amob = await phone.newPage(); amob.on('pageerror', (e) => errors.push(e.message));
await amob.goto(A); await amob.waitForSelector('#reconPeriod'); await shot(amob, '07-admin-reconciliation-phone');
expect(errors.length === 0, 'no JavaScript errors on any page' + (errors.length ? ': ' + errors.join(' | ') : ''));
fs.writeFileSync(`${OUT}/pay-recon-ui-e2e.txt`, log.join('\n') + '\n');
await browser.close(); srv.kill(); await db.end();
console.log(`ALL ${log.filter((l) => l.startsWith('PASS')).length} UI CHECKS PASSED`);
