// OMS-MND-261126-08/-15: display names of each exam (-15: level names "for Universities"). Exam IDs (exam_tag) stay unchanged.
export const EXAM_NAMES: Record<string, { en: string; ar: string }> = {
  'university-iq-preparation': { en: 'MindProof Reasoning Score (MRS) — Tertiary Education', ar: 'مؤشر MindProof للاستدلال (MRS) — التعليم الجامعي وما بعد الجامعي' },
  'university-cognitive-skills': { en: 'Cognitive Assessment — Tertiary Education (UCS)', ar: 'التقييم المعرفي — التعليم الجامعي وما بعد الجامعي (UCS)' },
};
export function examName(tag: string | null | undefined, lang: 'en' | 'ar' = 'en'): string {
  const n = tag ? EXAM_NAMES[tag] : undefined;
  if (n) return lang === 'ar' ? n.ar : n.en;
  return lang === 'ar' ? 'اختبار MindProof' : 'MindProof assessment';
}
