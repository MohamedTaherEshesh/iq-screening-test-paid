// OMS-MND-261129-14: input checks for the admin exam-settings API (the database checks every value again).
export const EXAMS = ['university-iq-preparation', 'university-cognitive-skills'] as const;

/** Validates the admin's input before the database validates it again. Exported for tests. */
export function parseChange(b: Record<string, unknown>): {exam: string; count: number; seconds: number; active: boolean; passing: number | null; note: string | null} | string {
  const exam = String(b.exam ?? '');
  if (!(EXAMS as readonly string[]).includes(exam)) return 'Unknown exam.';
  const count = Number(b.questionCount), minutes = Number(b.durationMinutes);
  if (!Number.isInteger(count) || count < 10 || count > 300) return 'Number of questions must be a whole number from 10 to 300.';
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 360 || Math.round(minutes * 60) !== minutes * 60) return 'Duration must be 1 to 360 minutes (whole seconds).';
  if (typeof b.active !== 'boolean') return 'Choose whether the exam is active.';
  let passing: number | null = null;
  if (b.passingPercent !== null && b.passingPercent !== undefined && b.passingPercent !== '') {
    passing = Number(b.passingPercent);
    if (!Number.isFinite(passing) || passing <= 0 || passing > 100) return 'Passing score must be 1 to 100 percent, or empty.';
  }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null;
  return { exam, count, seconds: minutes * 60, active: b.active, passing, note };
}

