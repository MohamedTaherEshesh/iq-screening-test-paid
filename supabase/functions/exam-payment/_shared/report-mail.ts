import { omsazeSealBytes } from "../../_shared/omsaze-seal.ts";
import { PDFDocument, StandardFonts, type PDFPage, drawObject, popGraphicsState, pushGraphicsState, rgb, scale, translate } from 'npm:pdf-lib@1.17.1';
import { Buffer } from 'node:buffer';
import { documentOrigin } from './certificate-verify.ts';
import { requireStaging } from './staging-db.ts';
import { normalizeEmail } from './email-verification.ts';
import { safeFileName, isoDateUtc, winAnsiSafe } from './brand.ts';
import { loadBrand, OMS, SIGNER } from './omsaze-pdf-brand.ts';
import { hasArabic, loadArabicFonts, mirrorPage } from './rtl-pdf.ts';
import { examName } from './exam-names.ts';
import qrcode from 'npm:qrcode-generator@1.4.4';
import {reportEvidence, type DomainStat} from './report-evidence.ts';

export type {DomainStat};

const DOMAIN_LABEL: Record<string, string> = {
  numerical: 'Numerical', analytical: 'Analytical', visual: 'Visual', spatial: 'Spatial',
  logical: 'Logical', linguistic: 'Linguistic', creative: 'Creative problem solving', critical: 'Critical thinking',
};
const DOMAIN_LABEL_AR: Record<string, string> = {
  numerical: 'الاستدلال العددي', analytical: 'الاستدلال التحليلي', visual: 'الاستدلال البصري', spatial: 'التخيل المكاني',
  logical: 'الاستدلال المنطقي', linguistic: 'الاستدلال اللغوي', creative: 'حل المشكلات الإبداعي', critical: 'التفكير النقدي',
};
const DOMAIN_TECHNIQUE_AR: Record<string, string> = {
  numerical: 'أعد بناء العملية الحسابية، وتحقق من الوحدات، وقارن كل البدائل.',
  analytical: 'اكتب القيود، واستبعد التوزيعات التي لا تتوافق معها.',
  visual: 'اختبر القاعدة المقترحة للصف أو التراكب على كل مثال مكتمل.',
  spatial: 'تابع وجها أو اتجاها مرجعيا واحدا، وافصل الدوران عن الانعكاس.',
  logical: 'افصل النتائج المؤكدة عن الاحتمالات، وابحث عن مثال مضاد.',
  linguistic: 'اقرأ الصياغة بدقة، واجعل كل استنتاج واضحا ومكتوبا.',
  creative: 'جرب طريقة تمثيل مختلفة أو مثالا مضادا صغيرا.',
  critical: 'حدد الافتراض وراء كل حجة، واسأل ما الدليل الذي يدعمها.',
};
const DOMAIN_TECHNIQUE: Record<string, string> = {
  numerical: 'Rebuild the calculation, check units, and compare every alternative.',
  analytical: 'List the constraints and eliminate incompatible assignments.',
  visual: 'Test the proposed row or overlay rule in every complete example.',
  spatial: 'Track one reference face or direction; separate rotation from reflection.',
  logical: 'Separate guaranteed conclusions from possibilities; look for counterexamples.',
  linguistic: 'Read the wording closely and make each inference explicit.',
  creative: 'Try a different representation or a small counterexample.',
  critical: 'Name the assumption behind each argument and ask what evidence supports it.',
};

export function computeDomainStats(answers: (number | null | undefined)[], domains: string[], answerKey: number[]): DomainStat[] {
  const order: string[] = [];
  const byDomain = new Map<string, DomainStat>();
  for (let i = 0; i < domains.length; i++) {
    const d = domains[i];
    if (!byDomain.has(d)) { byDomain.set(d, { domain: d, correct: 0, attempted: 0, skipped: 0, total: 0 }); order.push(d); }
    const stat = byDomain.get(d)!;
    stat.total++;
    const a = answers[i];
    if (a === null || a === undefined) { stat.skipped++; continue; }
    stat.attempted++;
    if (a === answerKey[i]) stat.correct++;
  }
  return order.map(d => byDomain.get(d)!);
}

function band(correct: number, attempted: number, total: number, ar = false) {
  const t = (en: string, a: string) => (ar ? a : en);
  if (total<5 || attempted/total<.6) return {label:t('Limited response evidence','أدلة الإجابة محدودة'),
    color:rgb(.8,.82,.84),text:rgb(.4,.44,.48),
    takeaway:t('Collect more responses before interpreting this domain.','اجمع إجابات إضافية قبل تفسير هذا المجال.')};
  const pct = total > 0 ? (correct / total) * 100 : 0;
  if (pct >= 75) return { label: t('Higher percentage correct', 'نسبة إجابات صحيحة مرتفعة'), color: rgb(0, 0.651, 0.651), text: rgb(0.055, 0.5, 0.455), takeaway: t('Already a strength in this sample -- occasional review keeps it sharp.', 'نقطة قوة في هذه العينة، والمراجعة من وقت لآخر تحافظ عليها.') };
  if (pct >= 40) return { label: t('Moderate percentage correct', 'نسبة إجابات صحيحة متوسطة'), color: rgb(0.78, 0.54, 0.09), text: rgb(0.706, 0.325, 0.035), takeaway: t('On track -- a few more reviewed items here would sharpen this further.', 'على الطريق الصحيح، وبعض الأسئلة الإضافية هنا ستحسنه أكثر.') };
  return { label: t('Review recommended', 'يوصى بالمراجعة'), color: rgb(0.753, 0.314, 0.302), text: rgb(0.706, 0.137, 0.094), takeaway: t('Priority for focused review -- revisit the method itself, not just more attempts.', 'أولوية للمراجعة المركزة: راجع طريقة الحل نفسها، وليس فقط عدد المحاولات.') };
}

export type ReportMail = {
  email: string; name: string; runId: string; candidateNo?: string | null;
  correct: number; total: number; attempted: number; skipped: number;
  submittedAt: string;
  domainStats: DomainStat[];
  certificateBytes?: Uint8Array | null;
  // 'ar' gives an Arabic report and email; file names stay ASCII (OMS-MND-261126-01). English is the default.
  lang?: 'en' | 'ar';
  // OMS-MND-261126-08: exam ID, used only to print the exam's display name.
  examTag?: string | null;
  // OMS-DEV-063: the certificate verification code and URL; the report prints the same ID and QR.
  verifyCode?: string; verifyUrl?: string;
};

function fmtDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    return d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  } catch { return iso; }
}
function pct1(n: number, d: number): string {
  return d > 0 ? (Math.round((n / d) * 1000) / 10).toFixed(1) : '0.0';
}
function polar(cx: number, cy: number, angleDeg: number, r: number) {
  const rad = (Math.PI / 180) * angleDeg;
  return { x: cx + r * Math.sin(rad), y: cy + r * Math.cos(rad) };
}

const NAVY = OMS.NAVY;
const TEAL = OMS.BLUE;
const CORAL = rgb(0.753, 0.314, 0.302);
const GRAY_BG = rgb(0.949, 0.957, 0.969);
const GRAY_LINE = rgb(0.918, 0.925, 0.937);
const MUTED = rgb(0.4, 0.44, 0.48);
const MUTED2 = rgb(0.596, 0.631, 0.663);
const BODY = rgb(0.114, 0.161, 0.224);
const PAGE_W = 595.28, PAGE_H = 841.89; // A4 portrait
const MARGIN = 48;

function wrapText(text: string, maxWidth: number, size: number, f: any): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  for (let start = 0; start < words.length;) {
    let low = start + 1;
    let high = Math.min(start + 2, words.length);
    while (high < words.length && f.widthOfTextAtSize(words.slice(start, high).join(' '), size) <= maxWidth) {
      low = high;
      high = Math.min(start + 2 * (high - start), words.length);
    }
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const candidate = words.slice(start, middle).join(' ');
      if (f.widthOfTextAtSize(candidate, size) <= maxWidth) low = middle;
      else high = middle - 1;
    }
    lines.push(words.slice(start, low).join(' '));
    start = low;
  }
  return lines;
}
function drawParagraph(page: any, text: string, x: number, y: number, maxWidth: number, size: number, f: any, color: any, leading: number): number {
  const lines = wrapText(text, maxWidth, size, f);
  lines.forEach((l, i) => page.drawText(l, { x, y: y - i * leading, size, font: f, color }));
  return y - lines.length * leading;
}

const PAGE_ORDER = ['cover', 'contents', 'overview', 'radar', 'breakdown', 'pattern', 'strengths', 'gaps', 'swot', 'career', 'risk', 'plan', 'plan90', 'weeks', 'verify'] as const;
export const reportSections = [
  ['cover', 'contents', 'verify'],
  ['overview', 'radar', 'breakdown', 'pattern'],
  ['strengths', 'gaps', 'risk'],
  ['swot', 'career'],
  ['plan', 'plan90', 'weeks'],
] as const;
type PageKey = typeof PAGE_ORDER[number];
type ContentsRow = { y: number; key: string };
export type ReportSection = { bytes: Uint8Array; keys: string[]; contents: ContentsRow[] };
export type ReportRenderer = (report: ReportMail) => Promise<Uint8Array>;

