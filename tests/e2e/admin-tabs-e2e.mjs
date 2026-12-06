// OMS-MND-261130-38 (114 register ADMIN-112) local UI end-to-end: the reorganised admin page (admin.html) of omsaze-corporate
// in Chromium, English and Arabic, desktop and phone width. Every top tab and sub-tab is opened; the embedded quotation-to-cash,
// pricing and exam-settings screens are answered by the REAL database functions on a DISPOSABLE PostgreSQL (never omsaze-staging).
// admin-analytics (payments, results, companies) is answered from a small synthetic fixture.
// Usage: PGURL=postgres://postgres@/db?host=/tmp/omsaze-pg&port=55432 SITE=/home/user/omsaze-corporate OUT=<dir> NODE_PATH=<dir with pg> node tests/e2e/admin-tabs-e2e.mjs
//        (build the database first: KEEP_DB=<db> bash CMC/tests/OMS-DEV-PKG-083-095-098.sh)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/admin-tabs-e2e'; fs.mkdirSync(OUT, { recursive: true });
const db = new Client({ connectionString: process.env.PGURL }); await db.connect();
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.r;
const log = []; const step = (s) => { log.push(s); console.log(s); };
const expect = (ok, label) => { if (!ok) throw new Error('FAIL ' + label); step('PASS ' + label); };
const BY = 'admin@omsaze (e2e)';

// ---- seed: one company with an issued invoice (quotation to cash data for the embedded screens)
const reg = await one(`select public.corporate_register($1::jsonb) r`, [JSON.stringify({ org_type: 'enterprise', company_name: 'Nile Testing Co', country: 'EG', contact_name: 'Omar Nabil',
  email: 'hr@nile-e2e.example', phone: '+20 1000000001', consent: 'yes' })]);
await db.query(`update public.corporate_accounts set status='active', tax_no='310-555-121', address='1 Nile St', billing_email='ap@nile-e2e.example' where reference=$1`, [reg.reference]);
const code = (await one(`select public.corporate_request_code($1,'hr@nile-e2e.example') r`, [reg.reference])).code;
const TOK = (await one(`select public.corporate_verify_code($1,'hr@nile-e2e.example',$2) r`, [reg.reference, code])).token;
await db.query(`insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
  select 'Price_Manager_MindProof_Reasoning_Score','manager-reasoning-score','USD',2500,now()-interval '1 day','seed','individual'
  where not exists (select 1 from public.exam_prices where exam_tag='manager-reasoning-score' and price_type='individual')`);
await db.query(`select public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'seed')`);
await db.query(`select public.fx_rate_record('USD','EGP',50.00,'sell','CBE-manual',null, now()-interval '1 hour','seed')`);
const REQ = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":4}}') r`, [TOK])).reference;
const Q = await one(`select public.q2c_quote_create($1,'{"currency":"USD"}','seed') r`, [REQ]);
await db.query(`select public.q2c_quote_send($1,'seed')`, [Q.quote_no]); await db.query(`select public.corporate_quote_accept($1,$2,1,'Omar Nabil','HR')`, [TOK, Q.quote_no]);
const INV = (await one(`select public.q2c_invoice_issue($1,'seed','e2e: PO waived') r`, [Q.quote_no])).invoice_no;
step(`seed: company ${reg.reference}, request ${REQ}, invoice ${INV}`);

