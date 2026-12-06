// OMS-MND-261201-21..28 local UI end-to-end: admin.html (Service requests > Lifecycle & closure, Staff & response times),
// the company portal on services.html and the candidate page invite.html of omsaze-corporate, in Chromium.
// Every corporate-q2c call is answered by the REAL database functions on a DISPOSABLE PostgreSQL (never omsaze-staging);
// emails go through the real delivery worker (Deno) to a fake Resend. admin-analytics gets a small synthetic fixture.
// Usage: PGURL=postgres://postgres@127.0.0.1:55432/<db> SITE=/home/user/omsaze-corporate OUT=<dir> NODE_PATH=<dir with pg> node tests/e2e/sr-lifecycle-ui-e2e.mjs
//        (database: KEEP_DB=<db> bash CMC/tests/OMS-DEV-PKG-083-095-098.sh, then pgcrypto in schema extensions, then 202611300030)
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const { chromium } = require('playwright');
if (/supabase\.co|cbklbucvidcutshhmwjy/.test(process.env.PGURL || '')) throw new Error('refusing a hosted database');
const OUT = process.env.OUT || '/tmp/sr-e2e'; fs.mkdirSync(OUT, { recursive: true });
const db = new Client({ connectionString: process.env.PGURL }); await db.connect();
let chain = Promise.resolve();   // one query at a time on the single connection (browser calls arrive in parallel)
const one = (sql, args = []) => { const r = chain.then(() => db.query(sql, args)).then((x) => x.rows[0]?.r); chain = r.catch(() => {}); return r; };
const log = []; const step = (s) => { log.push(s); console.log(s); };
const expect = (ok, label) => { if (!ok) throw new Error('FAIL ' + label); step('PASS ' + label); };
const BY = 'mohamedtahereshesh@gmail.com';

// ---- seed: one active company (English) with a session, prices, one request submitted before any staff exists
const reg = await one(`select public.corporate_register($1::jsonb) r`, [JSON.stringify({ org_type: 'enterprise', company_name: 'Giza Talent Co', country: 'EG', contact_name: 'Laila Samir',
  email: 'hr@giza-e2e.example', phone: '+20 1000000002', consent: 'yes' })]);
await one(`update public.corporate_accounts set status='active', tax_no='310-555-122', address='5 Pyramids Rd', billing_email='ap@giza-e2e.example' where reference=$1`, [reg.reference]);
const code = (await one(`select public.corporate_request_code($1,'hr@giza-e2e.example') r`, [reg.reference])).code;
const TOK = (await one(`select public.corporate_verify_code($1,'hr@giza-e2e.example',$2) r`, [reg.reference, code])).token;
await one(`insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
  select 'Price_Manager_MindProof_Reasoning_Score','manager-reasoning-score','USD',2500,now()-interval '1 day','seed','individual'
  where not exists (select 1 from public.exam_prices where exam_tag='manager-reasoning-score' and price_type='individual')`);
await one(`select public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'seed')`);
await one(`select public.fx_rate_record('USD','EGP',50.00,'sell','CBE-manual',null, now()-interval '1 hour','seed')`);
const REQ = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":2}}') r`, [TOK])).reference;
step(`seed: company ${reg.reference}, request ${REQ} (submitted before any staff exists)`);

const ANALYTICS = { notes: { environment: 'Local end-to-end fixture, not real data.' }, payments: [], visits: [], exams: [], resultsAvailable: true, results: [],
  corporateAvailable: true, servicesAvailable: true, prices: [], corporate: [] };

