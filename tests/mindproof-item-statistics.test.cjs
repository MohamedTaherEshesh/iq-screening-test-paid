const { strict: assert } = require('node:assert');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');

const migration = join(__dirname, '../supabase/migrations/20261214200000_mindproof_item_statistics.sql');
const report = 'select * from public.mindproof_item_statistics($1, $2, $3, $4)';
const examA = 'managers-iq-preparation';
const examB = 'senior-managers-cognitive-skills';
const sharedId = '10000000-0000-4000-8000-000000000001';
const draftId = '20000000-0000-4000-8000-000000000002';
const incorrectId = '30000000-0000-4000-8000-000000000003';

test('owner statistics respect exam and language boundaries and expose aggregate fields only', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.question_bank (
        id uuid primary key, legacy_id text, exam_tags text[], item_meta jsonb,
        status text, prompt_en text, correct_index integer
      );
      create table public.exam_results (
        exam_tag text, language text, submitted_at timestamptz, item_codes text[],
        item_outcomes smallint[], candidate_name text
      );
    `);
    await db.query(`insert into public.question_bank values
      ($1, 'shared-code', array[$4,$5], '{"complexity_rank":4}', 'reviewed_approved', 'private', 0),
      ($2, null, array[$4], '{"complexity_rank":"5"}', 'draft', 'private', 2),
      ($3, 'incorrect-code', array[$4], '{"complexity_rank":6}', 'needs_fix', 'private', 1)`,
      [sharedId, draftId, incorrectId, examA, examB]);
    await db.query(`insert into public.exam_results values
      ($1, 'en', now(), '{"shared-code","incorrect-code"}', '{1,0}', 'Example One'),
      ($1, 'ar', now(), '{"shared-code"}', '{0}', 'Example Two'),
      ($1, 'ar', now(), '{"shared-code"}', '{null}', 'Example Three'),
      ($1, 'ar', now(), '{"shared-code","incorrect-code"}', '{0}', 'Malformed'),
      ($1, 'ar', null, '{"shared-code"}', '{1}', 'Unsubmitted'),
      ($2, 'en', now(), '{"shared-code"}', '{1}', 'Example Four')`, [examA, examB]);

    await db.exec(await readFile(migration, 'utf8'));
    for (const role of ['anon', 'authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query(report, [examA, null, null, 50]), { code: '42501' });
      await db.exec('reset role');
    }

    await db.exec('set role service_role');
    await assert.rejects(db.query('select * from public.exam_results'), { code: '42501' });
    const run = async (exam, language = null, after = null, limit = 50) =>
      (await db.query(report, [exam, language, after, limit])).rows;
    const [shared, draft, incorrect] = await run(examA);
    assert.deepEqual(Object.keys(shared).sort(), [
      'administered_count', 'answered_count', 'complexity_rank', 'correct_count', 'exam_tag',
      'omitted_count', 'p_value', 'question_code', 'question_id', 'validation_status',
    ]);
    assert.equal(shared.question_code, 'shared-code');
    assert.equal(shared.complexity_rank, 4);
    assert.equal(shared.validation_status, 'reviewed_approved');
    assert.equal(Number(shared.p_value), 0.5);
    assert.deepEqual([
      shared.administered_count, shared.answered_count, shared.correct_count, shared.omitted_count,
    ].map(Number), [3, 2, 1, 1]);
    assert.equal(draft.question_id, draftId);
    assert.equal(draft.question_code, null);
    assert.equal(draft.complexity_rank, null);
    assert.equal(draft.validation_status, 'draft');
    assert.equal(draft.p_value, null);
    assert.equal(incorrect.complexity_rank, null);
    assert.equal(incorrect.validation_status, 'needs_fix');
    assert.equal(Number(incorrect.p_value), 0);
    const [ar] = await run(examA, 'ar');
    const [en] = await run(examA, 'en');
    const [other] = await run(examB);
    assert.deepEqual([
      Number(ar.p_value), Number(ar.administered_count), Number(ar.omitted_count),
      Number(en.p_value), Number(other.p_value),
    ], [0, 2, 1, 1, 1]);
    assert.deepEqual((await run(examA, null, sharedId, 1)).map(row => row.question_id), [draftId]);
    assert.deepEqual(await run(examA, 'invalid'), []);
    assert.deepEqual(await run('nonexistent-bank'), []);

    await db.exec('reset role');
    await db.query(`insert into public.exam_results values
      ($1,'ar',now(),'{"shared-code"}','{1}','Example Five')`, [examA]);
    await db.exec('set role service_role');
    const [updated] = await run(examA, 'ar');
    assert.equal(Number(updated.p_value), 0.5);
    await db.exec('reset role');

    await db.exec('drop function public.mindproof_item_statistics(text, text, uuid, integer)');
    assert.equal(Number((await db.query('select count(*) from public.exam_results')).rows[0].count), 7);
    assert.equal(Number((await db.query('select count(*) from public.question_bank')).rows[0].count), 3);
  } finally {
    await db.close();
  }
});
