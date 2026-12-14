import { isUuid } from './email-verification.ts';
import type { stagingDb } from './staging-db.ts';

const EXAM_TAGS = new Set([
  'junior-reasoning-score', 'junior-cognitive-assessment',
  'university-iq-preparation', 'university-cognitive-skills',
  'manager-reasoning-score', 'manager-cognitive-assessment',
  'senior-manager-reasoning-score', 'senior-manager-cognitive-assessment',
  'c-level-reasoning-score', 'c-level-cognitive-assessment',
]);
const PAGE_SIZE = 50;

export async function itemStatistics(
  sb: ReturnType<typeof stagingDb>,
  body: Record<string, unknown>,
  reply: (body: unknown, status?: number) => Response,
): Promise<Response> {
  const { examTag, language = null, afterQuestionId = null } = body;
  if (typeof examTag !== 'string' || !EXAM_TAGS.has(examTag) ||
      (language !== null && language !== 'en' && language !== 'ar') ||
      (afterQuestionId !== null && !isUuid(afterQuestionId))) {
    return reply({ error: 'Invalid item statistics filters.' }, 400);
  }
  const { data, error } = await sb.rpc('mindproof_item_statistics', {
    p_exam_tag: examTag,
    p_language: language,
    p_after_question_id: afterQuestionId,
    p_limit: PAGE_SIZE + 1,
  });
  if (error || !Array.isArray(data)) {
    return reply({ error: 'Item statistics are unavailable.' }, 503);
  }
  const rows = data.slice(0, PAGE_SIZE).map((row) => ({
    question_id: row.question_id,
    question_code: row.question_code,
    exam_tag: row.exam_tag,
    complexity_rank: row.complexity_rank,
    validation_status: row.validation_status,
    administered_count: row.administered_count,
    answered_count: row.answered_count,
    correct_count: row.correct_count,
    omitted_count: row.omitted_count,
    p_value: row.p_value,
  }));
  return reply({
    rows,
    nextAfterQuestionId: data.length > PAGE_SIZE ? rows.at(-1)?.question_id ?? null : null,
  });
}
