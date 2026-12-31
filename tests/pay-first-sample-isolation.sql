-- Load the deployed DEV demo_start(text,text) and demo_submit(uuid,smallint[]) definitions
-- in a disposable schema with fixtures before running this test.
BEGIN;
DO $$
DECLARE
  fixture_user uuid := current_setting('mindproof.fixture_user')::uuid;
  exam text;
  sample jsonb;
  result jsonb;
  before_sessions bigint;
  before_payments bigint;
  before_events bigint;
  before_jobs bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',fixture_user::text,true);
  SELECT count(*) INTO before_sessions FROM public.university_challenge_sessions;
  SELECT count(*) INTO before_payments FROM public.exam_payments;
  SELECT count(*) INTO before_events FROM public.mindproof_lifecycle_transitions;
  SELECT count(*) INTO before_jobs FROM public.mindproof_lifecycle_jobs;
  FOREACH exam IN ARRAY ARRAY['university-iq-preparation','university-cognitive-skills',
    'junior-reasoning-score','junior-cognitive-assessment','manager-reasoning-score','manager-cognitive-assessment',
    'senior-manager-reasoning-score','senior-manager-cognitive-assessment',
    'c-level-reasoning-score','c-level-cognitive-assessment']
  LOOP
    sample:=public.demo_start(exam,'en');
    ASSERT jsonb_array_length(sample->'questions')=5;
    ASSERT NOT jsonb_path_exists(sample,'$.questions[*].correct_index');
    result:=public.demo_submit((sample->>'runId')::uuid,ARRAY[0,0,0,0,0]::smallint[]);
    ASSERT NOT (result ?| ARRAY['report','certificate','paymentId','entitlement']);
  END LOOP;
  ASSERT (SELECT count(*)=before_sessions FROM public.university_challenge_sessions);
  ASSERT (SELECT count(*)=before_payments FROM public.exam_payments);
  ASSERT (SELECT count(*)=before_events FROM public.mindproof_lifecycle_transitions);
  ASSERT (SELECT count(*)=before_jobs FROM public.mindproof_lifecycle_jobs);
  RAISE NOTICE 'All ten exam samples returned five questions and left official tables untouched';
END
$$;
ROLLBACK;
