// OMSAZE development candidate: print-ready completion record, not a validated IQ credential.
// A4 landscape, OMSAZE identity: Next Rise logo, navy and gold, Manrope + Source Sans 3,
// with the owner's signatures (Arabic and English). Layout follows the owner's design of 2026-12-07:
// MINDPROOF ASSESSMENT lockup top left, OMSAZE top right, the verification QR in the bottom corner
// opposite the signature, a light score box and a faint watermark.
import { PDFDocument, degrees, rgb } from 'npm:pdf-lib@1.17.1';
import { winAnsiSafe } from './brand.ts';
import { loadBrand, OMS, SIGNER } from './omsaze-pdf-brand.ts';
import { hasArabic, loadArabicFonts, mirrorPage } from './rtl-pdf.ts';
import qrcode from 'npm:qrcode-generator@1.4.4';
import { examName } from './exam-names.ts';

// lang 'ar' gives an Arabic, right-to-left certificate (OMS-MND-261126-01). English stays the default.
// verifyCode/verifyUrl (OMS-MND-261126-04) add a QR code that opens the public verification page.
// sample marks a specimen render: it carries the SAMPLE footer instead of the legal line, so a specimen
// can be shared without reading as a real record.
export type CertData = { name: string; candidateNo?: string | null; nameAr?: string; date: string; correct: number; total: number; pctl: number; iq: number; lang?: 'en' | 'ar'; verifyCode?: string; verifyUrl?: string; examTag?: string | null; sample?: boolean };

// Arabic certificate copy. The exam is named in Arabic and the Latin exam code (MRS) is left out of the
// sentence, because the owner's rule is that an Arabic certificate carries no Latin words; the code
// still travels in the verification ID under the QR.
const CERT_EXAM_AR: Record<string, string> = {
  'university-iq-preparation': 'مؤشر الاستدلال — التعليم الجامعي وما بعد الجامعي',
  'university-cognitive-skills': 'التقييم المعرفي — التعليم الجامعي وما بعد الجامعي',
};
// The line under the title, as in the owner's design: the assessment and its level.
const CERT_SUBTITLE: Record<string, { en: string; ar: string }> = {
  'university-iq-preparation': { en: 'MindProof Reasoning Score · Tertiary Education level', ar: 'تقييم مؤشر الاستدلال · التعليم الجامعي وما بعد الجامعي' },
  'university-cognitive-skills': { en: 'Cognitive Assessment · Tertiary Education level', ar: 'التقييم المعرفي · التعليم الجامعي وما بعد الجامعي' },
};
const AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