export async function renderReportSection(d: ReportMail, section: readonly PageKey[]): Promise<ReportSection> {
  const ar = d.lang === 'ar';
  const t = (en: string, a: string) => (ar ? a : en);
  const DL = ar ? DOMAIN_LABEL_AR : DOMAIN_LABEL;
  const DT = ar ? DOMAIN_TECHNIQUE_AR : DOMAIN_TECHNIQUE;
  const pdf = await PDFDocument.create();
  const arabicName = hasArabic(d.name);
  const name = arabicName ? String(d.name).trim() : winAnsiSafe(d.name);
  pdf.setTitle(t(`OMSAZE Practice Report - ${name}`, `تقرير التدريب من OMSAZE - ${name}`));
  const B = await loadBrand(pdf);
  const AR = ar || arabicName ? await loadArabicFonts(pdf) : null;
  const font = ar && AR ? AR.font : B.font;
  const bold = ar && AR ? AR.bold : B.bold;
  const display = ar && AR ? AR.bold : B.display;
  const nameFont = arabicName && AR ? AR.bold : bold;

  const domains = d.domainStats;
  const evidenceModel = reportEvidence(domains);
  const {total:N,correct:C,attempted:A,skipped:S,incorrect:W} = evidenceModel.totals;
  const nD = domains.length;
  const top3 = evidenceModel.gaps;
  const strongest = evidenceModel.strengths[0] ?? null;
  const covered = evidenceModel.covered;
  const coverageLimited = evidenceModel.lowCoverage;
  const rates = covered.map(x => (x.total ? x.correct / x.total : 0));
  const minRate = rates.length ? Math.min(...rates) : 0, maxRate = rates.length ? Math.max(...rates) : 0;
  const minDomain = covered.find(x => (x.total ? x.correct / x.total : 0) === minRate);
  const maxDomain = covered.find(x => (x.total ? x.correct / x.total : 0) === maxRate);
  const meanRate = rates.length ? rates.reduce((s, r) => s + r, 0) / rates.length : 0;
  const variance = rates.length ? rates.reduce((s, r) => s + (r - meanRate) ** 2, 0) / rates.length : 0;
  const stdevPct = Math.sqrt(variance) * 100;
  const consistency = covered.length<2 ? t('Insufficient evidence','أدلة غير كافية')
    : stdevPct < 12 ? t('Even', 'متقارب') : stdevPct < 24 ? t('Moderate spread', 'تفاوت متوسط') : t('Wide spread', 'تفاوت كبير');
  const consistencyNote = covered.length<2
    ? t('No domain data is available to assess consistency in this run.', 'لا توجد بيانات مجالات كافية لتقييم الاتساق في هذه المحاولة.')
    : stdevPct < 12
      ? t('Domain rates stayed close together in this sample -- no domain stood far apart from the rest.', 'بقيت نسب المجالات متقاربة في هذه العينة، ولم يبتعد أي مجال كثيرا عن البقية.')
      : stdevPct < 24
        ? t('A handful of domains ran noticeably ahead of the others -- common for an early, unweighted practice run.', 'تقدمت بعض المجالات بشكل واضح على غيرها، وهذا شائع في محاولة تدريب مبكرة غير موزونة.')
        : t('Domain rates varied widely in this run. A spread this size is still within range for a short, unweighted practice sample, but it is worth a second attempt before drawing conclusions about any single domain.', 'تفاوتت نسب المجالات كثيرا في هذه المحاولة. هذا التفاوت ما زال مقبولا في عينة تدريب قصيرة غير موزونة، لكن الأفضل إجراء محاولة ثانية قبل الحكم على أي مجال منفرد.');

  const reportId = d.verifyCode && /^[A-Za-z0-9-]{4,64}$/.test(d.verifyCode) ? d.verifyCode : String(d.runId).slice(0, 36);
  const verifyUrl = d.verifyUrl && /^https:\/\//.test(d.verifyUrl) ? d.verifyUrl : '';

  // OMS-DEV-063: pages are registered by key, put in reading order at the end, and numbered then.
  const pageReg: { key: string; raw: any; page: any }[] = [];
  const contents: ContentsRow[] = [];
  function newPage(key: string) {
    const raw = pdf.addPage([PAGE_W, PAGE_H]);
    // Arabic pages are mirrored: the English left-aligned layout becomes right-aligned.
    const page: any = ar ? mirrorPage(raw, PAGE_W) : raw;
    pageReg.push({ key, raw, page });
    return page;
  }
  function header(page: any, eyebrow: string) {
    const label = 'MINDProof  ·  OMSAZE';
    page.drawText(label, { x: MARGIN, y: PAGE_H - 34, size: 8, font: bold, color: NAVY });
    const record = t('REPORT', 'التقرير') + '  ·  ' + reportId;
    page.drawText(record, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(record, 7.5), y: PAGE_H - 34, size: 7.5, font, color: MUTED2 });
    page.drawLine({ start: { x: MARGIN, y: PAGE_H - 43 }, end: { x: PAGE_W - MARGIN, y: PAGE_H - 43 }, thickness: 0.6, color: GRAY_LINE });
    page.drawText(eyebrow, { x: MARGIN, y: PAGE_H - 68, size: 8.5, font: bold, color: OMS.GOLD_DARK });
  }
  function footer(_page: any) { /* drawn in finalizeFooters once the page order is known */ }
  function verificationSeal(page: any, cx: number, cy: number) {
    page.drawCircle({ x: cx, y: cy, size: 26, borderColor: TEAL, borderWidth: 1.4 });
    page.drawCircle({ x: cx, y: cy, size: 21, borderColor: TEAL, borderWidth: 0.6 });
    const k = ar ? -1 : 1; // keep the tick pointing the right way on mirrored Arabic pages
    page.drawLine({ start: { x: cx - 9 * k, y: cy + 1 }, end: { x: cx - 2 * k, y: cy - 6 }, thickness: 2, color: TEAL });
    page.drawLine({ start: { x: cx - 2 * k, y: cy - 6 }, end: { x: cx + 10 * k, y: cy + 10 }, thickness: 2, color: TEAL });
    const l1 = 'OMSAZE', l2 = 'MINDPROOF';
    page.drawText(l1, { x: cx - bold.widthOfTextAtSize(l1, 6.5) / 2, y: cy - 36, size: 6.5, font: bold, color: NAVY });
    page.drawText(l2, { x: cx - bold.widthOfTextAtSize(l2, 6.5) / 2, y: cy - 45, size: 6.5, font: bold, color: NAVY });
  }

  // ---------------- Page 1 — Overview ----------------
  if (section.includes('overview')) {
    const page = newPage('overview');
    header(page, t('PRACTICE INSIGHTS / OVERVIEW', 'نتائج التدريب / نظرة عامة'));
    verificationSeal(page, PAGE_W - MARGIN - 30, PAGE_H - 108);
    let y = PAGE_H - 110;
    page.drawText(t('Your practice profile', 'ملفك التدريبي'), { x: MARGIN, y, size: 24, font: display, color: NAVY });
    y -= 26;
    page.drawText(name, { x: MARGIN, y, size: 13, font: nameFont, color: NAVY });
    y -= 16;
    page.drawText(t(`Assessment: ${examName(d.examTag, 'en')}`, `الاختبار: ${examName(d.examTag, 'ar')}`), { x: MARGIN, y, size: 9.5, font: bold, color: NAVY });
    y -= 14;
    page.drawText(t(`Saved submission: ${fmtDate(d.submittedAt)}`, `تاريخ التسليم: ${fmtDate(d.submittedAt)}`), { x: MARGIN, y, size: 9.5, font, color: MUTED });
    y -= 30;

    const cardW = (PAGE_W - 2 * MARGIN - 3 * 10) / 4, cardH = 58;
    const cards: [string, string, string][] = [
      [t('CORRECT ANSWERS', 'الإجابات الصحيحة'), `${C}/${N}`, t(`${pct1(C, N)}% of this sample`, `نسبة ${pct1(C, N)}% من العينة`)],
      [t('ATTEMPTED', 'الأسئلة المجابة'), `${A}/${N}`, t(`${pct1(A, N)}% response coverage`, `تغطية ${pct1(A, N)}% من الأسئلة`)],
      [t('SKILL AREAS', 'المجالات'), `${nD}`, t('Practice results by area', 'نتائج التدريب حسب المجال')],
      [t('CONSISTENCY', 'الاتساق'), consistency, t(`${stdevPct.toFixed(1)}pt spread`, `تفاوت ${stdevPct.toFixed(1)} نقطة`)],
    ];
    cards.forEach((c, i) => {
      const cx = MARGIN + i * (cardW + 10);
      page.drawRectangle({ x: cx, y: y - cardH, width: cardW, height: cardH, color: GRAY_BG });
      page.drawText(c[0], { x: cx + 10, y: y - 16, size: 6.5, font: bold, color: MUTED });
      page.drawText(c[1], { x: cx + 10, y: y - 34, size: 15.5, font: bold, color: NAVY });
      page.drawText(c[2], { x: cx + 10, y: y - 48, size: 7, font, color: MUTED });
    });
    y -= cardH + 28;

    page.drawText(t('How your responses were recorded', 'كيف سجلت إجاباتك'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    const barW = PAGE_W - 2 * MARGIN, barH = 11;
    const wMatch = N ? (C / N) * barW : 0, wNon = N ? (W / N) * barW : 0, wSkip = N ? (S / N) * barW : 0;
    let bx = MARGIN;
    if (wMatch > 0) { page.drawRectangle({ x: bx, y: y - barH, width: wMatch, height: barH, color: TEAL }); bx += wMatch; }
    if (wNon > 0) { page.drawRectangle({ x: bx, y: y - barH, width: wNon, height: barH, color: CORAL }); bx += wNon; }
    if (wSkip > 0) { page.drawRectangle({ x: bx, y: y - barH, width: wSkip, height: barH, color: rgb(0.8, 0.82, 0.84) }); }
    y -= barH + 14;
    const legend: [string, any][] = [[t(`${C} correct`, `صحيحة ${C}`), TEAL], [t(`${W} incorrect`, `غير صحيحة ${W}`), CORAL], [t(`${S} skipped`, `متروكة ${S}`), rgb(0.8, 0.82, 0.84)]];
    let lx = MARGIN;
    legend.forEach(([t, col]) => {
      page.drawRectangle({ x: lx, y: y - 7, width: 8, height: 8, color: col });
      page.drawText(t, { x: lx + 12, y: y - 7, size: 9, font, color: rgb(0.2, 0.235, 0.33) });
      lx += 12 + font.widthOfTextAtSize(t, 9) + 22;
    });
    y -= 30;

    page.drawText(t('What this sample suggests for practice', 'ماذا تقترح هذه العينة للتدريب'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    let insight1: string;
    if (A === 0) {
      insight1 = t('Answered-item performance cannot be described: no saved selections were recorded in this run. Attempting reviewed items across domains would give this report something to describe.', 'لا يمكن وصف الأداء لأنه لم تسجل أي إجابات محفوظة في هذه المحاولة. حل أسئلة في مختلف المجالات سيعطي هذا التقرير ما يصفه.');
    } else if (coverageLimited) {
      insight1 = t('Insufficient response evidence. This attempt does not establish skill gaps or strengths.',
        'أدلة الإجابة غير كافية. لا تثبت هذه المحاولة فجوات أو نقاط قوة في المهارات.');
    } else if (C === N) {
      insight1 = t('You answered every question correctly. Use the practice plan to maintain your skills and apply them to new questions.', 'جميع الإجابات المحفوظة صحيحة في هذه العينة. استخدم خطة التدريب للمحافظة على المستوى، فلم يظهر مجال أضعف في هذه المحاولة.');
    } else if (top3.length) {
      const first = top3[0];
      insight1 = t(`Start with ${DL[first.domain] ?? first.domain}: ${first.correct}/${first.total} answers were correct. Start your review here based on this attempt.`, `ابدأ بمجال ${DL[first.domain] ?? first.domain}: سجلت فيه ${first.correct} إجابة صحيحة من ${first.total}. هذه أول أولوية للمراجعة حسب قواعد التقرير، وليست تشخيصا ولا نقطة ضعف ثابتة.`);
    } else {
      insight1 = t('No development priority meets the evidence rule. Compare your methods on a new set of tasks.',
        'لا توجد أولوية تطوير تستوفي قاعدة الأدلة. قارن طرق الحل على مجموعة جديدة من المهام.');
    }
    y = drawParagraph(page, insight1, MARGIN, y, PAGE_W - 2 * MARGIN, 10, font, BODY, 13) - 8;

    if (strongest && top3.length && strongest.domain !== top3[0].domain && A > 0 && C !== N) {
      const insight2 = t(`Your strongest result in this sample was ${DL[strongest.domain] ?? strongest.domain}: ${strongest.correct}/${strongest.total} correct (${pct1(strongest.correct, strongest.total)}%). Carrying that method into weaker domains is one way to use this run.`, `أقوى نتيجة لك في هذه العينة كانت في مجال ${DL[strongest.domain] ?? strongest.domain}: ${strongest.correct} صحيحة من ${strongest.total}، بنسبة ${pct1(strongest.correct, strongest.total)}%. نقل طريقة تفكيرك فيه إلى المجالات الأضعف طريقة جيدة للاستفادة من هذه المحاولة.`);
      y = drawParagraph(page, insight2, MARGIN, y, PAGE_W - 2 * MARGIN, 10, font, BODY, 13) - 8;
    }
    if (minDomain && maxDomain && minDomain.domain !== maxDomain.domain) {
      const insight3 = t(`Percentages correct ranged from ${pct1(minDomain.correct, minDomain.total)}% (${DL[minDomain.domain] ?? minDomain.domain}) to ${pct1(maxDomain.correct, maxDomain.total)}% (${DL[maxDomain.domain] ?? maxDomain.domain}) across domains in this sample.`, `تراوحت نسب الإجابات الصحيحة بين ${pct1(minDomain.correct, minDomain.total)}% في ${DL[minDomain.domain] ?? minDomain.domain} و ${pct1(maxDomain.correct, maxDomain.total)}% في ${DL[maxDomain.domain] ?? maxDomain.domain}.`);
      y = drawParagraph(page, insight3, MARGIN, y, PAGE_W - 2 * MARGIN, 10, font, BODY, 13) - 8;
    }
    if (W > 0 || S > 0) {
      const insight4 = t(`This run recorded ${W} incorrect answer${W === 1 ? '' : 's'} and ${S} skipped question${S === 1 ? '' : 's'}. A higher share of skipped questions may point to timing or an unfamiliar format; more incorrect answers may suggest that the reasoning method needs practice.`, `سجلت هذه المحاولة عدد ${W} من الإجابات غير الصحيحة و ${S} من الأسئلة المتروكة. كثرة الأسئلة المتروكة تشير غالبا إلى ضيق الوقت أو شكل سؤال غير مألوف، وكثرة الإجابات غير الصحيحة تشير غالبا إلى طريقة التفكير نفسها.`);
      y = drawParagraph(page, insight4, MARGIN, y, PAGE_W - 2 * MARGIN, 10, font, BODY, 13) - 10;
    }

    const boxH = 50;
    page.drawRectangle({ x: MARGIN, y: y - boxH, width: PAGE_W - 2 * MARGIN, height: boxH, color: rgb(0.933, 0.949, 0.949) });
    page.drawText(t('READ THE PROFILE IN CONTEXT', 'اقرأ النتائج في سياقها'), { x: MARGIN + 16, y: y - 18, size: 8, font: bold, color: NAVY });
    drawParagraph(page, t('These practice results can guide your review. They do not provide an intelligence score, percentile, pass/fail decision or validated measure of ability.', 'تساعدك نتائج التدريب على اختيار ما تراجعه. ولا تقدم درجة ذكاء أو ترتيبا مئينيا أو قرار نجاح أو رسوب أو مقياسا معتمدا للقدرات.'), MARGIN + 16, y - 32, PAGE_W - 2 * MARGIN - 32, 8.5, font, rgb(0.278, 0.325, 0.4), 11.5);
    footer(page);
  }

  // ---------------- Page 2 — Domain performance map (radar) ----------------
  if (section.includes('radar')) {
    const page = newPage('radar');
    header(page, t('PRACTICE INSIGHTS / DOMAIN MAP', 'نتائج التدريب / خريطة المجالات'));
    let y = PAGE_H - 110;
    page.drawText(t('Your domain performance map', 'خريطة أدائك في المجالات'), { x: MARGIN, y, size: 24, font: display, color: NAVY });
    y -= 26;
    y = drawParagraph(page, t('Each spoke represents one skill area. Points farther from the center show a higher percentage of correct answers.', 'كل محور يمثل مجالا واحدا، والمسافة من المركز هي نسبة الإجابات الصحيحة في ذلك المجال. الشكل قراءة بصرية سريعة وليس ملفا مقيسا بدرجات.'), MARGIN, y, PAGE_W - 2 * MARGIN, 9.5, font, rgb(0.278, 0.325, 0.4), 13) - 10;

    if (covered.length >= 3) {
      const cx = PAGE_W / 2, cy = y - 190, maxR = 150;
      [0.25, 0.5, 0.75, 1.0].forEach(frac => {
        page.drawCircle({ x: cx, y: cy, size: maxR * frac, borderColor: GRAY_LINE, borderWidth: 0.7 });
      });
      const pts = domains.map((dm, i) => ({ ...polar(cx, cy, i * (360 / nD), maxR), angle: i * (360 / nD), dm }));
      pts.forEach(p => {
        page.drawLine({ start: { x: cx, y: cy }, end: { x: p.x, y: p.y }, thickness: 0.7, color: GRAY_LINE });
        const label = (DL[p.dm.domain] ?? p.dm.domain)+(covered.includes(p.dm)?'':' *');
        const lp = polar(cx, cy, p.angle, maxR + 18);
        const w = bold.widthOfTextAtSize(label, 8.5);
        let lx = lp.x - w / 2;
        if (p.angle > 70 && p.angle < 110) lx = lp.x - 2;
        if (p.angle > 250 && p.angle < 290) lx = lp.x - w + 2;
        page.drawText(label, { x: lx, y: lp.y - 3, size: 8.5, font: bold, color: NAVY });
      });
      const dataPts = domains.map((dm, i) => covered.includes(dm)
        ? polar(cx, cy, i * (360 / nD), (dm.correct / dm.total) * maxR) : null);
      for (let i = 0; i < dataPts.length; i++) {
        const start=dataPts[i],end=dataPts[(i + 1) % dataPts.length];
        if(start&&end)page.drawLine({start,end,thickness:1.8,color:TEAL});
      }
      dataPts.forEach(p => {if(p)page.drawCircle({ x: p.x, y: p.y, size: 3.2, color: TEAL })});
      y = cy - maxR - 46;
      if(covered.length!==nD){
        page.drawText(t('* Insufficient evidence for this domain.','* لا توجد أدلة كافية لهذا المجال.'),{x:MARGIN,y,size:9,font,color:MUTED});
        y-=19;
      }
    } else {
      y -= 40;
      page.drawText(t('This attempt covered too few skill areas to draw a performance map.', 'لم تسجل مجالات كافية في هذه المحاولة لرسم خريطة الأداء.'), { x: MARGIN, y, size: 9.5, font, color: MUTED });
      y -= 30;
    }

    page.drawText(t('Consistency across domains: ', 'الاتساق بين المجالات: ') + consistency, { x: MARGIN, y, size: 11, font: bold, color: NAVY });
    y -= 16;
    drawParagraph(page, consistencyNote, MARGIN, y, PAGE_W - 2 * MARGIN, 9.5, font, BODY, 13);
    footer(page);
  }

  // ---------------- Page 3 — Domain breakdown ----------------
  if (section.includes('breakdown')) {
    const page = newPage('breakdown');
    header(page, t('PRACTICE INSIGHTS / DOMAIN ANALYSIS', 'نتائج التدريب / تحليل المجالات'));
    let y = PAGE_H - 110;
    page.drawText(t('Your domain breakdown', 'تفاصيل أدائك في كل مجال'), { x: MARGIN, y, size: 24, font: display, color: NAVY });
    y -= 26;
    y = drawParagraph(page, t('Each bar shows the percentage of all questions you answered correctly in that skill area. The note suggests what to review.', 'يوضح كل شريط نسبة الإجابات الصحيحة من كل أسئلة المجال، مع سطر واحد يشرح ما تعنيه هذه النسبة لذلك المجال.'), MARGIN, y, PAGE_W - 2 * MARGIN, 9.5, font, rgb(0.278, 0.325, 0.4), 13) - 14;

    domains.forEach((s) => {
      const b = band(s.correct, coverageLimited?0:s.attempted, s.total, ar);
      const p = pct1(s.correct, s.total);
      const label = DL[s.domain] ?? s.domain;
      page.drawText(label, { x: MARGIN, y, size: 10.5, font: bold, color: NAVY });
      const statTxt = `${s.correct}/${s.total}  |  ${p}%`;
      const sw = bold.widthOfTextAtSize(statTxt, 10.5);
      page.drawText(statTxt, { x: PAGE_W - MARGIN - sw, y, size: 10.5, font: bold, color: b.text });
      y -= 12;
      const barW = PAGE_W - 2 * MARGIN, barH = 6;
      page.drawRectangle({ x: MARGIN, y: y - barH, width: barW, height: barH, color: GRAY_LINE });
      const fillW = s.total ? (s.correct / s.total) * barW : 0;
      if (fillW > 0) page.drawRectangle({ x: MARGIN, y: y - barH, width: fillW, height: barH, color: b.color });
      y -= barH + 10;
      page.drawText(t(`${s.attempted} attempted / ${s.skipped} skipped`, `مجابة ${s.attempted} / متروكة ${s.skipped}`), { x: MARGIN, y, size: 8, font, color: MUTED2 });
      const bandW = bold.widthOfTextAtSize(b.label, 8);
      page.drawText(b.label, { x: PAGE_W - MARGIN - bandW, y, size: 8, font: bold, color: b.text });
      y -= 13;
      y = drawParagraph(page, b.takeaway, MARGIN, y, PAGE_W - 2 * MARGIN, 8.5, font, rgb(0.278, 0.325, 0.4), 11) - 5;
      page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.5, color: GRAY_LINE });
      y -= 11;
    });
    footer(page);
  }

  // ---------------- Page 4 — Practice plan + methodology ----------------
  if (section.includes('plan')) {
    const page = newPage('plan');
    header(page, t('PRACTICE INSIGHTS / PRACTICE PLAN', 'نتائج التدريب / خطة التدريب'));
    let y = PAGE_H - 110;
    page.drawText(t('Turn results into practice', 'حول النتائج إلى تدريب'), { x: MARGIN, y, size: 24, font: display, color: NAVY });
    y -= 26;
    y = drawParagraph(page, t('Start with the lowest scores among domains with enough responses to interpret. A skipped question alone gives no evidence of a skill gap.', 'ابدأ بأقل الدرجات في المجالات التي تتوفر فيها إجابات كافية للتفسير. لا يكفي ترك سؤال لإثبات فجوة في المهارة.'), MARGIN, y, PAGE_W - 2 * MARGIN, 9.5, font, rgb(0.278, 0.325, 0.4), 13) - 18;

    if (!top3.length) {
      const guidance=coverageLimited?t('Insufficient response evidence. Build coverage before choosing a learning path.',
        'أدلة الإجابة غير كافية. زد تغطية الإجابات قبل اختيار مسار تعلم.'):
        t('No domain-level practice priority meets the evidence rule.','لا توجد أولوية تدريب في المجالات تستوفي قاعدة الأدلة.');
      page.drawText(guidance, { x: MARGIN, y, size: 9.5, font, color: MUTED });
      y -= 22;
    } else {
      top3.forEach((s, i) => {
        const w = Math.max(0, s.attempted - s.correct);
        const cardH = 74;
        page.drawRectangle({ x: MARGIN, y: y - cardH, width: PAGE_W - 2 * MARGIN, height: cardH, color: GRAY_BG });
        page.drawRectangle({ x: MARGIN, y: y - cardH, width: 4, height: cardH, color: CORAL });
        page.drawText(String(i + 1).padStart(2, '0'), { x: MARGIN + 18, y: y - 28, size: 18, font: bold, color: CORAL });
        const tx = MARGIN + 58;
        page.drawText(DL[s.domain] ?? s.domain, { x: tx, y: y - 16, size: 12, font: bold, color: NAVY });
        page.drawText(t(`${s.correct}/${s.total} correct | ${w} incorrect | ${s.skipped} skipped`, `صحيحة ${s.correct}/${s.total} | غير صحيحة ${w} | متروكة ${s.skipped}`), { x: tx, y: y - 29, size: 8, font, color: MUTED });
        drawParagraph(page, DT[s.domain] ?? t("Review this domain's items with a qualified reviewer.", 'راجع أسئلة هذا المجال مع مراجع مؤهل.'), tx, y - 42, PAGE_W - 2 * MARGIN - 70, 8.5, font, BODY, 11);
        page.drawText(t('Checkpoint: solve 3 reviewed parallel items and explain the reasoning.', 'نقطة تحقق: حل 3 أسئلة مشابهة واشرح طريقة تفكيرك.'), { x: tx, y: y - 64, size: 7.5, font, color: MUTED });
        y -= cardH + 10;
      });
    }

    y -= 6;
    const boxH = 102;
    page.drawRectangle({ x: MARGIN, y: y - boxH, width: PAGE_W - 2 * MARGIN, height: boxH, color: rgb(0.933, 0.949, 0.949) });
    page.drawText(t('HOW THIS REPORT IS BUILT', 'كيف أعد هذا التقرير'), { x: MARGIN + 16, y: y - 18, size: 8, font: bold, color: NAVY });
    drawParagraph(page, t('Each question counts equally, and partial answers receive no credit. The percentages include skipped questions. Review starts with the skill areas with the lowest percentages correct. The colors describe this attempt and do not indicate a pass or fail.', 'لكل سؤال الوزن نفسه، ولا توجد درجات جزئية. تشمل النسب الأسئلة المتروكة. ابدأ بمراجعة المجالات ذات النسب الأقل من الإجابات الصحيحة. تصف الألوان أداءك في هذه المحاولة ولا تشير إلى نجاح أو رسوب.'), MARGIN + 16, y - 32, PAGE_W - 2 * MARGIN - 32, 8.3, font, rgb(0.278, 0.325, 0.4), 11.5);
    y -= boxH + 14;

    page.drawText(t('How to use your next attempt', 'كيف تستفيد من محاولتك القادمة'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    drawParagraph(page, t('Review the method first. Practise with new questions and explain how you reached each answer. This run contains no response-time evidence, calibrated norms or validated intelligence estimate.', 'راجع طريقة الحل أولا. تدرب على أسئلة جديدة بدلا من حفظ الأسئلة نفسها. لا تتضمن هذه المحاولة قياسا لزمن الإجابة ولا معايير مقننة ولا تقديرا معتمدا لنسبة الذكاء.'), MARGIN, y, PAGE_W - 2 * MARGIN, 9.5, font, BODY, 13);
    footer(page);
  }


  // OMS-DEV-063: evidence-based development appendix; no changes to mail transport.
  const {strengths,gaps,limited,lowCoverage} = evidenceModel;
  const label = (s: DomainStat) => (DL[s.domain] ?? t('Other assessed domain','مجال آخر مقاس')) + ': ' + s.correct + '/' + s.total;
  const names = (ss: DomainStat[]) => ss.map(label).join(' | ');
  const exposure: Record<string,[string,string]> = {
    numerical: ['Compare budgets and spreadsheet calculations; check units and assumptions.','قارن الميزانيات وحسابات الجداول وتحقق من الوحدات والافتراضات.'],
    analytical: ['Map constraints in a business or study case and compare alternatives.','حدد قيود حالة دراسية أو عملية وقارن البدائل.'],
    visual: ['Interpret charts and process maps; explain the pattern with evidence.','فسر الرسوم وخرائط العمليات واشرح النمط بالأدلة.'],
    spatial: ['Practice diagrams, rotations and layout planning.','تدرب على المخططات والدوران وتخطيط المساحات.'],
    logical: ['Build decision trees and test conclusions with counterexamples.','ابن أشجار القرارات واختبر الاستنتاجات بأمثلة مضادة.'],
    linguistic: ['Summarize a briefing and distinguish claims from evidence.','لخص موجزا وميز بين الادعاءات والأدلة.'],
    creative: ['Compare alternative solutions to an unfamiliar practical problem.','قارن حلولا بديلة لمشكلة عملية غير مألوفة.'],
    critical: ['Compare sources and challenge assumptions in a short case.','قارن المصادر واختبر الافتراضات في حالة قصيرة.']
  };
  const practice = (s: DomainStat) => {const v = exposure[s.domain]; return v ? t(v[0],v[1]) : t('Review new items in this domain with a qualified reviewer.','راجع أسئلة جديدة في هذا المجال مع مراجع مؤهل.');};
  const paths:Record<string,[string,string]>={
    numerical:['Quantitative Checks','التحقق الكمي'],analytical:['Constraint Mapping','تحديد القيود'],
    visual:['Pattern Verification','التحقق من الأنماط'],spatial:['Rotation and Layout','الدوران وتخطيط المساحات'],
    logical:['Decision Trees and Counterexamples','أشجار القرار والأمثلة المضادة'],
    linguistic:['Claims and Evidence','الادعاءات والأدلة'],creative:['Alternative Solutions','الحلول البديلة'],
    critical:['Source Evaluation','تقييم المصادر'],
  };
  const pathName=(s:DomainStat)=>paths[s.domain]?t(...paths[s.domain]):t('Guided Domain Practice','التدريب الموجّه في المجال');
  const tierContext=(() => {
    if(d.examTag?.startsWith('junior-'))return t('Use familiar school tasks and explain one worked example to a mentor.','استخدم مهام مدرسية مألوفة واشرح مثالًا محلولًا لمرشد.');
    if(d.examTag?.startsWith('university-'))return t('Apply the method to a course assignment and compare two approaches in a study group.','طبّق الطريقة على واجب دراسي وقارن نهجين ضمن مجموعة دراسة.');
    if(d.examTag?.startsWith('manager-'))return t('Apply the method to a team handover or an operational decision.','طبّق الطريقة على تسليم مهام الفريق أو على قرار تشغيلي.');
    return t('Apply the method to a cross-team decision with competing constraints and document your assumptions.','طبّق الطريقة على قرار بين الفرق بقيود متنافسة ووثّق افتراضاتك.');
  })();
  function insightPage(title: string, eyebrow: string, sections: [string,string][], key: string) {
    let page = newPage(key); header(page, eyebrow);
    let y = PAGE_H-110;
    y = drawParagraph(page,title,MARGIN,y,PAGE_W-2*MARGIN,22,display,NAVY,27)-18;
    for (const [heading,body] of sections) {
      const lines = wrapText(body,PAGE_W-2*MARGIN,10.5,font);
      if (y - lines.length * 15 - 22 < 80) { footer(page); page = newPage(key + '+'); header(page, eyebrow); y = PAGE_H - 110; }
      y = drawParagraph(page,heading,MARGIN,y,PAGE_W-2*MARGIN,13,bold,NAVY,17)-5;
      y = drawParagraph(page,body,MARGIN,y,PAGE_W-2*MARGIN,10.5,font,BODY,15)-22;
    }
    footer(page);
  }
  if (section.includes('swot')) insightPage(t('Personal SWOT profile','تحليل شخصي للقدرات'),t('DEVELOPMENT / EVIDENCE','التطوير / الأدلة'),[
    [t('Strengths in this attempt','نقاط القوة في هذه المحاولة'),strengths.length ? names(strengths) : t('No domain meets the provisional strength rule with sufficient responses.','لا يوجد مجال يستوفي قاعدة القوة الأولية مع إجابات كافية.')],
    [t('Development areas','مجالات التطوير'),gaps.length ? names(gaps) : t('No priority gap meets the current evidence rule.','لا توجد فجوة ذات أولوية وفقا لقاعدة الأدلة الحالية.')],
    [t('Opportunities to explore','فرص للاستكشاف'),strengths.length ? strengths.map(s=>practice(s)).join(' ') : t('Explore varied tasks before identifying potential strengths.','استكشف مهاما متنوعة قبل تحديد نقاط القوة المحتملة.')],
    [t('Potential challenges','التحديات المحتملة'),limited.length ? t('Limited response evidence: ','أدلة إجابة محدودة: ')+names(limited.slice(0,4)) : t('Unfamiliar formats, time pressure or language may influence performance; these were not independently measured.','قد تؤثر الصيغ غير المألوفة أو ضغط الوقت أو اللغة في الأداء ولم تقاس بصورة مستقلة.')],
    [t('Interpretation limits','حدود التفسير'),t('Rules are provisional: at least five items and 60% attempted; 75% correct marks a sample strength. These are not validated ability or population norms.','القواعد أولية: خمسة أسئلة على الأقل ومحاولة 60% منها، ونسبة 75% صحيحة مؤشر قوة في العينة وليست معيارا مقننا.')]
  ],'swot');
  if (section.includes('career')) insightPage(t('Talent and career exploration','استكشاف المواهب والمسار المهني'),t('DEVELOPMENT / EXPOSURE','التطوير / الخبرة العملية'),[
    [t('Potential talent indicators','مؤشرات المواهب المحتملة'),strengths.length ? t('Explore practical tasks supported by these measured domains: ','استكشف مهاما عملية تدعمها المجالات المقاسة التالية: ')+names(strengths) : t('There is insufficient evidence to identify a strength-based talent indicator.','لا توجد أدلة كافية لتحديد مؤشر موهبة قائم على نقاط القوة.')],
    [t('Practical applications','التطبيقات العملية'),(strengths.length?strengths:gaps).map(s=>label(s)+': '+practice(s)).join(' ') || t('Try a range of supervised learning tasks.','جرب مجموعة من المهام التعليمية تحت الإشراف.')],
    [t('Recommended exposure','الخبرات المقترحة'),gaps.map(s=>label(s)+': '+practice(s)).join(' ') || t('Maintain practice with new tasks and seek feedback.','واصل التدريب على مهام جديدة واطلب التغذية الراجعة.')],
    [t('Career interpretation','التفسير المهني'),t('Use these examples to explore academic or workplace activities appropriate to your experience. Interests, qualifications, motivation and interpersonal skills need separate evidence. Do not use this report for hiring or exclusion decisions.','استخدم الأمثلة لاستكشاف أنشطة دراسية أو مهنية تناسب خبرتك. تتطلب الميول والمؤهلات والدافعية والمهارات الشخصية أدلة مستقلة. لا يستخدم التقرير لاتخاذ قرارات التوظيف أو الاستبعاد.')]
  ],'career');
  if (section.includes('plan90')) insightPage(t('30-60-90 day action plan','خطة تطوير لمدة 90 يوما'),t('DEVELOPMENT / ACTION','التطوير / العمل'),[
    [t('Learning paths and transfer','مسارات التعلم ونقل المهارة'),gaps.length
      ? gaps.slice(0,2).map(s=>pathName(s)+': '+practice(s)).join(' ')+
        (strengths.length?t(' Transfer a method from ',' انقل طريقة من ')+label(strengths[0])+'. ':' ')+tierContext
      : t('Evidence Building: gather new responses before assigning skill-specific practice.','بناء الأدلة: اجمع إجابات جديدة قبل تخصيص تدريب لمهارة بعينها.')+' '+tierContext],
    [t('Days 1-30 | Foundation','الأيام 1-30 | الأساس'),t('Establish a baseline using new reviewed tasks. Schedule three short practice sessions weekly. ','حدد خط أساس بمهام جديدة مراجعة وحدد ثلاث جلسات تدريب قصيرة أسبوعيا. ')+(gaps.length?names(gaps.slice(0,2)):t('Explore all measured domains.','استكشف جميع المجالات المقاسة.'))],
    [t('Days 31-60 | Application','الأيام 31-60 | التطبيق'),(gaps.length?gaps.slice(0,2).map(practice).join(' '):t('Complete a practical case and explain the reasoning to a mentor.','أنجز حالة عملية واشرح التفكير لمرشد.'))],
    [t('Days 61-90 | Consolidation','الأيام 61-90 | التثبيت'),t('Complete a new comparable practice assessment. Compare correct, attempted and skipped counts, and document one practical example of progress.','أكمل تقييما تدريبيا جديدا قابلا للمقارنة وقارن عدد الإجابات الصحيحة والمحاولات والأسئلة المتروكة ووثق مثالا عمليا للتقدم.')],
    [t('Guide for team leaders','دليل لقادة الفرق'),t('Discuss one strength the candidate can share with peers. Verify any proposed growth area with a work sample. Choose a coached task and review it in two weeks. Treat limited evidence as a prompt to gather observations.','ناقش نقطة قوة يمكن للمتقدم مشاركتها مع زملائه. تحقّق من مجال التطوير المقترح عبر عينة عمل. اختر مهمة بإشراف وراجعها بعد أسبوعين. عند ضعف الأدلة اجمع ملاحظات إضافية.')]
  ],'plan90');

  // ======== OMS-DEV-063: full 15-page report (cover, contents, charts, deep dives, risk, schedule, verification) ========
  const W_ = PAGE_W - 2 * MARGIN;
  const SUB = rgb(0.278, 0.325, 0.4);
  const GREY_SKIP = rgb(0.8, 0.82, 0.84);
  const AMBER = rgb(0.78, 0.54, 0.09);
  const rawOf = (page: any) => pageReg.find(r => r.page === page)!.raw;
  // QR drawn on the raw page (never mirrored) with a 4-module quiet zone so phone cameras read it.
  function drawQr(page: any, x: number, y: number, size: number, url: string) {
    const raw = rawOf(page);
    const qx = ar ? PAGE_W - x - size : x;
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const n = qr.getModuleCount(), cell = size / (n + 8);
    raw.drawRectangle({ x: qx, y, width: size, height: size, color: OMS.WHITE, borderColor: GRAY_LINE, borderWidth: 0.6 });
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) raw.drawRectangle({ x: qx + (c + 4) * cell, y: y + size - (r + 5) * cell, width: cell + 0.02, height: cell + 0.02, color: NAVY });
    }
  }
  function title(page: any, text: string, y: number, lead?: string): number {
    page.drawText(text, { x: MARGIN, y, size: 24, font: display, color: NAVY });
    y -= 26;
    if (lead) y = drawParagraph(page, lead, MARGIN, y, W_, 9.5, font, SUB, 13) - 14;
    return y;
  }
  // Flowing text: starts a continuation page when the current one is full (never throws).
  function flow(key: string, eyebrow: string) {
    let page = newPage(key); header(page, eyebrow);
    const st = { page, y: PAGE_H - 110 };
    return {
      st,
      need(h: number) { if (st.y - h < 80) { footer(st.page); st.page = newPage(key + '+'); header(st.page, eyebrow); st.y = PAGE_H - 110; } },
      done() { footer(st.page); },
    };
  }
  const rateOf = (s: DomainStat) => (s.total ? s.correct / s.total : 0);
  const EXERCISE: Record<string, [string, string]> = {
    numerical: ['Take one monthly budget or price list and recompute three totals by hand, then check them against a calculator.', 'خذ ميزانية شهرية أو قائمة أسعار وأعد حساب ثلاثة إجماليات يدويا ثم راجعها بالآلة الحاسبة.'],
    analytical: ['Write a five-rule seating or scheduling puzzle and solve it with a constraint table.', 'اكتب لغزا لترتيب مقاعد أو جدول مواعيد بخمس قواعد وحله بجدول قيود.'],
    visual: ['Describe the rule behind three charts or matrices in one sentence each, then test it on a fourth.', 'صف القاعدة وراء ثلاثة رسوم أو مصفوفات بجملة واحدة لكل منها ثم اختبرها على رابعة.'],
    spatial: ['Sketch an object from the front, side and top, then check the views against each other.', 'ارسم جسما من الأمام والجانب والأعلى ثم طابق المساقط ببعضها.'],
    logical: ['Take five everyday claims and label each conclusion as certain, possible or not supported.', 'خذ خمس عبارات يومية وصنف كل استنتاج إلى مؤكد أو ممكن أو غير مدعوم.'],
    linguistic: ['Summarize a one-page article in three sentences and mark which sentence is evidence and which is opinion.', 'لخص مقالا من صفحة في ثلاث جمل وحدد أي جملة دليل وأيها رأي.'],
    creative: ['List four different ways to solve one practical problem, then pick one using two clear criteria.', 'اكتب أربع طرق مختلفة لحل مشكلة عملية واحدة ثم اختر واحدة بمعيارين واضحين.'],
    critical: ['Compare two short sources on the same topic and list one assumption in each.', 'قارن مصدرين قصيرين عن الموضوع نفسه واكتب افتراضا واحدا في كل منهما.'],
  };
  const exerciseOf = (s: DomainStat) => { const v = EXERCISE[s.domain]; return v ? t(v[0], v[1]) : t('Solve three new reviewed items in this domain and explain each step.', 'حل ثلاثة أسئلة جديدة مراجعة في هذا المجال واشرح كل خطوة.'); };
  const dName = (s: DomainStat) => DL[s.domain] ?? t('Other assessed domain', 'مجال آخر مقاس');

  // Cover uses the approved report layout. Values are drawn from the completed attempt.
  if (section.includes('cover')) {
    const page = newPage('cover');
    const raw = rawOf(page);
    raw.drawRectangle({ x: 26, y: 26, width: PAGE_W - 52, height: PAGE_H - 52, borderColor: OMS.GOLD_DARK, borderWidth: 1 });
    const x = 73, width = PAGE_W - 2 * x;
    const coverDisplay = ar ? display : await pdf.embedFont(StandardFonts.TimesRomanBold);
    const lockup = 'MINDProof';
    page.drawText(lockup, { x: 56, y: PAGE_H - 66, size: 15, font: bold, color: NAVY });
    page.drawText('A S S E S S M E N T', { x: 56, y: PAGE_H - 80, size: 6, font: bold, color: OMS.GOLD_DARK });
    const company = 'O M S A Z E';
    page.drawText(company, { x: PAGE_W - 56 - bold.widthOfTextAtSize(company, 12), y: PAGE_H - 66, size: 12, font: bold, color: NAVY });

    let y = PAGE_H - 223;
    page.drawText(t('A S S E S S M E N T  R E P O R T', 'تقرير التقييم'), { x, y, size: 8.5, font: bold, color: OMS.GOLD_DARK });
    y = drawParagraph(page, t('Reasoning Profile Report', 'تقرير الملف الاستدلالي'), x, y - 52, ar ? width : 380, ar ? 34 : 42, coverDisplay, NAVY, 47) - 2;
    y = drawParagraph(page, examName(d.examTag, ar ? 'ar' : 'en'), x, y + 10, width, 11, font, SUB, 15) - 3;
    page.drawRectangle({ x, y, width: 108, height: 4, color: OMS.GOLD_DARK });
    y -= 30;
    page.drawText(t('Prepared for', 'أعد للمتقدم'), { x, y, size: 10, font, color: MUTED });
    y = drawParagraph(page, name, x, y - 34, width, 28, ar ? nameFont : arabicName ? nameFont : coverDisplay, NAVY, 33);
    const assessmentDate = new Date(d.submittedAt ?? '');
    const dateText = Number.isFinite(assessmentDate.valueOf())
      ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(assessmentDate)
      : fmtDate(d.submittedAt);
    page.drawText(t('Assessment date: ', 'تاريخ التقييم: ') + dateText, { x, y: y + 4, size: 10.5, font, color: BODY });
    if (d.candidateNo) {
      const label = t('Candidate number: ', 'رقم المتقدم: ');
      page.drawText(label, { x, y: y - 12, size: 10.5, font, color: BODY });
      page.drawText(d.candidateNo, { x: x + font.widthOfTextAtSize(label, 10.5) + 4, y: y - 12, size: 10.5, font: B.font, color: BODY });
    }
    y -= 62;
    page.drawRectangle({ x, y, width: 163, height: 40, color: rgb(0.98, 0.97, 0.94), borderColor: OMS.GOLD_DARK, borderWidth: 0.7 });
    const result = t('Result', 'النتيجة');
    page.drawText(result, { x: x + 20, y: y + 15, size: 12, font, color: MUTED });
    page.drawText(t(C + ' of ' + N, C + ' من ' + N), { x: x + 72, y: y + 15, size: 13, font: bold, color: NAVY });

    if (verifyUrl) drawQr(page, x + 4, 148, 86, verifyUrl);
    const verifyX = verifyUrl ? x + 114 : x;
    page.drawText(t('Verify this report', 'تحقق من هذا التقرير'), { x: verifyX, y: 207, size: 12, font: ar ? bold : coverDisplay, color: NAVY });
    page.drawText(reportId, { x: verifyX, y: 185, size: 11, font: bold, color: NAVY });
    if (verifyUrl) drawParagraph(page, winAnsiSafe(verifyUrl.replace(/^https:\/\//, '')), verifyX, 165, width - (verifyX - x), 8.5, font, SUB, 11);

    page.drawRectangle({ x, y: 85, width: 1.2, height: 25, color: OMS.GOLD_DARK });
    drawParagraph(page, t('Practice and developmental assessment performance. No validated score, norms or percentiles are given.', 'أداء تدريبي وتطويري في التقييم. لا يتضمن درجة معتمدة أو معايير مرجعية أو رتبا مئوية.'), x + 9, 101, width - 12, 8.5, font, SUB, 11);
  }

  // ---------------- Contents and how to read ----------------
  if (section.includes('contents')) {
    const page = newPage('contents');
    header(page, t('PRACTICE INSIGHTS / CONTENTS', 'نتائج التدريب / المحتويات'));
    let y = title(page, t('What is inside', 'محتويات التقرير'), PAGE_H - 110, t('The report moves from your results to what they mean and then to a plan you can follow.', 'ينتقل التقرير من نتائجك إلى معناها ثم إلى خطة يمكنك اتباعها.'));
    const toc: [string, string][] = [
      [t('Your practice profile', 'ملفك التدريبي'), 'overview'], [t('Domain performance map', 'خريطة الأداء في المجالات'), 'radar'],
      [t('Domain breakdown', 'تفاصيل كل مجال'), 'breakdown'], [t('Response pattern by domain', 'نمط الإجابات في كل مجال'), 'pattern'],
      [t('Strengths in detail', 'نقاط القوة بالتفصيل'), 'strengths'], [t('Development areas in detail', 'مجالات التطوير بالتفصيل'), 'gaps'],
      [t('Personal SWOT profile', 'تحليل شخصي للقدرات'), 'swot'], [t('Talent and career exploration', 'استكشاف المواهب والمسار المهني'), 'career'],
      [t('Risks and interpretation limits', 'المخاطر وحدود التفسير'), 'risk'], [t('Turn results into practice', 'حول النتائج إلى تدريب'), 'plan'],
      [t('30-60-90 day action plan', 'خطة تطوير لمدة 90 يوما'), 'plan90'], [t('12-week practice schedule', 'جدول تدريب لمدة 12 أسبوعا'), 'weeks'],
      [t('Verification and sign-off', 'التحقق والاعتماد'), 'verify'],
    ];
    for (const [label, key] of toc) {
      contents.push({ y, key });
      page.drawText(label, { x: MARGIN, y, size: 11, font, color: BODY });
      page.drawLine({ start: { x: MARGIN, y: y - 7 }, end: { x: PAGE_W - MARGIN, y: y - 7 }, thickness: 0.4, color: GRAY_LINE });
      y -= 22;
    }
    y -= 18;
    page.drawText(t('How to read the colors', 'كيف تقرأ الألوان'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 20;
    ([[TEAL, t('Teal: 75% or more correct in a domain, a strength in this sample.', 'أزرق: 75% أو أكثر صحيحة في المجال، نقطة قوة في هذه العينة.')],
      [AMBER, t('Amber: 40% to 74% correct, mixed result.', 'برتقالي: من 40% إلى 74% صحيحة، نتيجة متوسطة.')],
      [CORAL, t('Coral: under 40% correct, review recommended.', 'أحمر: أقل من 40% صحيحة، يوصى بالمراجعة.')],
      [GREY_SKIP, t('Grey: skipped or no response evidence.', 'رمادي: أسئلة متروكة أو بلا إجابات.')]] as [any, string][]).forEach(([c, txt]) => {
      page.drawRectangle({ x: MARGIN, y: y - 8, width: 10, height: 10, color: c });
      page.drawText(txt, { x: MARGIN + 18, y: y - 7, size: 9.5, font, color: BODY });
      y -= 20;
    });
    footer(page);
  }

  // ---------------- Response pattern chart ----------------
  if (section.includes('pattern')) {
    const page = newPage('pattern');
    header(page, t('PRACTICE INSIGHTS / RESPONSE PATTERN', 'نتائج التدريب / نمط الإجابات'));
    let y = title(page, t('Response pattern by domain', 'نمط الإجابات في كل مجال'), PAGE_H - 110, t('Each bar splits the questions of one domain into correct, not correct and skipped. A long grey part points to time or format; a long coral part points to the method.', 'يقسم كل شريط أسئلة المجال إلى صحيحة وغير صحيحة ومتروكة. الجزء الرمادي الطويل يشير إلى الوقت أو شكل السؤال، والجزء الأحمر الطويل يشير إلى طريقة الحل.'));
    const labelW = 150, chartX = MARGIN + labelW, chartW = W_ - labelW - 40, barH = 16;
    [0, 25, 50, 75, 100].forEach(v => {
      const x = chartX + (v / 100) * chartW;
      page.drawLine({ start: { x, y: y + 4 }, end: { x, y: y - Math.max(1, nD) * 30 }, thickness: 0.4, color: GRAY_LINE });
      const lbl = `${v}%`;
      page.drawText(lbl, { x: x - font.widthOfTextAtSize(lbl, 7) / 2, y: y + 8, size: 7, font, color: MUTED2 });
    });
    y -= 6;
    domains.forEach(s => {
      const w = Math.max(0, s.attempted - s.correct);
      page.drawText(dName(s), { x: MARGIN, y: y - 12, size: 9, font: bold, color: NAVY });
      let bx = chartX;
      ([[s.correct, TEAL], [w, CORAL], [s.skipped, GREY_SKIP]] as [number, any][]).forEach(([v, c]) => {
        const bw = s.total ? (v / s.total) * chartW : 0;
        if (bw > 0) { page.drawRectangle({ x: bx, y: y - barH, width: bw, height: barH, color: c }); bx += bw; }
      });
      const p = `${pct1(s.correct, s.total)}%`;
      page.drawText(p, { x: chartX + chartW + 6, y: y - 12, size: 8.5, font: bold, color: NAVY });
      y -= 30;
    });
    y -= 6;
    let lx = MARGIN;
    ([[t('Correct', 'صحيحة'), TEAL], [t('Not correct', 'غير صحيحة'), CORAL], [t('Skipped', 'متروكة'), GREY_SKIP]] as [string, any][]).forEach(([l, c]) => {
      page.drawRectangle({ x: lx, y: y - 7, width: 8, height: 8, color: c });
      page.drawText(l, { x: lx + 12, y: y - 7, size: 9, font, color: BODY });
      lx += 12 + font.widthOfTextAtSize(l, 9) + 24;
    });
    y -= 30;
    const skipHeavy = domains.filter(s => s.total && s.skipped / s.total >= 0.3);
    const wrongHeavy = domains.filter(s => s.attempted && (s.attempted - s.correct) / s.total >= 0.5);
    page.drawText(t('What the pattern shows', 'ماذا يوضح النمط'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    y = drawParagraph(page, skipHeavy.length ? t('Many skips in: ', 'أسئلة متروكة كثيرة في: ') + skipHeavy.map(dName).join(' | ') + t('. Practice pacing and unfamiliar formats here first.', '. تدرب على إدارة الوقت والأشكال غير المألوفة هنا أولا.') : t('No domain had a high share of skipped questions.', 'لا يوجد مجال فيه نسبة عالية من الأسئلة المتروكة.'), MARGIN, y, W_, 10, font, BODY, 13.5) - 8;
    drawParagraph(page, wrongHeavy.length ? t('Half or more not correct in: ', 'نصف الأسئلة أو أكثر غير صحيحة في: ') + wrongHeavy.map(dName).join(' | ') + t('. Review the method step by step before doing more items.', '. راجع طريقة الحل خطوة بخطوة قبل حل أسئلة أكثر.') : t('No domain had half or more of its questions answered incorrectly.', 'لا يوجد مجال كانت نصف أسئلته أو أكثر غير صحيحة.'), MARGIN, y, W_, 10, font, BODY, 13.5);
    footer(page);
  }

  // ---------------- Strengths and development areas in detail ----------------
  function detailPages(key: string, eyebrow: string, heading: string, lead: string, list: DomainStat[], empty: string, accent: any, kind: 'strength' | 'gap') {
    const f = flow(key, eyebrow);
    f.st.y = title(f.st.page, heading, f.st.y, lead);
    if (!list.length) { f.st.page.drawText(empty, { x: MARGIN, y: f.st.y, size: 10, font, color: MUTED }); f.done(); return; }
    list.forEach((s, i) => {
      const body1 = kind === 'strength'
        ? t(`You answered ${s.correct} of ${s.total} correctly, ${pct1(s.correct, s.total)}%, with ${s.skipped} skipped. Use this domain as an anchor: explain to yourself how you solved these items and reuse that method elsewhere.`, `أجبت إجابة صحيحة عن ${s.correct} من ${s.total}، بنسبة ${pct1(s.correct, s.total)}%، وتركت ${s.skipped}. استخدم هذا المجال كنقطة ارتكاز: اشرح لنفسك كيف حللت أسئلته وانقل الطريقة إلى مجالات أخرى.`)
        : t(`You answered ${s.correct} of ${s.total} correctly, ${pct1(s.correct, s.total)}%, with ${Math.max(0, s.attempted - s.correct)} not correct and ${s.skipped} skipped. Method to practice: ${DT[s.domain] ?? 'review each step with a qualified reviewer.'}`, `أجبت إجابة صحيحة عن ${s.correct} من ${s.total}، بنسبة ${pct1(s.correct, s.total)}%، وكانت ${Math.max(0, s.attempted - s.correct)} غير صحيحة و ${s.skipped} متروكة. الطريقة المقترحة: ${DT[s.domain] ?? 'راجع كل خطوة مع مراجع مؤهل.'}`);
      const body2 = t('Try this: ', 'جرب هذا: ') + exerciseOf(s);
      const l1 = wrapText(body1, W_ - 40, 9.5, font).length, l2 = wrapText(body2, W_ - 40, 9.5, font).length;
      const cardH = 50 + (l1 + l2) * 13;
      f.need(cardH + 12);
      const p = f.st.page; let y = f.st.y;
      p.drawRectangle({ x: MARGIN, y: y - cardH, width: W_, height: cardH, color: GRAY_BG });
      p.drawRectangle({ x: MARGIN, y: y - cardH, width: 4, height: cardH, color: accent });
      p.drawText(`${String(i + 1).padStart(2, '0')}  ${dName(s)}`, { x: MARGIN + 18, y: y - 20, size: 12.5, font: bold, color: NAVY });
      const barX = MARGIN + 18, barY = y - 34, barW = W_ - 40;
      p.drawRectangle({ x: barX, y: barY, width: barW, height: 5, color: GRAY_LINE });
      if (s.total) p.drawRectangle({ x: barX, y: barY, width: barW * rateOf(s), height: 5, color: accent });
      let yy = drawParagraph(p, body1, MARGIN + 18, y - 50, W_ - 40, 9.5, font, BODY, 13);
      drawParagraph(p, body2, MARGIN + 18, yy - 2, W_ - 40, 9.5, font, SUB, 13);
      f.st.y = y - cardH - 12;
    });
    f.done();
  }
  const strengthList = strengths;
  const gapList = gaps;
  const insufficient = t('Insufficient response evidence. Complete more of a comparable assessment before judging skills.',
    'أدلة الإجابة غير كافية. أجب عن مزيد من الأسئلة في تقييم مماثل قبل الحكم على المهارات.');
  if (section.includes('strengths')) detailPages('strengths', t('DEVELOPMENT / STRENGTHS', 'التطوير / نقاط القوة'),
    t('Strengths in detail', 'نقاط القوة بالتفصيل'),
    t('Domains with sufficient coverage and at least 75% correct in this attempt.', 'المجالات التي تتوفر فيها تغطية كافية وبلغت فيها نسبة الصحيح 75% على الأقل.'),
    strengthList,lowCoverage?insufficient:t('There is no evidenced strength under the current rule.','لا توجد نقطة قوة مثبتة وفق القاعدة الحالية.'),TEAL,'strength');
  if (section.includes('gaps')) detailPages('gaps',t('DEVELOPMENT / GROWTH AREAS', 'التطوير / مجالات التحسين'),
    t('Development areas in detail', 'مجالات التطوير بالتفصيل'),
    t('Domains with sufficient coverage and less than 75% correct, with a practice task for each.',
      'المجالات التي تتوفر فيها تغطية كافية وكانت نسبة الصحيح فيها أقل من 75%، مع تمرين لكل مجال.'),
    gapList,lowCoverage?insufficient:t('There is no evidenced development priority under the current rule.','لا توجد أولوية تطوير مثبتة وفق القاعدة الحالية.'),CORAL,'gap');

  // ---------------- Risks and interpretation limits ----------------
  if (section.includes('risk')) {
    const page = newPage('risk');
    header(page, t('INTERPRETATION / RISK', 'التفسير / المخاطر'));
    let y = title(page, t('Risks and interpretation limits', 'المخاطر وحدود التفسير'), PAGE_H - 110, t('Before acting on this report, check what could make one attempt look better or worse than your real level.', 'قبل الاعتماد على هذا التقرير، راجع ما قد يجعل محاولة واحدة تبدو أفضل أو أسوأ من مستواك الحقيقي.'));
    const skipRate = N ? S / N : 0, acc = A ? C / A : 0, minTotal = domains.length ? Math.min(...domains.map(s => s.total)) : 0;
    const lv = (h: boolean, m: boolean) => (h ? 2 : m ? 1 : 0);
    const risks: [string, number, string][] = [
      [t('Skipped questions', 'الأسئلة المتروكة'), lv(skipRate > 0.2, skipRate > 0.1), t(`${pct1(S, N)}% skipped. Many skips usually mean time pressure or unfamiliar formats.`, `نسبة المتروك ${pct1(S, N)}%. كثرة المتروك تعني غالبا ضغط الوقت أو أشكالا غير مألوفة.`)],
      [t('Guessing noise', 'تأثير التخمين'), lv(A > 0 && acc < 0.35, A > 0 && acc < 0.5), t(`${pct1(C, A)}% of answered items were correct. Results close to chance are hard to read.`, `نسبة الصحيح من المجاب ${pct1(C, A)}%. النتائج القريبة من الصدفة صعبة التفسير.`)],
      [t('Small samples per domain', 'عينات صغيرة في كل مجال'), lv(minTotal < 5, minTotal < 10), t(`The smallest domain has ${minTotal} questions. One answer can move a small domain a lot.`, `أصغر مجال فيه ${minTotal} أسئلة. إجابة واحدة قد تغير نسبة المجال الصغير كثيرا.`)],
      [t('Uneven profile', 'تفاوت الملف'), lv(stdevPct >= 24, stdevPct >= 12), t(`Spread between domains is ${stdevPct.toFixed(1)} points. Confirm big gaps with a second attempt.`, `التفاوت بين المجالات ${stdevPct.toFixed(1)} نقطة. أكد الفجوات الكبيرة بمحاولة ثانية.`)],
      [t('Scope of the results', 'حدود النتائج'), 2, t('Use these practice results to guide your next steps.', 'استخدم نتائج التدريب لاختيار خطواتك التالية.')],
      [t('Language and format', 'اللغة وشكل السؤال'), 1, t('Some language items stay in English. Reading speed and the device used may affect results.', 'بعض أسئلة اللغة تبقى بالإنجليزية. سرعة القراءة والجهاز المستخدم قد يؤثران في النتائج.')],
    ];
    const LV = [[t('Low', 'منخفض'), TEAL], [t('Medium', 'متوسط'), AMBER], [t('High', 'مرتفع'), CORAL]] as [string, any][];
    risks.forEach(([k, l, txt]) => {
      const lines = wrapText(txt, W_ - 230, 9, font);
      const h = Math.max(30, lines.length * 12 + 14);
      page.drawRectangle({ x: MARGIN, y: y - h, width: W_, height: h, color: GRAY_BG });
      page.drawText(k, { x: MARGIN + 12, y: y - 19, size: 10, font: bold, color: NAVY });
      page.drawRectangle({ x: MARGIN + 150, y: y - 22, width: 58, height: 15, color: LV[l][1] });
      const lw = bold.widthOfTextAtSize(LV[l][0], 8);
      page.drawText(LV[l][0], { x: MARGIN + 179 - lw / 2, y: y - 18, size: 8, font: bold, color: OMS.WHITE });
      lines.forEach((ln, i) => page.drawText(ln, { x: MARGIN + 220, y: y - 17 - i * 12, size: 9, font, color: BODY }));
      y -= h + 8;
    });
    y -= 10;
    page.drawText(t('Do not use this report for', 'لا تستخدم هذا التقرير في'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    drawParagraph(page, t('Hiring, admission, promotion or exclusion decisions; clinical or educational diagnosis; comparing yourself with other people. Use it to plan practice and to track your own progress over time.', 'قرارات التوظيف أو القبول أو الترقية أو الاستبعاد، أو التشخيص الطبي أو التعليمي، أو مقارنة نفسك بغيرك. استخدمه لتخطيط التدريب ومتابعة تقدمك أنت مع الوقت.'), MARGIN, y, W_, 10, font, BODY, 13.5);
    footer(page);
  }

  // ---------------- 12-week schedule ----------------
  if (section.includes('weeks')) {
    const page = newPage('weeks');
    header(page, t('DEVELOPMENT / SCHEDULE', 'التطوير / الجدول'));
    let y = title(page, t('12-week practice schedule', 'جدول تدريب لمدة 12 أسبوعا'), PAGE_H - 110, t('Three short sessions a week. Weeks rotate through your growth areas first, then keep strengths active. Retest in week 12.', 'ثلاث جلسات قصيرة أسبوعيا. تبدأ الأسابيع بمجالات التحسين ثم تحافظ على نقاط القوة. أعد الاختبار في الأسبوع 12.'));
    const focus = [...gapList, ...strengthList.filter(s => !gapList.includes(s))];
    const fallback = domains.length ? domains : [];
    const cols = [MARGIN, MARGIN + 60, MARGIN + 200];
    page.drawRectangle({ x: MARGIN, y: y - 20, width: W_, height: 20, color: NAVY });
    [t('Week', 'الأسبوع'), t('Focus', 'التركيز'), t('Activity and checkpoint', 'النشاط ونقطة التحقق')].forEach((h, i) => page.drawText(h, { x: cols[i] + 8, y: y - 14, size: 8.5, font: bold, color: OMS.WHITE }));
    y -= 20;
    for (let wk = 1; wk <= 12; wk++) {
      const src = focus.length ? focus : fallback;
      const s = src.length ? src[(wk - 1) % src.length] : null;
      const fName = wk === 12 ? t('Retest', 'إعادة الاختبار') : wk === 6 ? t('Mid review', 'مراجعة منتصف المدة') : s ? dName(s) : t('All domains', 'كل المجالات');
      const act = wk === 12 ? t('Take a new comparable practice attempt and compare with this report.', 'أد محاولة تدريب جديدة مماثلة وقارنها بهذا التقرير.')
        : wk === 6 ? t('Redo 10 mixed items, note time per item and what changed.', 'أعد حل 10 أسئلة متنوعة وسجل الوقت لكل سؤال وما الذي تغير.')
        : s ? exerciseOf(s) : t('Solve 10 mixed reviewed items and explain each answer.', 'حل 10 أسئلة متنوعة مراجعة واشرح كل إجابة.');
      const lines = wrapText(act, W_ - 210, 8.5, font);
      const h = Math.max(24, lines.length * 11 + 10);
      if (wk % 2 === 0) page.drawRectangle({ x: MARGIN, y: y - h, width: W_, height: h, color: GRAY_BG });
      page.drawText(t(`Week ${wk}`, `الأسبوع ${wk}`), { x: cols[0] + 8, y: y - 15, size: 8.5, font: bold, color: NAVY });
      page.drawText(fName, { x: cols[1] + 8, y: y - 15, size: 8.5, font: bold, color: wk === 12 || wk === 6 ? OMS.GOLD_DARK : NAVY });
      lines.forEach((ln, i) => page.drawText(ln, { x: cols[2] + 8, y: y - 15 - i * 11, size: 8.5, font, color: BODY }));
      y -= h;
    }
    footer(page);
  }

  // ---------------- Verification and sign-off ----------------
  if (section.includes('verify')) {
    const page = newPage('verify');
    header(page, t('VERIFICATION / SIGN-OFF', 'التحقق / الاعتماد'));
    let y = title(page, t('Verification and sign-off', 'التحقق والاعتماد'), PAGE_H - 110, t('This report and the completion certificate carry the same ID. Anyone you share them with can check the record online.', 'يحمل هذا التقرير وشهادة الإتمام الرقم نفسه. يمكن لأي شخص تشاركهما معه التحقق من السجل على الإنترنت.'));
    const boxH = 150;
    page.drawRectangle({ x: MARGIN, y: y - boxH, width: W_, height: boxH, color: GRAY_BG });
    if (verifyUrl) drawQr(page, MARGIN + 16, y - boxH + 16, 118, verifyUrl);
    const tx = MARGIN + (verifyUrl ? 150 : 16);
    page.drawText(t('REPORT ID', 'رقم التقرير'), { x: tx, y: y - 28, size: 8, font: bold, color: MUTED });
    page.drawText(reportId, { x: tx, y: y - 48, size: 16, font: bold, color: NAVY });
    drawParagraph(page, verifyUrl ? t('Scan the code or open the verification page and enter the ID. A valid record shows the name, assessment and date. The ID stays the same if the report is sent again.', 'امسح الرمز أو افتح صفحة التحقق وأدخل الرقم. السجل الصحيح يعرض الاسم والاختبار والتاريخ. يبقى الرقم كما هو إذا أعيد إرسال التقرير.') : t('Verification is not available for this run yet. Keep the run number for any enquiry.', 'التحقق غير متاح لهذه المحاولة بعد. احتفظ برقم المحاولة لأي استفسار.'), tx, y - 70, W_ - (tx - MARGIN) - 16, 9, font, SUB, 12.5);
    y -= boxH + 26;
    page.drawText(t('Your data', 'بياناتك'), { x: MARGIN, y, size: 12, font: bold, color: NAVY });
    y -= 18;
    y = drawParagraph(page, t('The verification page shows only the name, assessment, date and status. Your answers and email address are never shown there. To ask for a copy or a correction, reply to the email that carried this report.', 'تعرض صفحة التحقق الاسم والاختبار والتاريخ والحالة فقط، ولا تعرض إجاباتك ولا بريدك الإلكتروني أبدا. لطلب نسخة أو تصحيح، رد على الرسالة التي وصلك فيها هذا التقرير.'), MARGIN, y, W_, 10, font, BODY, 13.5);
    const sigY = MARGIN + 60;
    const fit = (img: any, maxW: number, maxH: number) => { const k = Math.min(maxW / img.width, maxH / img.height); return { width: img.width * k, height: img.height * k }; };
    const sigBlockW = 210, rightX = PAGE_W - MARGIN - sigBlockW;
    const sig1 = ar ? B.signatureArCert : B.signatureEnCert;
    if (sig1) { const dm = fit(sig1, 150, 50); page.drawImage(sig1, { x: MARGIN, y: sigY + 28, width: dm.width, height: dm.height }); }
    page.drawLine({ start: { x: MARGIN, y: sigY + 26 }, end: { x: MARGIN + sigBlockW, y: sigY + 26 }, thickness: 0.7, color: NAVY });
    page.drawText(t(SIGNER.name, 'محمد طاهر عشعش'), { x: MARGIN, y: sigY + 12, size: 10, font: bold, color: NAVY });
    page.drawText(t(SIGNER.title, SIGNER.titleAr), { x: MARGIN, y: sigY, size: 8.5, font, color: MUTED });
    page.drawLine({ start: { x: rightX, y: sigY + 26 }, end: { x: rightX + sigBlockW, y: sigY + 26 }, thickness: 0.7, color: NAVY });
    footer(page);
  }

  return { bytes: await pdf.save(), keys: pageReg.map(row => row.key), contents };
}

// The approved seal is an 8-bit, non-interlaced RGB PNG. Its IDAT data uses the
// same Flate and row predictors supported by PDF, so preserve the original
// pixels without decoding and compressing the image again for every report.
function embedReportSeal(pdf: PDFDocument) {
  const png = omsazeSealBytes();
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (png[24] !== 8 || png[25] !== 2 || png[26] || png[27] || png[28]) {
    throw new Error('Unexpected report seal PNG format');
  }
  const data = new Uint8Array(png.length);
  let size = 0;
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = view.getUint32(offset);
    if (offset + length + 12 > png.length) throw new Error('Invalid report seal PNG');
    if (view.getUint32(offset + 4) === 0x49444154) {
      data.set(png.subarray(offset + 8, offset + 8 + length), size);
      size += length;
    }
    offset += length + 12;
  }
  if (!size) throw new Error('Report seal PNG has no image data');
  return pdf.context.register(pdf.context.stream(data.subarray(0, size), {
    Type: 'XObject', Subtype: 'Image', ColorSpace: 'DeviceRGB',
    Width: width, Height: height, BitsPerComponent: 8, Filter: 'FlateDecode',
    DecodeParms: { Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: width },
  }));
}

export async function assembleReport(d: ReportMail, sections: ReportSection[]): Promise<Uint8Array> {
  const ar = d.lang === 'ar';
  const t = (en: string, a: string) => ar ? a : en;
  const pdf = await PDFDocument.create();
  const name = hasArabic(d.name) ? String(d.name).trim() : winAnsiSafe(d.name);
  pdf.setTitle(t(`OMSAZE Practice Report - ${name}`, `تقرير التدريب من OMSAZE - ${name}`));
  const brand = await loadBrand(pdf);
  const fonts = ar ? await loadArabicFonts(pdf) : brand;
  const { font, bold } = fonts;
  const seal = embedReportSeal(pdf);
  const contents = sections.flatMap(section => section.contents);
  const pages: { page: PDFPage; key: string }[] = [];
  for (const section of sections) {
    const source = await PDFDocument.load(section.bytes);
    if (source.getPageCount() !== section.keys.length) throw new Error('Report section page count mismatch');
    const copied = await pdf.copyPages(source, source.getPageIndices());
    pages.push(...copied.map((page, i) => ({ page, key: section.keys[i] })));
  }
  const rank = (key: string) => PAGE_ORDER.indexOf(key.replace(/\++$/, '') as PageKey);
  pages.sort((a, b) => rank(a.key) - rank(b.key));
  if (PAGE_ORDER.some(key => !pages.some(page => page.key === key))) throw new Error('Report section missing');
  function drawFooter(page: any, pageLabel: string) {
    page.drawLine({ start: { x: MARGIN, y: 56 }, end: { x: PAGE_W - MARGIN, y: 56 }, thickness: 0.6, color: GRAY_LINE });
    page.drawText(t('Reasoning Profile Report', 'تقرير الملف الاستدلالي'), { x: MARGIN, y: 42, size: 7.5, font, color: MUTED2 });
    const lbl = t(`MindProof report | ${pageLabel}`, `صفحة ${pageLabel}`);
    const w = font.widthOfTextAtSize(lbl, 7.5);
    page.drawText(lbl, { x: PAGE_W - MARGIN - w, y: 42, size: 7.5, font, color: MUTED2 });
  }
  for (const [i, { page: raw, key }] of pages.entries()) {
    pdf.addPage(raw);
    const page = ar ? mirrorPage(raw, PAGE_W) : raw;
    if (key !== 'cover') drawFooter(page, `${i + 1} / ${pages.length}`);
    const image = raw.node.newXObject('Seal', seal);
    raw.pushOperators(pushGraphicsState(), translate((PAGE_W - 40) / 2, 11), scale(40, 40), drawObject(image), popGraphicsState());
    if (key === 'verify') {
      const sealSize = 76;
      const signatureBlockCenter = MARGIN + 105;
      const center = ar ? signatureBlockCenter : PAGE_W - signatureBlockCenter;
      raw.pushOperators(
        pushGraphicsState(), translate(center - sealSize / 2, MARGIN + 86),
        scale(sealSize, sealSize), drawObject(image), popGraphicsState(),
      );
    }
    if (key === 'contents') {
      for (const row of contents) {
        const pageIndex = pages.findIndex(entry => entry.key === row.key);
        const number = pageIndex >= 0 ? String(pageIndex + 1) : '-';
        page.drawText(number, { x: PAGE_W - MARGIN - bold.widthOfTextAtSize(number, 11), y: row.y, size: 11, font: bold, color: NAVY });
      }
    }
  }
  return pdf.save();
}

export async function reportPdfBytes(d: ReportMail): Promise<Uint8Array> {
  const sections = [];
  for (const section of reportSections) sections.push(await renderReportSection(d, section));
  return assembleReport(d, sections);
}

function reportSummaryHtml(d: ReportMail): string {
  const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const sigs = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:2px solid #D7B56D;padding-top:12px"><tr>
    <td style="padding-right:24px;vertical-align:bottom"><img src="${documentOrigin()}/assets/signature-en.png" alt="Mohamed Taher Eshesh" width="170" style="display:block;max-width:170px;height:auto"><div style="font-size:12px;color:#102D46;font-weight:bold;margin-top:4px">Mohamed Taher Eshesh</div></td>
    <td style="vertical-align:bottom"><img src="${documentOrigin()}/assets/signature-ar.png" alt="محمد طاهر عشعش" width="120" style="display:block;max-width:120px;height:auto"></td>
  </tr></table>`;
  if (d.lang === 'ar') {
    return `<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;color:#1D2939;max-width:560px;text-align:right">
  <p>مرحبا ${esc(d.name)}،</p>
  <p>شكرا لإتمامك اختبار التدريب من OMSAZE: <b>${esc(examName(d.examTag, 'ar'))}</b>. عدد إجاباتك الصحيحة: <b dir="ltr">${esc(d.correct)} / ${esc(d.total)}</b>.</p>
  <p>تجد مرفقا بهذه الرسالة ملفين PDF: تقرير التدريب الكامل في 15 صفحة، ويشمل ملفك والرسوم البيانية للمجالات ونقاط القوة ومجالات التطوير وتحليل القدرات والمسار المهني والمخاطر وخطة 90 يوما وجدول 12 أسبوعا ورمز تحقق، وشهادة الإتمام.</p>
  <p style="color:#667085;font-size:12px">هذه محاولة تدريب تقنية ببنك أسئلة تجريبي. ليست اختبار ذكاء معتمدا ولا ترتيبا مئينيا ولا قرار نجاح أو رسوب ولا شهادة معتمدة.</p>
  <div dir="ltr">${sigs}</div>
  </div>`;
  }
  return `<div style="font-family:Arial,sans-serif;color:#1D2939;max-width:560px">
  <p>Hi ${esc(d.name)},</p>
  <p>Thanks for completing the OMSAZE practice test: <b>${esc(examName(d.examTag, 'en'))}</b>. Correct answers: <b>${esc(d.correct)} / ${esc(d.total)}</b>.</p>
  <p>Your full 15-page practice report (profile, domain charts, strengths and development areas, SWOT, career exploration, risks, a 90-day plan, a 12-week schedule and a verification QR) and your completion certificate are both attached to this email as PDF files.</p>
  <p style="color:#667085;font-size:12px">These practice results are for learning and do not provide a validated intelligence score, percentile, pass/fail decision or accredited credential.</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:2px solid #D7B56D;padding-top:12px"><tr>
    <td style="padding-right:24px;vertical-align:bottom"><img src="${documentOrigin()}/assets/signature-en.png" alt="Mohamed Taher Eshesh" width="170" style="display:block;max-width:170px;height:auto"><div style="font-size:12px;color:#102D46;font-weight:bold;margin-top:4px">Mohamed Taher Eshesh</div></td>
    <td style="vertical-align:bottom"><img src="${documentOrigin()}/assets/signature-ar.png" alt="محمد طاهر عشعش" width="120" style="display:block;max-width:120px;height:auto"></td>
  </tr></table>
  </div>`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function gmailSend(subject: string, html: string, recipient: string, certBytes: Uint8Array | null | undefined, reportBytes: Uint8Array, reportFilename: string, certFilename: string, messageIdSeed: string): Promise<boolean> {
  const user = normalizeEmail(Deno.env.get('OMSAZE_GMAIL_SENDER'));
  if (user !== 'mohamedtahereshesh@gmail.com') throw new Error('Staging Gmail sender mismatch');
  const pass = (Deno.env.get('OMSAZE_GMAIL_APP_PASSWORD') ?? '').replace(/\s/g, '');
  if (!/^[a-zA-Z0-9]{16}$/.test(pass)) throw new Error('Gmail app password is not configured');
  const nodemailer = (await import('npm:nodemailer@10.5.0')).default;
  const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000, tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true } });
  try {
    const result = await transport.sendMail({
      from: { name: 'OMSAZE', address: user }, to: recipient, subject, html,
      attachments: [
        { filename: reportFilename, content: Buffer.from(reportBytes), contentType: 'application/pdf' },
        ...(certBytes ? [{ filename: certFilename, content: Buffer.from(certBytes), contentType: 'application/pdf' }] : []),
      ],
      messageId: '<omsaze-report-' + messageIdSeed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 160) + '@gmail.com>',
    });
    return Array.isArray(result.accepted) && result.accepted.some((v: unknown) => typeof v === 'string' && v.toLowerCase() === recipient);
  } finally { transport.close(); }
}

async function resendSend(subject: string, html: string, recipient: string, certBytes: Uint8Array | null | undefined, reportBytes: Uint8Array, reportFilename: string, certFilename: string, idempotencyKey: string): Promise<boolean> {
  const key = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('OMSAZE_VERIFICATION_FROM');
  if (!key || !from) throw new Error('Report sender is not configured');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'idempotency-key': 'omsaze-report-' + idempotencyKey },
    body: JSON.stringify({
      from, to: [recipient], subject, html, attachments: [
        { filename: reportFilename, content: toBase64(reportBytes) },
        ...(certBytes ? [{ filename: certFilename, content: toBase64(certBytes) }] : []),
      ]
    }),
    signal: AbortSignal.timeout(12000),
  });
  return response.ok;
}

export async function deliverReportMail(d: ReportMail, render: ReportRenderer = reportPdfBytes, deliveryId?: string): Promise<void> {
  requireStaging();
  const recipient = normalizeEmail(d.email);
  const subject = d.lang === 'ar'
    ? `OMSAZE — تقرير التدريب وشهادة الإتمام — ${examName(d.examTag, 'ar')}`
    : `OMSAZE — Your ${examName(d.examTag, 'en')} report and certificate`;
  const html = reportSummaryHtml(d);
  const reportBytes = await render(d);
  const stamp = isoDateUtc();
  const safe = safeFileName(d.name);
  const reportFilename = `OMSAZE-${safe}-${stamp}-Report.pdf`;
  const certFilename = `OMSAZE-${safe}-${stamp}-Certificate.pdf`;
  let sent = false;
  if (Deno.env.get('OMSAZE_VERIFICATION_PROVIDER') === 'gmail') {
    sent = await gmailSend(subject, html, recipient, d.certificateBytes, reportBytes, reportFilename, certFilename, deliveryId ?? recipient + '-' + Date.now());
  } else if (Deno.env.get('OMSAZE_VERIFICATION_PROVIDER') === 'resend') {
    sent = await resendSend(subject, html, recipient, d.certificateBytes, reportBytes, reportFilename, certFilename, deliveryId ?? recipient + '-' + Date.now());
  } else {
    throw new Error('Report mail provider is not configured');
  }
  if (!sent) throw new Error('Report email was not accepted by the mail provider');
}

// Test hook (OMS-DEV-063): renders the report PDF without sending mail.
export { reportPdfBytes as renderReportPdfForTest };
