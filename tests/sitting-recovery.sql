-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/sitting-recovery.sql against a disposable DB.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.university_challenge_sessions (
  id uuid PRIMARY KEY,
  candidate_id uuid NOT NULL,
  exam_tag text NOT NULL,
  item_codes text[] NOT NULL DEFAULT ARRAY['a','b','c'],
  answer_key integer[] NOT NULL DEFAULT ARRAY[1,2,3],
  domains text[] NOT NULL DEFAULT ARRAY['logical','logical','visual'],
  answers jsonb NOT NULL DEFAULT '[null,null,null]',
  expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour',
  submitted boolean NOT NULL DEFAULT false,
  submitted_at timestamptz,
  result jsonb,
  candidate_no text NOT NULL DEFAULT 'MP-2026-000001'
);
\ir ../supabase/migrations/20261212201305_mindproof_sitting_recovery.sql

DO $$
DECLARE
  sitting constant uuid := 'fff00001-0000-4000-8000-000000000001';
  owner_id constant uuid := 'fff00002-0000-4000-8000-000000000001';
  other_id constant uuid := 'fff00002-0000-4000-8000-000000000002';
  request_id constant uuid := 'fff00003-0000-4000-8000-000000000001';
  first_tab constant uuid := 'fff00004-0000-4000-8000-000000000001';
  reopened_tab constant uuid := 'fff00004-0000-4000-8000-000000000002';
  tag constant text := 'university-cognitive-skills';
  snapshot jsonb;
  paused_ms bigint;
BEGIN
  INSERT INTO university_challenge_sessions (id,candidate_id,exam_tag,recovery_request_id,remaining_ms)
  VALUES (sitting,owner_id,tag,request_id,60000);
  BEGIN
    INSERT INTO university_challenge_sessions(id,candidate_id,exam_tag,recovery_request_id,remaining_ms)
    VALUES (gen_random_uuid(),owner_id,tag,request_id,60000);
    RAISE EXCEPTION 'Duplicate start accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT count(*)=1 FROM mindproof_sitting_notices WHERE sitting_id=sitting AND kind='recovery');
  ASSERT NOT has_function_privilege('authenticated','public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer)','execute');
  ASSERT mindproof_sitting_clock(sitting,other_id,tag,first_tab,'open')->>'status'='not_found';
  ASSERT mindproof_sitting_clock(sitting,owner_id,'other-exam',first_tab,'open')->>'status'='not_found';
  ASSERT mindproof_sitting_clock(sitting,owner_id,tag,first_tab,'open')->>'status'='ok';
  ASSERT mindproof_sitting_clock(sitting,owner_id,tag,first_tab,'answer',1,2)->>'status'='ok';
  snapshot:=mindproof_sitting_clock(sitting,owner_id,tag,first_tab,'pause',1);
  paused_ms:=(snapshot->>'remainingMs')::bigint;
  PERFORM pg_sleep(.15);
  snapshot:=mindproof_sitting_clock(sitting,owner_id,tag,reopened_tab,'open');
  ASSERT (snapshot->>'remainingMs')::bigint=paused_ms;
  ASSERT (snapshot->>'questionIndex')::integer=1 AND snapshot->'answers'='[null,2,null]'::jsonb;
  ASSERT (SELECT NOT submitted FROM university_challenge_sessions WHERE id=sitting);
  ASSERT (SELECT count(*)=1 FROM mindproof_sitting_pauses WHERE sitting_id=sitting AND resumed_at>paused_at AND reason='page_closed');
  ASSERT mindproof_sitting_clock(sitting,owner_id,tag,first_tab,'finish')->>'status'='inactive';
  ASSERT mindproof_sitting_clock(sitting,owner_id,tag,reopened_tab,'timeout')->>'status'='running';
  snapshot:=mindproof_sitting_clock(sitting,owner_id,tag,reopened_tab,'finish');
  ASSERT snapshot->>'status'='submitted' AND snapshot->'result'->>'correct'='1' AND snapshot->'result'->>'timedOut'='false';
  ASSERT mindproof_sitting_clock(sitting,owner_id,tag,reopened_tab,'finish')->>'status'='submitted';
  ASSERT (SELECT count(*)=1 FROM mindproof_sitting_notices WHERE sitting_id=sitting AND kind='payment');
END;
$$;
SELECT 'PASS ownership, exam scope, idempotent start, paused time, exact answers/index, single notices, explicit finish' AS evidence;