// The candidate typed the name in lower case and it printed that way, which reads as a system field
// leaking onto a certificate. Words the candidate capitalised are left exactly as typed; only an
// all-lower-case word gets its first letter raised. Arabic names are never touched.
function displayName(raw: string): string {
  const s = String(raw ?? '').trim();
  if (hasArabic(s)) return s;
  return s.replace(/(^|[\s'\u2019\-])([a-z\u00e0-\u00f6\u00f8-\u00ff])/g, (_m: string, pre: string, ch: string) => pre + ch.toUpperCase());
}

// Arabic counts one and two differently from three to ten.
function arabicQuestions(n: number): string {
  if (n === 1) return 'سؤال واحد';
  if (n === 2) return 'سؤالين';
  return n >= 3 && n <= 10 ? `${n} أسئلة` : `${n} سؤالاً`;
}

// "4 ديسمبر 2026" - an Arabic certificate dates itself in Arabic, not with an ISO string.
function arabicDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${AR_MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

// A completion certificate is never issued for a failing score (owner, 2026-12-04). The pass mark is the
// exam's own passing_percent from the admin exam settings; when the owner has not set one,
// CERT_PASS_PERCENT_DEFAULT applies.
export const CERT_PASS_PERCENT_DEFAULT = 50;
export function certificatePassMark(passingPercent?: number | null): number {
  const p = Number(passingPercent);
  return passingPercent != null && Number.isFinite(p) && p > 0 && p <= 100 ? p : CERT_PASS_PERCENT_DEFAULT;
}
export function certificateEligible(correct: number, total: number, passingPercent?: number | null): boolean {
  if (!Number.isInteger(correct) || !Number.isInteger(total) || total < 1 || correct < 0 || correct > total) return false;
  return (correct / total) * 100 >= certificatePassMark(passingPercent);
}

// The pass mark of the settings version this session was issued under (never a later version).
export async function sessionPassMark(db: any, session: { exam_tag?: string | null; settings_version?: number | null } | null): Promise<number | null> {
  if (!session?.exam_tag) return null;
  try {
    let q = db.from('exam_settings').select('passing_percent').eq('exam_tag', session.exam_tag);
    q = session.settings_version ? q.eq('version', session.settings_version) : q.order('version', { ascending: false }).limit(1);
    const { data } = await q.maybeSingle();
    return data?.passing_percent == null ? null : Number(data.passing_percent);
  } catch { return null; }
}

// The Arabic name is a later column (migration 202612070001). Read it on its own so a session row written
// before that migration, or a database that has not applied it yet, still renders the certificate.
export async function sessionArabicName(db: any, sessionId: string): Promise<string | null> {
  try {
    const { data } = await db.from('university_challenge_sessions').select('candidate_name_ar').eq('id', sessionId).maybeSingle();
    return (data as any)?.candidate_name_ar ?? null;
  } catch { return null; }
}

function wrapText(text: string, maxWidth: number, size: number, f: any): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (f.widthOfTextAtSize(test, size) > maxWidth && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function fitBox(img: any, maxW: number, maxH: number) {
  const s = Math.min(maxW / img.width, maxH / img.height);
  return { width: img.width * s, height: img.height * s };
}

export async function certificatePdfBytes(d: CertData): Promise<Uint8Array> {
  if (!d || typeof d.name !== 'string' || d.name.trim().length < 2 || d.name.length > 200) throw new Error('invalid candidate name');
  const date = d.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('invalid certificate date');
  const dateObj = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(dateObj.getTime()) || dateObj.toISOString().slice(0, 10) !== date) throw new Error('invalid certificate date');
  if (!Number.isInteger(d.total) || d.total < 1 || d.total > 500 || !Number.isInteger(d.correct) || d.correct < 0 || d.correct > d.total) throw new Error('invalid score');

  const ar = d.lang === 'ar';
  const arabicName = hasArabic(d.name);
  const name = arabicName ? d.name.trim() : winAnsiSafe(displayName(d.name));
  // Registration asks for the Arabic name as well, so the Arabic certificate prints it instead of a
  // transliteration. A session with none prints the name exactly as the candidate typed it.
  const nameAr = typeof d.nameAr === 'string' && hasArabic(d.nameAr) ? d.nameAr.trim() : null;
  const shownName = ar ? (nameAr ?? name) : name;
  const C = d.correct, N = d.total;
  const t = (en: string, arText: string) => (ar ? arText : en);

  const pdf = await PDFDocument.create();
  pdf.setTitle(t(`Certificate of Completion - ${shownName}`, `شهادة إتمام - ${shownName}`));
  pdf.setAuthor('OMSAZE Consulting');
  const brand = await loadBrand(pdf);
  const AR = ar || arabicName || d.sample ? await loadArabicFonts(pdf) : null;
  // In Arabic every text font is IBM Plex Sans Arabic (it also carries Latin letters and digits).
  const B = ar && AR ? { ...brand, font: AR.font, bold: AR.bold, display: AR.bold, displayX: AR.bold } : brand;
  const nameFont = hasArabic(shownName) && AR ? AR.bold : B.display;

  const W2 = 841.89, H2 = 595.28; // A4 landscape
  const rawPage = pdf.addPage([W2, H2]);
  const page: any = ar ? mirrorPage(rawPage, W2) : rawPage;
  // Everything below is placed in visual coordinates (measured from the left edge as the reader sees it).
  // X() converts to the drawing surface, so the Arabic page mirrors without a second layout.
  const X = (visualX: number, w: number) => (ar ? W2 - visualX - w : visualX);
  const inset = 22.68, inset2 = 6.24;
  const CREAM = rgb(250 / 255, 246 / 255, 236 / 255);
  page.drawRectangle({ x: inset, y: inset, width: W2 - 2 * inset, height: H2 - 2 * inset, borderColor: OMS.NAVY, borderWidth: 1.7 });
  page.drawRectangle({ x: inset + inset2, y: inset + inset2, width: W2 - 2 * (inset + inset2), height: H2 - 2 * (inset + inset2), borderColor: OMS.GOLD, borderWidth: 0.8 });

  function centerText(text: string, y: number, size: number, f: any, color: any) {
    const w = f.widthOfTextAtSize(text, size);
    page.drawText(text, { x: (W2 - w) / 2, y, size, font: f, color });
  }
  function centerParagraph(text: string, y: number, maxWidth: number, size: number, f: any, color: any, leading: number): number {
    const lines = wrapText(text, maxWidth, size, f);
    lines.forEach((l, i) => centerText(l, y - i * leading, size, f, color));
    return y - lines.length * leading;
  }

  // MindProof watermark is centered on the unmirrored surface behind the certificate text.
  const watermark = t('MINDPROOF', 'مايندبروف');
  const watermarkSize = 57;
  const watermarkAngle = 14;
  const watermarkWidth = B.displayX.widthOfTextAtSize(watermark, watermarkSize);
  const watermarkCenter = watermarkWidth / 2;
  const radians = watermarkAngle * Math.PI / 180;
  rawPage.drawText(watermark, {
    x: W2 / 2 - watermarkCenter * Math.cos(radians),
    y: H2 / 2 - 21 - watermarkCenter * Math.sin(radians),
    size: watermarkSize, font: B.displayX, rotate: degrees(watermarkAngle), color: OMS.NAVY, opacity: 0.055,
  });

  // Header: OMSAZE mark top right, MINDPROOF ASSESSMENT lockup top left, in both languages.
  const logoDims = B.logo.scale(40 / B.logo.height);
  const logoTop = H2 - inset - 26;
  const logoY = logoTop - logoDims.height;
  const logoX = W2 - inset - 34 - logoDims.width;
  page.drawImage(B.logo, { x: X(logoX, logoDims.width), y: logoY, width: logoDims.width, height: logoDims.height });
  const lockX = inset + 34, lockY = logoY + logoDims.height - 15;
  const w1 = B.displayX.widthOfTextAtSize('MINDPROOF', 15);
  page.drawText('MINDPROOF', { x: X(lockX, w1), y: lockY, size: 15, font: B.displayX, color: OMS.NAVY });
  const w2 = B.bold.widthOfTextAtSize('A S S E S S M E N T', 7.5);
  page.drawText('A S S E S S M E N T', { x: X(lockX, w2), y: lockY - 13, size: 7.5, font: B.bold, color: OMS.GOLD_DARK });

  // Verification QR (OMS-MND-261126-04). Drawn on the raw page, never mirrored, so it always scans.
  // Bottom corner opposite the signature: bottom left on an Arabic page, bottom right in English.
  const qsize = 78;
  const qx = ar ? inset + 34 : W2 - inset - 34 - qsize;
  const qy = 96;
  if (d.verifyUrl && d.verifyCode && /^https:\/\//.test(d.verifyUrl)) {
    const qr = qrcode(0, 'M'); qr.addData(d.verifyUrl); qr.make();
    const n = qr.getModuleCount(), cell = qsize / (n + 8);
    rawPage.drawRectangle({ x: qx - 4, y: qy - 4, width: qsize + 8, height: qsize + 8, color: OMS.WHITE });
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) rawPage.drawRectangle({ x: qx + (c + 4) * cell, y: qy + qsize - (r + 5) * cell, width: cell + 0.02, height: cell + 0.02, color: OMS.NAVY });
    }
    const codeW = brand.font.widthOfTextAtSize(d.verifyCode, 6.5);
    rawPage.drawText(d.verifyCode, { x: qx + (qsize - codeW) / 2, y: qy - 11, size: 6.5, font: brand.font, color: OMS.INK });
    const label = t('Scan to verify', 'امسح للتحقق');
    const lw = B.font.widthOfTextAtSize(label, 7);
    page.drawText(label, { x: X(qx + (qsize - lw) / 2, lw), y: qy - 22, size: 7, font: B.font, color: OMS.MUTED });
  }

  if (d.candidateNo) {
    const width = brand.font.widthOfTextAtSize(d.candidateNo, 7.5);
    rawPage.drawText(d.candidateNo, {
      x: qx + (qsize - width) / 2, y: qy - 34, size: 7.5, font: brand.font, color: OMS.INK,
    });
  }

  // Title and the assessment line
  centerText(t('Certificate of Completion', 'شهادة إتمام'), 468, 34, B.displayX, OMS.NAVY);
  const sub = CERT_SUBTITLE[d.examTag ?? ''] ?? { en: examName(d.examTag, 'en'), ar: 'التقييم المعرفي · التعليم الجامعي وما بعد الجامعي' };
  centerText(ar ? sub.ar : sub.en, 440, 12.5, B.font, OMS.MUTED);

  // Company line, name, rule
  centerText(t('OMSAZE certifies that', 'تشهد OMSAZE للتقنية الرقمية بأن'), 400, 13, B.font, OMS.INK);
  centerText(shownName, 356, 28, nameFont, OMS.NAVY);
  const nameW = nameFont.widthOfTextAtSize(shownName, 28);
  const ruleW = Math.min(nameW + 60, 520);
  page.drawLine({ start: { x: (W2 - ruleW) / 2, y: 344 }, end: { x: (W2 + ruleW) / 2, y: 344 }, thickness: 1, color: OMS.GOLD });

  // The three sentence lines, one idea per line as in the owner's design.
  centerText(t(`has completed ${examName(d.examTag, 'en')}`, `قد أتم تقييم ${(d.examTag && CERT_EXAM_AR[d.examTag]) || 'التقييم المعرفي'}`), 306, 13, B.font, OMS.INK);
  centerText(t(`on ${date}`, `بتاريخ ${arabicDate(date)}`), 284, 13, B.font, OMS.INK);
  centerText(t(`answering ${C} of ${N} questions correctly`, `بإجابة صحيحة على ${arabicQuestions(C)} من أصل ${arabicQuestions(N)}`), 262, 13, B.font, OMS.INK);

  // Light score box
  const boxW = 230, boxH = 46, boxY = 192;
  page.drawRectangle({ x: X((W2 - boxW) / 2, boxW), y: boxY, width: boxW, height: boxH, color: CREAM, borderColor: OMS.GOLD, borderWidth: 0.8 });
  centerText(t(`Score: ${C} of ${N}`, `الدرجة: ${C} من ${N}`), boxY + 16, 15, B.bold, OMS.NAVY);

  // Signature: the name only. The owner ruled out any position title (2026-12-04), and the title the
  // engine used to print (Founder & CEO) contradicted the site (Founder and Managing Director).
  // Handwriting only: the full signature files have the old title baked into the pixels.
  const sig1 = ar ? B.signatureArCert : B.signatureEnCert;
  const sigX = ar ? W2 - inset - 34 - 230 : inset + 34;
  if (sig1) {
    const dim = fitBox(sig1, 170, 58);
    page.drawImage(sig1, { x: X(sigX + (230 - dim.width) / 2, dim.width), y: 116, width: dim.width, height: dim.height });
  }
  const sigName = t(SIGNER.name, 'محمد طاهر عشعش');
  const sigNameW = B.bold.widthOfTextAtSize(sigName, 11.5);
  page.drawText(sigName, { x: X(sigX + (230 - sigNameW) / 2, sigNameW), y: 102, size: 11.5, font: B.bold, color: OMS.NAVY });
  // The mirrored page flips each endpoint on its own, so the segment has to be given pre-flipped.
  page.drawLine({ start: { x: ar ? W2 - sigX - 230 : sigX, y: 94 }, end: { x: ar ? W2 - sigX : sigX + 230, y: 94 }, thickness: 0.7, color: OMS.NAVY });

  // Footer: a specimen says so; a real record carries the legal line.
  if (d.sample) {
    if (ar) centerText('نسخة للعرض فقط / SAMPLE', inset + 16, 8, AR ? AR.font : B.font, OMS.MUTED);
    else {
      // Two draws, so neither script is reversed: the Latin run and the Arabic run are laid out separately.
      const sTxt = 'SAMPLE', aTxt = 'نسخة للعرض فقط', aFont = AR ? AR.font : B.font;
      const sw = B.bold.widthOfTextAtSize(sTxt, 8), aw = aFont.widthOfTextAtSize(aTxt, 8);
      const sx = (W2 - (sw + 12 + aw)) / 2;
      page.drawText(sTxt, { x: sx, y: inset + 16, size: 8, font: B.bold, color: OMS.MUTED });
      page.drawText(aTxt, { x: sx + sw + 12, y: inset + 16, size: 8, font: aFont, color: OMS.MUTED });
    }
  }
  else centerText(t('Completion record only. Not a standardized intelligence test score, professional qualification, or accredited credential.', 'سجل إتمام فقط. ليست درجة ذكاء معيارية ولا مؤهلا مهنيا ولا شهادة معتمدة.'), inset + 16, 8.5, B.font, OMS.MUTED);

  return pdf.save();
}