// ---- admin-analytics fixture (synthetic, shape of the edge function's "data" answer)
const now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
const ANALYTICS = {
  notes: { environment: 'Local end-to-end fixture, not real data.' },
  payments: [
    { id: 'p1', at: iso(1), state: 'paid', egp: 1250, usd: 25, fx: 50, country: 'EG', age: 23, exam: 'university-iq-preparation', lang: 'ar', name: 'Sara A', email: 's@x.example', order_id: 'o1', txn_id: 't1' },
    { id: 'p2', at: iso(3), state: 'failed', egp: 1250, usd: 25, fx: 50, country: 'SA', age: 31, exam: 'manager-reasoning-score', lang: 'en', name: 'Ali B', email: 'a@x.example', order_id: 'o2', txn_id: 't2' },
    { id: 'p3', at: iso(9), state: 'paid', egp: 1000, usd: 20, fx: 50, country: 'EG', age: 41, exam: 'manager-reasoning-score', lang: 'en', name: 'Hana C', email: 'h@x.example', order_id: 'o3', txn_id: 't3' }
  ],
  visits: [{ at: iso(1), country: 'EG' }], exams: [{ at: iso(1), exam: 'university-iq-preparation', country: 'EG', submitted: true }],
  resultsAvailable: true,
  results: [
    { at: iso(1), started_at: iso(1), id: 'r1', name: 'Sara A', email: 's@x.example', exam: 'university-iq-preparation', lang: 'ar', country: 'EG', age: 23, gender: 'female', total: 40, answered: 40, correct: 30, percent: 75, duration_s: 1500, limit_s: 2400, timed_out: false, cert_status: 'valid', cert_code: 'MP-E2E-0001', domains: {} },
    { at: iso(9), started_at: iso(9), id: 'r2', name: 'Hana C', email: 'h@x.example', exam: 'manager-reasoning-score', lang: 'en', country: 'EG', age: 41, gender: 'female', total: 40, answered: 38, correct: 20, percent: 50, duration_s: 2400, limit_s: 2400, timed_out: true, cert_status: 'not_issued', cert_code: null, domains: {} }
  ],
  corporateAvailable: true, servicesAvailable: true, prices: [],
  corporate: [{ id: 'c1', ref: reg.reference, company: 'Nile Testing Co', status: 'active', country: 'EG', contact: 'Omar Nabil', email: 'hr@nile-e2e.example', at: iso(2),
    requests: [{ exam: 'manager-reasoning-score', seats: 4 }], balances: [], prices: [], ledger: [], admins: [],
    services: [{ ref: REQ, at: iso(1), status: 'approved', service: 'assessment', lines: { mindproof_manager: 4 }, balance: {} }] }]
};

async function q2c(b) {
  switch (b.action) {
    case 'overview': return { available: true, ...(await one(`select public.q2c_admin_overview() r`)), audit: (await db.query(`select * from public.corporate_q2c_audit order by changed_at desc limit 40`).catch(() => ({ rows: [] }))).rows };
    case 'delivery': return one(`select public.q2c_delivery_overview() r`);
    case 'srDashboard': return one(`select public.q2c_sr_dashboard() r`);   // OMS-MND-261201-28 (needs 202611300030 applied)
    case 'reconciliation': return { report: await one(`select public.q2c_reconciliation($1::date,$2::date) r`, [b.from, b.to]), overview: await one(`select public.q2c_reconciliation_overview() r`) };
    case 'collectionNote': return one(`select public.q2c_collection_note($1,$2,$3::date,$4) r`, [b.invoice_no, b.note, b.promised_date || null, BY]);
  }
  throw new Error('Unknown action ' + b.action);
}
async function commerce(b) {
  if (b.action !== 'overview') throw new Error('Unknown action ' + b.action);
  const ov = await one(`select public.commerce_overview() r`);
  const q = async (sql) => (await db.query(sql).catch(() => ({ rows: [] }))).rows;
  return { available: true, ...ov, policy: await q(`select key,value,changed_by,changed_at from public.commerce_policy`), rates: await q(`select * from public.fx_rates order by effective_at desc limit 60`),
    fetch: await q(`select * from public.fx_fetch_log order by at desc limit 10`), promotions: await q(`select * from public.promotions order by created_at desc limit 200`),
    quotes: await q(`select * from public.price_quotes order by created_at desc limit 50`), audit: await q(`select * from public.commerce_audit order by changed_at desc limit 50`),
    companies: await q(`select id, company_name from public.corporate_accounts`) };
}
async function examSettings(b) {
  if (b.action !== 'list') throw new Error('Unknown action ' + b.action);
  const exams = [];
  for (const exam of ['university-iq-preparation', 'manager-reasoning-score']) {
    const cur = await one(`select public.exam_settings_current($1) r`, [exam]).catch(() => null);
    if (cur) exams.push({ exam, current: cur, history: [], capacity: null });
  }
  return { available: true, exams, audit: [], serverNow: new Date().toISOString() };
}

