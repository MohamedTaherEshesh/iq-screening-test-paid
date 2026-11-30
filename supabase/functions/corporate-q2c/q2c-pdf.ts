// OMS-DEV-086 professional quotation PDF and OMS-DEV-094 professional invoice PDF.
// Input is the JSON from the database function q2c_document (or corporate_document for a company), so the PDF never
// computes an amount: every number printed is a stored value. Bilingual labels (English, Arabic), OMSAZE brand fonts,
// logo and navy/gold palette from the same embedded assets as the certificate (no network fetch).
import './_shared/proto-shim.ts'; // must load before fontkit (Arabic shaping under Deno 2, OMS-DEV-045)
import { PDFDocument, degrees } from 'npm:pdf-lib@1.17.1';
import { loadBrand, OMS } from './_shared/omsaze-pdf-brand.ts';
import { hasArabic, loadArabicFonts, visualAr } from './_shared/rtl-pdf.ts';

type Json = Record<string, any>;
const W = 595.28, H = 841.89, M = 42;

export function money(minor: number | string | null | undefined, cur: string): string {
  const n = Number(minor ?? 0);
  const neg = n < 0;
  const abs = Math.abs(Math.round(n));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${cur} ${whole}.${String(abs % 100).padStart(2, '0')}`;
}
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '-');

export async function q2cPdf(doc: Json): Promise<Uint8Array> {
  if (!doc || (doc.kind !== 'quotation' && doc.kind !== 'invoice')) throw new Error('Unknown document');
  const pdf = await PDFDocument.create();
  const b = await loadBrand(pdf);
  const ar = await loadArabicFonts(pdf);
  const isQ = doc.kind === 'quotation';
  const q: Json = isQ ? doc.quotation : {};
  const inv: Json = isQ ? {} : doc.invoice;
  const cur: string = isQ ? q.currency : inv.currency;
  const number = isQ ? `${q.quote_no}-R${q.revision}` : inv.invoice_no;
  pdf.setTitle(`OMSAZE ${isQ ? 'Quotation' : 'Invoice'} ${number}`);
  pdf.setAuthor('OMSAZE'); pdf.setCreator('OMSAZE corporate-q2c'); pdf.setProducer('OMSAZE');

  let page = pdf.addPage([W, H]);
  let y = H;
  const text = (s: string, x: number, yy: number, size = 9.5, font = b.font, color = OMS.INK) => {
    const t = String(s ?? '');
    if (hasArabic(t)) page.drawText(visualAr(t), { x, y: yy, size, font: font === b.font ? ar.font : ar.bold, color });
    else page.drawText(t, { x, y: yy, size, font, color });
  };
  const right = (s: string, xr: number, yy: number, size = 9.5, font = b.font, color = OMS.INK) => {
    const t = String(s ?? '');
    const f = hasArabic(t) ? (font === b.font ? ar.font : ar.bold) : font;
    const w = f.widthOfTextAtSize(hasArabic(t) ? visualAr(t) : t, size);
    text(t, xr - w, yy, size, font, color);
  };
  const wrap = (s: string, width: number, size: number, font = b.font): string[] => {
    const words = String(s ?? '').split(/\s+/); const out: string[] = []; let line = '';
    for (const w of words) {
      const tryLine = line ? line + ' ' + w : w;
      const f = hasArabic(tryLine) ? ar.font : font;
      if (f.widthOfTextAtSize(tryLine, size) > width && line) { out.push(line); line = w; } else line = tryLine;
    }
    if (line) out.push(line);
    return out;
  };

  // ---- header band
  const header = () => {
    page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: OMS.NAVY });
    page.drawRectangle({ x: 0, y: H - 95, width: W, height: 3, color: OMS.GOLD });
    const lw = 118, lh = lw * (b.logo.height / b.logo.width);
    page.drawRectangle({ x: M - 6, y: H - 46 - lh / 2 - 6, width: lw + 12, height: lh + 12, color: OMS.WHITE });
    page.drawImage(b.logo, { x: M, y: H - 46 - lh / 2, width: lw, height: lh });
    right(isQ ? 'QUOTATION' : 'INVOICE', W - M, H - 44, 22, b.displayX, OMS.WHITE);
    right(isQ ? 'عرض سعر' : 'فاتورة', W - M, H - 70, 14, b.bold, OMS.GOLD);
    y = H - 122;
  };
  header();

  // ---- status stamp
  const stamp = isQ ? ({ draft: 'DRAFT', superseded: 'SUPERSEDED', withdrawn: 'WITHDRAWN', expired: 'EXPIRED', declined: 'DECLINED' } as Json)[q.status]
                    : ({ paid: 'PAID', void: 'VOID' } as Json)[inv.status];
  if (stamp) {
    page.drawText(stamp, { x: 150, y: 330, size: 78, font: b.displayX, color: inv.status === 'paid' ? OMS.BLUE : OMS.GOLD, rotate: degrees(30), opacity: 0.13 });
  }

  // ---- document facts (left) and bill-to (right)
  const facts: [string, string, string][] = isQ ? [
    ['Quotation no.', 'رقم العرض', number],
    ['Date', 'التاريخ', day(q.sent_at ?? q.created_at)],
    ['Valid until', 'صالح حتى', day(q.valid_until)],
    ['Service request', 'طلب الخدمة', doc.request],
    ['Payment terms', 'شروط الدفع', `${q.payment_terms_days} days from invoice`],
  ] : [
    ['Invoice no.', 'رقم الفاتورة', number],
    ['Issue date', 'تاريخ الإصدار', day(inv.issue_date)],
    ['Due date', 'تاريخ الاستحقاق', day(inv.due_date)],
    ['Quotation', 'عرض السعر', doc.quotation],
    ['Purchase order', 'أمر الشراء', doc.po_number ?? (inv.po_waiver_note ? 'Not required' : '-')],
    ['Service request', 'طلب الخدمة', doc.request],
  ];
  const top = y;
  for (const [en, a, v] of facts) {
    text(en, M, y, 8.5, b.bold, OMS.MUTED); text(a, M + 92, y, 8, b.font, OMS.MUTED);
    text(String(v ?? '-'), M + 150, y, 9.5, b.bold, OMS.INK); y -= 15;
  }
  const bill: Json = isQ ? doc.company : inv.bill_to;
  let by = top;
  const bx = 330;
  page.drawRectangle({ x: bx - 10, y: top - 92, width: W - M - bx + 10, height: 106, color: OMS.MIST });
  text('BILL TO', bx, by, 8.5, b.bold, OMS.GOLD_DARK); right('إلى', W - M - 6, by, 8.5, b.bold, OMS.GOLD_DARK); by -= 15;
  text(bill.company_name, bx, by, 11, b.bold, OMS.NAVY); by -= 14;
  const billLines = [
    bill.address && [bill.address, bill.city, bill.country].filter(Boolean).join(', '),
    bill.tax_no && `Tax no.: ${bill.tax_no}`,
    bill.reference && `Customer: ${bill.reference}`,
    (bill.contact_name || bill.email || bill.billing_email) && [bill.contact_name, bill.billing_email ?? bill.email].filter(Boolean).join(' · '),
  ].filter(Boolean) as string[];
  for (const l of billLines) for (const w of wrap(l, W - M - bx - 6, 8.5)) { text(w, bx, by, 8.5, b.font, OMS.INK); by -= 12; }
  y = Math.min(y, top - 100) - 14;

  // ---- lines table
  const cols = { no: M, desc: M + 22, qty: 340, unit: 420, disc: 468, amt: W - M };
  const tableHead = () => {
    page.drawRectangle({ x: M - 6, y: y - 6, width: W - 2 * M + 12, height: 22, color: OMS.NAVY });
    text('#', cols.no, y, 8.5, b.bold, OMS.WHITE); text('Description', cols.desc, y, 8.5, b.bold, OMS.WHITE); text('الوصف', cols.desc + 62, y, 8.5, b.bold, OMS.GOLD);
    right('Qty', cols.qty, y, 8.5, b.bold, OMS.WHITE); right(`Unit (${cur})`, cols.unit, y, 8.5, b.bold, OMS.WHITE);
    right('Disc.', cols.disc, y, 8.5, b.bold, OMS.WHITE); right(`Amount (${cur})`, cols.amt, y, 8.5, b.bold, OMS.WHITE);
    y -= 26;
  };
  tableHead();
  const lines: Json[] = isQ ? q.lines : inv.lines;
  const num = (minor: number) => money(minor, '').trim();
  lines.forEach((l, i) => {
    if (y < 190) { page = pdf.addPage([W, H]); header(); tableHead(); }
    if (i % 2 === 1) page.drawRectangle({ x: M - 6, y: y - 18, width: W - 2 * M + 12, height: 30, color: OMS.MIST });
    text(String(i + 1), cols.no, y, 9); text(l.name_en, cols.desc, y, 9, b.bold); text(l.name_ar, cols.desc, y - 12, 8.5, b.font, OMS.MUTED);
    right(String(l.quantity), cols.qty, y, 9); right(num(l.unit_minor), cols.unit, y, 9);
    right(Number(l.discount_percent) ? `${Number(l.discount_percent)}%` : '-', cols.disc, y, 9);
    right(num(l.line_total_minor), cols.amt, y, 9, b.bold);
    y -= 30;
  });
  page.drawLine({ start: { x: M - 6, y: y + 10 }, end: { x: W - M + 6, y: y + 10 }, thickness: 0.8, color: OMS.GOLD });

  // ---- totals
  const sub = isQ ? q.subtotal_minor : inv.subtotal_minor;
  const tax = isQ ? q.tax_minor : inv.tax_minor;
  const taxP = Number(isQ ? q.tax_percent : inv.tax_percent);
  const total = isQ ? q.total_minor : inv.total_minor;
  const disc = isQ ? q.discount_minor : (Number(inv.subtotal_minor) - (Number(inv.total_minor) - Number(inv.tax_minor)));
  const tl = 360;
  const totalsTop = y - 4;
  const row = (en: string, a: string, v: string, bold = false) => {
    text(en, tl, y, 9, bold ? b.bold : b.font); text(a, tl + 72, y, 8, b.font, OMS.MUTED); right(v, W - M, y, bold ? 10.5 : 9, bold ? b.bold : b.font); y -= 15;
  };
  y -= 4;
  row('Subtotal', 'المجموع', money(sub, cur));
  if (Number(disc)) row('Discount', 'الخصم', '-' + money(disc, cur));
  row(`Tax ${taxP}%`, 'الضريبة', money(tax, cur));
  y -= 5;
  page.drawRectangle({ x: tl - 8, y: y - 7, width: W - M - tl + 14, height: 22, color: OMS.NAVY });
  text(isQ ? 'Total' : 'Total due', tl, y, 10, b.bold, OMS.WHITE); text('الإجمالي', tl + 72, y, 9, b.bold, OMS.GOLD);
  right(money(total, cur), W - M, y, 11, b.bold, OMS.WHITE); y -= 26;
  if (!isQ) {
    const pays: Json[] = doc.payments ?? [];
    for (const p of pays) row(`Paid ${day(p.received_at)}`, String(p.method).replace('_', ' '), '-' + money(p.amount_minor, cur));
    if (pays.length) row('Balance due', 'المتبقي', money(Number(inv.total_minor) - Number(inv.paid_minor), cur), true);
  }

  // ---- terms and notes (left column under the table)
  let ty = totalsTop;
  const terms: string[] = [];
  if (isQ) {
    terms.push(`Prices in ${cur}. This quotation is valid until ${day(q.valid_until)}; acceptance after that date needs a new revision.`);
    if (q.fx?.rate) terms.push(`List prices converted at the Central Bank of Egypt ${q.fx.rate_kind} rate ${q.fx.rate} (${q.fx.from}/${q.fx.to}, published ${day(q.fx.effective_at)}). The accepted amount is fixed.`);
    terms.push(`Payment: ${q.payment_terms_days} days from invoice by bank transfer or online card payment. A purchase order for the exact total is requested after acceptance.`);
    terms.push('Assessment seats are valid for 12 months from payment.');
    if (q.revision > 1 && q.revision_reason) terms.push(`Revision ${q.revision}: ${q.revision_reason}`);
    if (q.notes) terms.push(`Notes: ${q.notes}`);
  } else {
    if (inv.status === 'paid') terms.push(`Paid in full on ${day(inv.paid_at)}. Thank you. Assessment seats are open and valid for 12 months.`);
    else if (inv.status === 'void') terms.push(`This invoice is void: ${inv.void_reason ?? ''}`);
    else {
      terms.push(`Please pay ${money(Number(inv.total_minor) - Number(inv.paid_minor), cur)} by ${day(inv.due_date)} quoting invoice ${number}.`);
      terms.push('Bank transfer or online card payment. Seats open automatically when the invoice is paid in full and stay valid for 12 months.');
    }
    if (inv.po_waiver_note) terms.push(`No purchase order required: ${inv.po_waiver_note}`);
  }
  text(isQ ? 'TERMS' : 'PAYMENT', M, ty, 8.5, b.bold, OMS.GOLD_DARK); text(isQ ? 'الشروط' : 'الدفع', M + 60, ty, 8.5, b.bold, OMS.GOLD_DARK); ty -= 14;
  for (const t of terms) for (const w of wrap(t, tl - M - 30, 8)) { text(w, M, ty, 8, b.font, OMS.INK); ty -= 11; }

  // ---- acceptance block (quotation) / signature
  const sy = Math.min(ty, y) - 24;
  if (isQ && q.status === 'accepted') {
    page.drawRectangle({ x: M - 6, y: sy - 34, width: W - 2 * M + 12, height: 44, color: OMS.MIST });
    text('ACCEPTED', M, sy, 9, b.bold, OMS.BLUE); text('تم القبول', M + 62, sy, 9, b.bold, OMS.BLUE);
    text(`${String(q.decided_by ?? '').replace(/^company:/, '')} on ${day(q.decided_at)}. Agreed prices locked.`, M, sy - 13, 8.5);
    if (doc.agreed?.lock_hash) text(`Lock reference (SHA-256): ${doc.agreed.lock_hash}`, M, sy - 25, 6.5, b.font, OMS.MUTED);
  } else if (b.signatureEn) {
    const sw = 110, sh = sw * (b.signatureEn.height / b.signatureEn.width);
    text('For OMSAZE', M, sy + 4, 8, b.bold, OMS.GOLD_DARK);
    page.drawImage(b.signatureEn, { x: M, y: sy - sh - 2, width: sw, height: sh }); // image carries name and title
  }

  // ---- footer on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.6, color: OMS.GOLD });
    p.drawText('OMSAZE · omsaze.com', { x: M, y: 27, size: 7.5, font: b.font, color: OMS.MUTED });
    const pn = `${number} · page ${i + 1} of ${pages.length}`;
    p.drawText(pn, { x: W - M - b.font.widthOfTextAtSize(pn, 7.5), y: 27, size: 7.5, font: b.font, color: OMS.MUTED });
  });
  return await pdf.save();
}
