// Input checks for corporate-q2c. Every value is checked here and again in the database (which does all arithmetic).
export class Bad extends Error {}
const REF = /^SRQ-[0-9]{6}-[0-9A-F]{5}$/;
const QNO = /^QTN-[0-9]{6}-[0-9A-F]{5}$/;
const INV = /^INV-[0-9]{4}-[0-9]{6}$/;
const ITEM = /^[a-z_]{3,40}$/;
const CUR = /^(USD|EGP|SAR)$/;

export const text = (v: unknown, max: number, field: string, required = true): string | null => {
  if (v === undefined || v === null || v === '') { if (required) throw new Bad(`${field} is required`); return null; }
  if (typeof v !== 'string') throw new Bad(`${field} must be text`);
  const t = v.trim();
  if (required && !t) throw new Bad(`${field} is required`);
  if (t.length > max) throw new Bad(`${field} is too long (max ${max})`);
  return t || null;
};
const int = (v: unknown, min: number, max: number, field: string): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new Bad(`${field} must be a whole number ${min} to ${max}`);
  return v;
};
export const reference = (v: unknown) => { if (typeof v !== 'string' || !REF.test(v)) throw new Bad('Unknown request'); return v; };
export const quoteNo = (v: unknown) => { if (typeof v !== 'string' || !QNO.test(v)) throw new Bad('Unknown quotation'); return v; };
export const invoiceNo = (v: unknown) => { if (typeof v !== 'string' || !INV.test(v)) throw new Bad('Unknown invoice'); return v; };
export const revision = (v: unknown) => int(v, 1, 50, 'Revision');
export const id = (v: unknown, field = 'id') => int(v, 1, Number.MAX_SAFE_INTEGER, field);
// OMS-MND-261201-21..23
export const email = (v: unknown, field: string) => {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(t) || t.length > 200) throw new Bad(`${field} is not valid`);
  return t;
};
export const itemCode = (v: unknown) => { if (typeof v !== 'string' || !/^[a-z][a-z0-9_]{1,40}$/.test(v)) throw new Bad('Unknown assessment'); return v; };
export const inviteCode = (v: unknown) => {
  const t = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!/^[A-HJ-NP-Z2-9]{10}$/.test(t)) throw new Bad('Unknown invitation'); return t;
};

/** Quotation create/revise body -> the jsonb the database expects. Unit prices are minor units (cents/piasters). */
export function quoteInput(b: Record<string, unknown>, revise: boolean): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (b.currency !== undefined) { if (typeof b.currency !== 'string' || !CUR.test(b.currency)) throw new Bad('Currency must be USD, EGP or SAR'); p.currency = b.currency; }
  if (b.valid_days !== undefined) p.valid_days = int(b.valid_days, 1, 180, 'Validity days');
  if (b.payment_terms_days !== undefined) p.payment_terms_days = int(b.payment_terms_days, 0, 180, 'Payment terms');
  if (b.tax_percent !== undefined) { if (typeof b.tax_percent !== 'number' || b.tax_percent < 0 || b.tax_percent > 50) throw new Bad('Tax must be 0 to 50 percent'); p.tax_percent = b.tax_percent; }
  if (b.notes !== undefined) p.notes = text(b.notes, 2000, 'Notes', false);
  if (revise) { p.reason = text(b.reason, 500, 'Revision reason'); if (b.reopen === true) p.reopen = true; }
  if (b.lines !== undefined) {
    if (!b.lines || typeof b.lines !== 'object' || Array.isArray(b.lines)) throw new Bad('Lines must be an object');
    const lines: Record<string, unknown> = {};
    const entries = Object.entries(b.lines as Record<string, unknown>);
    if (entries.length > 40) throw new Bad('Too many lines');
    for (const [k, v] of entries) {
      if (!ITEM.test(k)) throw new Bad('Unknown item');
      if (v === null) { lines[k] = null; continue; }
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad('Line must be an object');
      const l = v as Record<string, unknown>; const o: Record<string, unknown> = {};
      if (l.quantity !== undefined) o.quantity = int(l.quantity, 0, 1000000, 'Quantity');
      if (l.unit_minor !== undefined) o.unit_minor = int(l.unit_minor, 0, 100000000, 'Unit price');
      if (l.discount_percent !== undefined) { if (typeof l.discount_percent !== 'number' || l.discount_percent < 0 || l.discount_percent > 100) throw new Bad('Discount must be 0 to 100'); o.discount_percent = l.discount_percent; }
      if (l.reprice === true) o.reprice = true;
      lines[k] = o;
    }
    p.lines = lines;
  }
  return p;
}

