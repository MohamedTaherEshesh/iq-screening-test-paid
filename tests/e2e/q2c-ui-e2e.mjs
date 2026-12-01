// OMS-DEV-084..100 local UI end-to-end: the real admin page (admin-q2c.html) and company portal (services.html) from
// omsaze-corporate, driven in Chromium. Calls to corporate-q2c and the PostgREST RPCs are answered by the REAL database
// functions on a DISPOSABLE PostgreSQL (never omsaze-staging); only the transport is local instead of the edge function.
// Usage: PGURL=postgres://postgres@/db?host=/tmp/pgq2c&port=55432 SITE=/home/user/omsaze-corporate OUT=<dir> node tests/e2e/q2c-ui-e2e.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/q2c-e2e'; fs.mkdirSync(OUT, { recursive: true });
const db = new Client({ connectionString: process.env.PGURL }); await db.connect();
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.r;
const DELIVERED = [];
const log = []; const step = (s) => { log.push(s); console.log(s); };

// ---- seed: one active company with a session, Manager prices, CBE rate, one request
const reg = await one(`select public.corporate_register($1::jsonb) r`, [JSON.stringify({ org_type: 'enterprise', company_name: 'Nile Learning Co', country: 'EG', contact_name: 'Mona Adel', email: 'hr@nile-e2e.example', phone: '+20 1000000000', consent: 'yes' })]);
await db.query(`update public.corporate_accounts set status='active', tax_no='310-555-120', address='12 Tahrir St', city='Cairo', billing_email='ap@nile-e2e.example' where reference=$1`, [reg.reference]);
const code = (await one(`select public.corporate_request_code($1,'hr@nile-e2e.example') r`, [reg.reference])).code;
const TOK = (await one(`select public.corporate_verify_code($1,'hr@nile-e2e.example',$2) r`, [reg.reference, code])).token;
await db.query(`insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type) values
  ('Price_Manager_MindProof_Reasoning_Score','manager-reasoning-score','USD',2500,now()-interval '1 day','seed','individual'),
  ('Price_Manager_Cognitive_Assessment','manager-cognitive-assessment','USD',1800,now()-interval '1 day','seed','individual')`);
await db.query(`select public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'seed')`);
await db.query(`select public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual',null, now()-interval '2 hours','seed')`);
const REQ = (await one(`select public.corporate_request_service($1, '{"service":"assessment","lines":{"mindproof_manager":40,"cognitive_manager":10}}') r`, [TOK])).reference;
step(`seed: company ${reg.reference}, request ${REQ}`);