// ---- transport: what corporate-q2c does for these actions, against the real database functions
async function q2c(b, h) {
  const ct = h['x-omsaze-company-token'];
  if (!ct && b.action === 'inviteLookup') { const r = await one(`select public.corporate_invite_lookup($1) r`, [String(b.code).toUpperCase()]); if (!r) throw new Error('Unknown invitation code'); return r; }
  if (ct) switch (b.action) {
    case 'view': return one(`select public.corporate_q2c_view($1) r`, [ct]);
    case 'srView': return one(`select public.corporate_sr_view($1) r`, [ct]);
    case 'assessments': return one(`select public.corporate_assessments_view($1) r`, [ct]);
    case 'message': return one(`select public.corporate_message_post($1,$2,$3) r`, [ct, b.reference, b.body]);
    case 'invite': return one(`select public.corporate_invite_candidate($1,$2,$3,$4,$5) r`, [ct, b.item, b.name, String(b.email).toLowerCase(), b.language]);
    case 'inviteCancel': return one(`select public.corporate_invite_cancel($1,$2) r`, [ct, b.code]);
    default: throw new Error('Unknown action ' + b.action);
  }
  switch (b.action) {
    case 'srDashboard': return one(`select public.q2c_sr_dashboard() r`);
    case 'srDetail': return one(`select public.q2c_sr_detail($1) r`, [b.reference]);
    case 'delivery': return one(`select public.q2c_delivery_overview() r`);
    case 'staffSet': return one(`select public.q2c_staff_set($1::jsonb,$2) r`, [JSON.stringify({ email: b.email, name: b.name, role: b.role, active: b.active }), BY]);
    case 'settingsSet': return one(`select public.q2c_settings_set($1::jsonb,$2) r`, [JSON.stringify(b.settings), BY]);
    case 'assign': return one(`select public.q2c_request_assign($1,$2,$3,$4) r`, [b.reference, b.assignee, BY, b.note || null]);
    case 'message': return one(`select public.q2c_message_post($1,$2,$3) r`, [b.reference, b.body, BY]);
    case 'markDelivered': return one(`select public.q2c_request_mark_delivered($1,$2,$3) r`, [b.reference, BY, b.note]);
    case 'close': return one(`select public.q2c_request_close($1,$2,$3,$4) r`, [b.reference, BY, b.note || null, !!b.override]);
    case 'reopen': return one(`select public.q2c_request_reopen($1,$2,$3) r`, [b.reference, BY, b.reason]);
    case 'overview': return { available: true, ...(await one(`select public.q2c_admin_overview() r`)), audit: [] };
    case 'reconciliation': return { report: await one(`select public.q2c_reconciliation($1::date,$2::date) r`, [b.from, b.to]), overview: await one(`select public.q2c_reconciliation_overview() r`) };
  }
  throw new Error('Unknown action ' + b.action);
}

const srv = spawn('python3', ['-m', 'http.server', '8768', '--bind', '127.0.0.1'], { cwd: process.env.SITE, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const errors = [];
async function context(viewport) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await ctx.route('**/functions/v1/admin-analytics', async (route) => { const b = JSON.parse(route.request().postData() || '{}'); json(route, 200, b.action === 'config' ? { passcodeRequired: false } : ANALYTICS); });
  await ctx.route('**/functions/v1/corporate-q2c', async (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch {}
    try { return json(route, 200, await q2c(b, req.headers())); } catch (e) { return json(route, 400, { error: String(e.message).replace(/^.*ERROR:\s*/, '') }); }
  });
  await ctx.route('**/rest/v1/rpc/corporate_portal', async (route) => { const b = JSON.parse(route.request().postData()); json(route, 200, await one(`select public.corporate_portal($1) r`, [b.p_token])); });
  await ctx.addInitScript(([tok]) => {
    if (location.protocol === 'about:') return;   // about:blank (used to force a fresh page load) has no storage
    sessionStorage.setItem('omsaze-admin-analytics', JSON.stringify({ token: 'e2e.admin', exp: Date.now() + 3600e3 }));
    if (location.pathname.endsWith('services.html')) sessionStorage.setItem('omsaze-company-session', JSON.stringify({ token: tok, exp: Date.now() + 3600e3 }));
  }, [TOK]);
  return ctx;
}
const desk = await context({ width: 1280, height: 900 }), phone = await context({ width: 390, height: 844 });
const admin = await desk.newPage(), company = await desk.newPage(), mob = await phone.newPage();
for (const p of [admin, company, mob]) p.on('pageerror', (e) => errors.push(e.message));
const BASE = 'http://127.0.0.1:8768/', A = BASE + 'admin.html', C = BASE + 'services.html';
const shot = async (p, n) => { await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); };
const dialog = async (fill) => { await admin.waitForSelector('#q2cDialog[open]'); if (fill) await fill(); await admin.click('#q2cDlgForm button[value=ok]');
  await admin.waitForSelector('#q2cDialog:not([open])', { state: 'attached', timeout: 8000 }); await admin.waitForSelector('#srAdmin .form-status.ok'); };
const openReq = async (ref) => { await admin.goto('about:blank'); await admin.goto(A + '#requests/lifecycle'); await admin.waitForSelector('#srAdmin [data-srfilter=all]'); await admin.click('#srAdmin [data-srfilter=all]'); await admin.waitForSelector(`#srAdmin [data-ref="${ref}"]`);
  await admin.$eval(`#srAdmin [data-ref="${ref}"]`, (d) => { d.open = true; }); await admin.waitForSelector(`#srAdmin [data-ref="${ref}"] .q2c-actions`); };

