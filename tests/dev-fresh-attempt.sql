-- Run after both DEV sitting migrations in a disposable database.
BEGIN;
DO $$
DECLARE
  owner_id uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  final_id uuid := gen_random_uuid();
  lease uuid := gen_random_uuid();
  tag text := 'junior-cognitive-assessment';
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,remaining_ms,answers,item_codes,answer_key,domains)
    VALUES (first_id,owner_id,tag,60000,'[null,null]',ARRAY['a','b'],ARRAY[0,1],ARRAY['logical','visual']);
  ASSERT public.mindproof_sitting_clock(first_id,owner_id,tag,lease,'open')->>'questionIndex'='0';
  ASSERT public.mindproof_sitting_clock(first_id,owner_id,tag,lease,'answer',0,0)->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(first_id,owner_id,tag,lease,'pause')->>'status'='abandoned';
  ASSERT public.mindproof_sitting_clock(first_id,owner_id,tag,lease,'open')->>'status'='abandoned';
  ASSERT NOT EXISTS(SELECT 1 FROM public.mindproof_sitting_notices WHERE sitting_id=first_id);

  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,remaining_ms,answers,item_codes,answer_key,domains)
    VALUES (second_id,owner_id,tag,60000,'[null,null]',ARRAY['c','d'],ARRAY[1,0],ARRAY['logical','visual']);
  ASSERT public.mindproof_sitting_clock(second_id,owner_id,tag,lease,'open')->>'questionIndex'='0';
  ASSERT public.mindproof_sitting_clock(second_id,owner_id,tag,lease,'answer',1,0)->>'status'='ok';
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,remaining_ms,answers,item_codes,answer_key,domains)
    VALUES (final_id,owner_id,tag,60000,'[null,null]',ARRAY['e','f'],ARRAY[0,1],ARRAY['logical','visual']);
  ASSERT public.mindproof_sitting_clock(second_id,owner_id,tag,lease,'finish')->>'status'='abandoned';

  ASSERT public.mindproof_sitting_clock(final_id,owner_id,tag,lease,'open')->>'questionIndex'='0';
  ASSERT public.mindproof_sitting_clock(final_id,owner_id,tag,lease,'answer',1,1)->>'status'='ok';
  ASSERT public.mindproof_sitting_clock(final_id,owner_id,tag,lease,'finish')->'result'->>'correct'='1';
  ASSERT (SELECT count(*) FROM public.mindproof_sitting_notices WHERE sitting_id=final_id AND kind='payment')=1;
  ASSERT NOT EXISTS(SELECT 1 FROM public.mindproof_sitting_notices WHERE sitting_id=ANY(ARRAY[first_id,second_id,final_id]) AND kind='recovery');
END
$$;
ROLLBACK;
