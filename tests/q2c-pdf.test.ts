// OMS-DEV-086 / OMS-DEV-094: quotation and invoice PDFs built from real q2c_document output (fixtures exported from the
// throwaway-database test run). Run: deno test -A tests/q2c-pdf.test.ts   (writes PDFs to $Q2C_PDF_OUT when set)
import { PDFDocument } from 'npm:pdf-lib@1.17.1';
import { money, q2cPdf } from '../supabase/functions/corporate-q2c/q2c-pdf.ts';

const docs = JSON.parse(await Deno.readTextFile(new URL('./fixtures/q2c-documents.json', import.meta.url)));
const out = Deno.env.get('Q2C_PDF_OUT');
const eq = (a: unknown, b: unknown, m: string) => { if (a !== b) throw new Error(`${m}: ${a} !== ${b}`); };

Deno.test('money formats minor units without float drift', () => {
  eq(money(87000, 'USD'), 'USD 870.00', 'usd');
  eq(money(427500, 'EGP'), 'EGP 4,275.00', 'egp thousands');
  eq(money(5, 'SAR'), 'SAR 0.05', 'cents');
  eq(money(123456789, 'USD'), 'USD 1,234,567.89', 'millions');
});

for (const [name, doc] of Object.entries(docs) as [string, any][]) {
  Deno.test(`PDF ${name} builds, is a valid one-page A4 PDF with title and metadata`, async () => {
    const bytes = await q2cPdf(doc);
    eq(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-', 'header');
    const p = await PDFDocument.load(bytes);
    eq(p.getPageCount(), 1, 'pages');
    const { width, height } = p.getPage(0).getSize();
    eq(Math.round(width), 595, 'A4 width'); eq(Math.round(height), 842, 'A4 height');
    const no = doc.kind === 'quotation' ? `${doc.quotation.quote_no}-R${doc.quotation.revision}` : doc.invoice.invoice_no;
    eq(p.getTitle(), `OMSAZE ${doc.kind === 'quotation' ? 'Quotation' : 'Invoice'} ${no}`, 'title');
    if (bytes.length < 20000 || bytes.length > 2_000_000) throw new Error('unexpected size ' + bytes.length);
    if (out) await Deno.writeFile(`${out}/${name}.pdf`, bytes);
  });
}

Deno.test('unknown document kind is refused', async () => {
  let ok = false; try { await q2cPdf({ kind: 'receipt' }); } catch { ok = true; }
  eq(ok, true, 'refused');
});