/** Company counteroffer: {revision, message, lines: {item: unit_minor}}. */
export function counterInput(b: Record<string, unknown>): Record<string, unknown> {
  const lines = b.lines;
  if (!lines || typeof lines !== 'object' || Array.isArray(lines) || !Object.keys(lines).length) throw new Bad('Proposed prices required');
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(lines as Record<string, unknown>)) { if (!ITEM.test(k)) throw new Bad('Unknown item'); out[k] = int(v, 0, 100000000, 'Proposed unit price'); }
  return { revision: revision(b.revision), message: text(b.message, 4000, 'Message', false), lines: out };
}

// ---- purchase order file
export const PO_MAX_BYTES = 10 * 1024 * 1024;
export function sniffMime(bytes: Uint8Array): 'application/pdf' | 'image/png' | 'image/jpeg' | null {
  if (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}
export function safeName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'po';
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(-120);
  return clean || 'po';
}
export function poFields(f: Record<string, string>) {
  const po_number = text(f.po_number, 60, 'PO number')!;
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/#-]{0,59}$/.test(po_number)) throw new Bad('PO number may use letters, digits, space . _ / # -');
  const po_date = text(f.po_date, 10, 'PO date')!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(po_date) || Number.isNaN(Date.parse(po_date))) throw new Bad('PO date must be YYYY-MM-DD');
  // digits only: "870.00" must not be read as 870 minor units (= 8.70)
  const amount = /^[0-9]{1,12}$/.test(f.amount_minor ?? '') ? Number(f.amount_minor) : NaN;
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Bad('PO amount must be in minor units (e.g. 87000 for 870.00)');
  if (!CUR.test(f.currency ?? '')) throw new Bad('Currency must be USD, EGP or SAR');
  return { po_number, po_date, amount_minor: amount, currency: f.currency };
}
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Reminder email text (EN/AR) for OMS-DEV-100. Amounts come from the database already formatted by money(). */
export function reminderMail(r: { stage: string; invoice_no: string; company_name: string; due_date: string; amount: string; language: string }) {
  const overdue = r.stage !== 'due_soon';
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const subject = overdue ? `Payment overdue: invoice ${r.invoice_no}` : `Payment reminder: invoice ${r.invoice_no} is due on ${r.due_date}`;
  const en = overdue
    ? `Invoice ${esc(r.invoice_no)} for ${esc(r.amount)} was due on ${esc(r.due_date)} and is still open. Please arrange payment, or reply with the expected payment date.`
    : `This is a friendly reminder that invoice ${esc(r.invoice_no)} for ${esc(r.amount)} is due on ${esc(r.due_date)}.`;
  const ar = overdue
    ? `الفاتورة ${esc(r.invoice_no)} بمبلغ ${esc(r.amount)} كان موعد استحقاقها ${esc(r.due_date)} ولم تُسدَّد بعد. يرجى ترتيب السداد أو إفادتنا بموعد السداد المتوقع.`
    : `نذكّركم بأن الفاتورة ${esc(r.invoice_no)} بمبلغ ${esc(r.amount)} تستحق في ${esc(r.due_date)}.`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;max-width:560px">
<p>Dear ${esc(r.company_name)},</p><p>${en}</p><p>If you have already paid, please ignore this message.</p>
<hr style="border:0;border-top:1px solid #d7b56d"><div dir="rtl" style="text-align:right"><p>السادة ${esc(r.company_name)}،</p><p>${ar}</p><p>إذا كنتم قد سددتم بالفعل، يرجى تجاهل هذه الرسالة.</p></div>
<p style="color:#5b6b7b">OMSAZE Customer Service Team</p></div>`;
  return { subject, html };
}