// ---- site + browser
const srv = spawn('python3', ['-m', 'http.server', '8767', '--bind', '127.0.0.1'], { cwd: process.env.SITE, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const errors = [];
const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
async function context(viewport) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const handler = (fn) => async (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch {}
    try { return json(route, 200, await fn(body)); } catch (e) { return json(route, 400, { error: String(e.message).replace(/^.*ERROR:\s*/, '') }); }
  };
  await ctx.route('**/functions/v1/admin-analytics', handler(async (b) => { if (b.action === 'config') return { passcodeRequired: false }; if (b.action === 'data') return ANALYTICS; throw new Error('Unknown action'); }));
  await ctx.route('**/functions/v1/corporate-q2c', handler(q2c));
  await ctx.route('**/functions/v1/commerce-admin', handler(commerce));
  await ctx.route('**/functions/v1/exam-settings', handler(examSettings));
  await ctx.addInitScript(() => { sessionStorage.setItem('omsaze-admin-analytics', JSON.stringify({ token: 'e2e.admin', exp: Date.now() + 3600e3 })); try { localStorage.removeItem('omsaze-admin-lang'); } catch (e) {} });
  return ctx;
}
const desk = await context({ width: 1280, height: 900 }), phone = await context({ width: 390, height: 844 });
const page = await desk.newPage(), mob = await phone.newPage();
for (const p of [page, mob]) p.on('pageerror', (e) => errors.push(e.message));
const A = 'http://127.0.0.1:8767/admin.html';
const shot = async (p, n) => { await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); };
const settle = (p) => p.waitForFunction(() => !/Loading…|جار التحميل…/.test(document.getElementById('view')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});

const TREE = {
  dashboards: [['overview', 'Overview'], ['analytics', 'Payments analytics']],
  assessment: [['questions', 'Question banks'], ['settings', 'Exam settings'], ['pricing', 'Pricing'], ['promotions', 'Promotions'], ['payments', 'Payments'], ['reports', 'Reports'], ['certificates', 'Certificates']],
  crm: [['enquiries', 'Contact enquiries'], ['lines', 'Service lines']],
  erp: [['delivery', 'Delivery to ERP'], ['interface', 'External ERP interface']],
  corporate: [['companies', 'Companies']],
  finance: [['collections', 'Collections'], ['reconciliation', 'Reconciliation'], ['fx', 'Currency & CBE rates'], ['locks', 'Price locks']],
  requests: [['all', 'All requests'], ['q2c', 'Quotation to cash'], ['lifecycle', 'Lifecycle & closure'], ['staff', 'Staff & response times']],
  settings: [['rules', 'Pricing rules'], ['delivery', 'Email & ERP delivery'], ['audit', 'Audit logs'], ['access', 'Access & language']]
};
await page.goto(A); await page.waitForSelector('#sectionNav a');
const top = await page.$$eval('#sectionNav a', (a) => a.map((x) => x.textContent.trim()));
expect(top.join('|') === 'Dashboards|Assessment|CRM|ERP|Corporate management|Finance|Service requests|System settings', 'ADMIN-112 eight top tabs in order: ' + top.join(', '));
let n = 0;
for (const [sec, subs] of Object.entries(TREE)) {
  await page.click(`#sectionNav a[href^="#${sec}/"]`); await page.waitForFunction((h) => location.hash.startsWith(h + '/') && document.querySelector('.admin-subtabs a[aria-current]')?.getAttribute('href').startsWith(h + '/'), '#' + sec);
  const st = await page.$$eval('.admin-subtabs a', (a) => a.map((x) => x.textContent.trim()));
  expect(st.join('|') === subs.map((s) => s[1]).join('|'), `ADMIN-112 ${sec} sub-tabs: ${st.join(', ')}`);
  for (const [id, name] of subs) {
    await page.click(`.admin-subtabs a[href="#${sec}/${id}"]`);
    await page.waitForFunction((t) => document.querySelector('#view h1')?.textContent.trim() === t, name, { timeout: 5000 }).catch(() => {}); await settle(page);
    const h1 = await page.textContent('#view h1');
    if (h1.trim() !== name) throw new Error(`FAIL ${sec}/${id} heading "${h1}"`);
    n++;
  }
}
expect(n === 26 && errors.length === 0, `ADMIN-112 all ${n} sub-tabs open with their own heading and no JavaScript error` + (errors.length ? ': ' + errors.join(' | ') : ''));

