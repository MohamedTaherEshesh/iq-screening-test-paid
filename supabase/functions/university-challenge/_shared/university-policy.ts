// OMS-MND-261129-10 / -14: exam policy and question selection rules for the University assessments.
// Pure functions only (no Deno or database calls) so they can be unit tested with Node.
//
// OMS-MND-261129-14 (Dynamic Exam Configuration): question count, total time, sections and activation come
// from the database (public.exam_settings, read with exam_settings_current). The values below are used ONLY
// when that table does not exist yet (before the migration is applied). They match the approved seed rows:
//   University MRS (university-iq-preparation): 80 questions in 40 minutes, 8 sections incl. critical thinking.
//   University Cognitive Skills (university-cognitive-skills): 80 questions in 40 minutes, 7 sections.
// A session's count and time limit are fixed when it starts (item_codes, expires_at); later changes never
// affect it.

export const BASE_DOMAINS = ['numerical','analytical','visual','spatial','logical','linguistic','creative'] as const;
export const PER_DOMAIN = 10; // legacy sessions only
export const LIMITS = {minQuestions: 10, maxQuestions: 300, minSeconds: 60, maxSeconds: 21600} as const;

export type Policy = {id: string; questionCount: number; durationSeconds: number; settingsVersion?: number | null};
export type Settings = {examTag: string; version: number | null; questionCount: number; durationSeconds: number;
  domains: string[]; active: boolean; passingPercent: number | null; source: 'database' | 'default';
  /** OMS-MND-261130-01: questions per section set by the admin (category distribution); null = as even as possible. */
  sectionCounts?: Record<string, number> | null};

const DEFAULTS: Record<string, Omit<Settings, 'examTag'>> = {
  'university-iq-preparation': {version: null, questionCount: 80, durationSeconds: 2400, domains: [...BASE_DOMAINS, 'critical'], active: true, passingPercent: null, source: 'default'},
  'university-cognitive-skills': {version: null, questionCount: 80, durationSeconds: 2400, domains: [...BASE_DOMAINS], active: true, passingPercent: null, source: 'default'},
};

export function defaultSettings(examTag: string): Settings {
  const d = DEFAULTS[examTag] ?? DEFAULTS['university-cognitive-skills'];
  return {examTag, ...d, domains: [...d.domains]};
}

/** Validate the database row (jsonb from exam_settings_current). Returns null for anything malformed, so a bad
 *  row can never issue an exam with a broken count or timer. */
export function settingsFromRow(examTag: string, row: any): Settings | null {
  if (!row || typeof row !== 'object' || row.exam_tag !== examTag) return null;
  // exam_settings_current gives `version` + `active`; assessment_resolve (OMS-MND-261130-01) gives
  // `settings_version` + `available_now` (activation and availability dates already applied).
  const qc = Number(row.question_count), ds = Number(row.duration_seconds), v = Number(row.version ?? row.settings_version);
  const domains = Array.isArray(row.domains) ? row.domains.filter((d: unknown) => typeof d === 'string' && /^[a-z_]{2,40}$/.test(d as string)) : [];
  if (!Number.isInteger(qc) || qc < LIMITS.minQuestions || qc > LIMITS.maxQuestions) return null;
  if (!Number.isInteger(ds) || ds < LIMITS.minSeconds || ds > LIMITS.maxSeconds) return null;
  if (!Number.isInteger(v) || v < 1 || !domains.length || domains.length !== new Set(domains).size || qc < domains.length) return null;
  const pp = row.passing_percent == null ? null : Number(row.passing_percent);
  let sectionCounts: Record<string, number> | null = null;
  if (row.section_counts && typeof row.section_counts === 'object') {
    const sc = row.section_counts as Record<string, unknown>, keys = Object.keys(sc);
    const ok = keys.length === domains.length && domains.every((d: string) => Number.isInteger(sc[d]) && (sc[d] as number) >= 1)
      && domains.reduce((a: number, d: string) => a + (sc[d] as number), 0) === qc;
    if (!ok) return null;   // a broken distribution never issues an exam
    sectionCounts = Object.fromEntries(domains.map((d: string) => [d, sc[d] as number]));
  }
  const active = 'available_now' in row ? row.available_now === true : row.active !== false;
  return {examTag, version: v, questionCount: qc, durationSeconds: ds, domains, active,
    passingPercent: pp != null && Number.isFinite(pp) ? pp : null, source: 'database', sectionCounts};
}

export function policyFromSettings(s: Settings): Policy {
  return {id: s.version ? `${s.examTag}-v${s.version}` : `${s.examTag}-default`, questionCount: s.questionCount,
    durationSeconds: s.durationSeconds, settingsVersion: s.version};
}

/** Questions per section for a total: as even as possible; the extra ones go to the sections listed first in
 *  `order` (the caller shuffles it so no section is always favoured). */