// 1. -21 staff and response times
await admin.goto(A + '#requests/staff'); await admin.waitForSelector('#srAdmin [data-act=staffAdd]');
expect(/No staff yet/.test(await admin.textContent('#srAdmin')), 'UI -21 staff page explains that requests stay unassigned without staff');
await admin.click('[data-act=staffAdd]');
await dialog(async () => { await admin.fill('#q2cDlgForm [name=n]', 'Amal Fathy'); await admin.fill('#q2cDlgForm [name=e]', 'amal@omsaze.test'); });
expect(await one(`select role || ':' || active r from public.corporate_staff where email='amal@omsaze.test'`) === 'sales:true', 'UI -21 admin adds a sales staff member');
await admin.fill('.sr-sla [name=r]', '12'); await admin.click('.sr-sla button'); await admin.waitForSelector('#srAdmin .form-status.ok');
expect(await one(`select sla_response_hours r from public.corporate_q2c_settings`) === 12, 'UI -21 first-response time set to 12 hours');
await shot(admin, '01-admin-staff-sla');
const REQ2 = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":1}}') r`, [TOK])).reference;
expect(await one(`select assignee_email r from public.corporate_service_requests where reference=$1`, [REQ2]) === 'amal@omsaze.test', 'UI -21 a new request is assigned automatically to Amal');

// 2. -21/-28 lifecycle list, manual assignment
await admin.goto(A + '#requests/lifecycle'); await admin.waitForSelector('#srAdmin .q2c-kpis');
expect(/Not assigned/.test(await admin.textContent('#srAdmin .q2c-kpis')) && (await admin.$$('#srAdmin details.sr-admin')).length === 2, 'UI -28 lifecycle page: KPIs and 2 open requests');
await openReq(REQ); await admin.click(`[data-ref="${REQ}"] [data-act=assign]`);
await dialog(() => admin.fill('#q2cDlgForm [name=n]', 'Picked up manually'));
expect(await one(`select assignee_email r from public.corporate_service_requests where reference=$1`, [REQ]) === 'amal@omsaze.test', 'UI -21 admin assigns the older request');

// 3. -22 messages both ways
await openReq(REQ); await admin.click(`[data-ref="${REQ}"] [data-act=message]`);
await dialog(() => admin.fill('#q2cDlgForm textarea[name=b]', 'Hello Laila, we will send the quotation tomorrow.'));
expect(await one(`select count(*)::int r from public.corporate_email_outbox where kind='message_posted' and to_email='hr@giza-e2e.example'`) === 1, 'UI -22 admin message queued as email to the company');
await company.goto(C); await company.waitForSelector(`#srApp [data-ref="${REQ}"] .sr-msg`);
expect(/we will send the quotation tomorrow/.test(await company.textContent('#srApp')) && (await company.$$('#srApp .sr-steps li.now')).length >= 1, 'UI -22 company sees the message and the stage');
await company.fill(`#srApp [data-ref="${REQ}"] .sr-msg textarea`, 'Thank you, we need it for 2 managers.'); await company.click(`#srApp [data-ref="${REQ}"] .sr-msg button`);
await company.waitForSelector('#srApp .form-status.ok');
expect(await one(`select count(*)::int r from public.corporate_email_outbox where kind='staff_alert' and doc_no like 'ALERT-message-%' and to_email='amal@omsaze.test'`) === 1, 'UI -22 company reply alerts Amal by email');
await shot(company, '02-company-progress-messages');

// 4. commercial path (tested by the Q2C UI test) done in the database: quotation, acceptance, invoice, bank transfer
const Q = await one(`select public.q2c_quote_create($1,'{"currency":"USD"}',$2) r`, [REQ, BY]);
await one(`select public.q2c_quote_send($1,$2)`, [Q.quote_no, BY]); await one(`select public.corporate_quote_accept($1,$2,1,'Laila Samir','HR Director')`, [TOK, Q.quote_no]);
const INV = await one(`select public.q2c_invoice_issue($1,$2,'e2e: PO waived') r`, [Q.quote_no, BY]);
await one(`select public.q2c_invoice_record_payment($1,$2,'bank_transfer','NBE-E2E-77',now(),$3)`, [INV.invoice_no, INV.total_minor, BY]);
step(`paid in the database: ${Q.quote_no}, ${INV.invoice_no}`);

