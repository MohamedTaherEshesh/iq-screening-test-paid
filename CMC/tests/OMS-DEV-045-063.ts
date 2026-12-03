// OMS-DEV-045 + OMS-DEV-063 test script. Run from the repo root:
//   bash CMC/tests/OMS-DEV-045-063.sh
// Renders the report (EN + AR) and certificate (EN + AR) from BOTH functions' _shared copies with
// synthetic data, in plain Deno (no --unsafe-proto), and checks page counts and signatures.
// No network, no database, no email.
import { PDFDocument, PDFName } from 'npm:pdf-lib@1.17.1';
const out = Deno.args[0] ?? '/tmp/oms-dev-045-063';
const unavailableOut = out + '/verification-unavailable';
await Deno.mkdir(unavailableOut, { recursive: true });
let fails = 0;
const ok = (cond: boolean, msg: string) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const ds = [
  { domain: 'numerical', correct: 8, attempted: 9, skipped: 1, total: 10 },
  { domain: 'analytical', correct: 3, attempted: 8, skipped: 2, total: 10 },
  { domain: 'visual', correct: 6, attempted: 10, skipped: 0, total: 10 },
  { domain: 'spatial', correct: 2, attempted: 5, skipped: 5, total: 10 },
  { domain: 'logical', correct: 9, attempted: 10, skipped: 0, total: 10 },
  { domain: 'linguistic', correct: 5, attempted: 9, skipped: 1, total: 10 },
  { domain: 'creative', correct: 4, attempted: 7, skipped: 3, total: 10 },
];
const sum = (k: 'correct' | 'attempted' | 'skipped' | 'total') => ds.reduce((s, x) => s + x[k], 0);
const code = 'MP-ABCD-EFGH-JKLM', url = 'https://staging.omsaze.com/verify.html?c=' + code;
const reportCode = 'RP-ABCD-EFGH-JKLM-NPQR';
const ucs = 'university-cognitive-skills';
const ucsNames = { en: 'University Cognitive Skills (UCS)', ar: 'المهارات المعرفية للجامعات (UCS)' };
// Image sizes of the embedded signatures (brand-assets.ts): EN 700x273, AR 700x414.
// Only images actually placed on a page count (loadBrand embeds both signatures; unused ones are not drawn).
async function imageSizes(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const sizes: string[] = [];
  for (const page of doc.getPages()) {
    const xo = (page.node.Resources() as any)?.lookup(PDFName.of('XObject'));
    if (!xo) continue;
    for (const key of xo.keys()) {
      const dict = (xo.lookup(key) as any)?.dict;
      if (dict && String(dict.get(PDFName.of('Subtype'))) === '/Image') sizes.push(`${dict.get(PDFName.of('Width'))}x${dict.get(PDFName.of('Height'))}`);
    }
  }
  return sizes;
}
for (const fn of ['exam-payment', 'exam-payment-webhook']) {
  const { renderReportPdfForTest, renderReportSummaryForTest } = await import(`../../supabase/functions/${fn}/_shared/report-mail.ts`);
  const { certificatePdfBytes } = await import(`../../supabase/functions/${fn}/_shared/certificate.ts`);
  for (const lang of ['en', 'ar'] as const) {
    const name = lang === 'ar' ? 'متقدم تجريبي' : 'Test Candidate';
    const reportData = {
      email: 'x@example.com', name, runId: '7f3c2a10-0000-4000-8000-000000000001',
      correct: sum('correct'), total: sum('total'), attempted: sum('attempted'), skipped: sum('skipped'),
      submittedAt: '2026-11-29T18:00:00Z', domainStats: ds, certificateBytes: new Uint8Array(),
      lang, examTag: ucs, verifyCode: reportCode,
      verifyUrl: 'https://dev.omsaze.com/verify.html?c=' + reportCode,
    };
    ok(renderReportSummaryForTest(reportData).includes(ucsNames[lang]), `${fn} ${lang} uses the approved UCS name in email`);
    let cert: Uint8Array | null = null, rep: Uint8Array | null = null;
    try { cert = await certificatePdfBytes({ name, date: '2026-11-29', correct: reportData.correct, total: reportData.total, pctl: 0, iq: 0, lang, verifyCode: code, verifyUrl: url, examTag: ucs }); } catch (e) { console.log(String(e)); }
    ok(!!cert, `${fn} ${lang} UCS certificate renders in default Deno (045)`);
    try { rep = await renderReportPdfForTest(reportData); } catch (e) { console.log(String(e)); }
    ok(!!rep, `${fn} ${lang} UCS report renders (063)`);
    if (cert) {
      await Deno.writeFile(`${out}/${fn}-ucs-cert-${lang}.pdf`, cert);
      const im = await imageSizes(cert);
      const want = lang === 'ar' ? '700x414' : '700x273', other = lang === 'ar' ? '700x273' : '700x414';
      ok(im.includes(want) && !im.includes(other), `${fn} ${lang} certificate has only the ${lang.toUpperCase()} signature (045)`);
    }
    if (rep) {
      await Deno.writeFile(`${out}/${fn}-ucs-report-${lang}.pdf`, rep);
      const n = (await PDFDocument.load(rep)).getPageCount();
      ok(n === 15, `${fn} ${lang} UCS report has ${n} pages, needs 15 (063)`);
      const im = await imageSizes(rep);
      const other = lang === 'ar' ? '700x273' : '700x414';
      ok(!im.includes(other), `${fn} ${lang} report has only the matching signature (045)`);
    }
  }
  // Long-content run: 8 weak domains must flow onto extra pages, never throw.
  const many = ['numerical', 'analytical', 'visual', 'spatial', 'logical', 'linguistic', 'creative', 'critical'].map(d => ({ domain: d, correct: 1, attempted: 4, skipped: 1, total: 5 }));
  let threw = false;
  try { await renderReportPdfForTest({ email: 'x@example.com', name: 'Long Case', runId: 'r2', correct: 8, total: 40, attempted: 32, skipped: 8, submittedAt: '2026-11-29T18:00:00Z', domainStats: many, certificateBytes: new Uint8Array(), lang: 'ar', examTag: null }); } catch (e) { threw = true; console.log(String(e)); }
  ok(!threw, `${fn} report with 8 weak domains and no verify code renders without overflow error`);
  // A mismatched verification pair must still render a report in both languages.
  for (const lang of ['en', 'ar'] as const) {
    const report = await renderReportPdfForTest({
      email: 'x@example.com',
      name: lang === 'ar' ? 'محمد طاهر' : 'Test Candidate',
      runId: '7f3c2a10-0000-4000-8000-000000000002',
      correct: sum('correct'),
      total: sum('total'),
      attempted: sum('attempted'),
      skipped: sum('skipped'),
      submittedAt: '2026-11-29T18:00:00Z',
      domainStats: ds,
      certificateBytes: new Uint8Array(),
      lang,
      examTag: 'university-iq-preparation',
      ...(lang === 'en' ? { verifyUrl: url } : { verifyCode: code }),
    });
    const n = (await PDFDocument.load(report)).getPageCount();
    ok(n === 15, `${fn} ${lang} report with incomplete verification metadata has 15 pages`);
    await Deno.writeFile(`${unavailableOut}/${fn}-report-${lang}.pdf`, report);
  }
  // 80-question University exam (OMS-MND-261129-10): 8 sections incl. critical thinking.
  const eighty = ['numerical', 'analytical', 'visual', 'spatial', 'logical', 'linguistic', 'creative', 'critical'].map((d, i) => ({ domain: d, correct: 2 + i, attempted: 9, skipped: 1, total: 10 }));
  const correct = eighty.reduce((result, s) => result + s.correct, 0);
  for (const lang of ['en', 'ar'] as const) {
    let b: Uint8Array | null = null, c: Uint8Array | null = null;
    try {
      b = await renderReportPdfForTest({ email: 'x@example.com', name: 'Eighty Case', runId: 'r80', correct, total: 80, attempted: 72, skipped: 8, submittedAt: '2026-11-29T18:00:00Z', domainStats: eighty, certificateBytes: new Uint8Array(), lang, examTag: 'university-iq-preparation', verifyCode: code, verifyUrl: url });
      c = await certificatePdfBytes({ name: 'Eighty Case', date: '2026-11-29', correct, total: 80, pctl: 0, iq: 0, lang, verifyCode: code, verifyUrl: url, examTag: 'university-iq-preparation' });
    } catch (e) { console.log(String(e)); }
    const n = b ? (await PDFDocument.load(b)).getPageCount() : 0;
    ok(!!b && !!c && n === 15, `${fn} ${lang} MRS 80-question / 8-domain report (${n} pages) and certificate render`);
    if (b && c) {
      await Deno.writeFile(`${out}/${fn}-mrs-report-${lang}.pdf`, b);
      await Deno.writeFile(`${out}/${fn}-mrs-cert-${lang}.pdf`, c);
    }
  }
}
console.log(fails ? `${fails} FAILED` : 'ALL TESTS PASSED');
Deno.exit(fails ? 1 : 0);
