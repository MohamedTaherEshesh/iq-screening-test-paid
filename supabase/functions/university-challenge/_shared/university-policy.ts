// OMS-MND-261129-10: exam policy and question selection rules for the two University assessments.
// Pure functions only (no Deno or database calls) so they can be unit tested with Node.
//
// University IQ (exam tag university-iq-preparation): 8 sections x 10 = 80 questions. The IQ bank has a
//   "critical" (critical thinking) section that the 70-question engine never issued.
// University Cognitive (university-cognitive-skills): 7 sections x 10 = 70 questions, unchanged.
// Both keep the same pace as the approved 70-question exam: 90 seconds per question.

export const BASE_DOMAINS = ['numerical','analytical','visual','spatial','logical','linguistic','creative'] as const;
export const PER_DOMAIN = 10;
export const SECONDS_PER_QUESTION = 90;

export type Policy = {id: string; questionCount: number; durationSeconds: number};

const LEGACY_70: Policy = {id:'university-advanced-70-v1', questionCount:70, durationSeconds:6300};
const IQ_80: Policy = {id:'university-iq-80-v1', questionCount:80, durationSeconds:80 * SECONDS_PER_QUESTION};

export function domainsFor(examTag: string): string[] {
  return examTag === 'university-iq-preparation' ? [...BASE_DOMAINS, 'critical'] : [...BASE_DOMAINS];
}

/** Policy for a NEW session of this exam. */
export function policyFor(examTag: string): Policy {
  return examTag === 'university-iq-preparation' ? IQ_80 : LEGACY_70;
}

/** Policy of an EXISTING session, taken from how many questions it was issued (70-question IQ sessions
 *  created before this change keep their own 70-question policy on resume, finish and result). */
export function policyForSession(itemCount: number): Policy {
  return itemCount === IQ_80.questionCount ? IQ_80 : LEGACY_70;
}

const ARABIC = /[؀-ۿ]/;

/** A question may be shown in the chosen language. In Arabic, a non-verbal question whose Arabic text is
 *  missing, identical to the English text, or contains no Arabic letters would appear in English, so it
 *  is left out. Verbal (linguistic) questions stay in English by owner rule OMS-MND-261126-02. */
export function usableInLanguage(q: any, language: 'en'|'ar'): boolean {
  const options = language === 'ar' ? q.options_ar : q.options_en;
  const prompt = language === 'ar' ? q.prompt_ar : q.prompt_en;
  if (typeof prompt !== 'string' || !prompt.trim()) return false;
  // The answer endpoint accepts positions 0-3, so every issued question must have exactly 4 options.
  if (!Array.isArray(options) || options.length !== 4) return false;
  if (!Number.isInteger(q.correct_index) || q.correct_index < 0 || q.correct_index >= options.length) return false;
  if (new Set(options.map((o: unknown) => String(o).trim())).size !== options.length) return false;
  // Only English-ability (linguistic) questions may stay in English in an Arabic exam. About 10 non-verbal
  // questions per section carry english_only=true only because they were never translated (the trigger then
  // copied the English text into the Arabic fields); those are left out of Arabic exams.
  const englishByRule = !!q.english_only && q.domain === 'linguistic';
  if (language === 'ar' && !englishByRule) {
    if (prompt.trim() === String(q.prompt_en ?? '').trim()) return false;
    if (!ARABIC.test(prompt)) return false;
  }
  return true;
}

/** Concept key used to stop two versions of the same idea appearing in one exam. Questions without an
 *  idea fingerprint fall back to their normalised English wording. */
export function conceptKey(q: any): string {
  if (q.idea_fingerprint) return 'fp:' + q.idea_fingerprint;
  return 'tx:' + String(q.prompt_en ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 160);
}

/** Pick `count` questions from an already shuffled pool: no two with the same concept, and a balanced
 *  difficulty mix for a university exam (at most 2 easy, up to 3 hard where the bank has them, the rest
 *  medium or not yet rated). Returns fewer than `count` only when the pool cannot fill the section. */
export function pickSection(shuffledPool: any[], count: number, usedConcepts: Set<string>): any[] {
  const caps: Record<string, number> = {easy: 2, hard: 3};
  const taken: any[] = [];
  const byDiff: Record<string, number> = {};
  const tryTake = (q: any, respectCaps: boolean) => {
    if (taken.length >= count || taken.includes(q)) return;
    const key = conceptKey(q);
    if (usedConcepts.has(key)) return;
    const d = String(q.difficulty ?? 'unrated');
    if (respectCaps && caps[d] !== undefined && (byDiff[d] ?? 0) >= caps[d]) return;
    taken.push(q); usedConcepts.add(key); byDiff[d] = (byDiff[d] ?? 0) + 1;
  };
  // Hard items first (up to the cap), then medium/unrated, then easy, then anything left if still short.
  for (const q of shuffledPool) if (q.difficulty === 'hard') tryTake(q, true);
  for (const q of shuffledPool) if (q.difficulty !== 'hard' && q.difficulty !== 'easy') tryTake(q, true);
  for (const q of shuffledPool) if (q.difficulty === 'easy') tryTake(q, true);
  for (const q of shuffledPool) tryTake(q, false);
  return taken;
}