// 5. -23 company invites candidates from its paid seats
await company.goto(C); await company.waitForSelector('#srApp .sr-invite');
await company.fill('.sr-invite [name=name]', 'Karim Adel'); await company.fill('.sr-invite [name=email]', 'karim@cand-e2e.example'); await company.click('.sr-invite button');
await company.waitForSelector('#srApp .form-status.ok');
const C1 = await one(`select code r from public.corporate_assessment_invites where candidate_email='karim@cand-e2e.example'`);
expect(/^[A-HJ-NP-Z2-9]{10}$/.test(C1 || '') && await one(`select count(*)::int r from public.corporate_email_outbox where kind='assessment_invite' and doc_no=$1`, [C1]) === 1, 'UI -23 invitation created and emailed: ' + C1);
await company.click(`#srApp [data-cancel="${C1}"]`); await company.waitForFunction(() => /Invitation cancelled/.test(document.querySelector("#srApp .form-status")?.textContent || ""));
expect(await one(`select k.status r from public.corporate_seat_bookings k join public.corporate_assessment_invites i on i.booking_id=k.id where i.code=$1`, [C1]) === 'cancelled', 'UI -23 company cancels: seat returned');
await company.fill('.sr-invite [name=name]', 'Nour Hassan'); await company.fill('.sr-invite [name=email]', 'nour@cand-e2e.example'); await company.selectOption('.sr-invite [name=lang]', 'ar');
await company.click('.sr-invite button'); await company.waitForFunction(() => /Invitation sent/.test(document.querySelector('#srApp .form-status')?.textContent || '') || document.querySelector('#srApp .form-status.err'));
step('company page says: ' + await company.textContent('#srApp .form-status'));
const C2 = await one(`select code r from public.corporate_assessment_invites where candidate_email='nour@cand-e2e.example'`);
await shot(company, '03-company-assessments-invitations');
const cand = await desk.newPage(); cand.on('pageerror', (e) => errors.push(e.message));
await cand.goto(BASE + 'invite.html?code=' + C2.toLowerCase()); await cand.waitForSelector('#invOut b');
expect(/Giza Talent Co/.test(await cand.textContent('#invOut')) && /مؤشر MindProof/.test(await cand.textContent('#invOut')), 'UI -23 candidate page shows company and assessment (Arabic first)');
await shot(cand, '04-candidate-invite-page');
const sess = (await one(`select gen_random_uuid()::text r`));
await one(`select public.q2c_invite_start($1,$2::uuid)`, [C2, sess]); await one(`select public.q2c_invite_complete($1::uuid,'{"band":"high"}')`, [sess]);
step('exam engine hooks (database): invitation started and completed, one seat used');

// 6. -24 delivery, -25 reconciliation, -26 closure
await openReq(REQ);
expect(/1 \/ 2 used/.test(await admin.textContent(`[data-ref="${REQ}"]`)) && /open items/.test(await admin.textContent(`[data-ref="${REQ}"]`)), 'UI -24/-25 detail: 1 of 2 seats used, reconciliation has open items');
await shot(admin, '05-admin-request-detail');
await admin.click(`[data-ref="${REQ}"] [data-act=deliver]`);
await dialog(() => admin.fill('#q2cDlgForm [name=n]', 'Second manager left the company; seat not needed'));
expect(!!await one(`select delivered_at r from public.corporate_service_requests where reference=$1`, [REQ]), 'UI -24 admin marks delivered with a note');
// bank statement line + ERP delivery (worker) so the request reconciles
await one(`select public.q2c_bank_lines_import($1::jsonb,$2)`, [JSON.stringify([{ value_date: new Date().toISOString().slice(0, 10), amount_minor: String(INV.total_minor), currency: INV.currency, bank_ref: 'NBE-E2E-77' }]), BY]);
const mails = { email: { sent: 0 }, erp: null, mails: [] };
for (let i = 0; i < 6; i++) {   // the worker sends 10 per run, like the 15-minute job; run it until nothing is due
  const r = JSON.parse(execFileSync('deno', ['run', '-A', new URL('./q2c-deliver-cli.ts', import.meta.url).pathname], { env: { ...process.env, NO_COLOR: '1' }, maxBuffer: 1 << 24 }).toString().trim().split('\n').pop());
  mails.email.sent += r.email.sent; mails.erp = mails.erp || r.erp; mails.mails.push(...r.mails);
  if (!r.email.claimed && !r.erp.claimed) break;
}
step(`delivery worker: ${mails.email.sent} emails sent, ERP ${JSON.stringify(mails.erp)}`);
const subj = mails.mails.map((m) => m.subject).join(' || ');
expect(/new message about your request/.test(subj) && /\[OMSAZE SR\]/.test(subj) && /دعوة لأداء/.test(subj) && /is delivered/.test(subj), 'UI -22/-23/-24 lifecycle emails rendered by the real worker');
await openReq(REQ);
const recTxt = await admin.textContent(`[data-ref="${REQ}"]`);
expect(recTxt.includes('reconciled') && !recTxt.includes('open items') && (await admin.$$(`[data-ref="${REQ}"] .sr-checks li.no`)).length === 0, 'UI -25 reconciliation all green after bank line and ERP posting');
await admin.click(`[data-ref="${REQ}"] [data-act=close]`);
await dialog(() => admin.fill('#q2cDlgForm [name=n]', 'Delivered and paid'));
expect(await one(`select count(*)::int r from public.corporate_request_closures c join public.corporate_service_requests s on s.id=c.request_id where s.reference=$1 and not c.override`, [REQ]) === 1
  && await one(`select count(*)::int r from public.corporate_erp_outbox where kind='request_closed' and doc_no like $1 || ':%'`, [REQ]) === 1, 'UI -26 admin closes: closure record and ERP closure message');
