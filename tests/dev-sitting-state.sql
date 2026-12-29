
BEGIN;

DO $test$
DECLARE
  owner_id constant uuid := '10000000-0000-4000-8000-000000000001';
  empty_id constant uuid := '20000000-0000-4000-8000-000000000001';
  old_id constant uuid := '20000000-0000-4000-8000-000000000002';
  answered_id constant uuid := '20000000-0000-4000-8000-000000000003';
  closed_id constant uuid := '20000000-0000-4000-8000-000000000004';
  lease_id constant uuid := '30000000-0000-4000-8000-000000000001';
  tag constant text := 'junior-cognitive-assessment';
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,answers,item_codes,answer_key,domains,expires_at,remaining_ms)
  SELECT id,owner_id,tag,'[null,null]'::jsonb,ARRAY['a','b'],ARRAY[0,1]::smallint[],
         ARRAY['logical','spatial'],clock_timestamp()+interval '1 minute',60000
  FROM unnest(ARRAY[empty_id,old_id,answered_id,closed_id]) id;

  ASSERT public.mindproof_sitting_clock(empty_id,owner_id,tag,lease_id,'open')->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(empty_id,owner_id,tag,lease_id,'finish')->>'status'='abandoned';
  ASSERT NOT (SELECT submitted FROM public.university_challenge_sessions WHERE id=empty_id);
  ASSERT public.reserve_exam_payment(empty_id,owner_id,'{}') IS NULL;

  UPDATE public.university_challenge_sessions SET remaining_ms=0 WHERE id=old_id;
  ASSERT public.mindproof_sitting_clock(old_id,owner_id,tag,lease_id,'open')->>'status'='abandoned';

  ASSERT public.mindproof_sitting_clock(closed_id,owner_id,tag,lease_id,'open')->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(closed_id,owner_id,tag,lease_id,'pause')->>'status'='abandoned';

  ASSERT public.mindproof_sitting_clock(answered_id,owner_id,tag,lease_id,'open')->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(answered_id,owner_id,tag,lease_id,'answer',1,1)->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(answered_id,owner_id,tag,lease_id,'pause')->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(answered_id,owner_id,tag,lease_id,'open')->>'questionIndex'='1';
  ASSERT public.mindproof_sitting_clock(answered_id,owner_id,tag,lease_id,'finish')->'result'->>'correct'='1';
  ASSERT (SELECT submitted FROM public.university_challenge_sessions WHERE id=answered_id);
  ASSERT (SELECT count(*) FROM public.mindproof_sitting_notices WHERE sitting_id=answered_id AND kind='payment')=1;

  BEGIN
    UPDATE public.university_challenge_sessions SET submitted=true WHERE id=empty_id;
    RAISE EXCEPTION 'Empty submission was accepted by the table';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$test$;

SELECT 'PASS empty finish, empty expiry, empty close, payment gate, saved question, and valid submission' AS evidence;
ROLLBACK;