// existing functions are where the owner expects them
await page.goto(A + '#assessment/pricing'); await page.waitForSelector('#priceCard'); await page.waitForSelector('#commerce [data-tab]');
const cmTabs = await page.$$eval('#commerce [data-tab]', (b) => b.map((x) => x.dataset.tab));
expect(cmTabs.join(',') === 'assess,prices', 'Pricing: Prices table + assessment price list (commerce tabs limited to assess, prices)');
await page.goto(A + '#assessment/promotions'); await page.waitForFunction(() => document.querySelector('#commerce .cm-top')?.hidden === true);
expect(true, 'Promotions: only the promotions screen, no inner tab bar');
await page.goto(A + '#assessment/settings'); await page.waitForSelector('#examSettings'); expect(!!(await page.$('#examSetCard')), 'Exam settings card under Assessment > Exam settings');
await page.goto(A + '#assessment/certificates'); await page.waitForSelector('#resBody tr'); expect(/MP-E2E-0001/.test(await page.textContent('#resBody')), 'Certificates: register shows the valid certificate code');
await page.goto(A + '#corporate/companies'); await page.waitForSelector('#corpBody tr'); expect(/Nile Testing Co/.test(await page.textContent('#corpBody')), 'Corporate management: company list');
await page.goto(A + '#requests/all'); await page.waitForSelector('#svcBody'); expect(/Service requests/.test(await page.textContent('#view')), 'Service requests: all requests table');
await page.goto(A + '#requests/q2c'); await page.waitForSelector('#q2cAdmin details.q2c-req'); expect(/Requests/.test(await page.textContent('#q2cAdmin')) && !/Reconciliation/.test(await page.textContent('#q2cAdmin')), 'Service requests > Quotation to cash: requests only');
await page.goto(A + '#finance/reconciliation'); await page.waitForSelector('#reconPeriod'); expect(!/Requests/.test(await page.textContent('#q2cAdmin h2')), 'Finance > Reconciliation: reconciliation only');
await page.goto(A + '#erp/delivery'); await page.waitForFunction(() => /ERP messages/.test(document.getElementById('q2cAdmin')?.textContent || ''));
expect(!/Emails \(/.test(await page.textContent('#q2cAdmin')), 'ERP > Delivery: ERP messages without the email queue');
await page.goto(A + '#settings/delivery'); await page.waitForFunction(() => /Emails \(/.test(document.getElementById('q2cAdmin')?.textContent || ''));
expect(!!(await page.$('#q2cAdmin [data-act=settings]')), 'System settings > Email & ERP delivery: settings button and email queue');
await page.goto(A + '#settings/audit'); await page.waitForSelector('#q2cAdmin h2'); expect(/Audit/.test(await page.textContent('#q2cAdmin')), 'System settings > Audit logs: pricing audit + quotation-to-cash audit');

// an action still works inside a tab (embedded quotation to cash, collection note)
await page.goto(A + '#finance/collections'); await page.waitForSelector(`#q2cAdmin [data-act=note][data-no="${INV}"]`);
await page.click(`#q2cAdmin [data-act=note][data-no="${INV}"]`); await page.waitForSelector('#q2cDialog[open]');
await page.fill('#q2cDlgForm textarea[name=n]', 'Called AP, payment next week'); await page.click('#q2cDlgForm button[value=ok]');
await page.waitForSelector('#q2cAdmin .form-status.ok');
expect(Number(await one(`select count(*) r from public.corporate_collection_notes n join public.corporate_invoices i on i.id=n.invoice_id where i.invoice_no=$1`, [INV])) === 1, 'Finance > Collections: collection note saved from inside the tab (dialog, server call, refresh)');
await shot(page, '01-finance-collections-en');

// old links keep working
await page.goto(A + '#assessment'); await page.waitForFunction(() => document.querySelector('#view h1')?.textContent.trim() === 'Payments analytics', null, { timeout: 5000 }).catch(() => {}); expect((await page.textContent('#view h1')).trim() === 'Payments analytics', 'old link #assessment opens Dashboards > Payments analytics');
await page.goto(A + '#enquiries'); await page.waitForFunction(() => document.querySelector('#view h1')?.textContent.trim() === 'Contact enquiries', null, { timeout: 5000 }).catch(() => {}); expect((await page.textContent('#view h1')).trim() === 'Contact enquiries', 'old link #enquiries opens CRM > Contact enquiries');
await page.goto(A + '#dashboards/analytics'); await page.waitForSelector('#timeChart'); await shot(page, '02-dashboards-analytics-en');

// Arabic
await page.click('#langBtn'); await page.waitForFunction(() => document.getElementById('app').dir === 'rtl');
const arTop = await page.$$eval('#sectionNav a', (a) => a.map((x) => x.textContent.trim()));
expect(arTop.includes('التقييمات') && arTop.includes('المالية') && arTop.includes('إعدادات النظام'), 'Arabic: menus in Arabic, right to left');
await page.goto(A + '#assessment/pricing'); await page.waitForSelector('#commerce [data-tab]');
expect((await page.textContent('#commerce .cm-tabs')).includes('الأسعار') && (await page.textContent('#view h1')).trim() === 'التسعير', 'Arabic: pricing screen follows the admin language');
await shot(page, '03-assessment-pricing-ar');

// phone width, Arabic and English: no page-wide horizontal scroll on any sub-tab
for (const lang of ['ar', 'en']) {
  await mob.goto(A); await mob.waitForSelector('#sectionNav a');
  if (lang === 'ar') { await mob.click('#langBtn'); await mob.waitForFunction(() => document.getElementById('app').dir === 'rtl'); }
  const bad = [];
  for (const [sec, subs] of Object.entries(TREE)) for (const [id] of subs) {
    await mob.goto(`${A}#${sec}/${id}`); await mob.waitForSelector('#view h1'); await settle(mob); await mob.waitForTimeout(150);
    // LTR overflow shows in scrollWidth; RTL overflow goes to the left, so also look for visible content left of the screen outside a scroll box
    const w = await mob.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, ...[...document.querySelectorAll('#view *')].filter((e) => e.offsetParent && !e.closest('.table-wrap,.q2c-tablewrap,.admin-subtabs,details:not([open])')).map((e) => Math.round(-e.getBoundingClientRect().left)), 0));
    if (w > 1) bad.push(`${sec}/${id} ${w}px ` + JSON.stringify(await mob.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(), p = e.parentElement.getBoundingClientRect(); return r.width > innerWidth + 1 && p.width <= innerWidth + 1; }).slice(0, 4).map((e) => `${e.tagName}.${e.className}#${e.id} W${Math.round(e.getBoundingClientRect().width)} in ${e.parentElement.tagName}.${e.parentElement.className} ${getComputedStyle(e.parentElement).display}`))));
  }
  expect(!bad.length, `phone 390px ${lang.toUpperCase()}: no page-wide horizontal scroll on 24 sub-tabs` + (bad.length ? ': ' + bad.join(', ') : ''));
}
await mob.goto(A + '#finance/reconciliation'); await mob.waitForSelector('#reconPeriod'); await shot(mob, '04-finance-reconciliation-phone-en');
await mob.click('#langBtn'); await mob.waitForSelector('#view h1'); await shot(mob, '05-finance-reconciliation-phone-ar');
expect(errors.length === 0, 'no JavaScript errors on any page' + (errors.length ? ': ' + errors.join(' | ') : ''));
fs.writeFileSync(`${OUT}/admin-tabs-e2e.txt`, log.join('\n') + '\n');
await browser.close(); srv.kill(); await db.end();
console.log(`ALL ${log.filter((l) => l.startsWith('PASS')).length} UI CHECKS PASSED`);