// ---- transport: what the edge function does, against the real database functions
const BY = 'mohamedtahereshesh@gmail.com';
async function pdf(doc) { return execFileSync('deno', ['run', '-A', new URL('./q2c-pdf-cli.ts', import.meta.url).pathname], { input: JSON.stringify(doc), maxBuffer: 1 << 26 }); }
async function api(body, h, raw) {
  const ct = h['x-omsaze-company-token'];
  if (ct && raw && h['content-type']?.startsWith('multipart/form-data')) {
    const s = raw.toString('latin1'); const f = (n) => (s.match(new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`)) || [])[1];
    const cid = await one(`select public.corporate_company_for_token($1)::text r`, [ct]);
    const fname = (s.match(/filename="([^"]*)"/) || [])[1] || 'po.pdf';
    const p = { po_number: f('po_number'), po_date: f('po_date'), amount_minor: Number(f('amount_minor')), currency: f('currency'), file_path: `po/${cid}/e2e-${fname.replace(/[^A-Za-z0-9._-]/g, '_')}`,
      file_name: fname, file_mime: 'application/pdf', file_size: raw.length, file_sha256: 'ab'.repeat(32) };
    return one(`select public.corporate_po_submit($1,$2,$3::jsonb) r`, [ct, f('quote_no'), JSON.stringify(p)]);
  }
  const b = body;
  if (ct) switch (b.action) {
    case 'view': return one(`select public.corporate_q2c_view($1) r`, [ct]);
    case 'answer': return one(`select public.corporate_clarification_answer($1,$2,$3,$4) r`, [ct, b.reference, b.question, b.answer]);
    case 'counter': return one(`select public.corporate_quote_counter($1,$2,$3::jsonb) r`, [ct, b.quote_no, JSON.stringify({ revision: b.revision, message: b.message, lines: b.lines })]);
    case 'accept': return one(`select public.corporate_quote_accept($1,$2,$3,$4,$5) r`, [ct, b.quote_no, b.revision, b.signer_name, b.signer_title]);
    case 'decline': return one(`select public.corporate_quote_decline($1,$2,$3,$4) r`, [ct, b.quote_no, b.revision, b.reason]);
    case 'pdf': return { __pdf: await pdf(await one(`select public.corporate_document($1,$2,$3,$4) r`, [ct, b.kind, b.no, b.revision ?? null])) };
  }
  switch (b.action) {
    case 'overview': return { available: true, ...(await one(`select public.q2c_admin_overview() r`)), audit: (await db.query(`select entity, entity_no, action, changed_by, changed_at from public.corporate_q2c_audit order by id desc limit 60`)).rows };
    case 'ask': return one(`select public.q2c_clarification_ask($1,$2,$3) r`, [b.reference, b.question, BY]);
    case 'quoteCreate': { const { action, reference, ...p } = b; return one(`select public.q2c_quote_create($1,$2::jsonb,$3) r`, [reference, JSON.stringify(p), BY]); }
    case 'quoteRevise': { const { action, quote_no, ...p } = b; return one(`select public.q2c_quote_revise($1,$2::jsonb,$3) r`, [quote_no, JSON.stringify(p), BY]); }
    case 'quoteSend': return one(`select public.q2c_quote_send($1,$2) r`, [b.quote_no, BY]);
    case 'quoteWithdraw': return one(`select public.q2c_quote_withdraw($1,$2,$3) r`, [b.quote_no, BY, b.note]);
    case 'counterRespond': return one(`select public.q2c_counter_respond($1,$2,$3,$4) r`, [b.quote_no, b.decision, b.note, BY]);
    case 'poReview': return one(`select public.q2c_po_review($1,$2,$3,$4,$5) r`, [b.po_id, b.decision, b.note, BY, !!b.override]);
    case 'poFile': return { url: 'about:blank' };
    case 'invoiceIssue': return one(`select public.q2c_invoice_issue($1,$2,$3) r`, [b.quote_no, BY, b.po_waiver_note ?? null]);
    case 'paymentRecord': return one(`select public.q2c_invoice_record_payment($1,$2,$3,$4,$5,$6) r`, [b.invoice_no, b.amount_minor, b.method, b.payment_ref, b.received_at, BY]);
    case 'invoiceVoid': return one(`select public.q2c_invoice_void($1,$2,$3) r`, [b.invoice_no, b.reason, BY]);
    case 'collectionNote': return one(`select public.q2c_collection_note($1,$2,$3,$4) r`, [b.invoice_no, b.note, b.promised_date ?? null, BY]);
    case 'pdf': return { __pdf: await pdf(await one(`select public.q2c_document($1,$2,$3) r`, [b.kind, b.no, b.revision ?? null])) };
    // round 2 delivery (202611300012): same calls as corporate-q2c; "send now" runs the real delivery workers via Deno
    case 'delivery': return one(`select public.q2c_delivery_overview() r`);
    case 'settingsSet': return one(`select public.q2c_settings_set($1::jsonb,$2) r`, [JSON.stringify(b.settings), BY]);
    case 'emailRequeue': return one(`select public.q2c_email_requeue($1,$2,$3) r`, [b.id, BY, b.to_email ?? null]);
    case 'erpRequeue': return one(`select public.q2c_erp_requeue($1,$2) r`, [b.id, BY]);
    case 'deliverNow': {
      const raw = execFileSync('deno', ['run', '-A', new URL('./q2c-deliver-cli.ts', import.meta.url).pathname], { env: { ...process.env, NO_COLOR: '1' }, maxBuffer: 1 << 24 }).toString().trim();
      const r = JSON.parse(raw.split('\n').pop());
      DELIVERED.push(...r.mails); return { email: r.email, erp: r.erp };
    }
  }
  throw new Error('Unknown action');
}

// ---- site + browser
const srv = spawn('python3', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], { cwd: process.env.SITE, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await ctx.route('**/functions/v1/corporate-q2c', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
  const h = req.headers(); let body = null; try { body = JSON.parse(req.postData() || '{}'); } catch {}
  try {
    const out = await api(body, h, req.postDataBuffer());
    if (out && out.__pdf) return route.fulfill({ status: 200, contentType: 'application/pdf', body: out.__pdf });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  } catch (e) { return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: String(e.message) }) }); }
});
await ctx.route('**/rest/v1/rpc/corporate_portal', async (route) => {
  const b = JSON.parse(route.request().postData()); route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(await one(`select public.corporate_portal($1) r`, [b.p_token])) });
});
await ctx.addInitScript(([tok]) => {
  sessionStorage.setItem('omsaze-admin-analytics', JSON.stringify({ token: 'e2e.admin', exp: Date.now() + 3600e3 }));
  if (location.pathname.endsWith('services.html')) sessionStorage.setItem('omsaze-company-session', JSON.stringify({ token: tok, exp: Date.now() + 3600e3 }));
}, [TOK]);
const admin = await ctx.newPage(); const company = await ctx.newPage();
const errors = []; for (const p of [admin, company]) p.on('pageerror', (e) => errors.push(e.message));
const A = 'http://127.0.0.1:8765/admin-q2c.html', C = 'http://127.0.0.1:8765/services.html';
const shot = async (p, n) => { await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); };
const openReq = async () => { await admin.goto(A); await admin.waitForSelector(`[data-ref="${REQ}"]`); await admin.click(`[data-ref="${REQ}"] summary`); };
const dialog = async (fill) => { await admin.waitForSelector('#q2cDialog[open]'); if (fill) await fill(); await admin.click('#q2cDlgForm button[value=ok]'); await admin.waitForSelector('#q2cDialog:not([open])', { state: 'attached' }); await admin.waitForSelector('.form-status.ok'); };
const expectDb = async (sql, want, label) => { const got = await one(sql, [REQ]); if (String(got) !== String(want)) throw new Error(`${label}: got ${got}, want ${want}`); step(`PASS ${label} (${got})`); };

// 084 ask + company answers
await openReq(); await admin.click('[data-act=ask]');
await dialog(() => admin.fill('#q2cDlgForm textarea[name=q]', 'Will the managers sit the test in Arabic or English?'));
await expectDb(`select status r from public.corporate_service_requests where reference=$1`, 'clarification', 'UI 084 admin asks: request waits for company');
await company.goto(C); await company.waitForSelector('.q2c-answer');
await shot(company, '01-company-question');
await company.fill('.q2c-answer textarea', 'English for all 50.'); await company.click('.q2c-answer button'); await company.waitForSelector('#q2cApp .form-status.ok');
await expectDb(`select status r from public.corporate_service_requests where reference=$1`, 'in_process', 'UI 084 company answers: request back in process');
// 085 create, 087 revise, send
await openReq(); await admin.click(`[data-ref="${REQ}"] [data-act=create]`); await dialog();
await openReq(); await shot(admin, '02-admin-draft-quotation');
await admin.click(`[data-ref="${REQ}"] [data-act=revise]`);
await dialog(async () => { await admin.fill('#q2cDlgForm input[name=disc_mindproof_manager]', '5'); await admin.fill('#q2cDlgForm input[name=why]', 'Volume discount'); });
await expectDb(`select q.total_minor r from public.corporate_quotations q join public.corporate_service_requests s on s.id=q.request_id where s.reference=$1 order by revision desc limit 1`, 40 * 1900 + 10 * 1800, 'UI 085/087 revision 2 with 5% MRS discount = USD 940.00');
await openReq(); await admin.click(`[data-ref="${REQ}"] [data-act=send]`); await dialog();
// 086 PDF download from the company side
await company.goto(C); await company.waitForSelector('[data-act=accept]'); await shot(company, '03-company-quotation-sent');
const [dl] = await Promise.all([company.waitForEvent('download'), company.click('[data-pdf=quotation]')]);
await dl.saveAs(`${OUT}/quotation-R2.pdf`); const head = fs.readFileSync(`${OUT}/quotation-R2.pdf`).subarray(0, 5).toString();
if (head !== '%PDF-') throw new Error('PDF download'); step('PASS UI 086 company downloads the quotation PDF (' + fs.statSync(`${OUT}/quotation-R2.pdf`).size + ' bytes)');
// 088 counteroffer -> admin accepts -> R3 sent
await company.fill('[data-cp=mindproof_manager]', '17.50'); await company.click('[data-act=counter]'); await company.waitForSelector('#q2cApp .form-status.ok');
await expectDb(`select q.status r from public.corporate_quotations q join public.corporate_service_requests s on s.id=q.request_id where s.reference=$1 order by revision desc limit 1`, 'countered', 'UI 088 company counteroffer USD 17.50');
await openReq(); await shot(admin, '04-admin-counteroffer');
await admin.click(`[data-ref="${REQ}"] [data-act=counterAccept]`); await dialog();
await openReq(); await admin.click(`[data-ref="${REQ}"] [data-act=send]`); await dialog();
// 089/090 accept
await company.goto(C); await company.waitForSelector('[data-act=accept]');
await company.click('[data-act=accept]'); await company.fill('.q2c-accept [name=sn]', 'Mona Adel'); await company.fill('.q2c-accept [name=st]', 'HR Director');
await company.click('[data-act=accept]'); await company.waitForSelector('#q2cApp .form-status.ok');
await expectDb(`select count(*) r from public.corporate_agreed_prices a join public.corporate_service_requests s on s.id=a.request_id where s.reference=$1 and a.unit_minor in (1750,1800)`, 2, 'UI 089/090 accepted R3, 2 agreed prices locked (MRS 17.50, Cognitive 18.00)');
// 091 PO upload (mismatched amount first) and 092 review
await company.waitForSelector('.q2c-po'); await shot(company, '05-company-accepted-po-form');
await company.fill('.q2c-po [name=po_number]', 'PO-55120'); await company.fill('.q2c-po [name=po_date]', new Date().toISOString().slice(0, 10));
await company.fill('.q2c-po [name=amount]', '900.00');
await company.setInputFiles('.q2c-po [name=file]', { name: 'PO-55120.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e purchase order') });
await company.click('.q2c-po button'); await company.waitForSelector('#q2cApp .form-status.err');
step('PASS UI 091 company uploads PO; amount mismatch shown to the company: ' + (await company.textContent('#q2cApp .form-status')).slice(0, 90));
await openReq(); await shot(admin, '06-admin-po-check-failed');
await admin.click(`[data-ref="${REQ}"] [data-act=poReject]`); await dialog(() => admin.fill('#q2cDlgForm input[name=n]', 'Amount must be USD 880.00'));
await company.goto(C); await company.waitForSelector('.q2c-po');
await company.fill('.q2c-po [name=po_number]', 'PO-55121'); await company.fill('.q2c-po [name=po_date]', new Date().toISOString().slice(0, 10));
await company.setInputFiles('.q2c-po [name=file]', { name: 'PO-55121.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e purchase order v2') });
await company.click('.q2c-po button'); await company.waitForSelector('#q2cApp .form-status.ok');
await openReq(); await admin.click(`[data-ref="${REQ}"] [data-act=poApprove]`); await dialog();
await expectDb(`select string_agg(po_number||':'||p.status, ',' order by p.id) r from public.corporate_purchase_orders p join public.corporate_service_requests s on s.id=p.request_id where s.reference=$1`, 'PO-55120:rejected,PO-55121:approved', 'UI 092 first PO rejected, corrected PO approved');
// 093/094 invoice + PDF
await openReq(); await admin.click(`[data-ref="${REQ}"] [data-act=invoice]`); await dialog();
await openReq(); const [dl2] = await Promise.all([admin.waitForEvent('download'), admin.click(`[data-ref="${REQ}"] [data-act=pdfi]`)]);
await dl2.saveAs(`${OUT}/invoice.pdf`); step('PASS UI 093/094 invoice issued from the agreed price, PDF downloaded (' + fs.statSync(`${OUT}/invoice.pdf`).size + ' bytes)');
await expectDb(`select i.total_minor r from public.corporate_invoices i join public.corporate_service_requests s on s.id=i.request_id where s.reference=$1`, 40 * 1750 + 10 * 1800, 'UI 093 invoice total = agreed USD 880.00');
// 099 partial payment, collections note; full payment opens the balance
await admin.click(`[data-ref="${REQ}"] [data-act=pay]`);
await dialog(async () => { await admin.fill('#q2cDlgForm input[name=amt]', '300'); await admin.fill('#q2cDlgForm input[name=ref]', 'NBE-0001'); });
await admin.click('[data-act=note]'); await dialog(() => admin.fill('#q2cDlgForm textarea[name=n]', 'AP confirmed the rest next week'));
await openReq(); await shot(admin, '07-admin-invoice-collections');
await admin.click(`[data-ref="${REQ}"] [data-act=pay]`);
await dialog(async () => { await admin.fill('#q2cDlgForm input[name=ref]', 'NBE-0002'); });
await expectDb(`select status r from public.corporate_service_requests where reference=$1`, 'paid', 'UI 099 full payment: request paid, seat balance open');
await company.goto(C); await company.waitForSelector('#q2cApp table'); await shot(company, '08-company-paid-invoice-and-balance');
await company.evaluate(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }); await company.waitForTimeout(300); await shot(company, '09-company-arabic');
await company.setViewportSize({ width: 390, height: 844 }); await shot(company, '10-company-phone');
// round 2: delivery section, send now (real workers, fake Resend), settings validation, resend
await admin.goto(A); await admin.waitForSelector('[data-act=deliverNow]');
const queued = await one(`select count(*)::int r from public.corporate_email_outbox where status = 'queued'`);
await admin.click('[data-act=deliverNow]'); await admin.waitForSelector('.form-status.ok');
const sentNote = await admin.textContent('.form-status.ok');
const { rows: mailRows } = await db.query(`select kind, doc_no, status, to_email, provider_id from public.corporate_email_outbox order by id`);
const sent = mailRows.filter((row) => row.status === 'sent');
const cancelled = mailRows.filter((row) => row.status === 'cancelled');
assert.match(sentNote, /Emails: 5 sent\b/);
assert.equal(queued, 6);
assert.equal(DELIVERED.length, sent.length);
assert.equal(mailRows.length, sent.length + cancelled.length, 'all email rows must be sent or cancelled');
assert.deepEqual(sent.map((row) => row.kind).sort(), [
  'invoice_issued', 'payment_received', 'payment_received', 'quotation_sent', 'request_received',
]);
assert.deepEqual(cancelled.map((row) => row.kind), ['quotation_sent']);
assert.match(cancelled[0].doc_no, /-R2$/);
assert.equal(cancelled[0].provider_id, null, 'the superseded quotation must not reach the provider');
assert.deepEqual(sent.map((row) => row.provider_id).sort(), DELIVERED.map((mail) => mail.id).sort());
for (const row of sent) {
  const mail = DELIVERED.find((candidate) => candidate.id === row.provider_id);
  assert.deepEqual(mail.to, [row.to_email]);
  if (row.kind === 'quotation_sent' || row.kind === 'invoice_issued') {
    assert.equal(mail.attachments.length, 1, `${row.kind} must carry one PDF`);
    const [attachment] = mail.attachments;
    assert.equal(attachment.filename, `OMSAZE-${row.doc_no}.pdf`);
    assert.ok(attachment.isPdf && attachment.bytes > 1000, `${row.kind} attachment must be a PDF`);
  } else {
    assert.deepEqual(mail.attachments, [], `${row.kind} must be sent without attachments`);
  }
}
step('PASS UI 083/086/094/095 email: one acknowledgment and two payment confirmations sent without attachments, current quotation and invoice sent with PDFs, stale quotation cancelled');
const erpRows = await one(`select string_agg(kind || ':' || status || ':' || coalesce(erp_ref, ''), ',' order by id) r from public.corporate_erp_outbox`);
if (!/^(\w+:sent:OMSAZE:SRQ-[^,]+,?)+$/.test(erpRows)) throw new Error('erp: ' + erpRows);
step('PASS UI 093 ERP: invoice and payments posted to the internal OMSAZE records (' + erpRows.split(',').length + ' messages)');
await admin.click('[data-act=settings]'); await admin.waitForSelector('#q2cDialog[open]');
await admin.selectOption('#q2cDlgForm select[name=mode]', 'webhook'); await admin.fill('#q2cDlgForm input[name=url]', 'https://10.0.0.5/erp');
await admin.click('#q2cDlgForm button[value=ok]'); await admin.waitForSelector('#q2cDlgForm .form-status.err');
const refused = (await admin.textContent('#q2cDlgForm .form-status.err')).trim();
await admin.fill('#q2cDlgForm input[name=url]', 'https://erp.example.com/omsaze'); await admin.click('#q2cDlgForm button[value=ok]');
await admin.waitForSelector('#q2cDialog:not([open])', { state: 'attached' }); await admin.waitForSelector('.form-status.ok');
await expectDb(`select erp_mode || ' ' || erp_url r from public.corporate_q2c_settings where $1::text is not null`, 'webhook https://erp.example.com/omsaze', 'UI 093 ERP destination set to an external https ERP; a private address was refused first ("' + refused + '")');
await admin.click('[data-act=emailRequeue]'); await dialog(() => admin.fill('#q2cDlgForm input[name=to]', 'finance@nile-e2e.example'));
await expectDb(`select status || ' ' || to_email r from public.corporate_email_outbox where $1::text is not null and status = 'queued'`, 'queued finance@nile-e2e.example', 'UI resend: admin queues an email again to a corrected address');
await admin.waitForTimeout(200); await shot(admin, '11-admin-delivery');
if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
step('PASS no JavaScript errors on either page');
fs.writeFileSync(`${OUT}/ui-e2e.txt`, log.join('\n') + '\nALL UI END-TO-END STEPS PASSED\n');
console.log('ALL UI END-TO-END STEPS PASSED');
await browser.close(); srv.kill(); await db.end();
