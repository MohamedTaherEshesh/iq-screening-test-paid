// OMS-DEV-084..100 edge function input checks and reminder mail (no network, no database).
import { Bad, counterInput, poFields, quoteInput, quoteNo, reminderMail, safeName, sha256Hex, sniffMime } from '../supabase/functions/corporate-q2c/validate.ts';
const throwsBad = (f: () => unknown, re: RegExp, m: string) => {
  try { f(); } catch (e) { if (e instanceof Bad && re.test(e.message)) return; throw new Error(`${m}: wrong error ${e}`); }
  throw new Error(`${m}: did not throw`);
};
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };

Deno.test('085/087 quotation input: only known shapes reach the database', () => {
  eq(quoteInput({ currency: 'EGP', valid_days: 30, lines: { mindproof_manager: { quantity: 40, unit_minor: 1800, discount_percent: 5 }, cognitive_manager: null } }, false),
     { currency: 'EGP', valid_days: 30, lines: { mindproof_manager: { quantity: 40, unit_minor: 1800, discount_percent: 5 }, cognitive_manager: null } }, 'clean input');
  throwsBad(() => quoteInput({ currency: 'BTC' }, false), /Currency/, 'currency');
  throwsBad(() => quoteInput({ lines: { 'DROP TABLE': {} } }, false), /Unknown item/, 'item code');
  throwsBad(() => quoteInput({ lines: { mindproof_manager: { unit_minor: 12.5 } } }, false), /Unit price/, 'fractional minor units');
  throwsBad(() => quoteInput({ lines: { mindproof_manager: { discount_percent: 120 } } }, false), /Discount/, 'discount');
  throwsBad(() => quoteInput({}, true), /reason is required/, 'revision reason');
  throwsBad(() => quoteInput({ valid_days: 0 }, false), /Validity/, 'validity');
});
Deno.test('088 counteroffer input', () => {
  eq(counterInput({ revision: 2, lines: { mindproof_manager: 1500 } }), { revision: 2, message: null, lines: { mindproof_manager: 1500 } }, 'ok');
  throwsBad(() => counterInput({ revision: 2, lines: {} }), /Proposed prices/, 'empty');
  throwsBad(() => counterInput({ revision: 2, lines: { mindproof_manager: -1 } }), /Proposed unit price/, 'negative');
  throwsBad(() => counterInput({ lines: { mindproof_manager: 1 } }), /Revision/, 'revision required');
});
Deno.test('091 PO file checks: magic bytes, name, fields, hash', async () => {
  eq(sniffMime(new TextEncoder().encode('%PDF-1.7 ...')), 'application/pdf', 'pdf');
  eq(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png', 'png');
  eq(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg', 'jpeg');
  eq(sniffMime(new TextEncoder().encode('MZ\x90\x00 exe renamed to .pdf')), null, 'exe refused even if named .pdf');
  eq(safeName('C:\\Users\\x\\..\\PO 7781 (final).pdf'), 'PO_7781_final_.pdf', 'path and spaces stripped');
  eq(safeName('../../etc/passwd'), 'passwd', 'traversal');
  eq(poFields({ po_number: 'PO-7781', po_date: '2026-11-30', amount_minor: '87000', currency: 'USD' }), { po_number: 'PO-7781', po_date: '2026-11-30', amount_minor: 87000, currency: 'USD' }, 'fields');
  throwsBad(() => poFields({ po_number: 'PO;drop', po_date: '2026-11-30', amount_minor: '1', currency: 'USD' }), /PO number/, 'po number chars');
  throwsBad(() => poFields({ po_number: 'PO-1', po_date: '30/11/2026', amount_minor: '1', currency: 'USD' }), /YYYY-MM-DD/, 'date');
  throwsBad(() => poFields({ po_number: 'PO-1', po_date: '2026-11-30', amount_minor: '870.00', currency: 'USD' }), /minor units/, 'amount');
  eq(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'sha256');
  throwsBad(() => quoteNo('QTN-1; select'), /Unknown quotation/, 'quote no');
});
Deno.test('100 reminder mail: bilingual, escaped, stage wording', () => {
  const m = reminderMail({ stage: 'overdue_7', invoice_no: 'INV-2026-000001', company_name: 'A <b>Co</b>', due_date: '2026-11-20', amount: 'USD 570.00', language: 'en' });
  eq(m.subject, 'Payment overdue: invoice INV-2026-000001', 'subject');
  if (!m.html.includes('A &lt;b&gt;Co&lt;/b&gt;') || m.html.includes('<b>Co')) throw new Error('company name not escaped');
  if (!m.html.includes('dir="rtl"') || !m.html.includes('USD 570.00')) throw new Error('arabic part or amount missing');
  eq(reminderMail({ stage: 'due_soon', invoice_no: 'INV-2026-000002', company_name: 'B', due_date: '2026-12-03', amount: 'EGP 1.00', language: 'ar' }).subject,
     'Payment reminder: invoice INV-2026-000002 is due on 2026-12-03', 'due soon');
});