export function sectionQuotas(domains: string[], total: number, order: string[] = domains, counts?: Record<string, number> | null): Record<string, number> {
  if (counts && domains.every((d) => Number.isInteger(counts[d]) && counts[d] >= 1) && domains.reduce((a, d) => a + counts[d], 0) === total) {
    return Object.fromEntries(domains.map((d) => [d, counts[d]]));
  }
  const base = Math.floor(total / domains.length);
  let extra = total - base * domains.length;
  const q: Record<string, number> = {};
  for (const d of domains) q[d] = base;
  for (const d of order) { if (extra <= 0) break; if (d in q) { q[d]++; extra--; } }
  return q;
}

/** Policy of an EXISTING session, from what it was actually issued: its question count and its own time limit
 *  (expires_at - started_at). Sessions from before OMS-MND-261129-14 keep their legacy policy id. */
export function policyForSession(sess: {item_codes?: unknown[]; started_at?: string; expires_at?: string; exam_tag?: string; settings_version?: number | null}): Policy {
  const count = Array.isArray(sess.item_codes) ? sess.item_codes.length : 70;
  const secs = Math.round((Date.parse(String(sess.expires_at)) - Date.parse(String(sess.started_at))) / 1000);
  const durationSeconds = Number.isFinite(secs) && secs > 0 ? secs : count * 90;
  const v = sess.settings_version ?? null;
  let id = `${sess.exam_tag}-legacy`;
  if (v) id = `${sess.exam_tag}-v${v}`;
  else if (count === 70) id = 'university-advanced-70-v1';
  else if (count === 80 && sess.exam_tag === 'university-iq-preparation') id = 'university-iq-80-v1';
  return {id, questionCount: count, durationSeconds, settingsVersion: v};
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

function normalizedIssuedPrompt(prompt: string | null | undefined): string {
  return (prompt ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/\s*([+=−\-×÷*/%<>≤≥^])\s*/g, '$1').replace(/[.!?]+$/, '');
}

type QuestionIdentity = {legacy_id: string; idea_fingerprint?: string | null; prompt_en?: string | null};

/** Legacy rows may lack a fingerprint, so an exact normalized prompt also identifies an issued question. */
export function alreadyIssued(codes: ReadonlySet<string>, previous: QuestionIdentity[]) {
  const fingerprints = new Set(previous.map(q => q.idea_fingerprint).filter(Boolean));
  const prompts = new Set(previous.map(q => normalizedIssuedPrompt(q.prompt_en)).filter(Boolean));
  return (q: QuestionIdentity): boolean => codes.has(q.legacy_id) ||
    (!!q.idea_fingerprint && fingerprints.has(q.idea_fingerprint)) || prompts.has(normalizedIssuedPrompt(q.prompt_en));
}

/** Pick `count` questions from an already shuffled pool: no two with the same concept, and a balanced
 *  difficulty mix for a university exam (at most 20% easy, up to 30% hard where the bank has them, the rest
 *  medium or not yet rated). Returns fewer than `count` only when the pool cannot fill the section. */
export function pickSection(shuffledPool: any[], count: number, usedConcepts: Set<string>): any[] {
  // Caps scale with the section size: 20% easy, 30% hard (2 and 3 in a 10-question section).
  const caps: Record<string, number> = {easy: Math.max(1, Math.round(count * 0.2)), hard: Math.max(1, Math.round(count * 0.3))};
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

/** Fill every quota with distinct concepts, moving a shared concept between
 * sections when a later section has fewer alternatives. */
export function selectExamQuestions<T>(pools: Record<string, T[]>, quotas: Record<string, number>): T[] | null {
  const ranked = new Map<string, Map<string, T>>();
  for (const [domain, items] of Object.entries(pools)) {
    const preferred = pickSection(items, quotas[domain], new Set()) as T[];
    const choices = new Map<string, T>();
    for (const item of [...preferred, ...items]) {
      const key = conceptKey(item);
      if (!choices.has(key)) choices.set(key, item);
    }
    ranked.set(domain, choices);
  }

  const assigned = new Map<string, string>();
  function fillSlot(domain: string, visited: Set<string>): boolean {
    const choices = ranked.get(domain)!;
    for (const key of choices.keys()) {
      if (!visited.has(key) && !assigned.has(key)) {
        assigned.set(key, domain);
        return true;
      }
    }
    for (const key of choices.keys()) {
      const previous = assigned.get(key);
      if (previous === undefined || previous === domain || visited.has(key)) continue;
      visited.add(key);
      if (fillSlot(previous, visited)) {
        assigned.set(key, domain);
        return true;
      }
    }
    return false;
  }

  for (const [domain, quota] of Object.entries(quotas)) {
    if ((ranked.get(domain)?.size ?? 0) < quota) return null;
    for (let slot = 0; slot < quota; slot++) {
      if (!fillSlot(domain, new Set())) return null;
    }
  }
  return [...assigned].map(([key, domain]) => ranked.get(domain)!.get(key)!);
}