// override path on the second request (not paid -> cannot be closed; after cancel it closes without checks)
await one(`update public.corporate_service_requests set status='cancelled', status_note='Company withdrew' where reference=$1`, [REQ2]);
await openReq(REQ2); await admin.click(`[data-ref="${REQ2}"] [data-act=close]`); await dialog();
expect(await one(`select closed_at is not null r from public.corporate_service_requests where reference=$1`, [REQ2]) === true, 'UI -26 cancelled request closes without checks');
await admin.goto(A + '#requests/lifecycle'); await admin.waitForSelector('#srAdmin .q2c-kpis'); await admin.click('[data-srfilter=all]');
await openReq(REQ); await admin.click(`[data-ref="${REQ}"] [data-act=reopen]`);
await dialog(() => admin.fill('#q2cDlgForm [name=r]', 'Company asked for the second report copy'));
expect(await one(`select reopen_count r from public.corporate_service_requests where reference=$1`, [REQ]) === 1, 'UI -26 reopen with a reason');
await openReq(REQ); await admin.click(`[data-ref="${REQ}"] [data-act=close]`); await dialog(() => admin.fill('#q2cDlgForm [name=n]', 'Report copy sent'));
await company.goto(C); await company.waitForSelector(`#srApp [data-ref="${REQ}"]`);
expect(!(await company.$(`#srApp [data-ref="${REQ}"] .sr-msg`)) && /This request is closed/.test(await company.textContent(`#srApp [data-ref="${REQ}"]`)), 'UI -26 company sees the request closed, no message box');
await shot(company, '06-company-closed');

// 7. Arabic and phone width
await admin.evaluate(() => localStorage.setItem('omsaze-admin-lang', 'ar'));
await admin.goto(A + '#requests/lifecycle'); await admin.reload(); await admin.waitForSelector('#srAdmin .q2c-kpis');
expect(/طلبات مفتوحة/.test(await admin.textContent('#srAdmin')), 'UI admin lifecycle in Arabic'); await shot(admin, '07-admin-lifecycle-ar');
await admin.evaluate(() => localStorage.removeItem('omsaze-admin-lang'));
await mob.goto(C); await mob.waitForSelector('#srApp .sr-assess');
await mob.evaluate(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; });
await mob.waitForFunction(() => /التقييمات لمرشحيكم/.test(document.getElementById('srApp').textContent));
const overflow = await mob.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
expect(overflow <= 1, 'UI company portal at phone width in Arabic: no horizontal page scroll'); await shot(mob, '08-company-phone-ar');
await mob.goto(A + '#requests/lifecycle'); await mob.waitForSelector('#srAdmin .q2c-kpis'); await shot(mob, '09-admin-lifecycle-phone');

expect(errors.length === 0, 'no JavaScript errors on any page' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close(); srv.kill(); await db.end();
fs.writeFileSync(`${OUT}/sr-ui-e2e.txt`, log.join('\n') + '\n');
console.log('ALL SR LIFECYCLE UI STEPS PASSED');
