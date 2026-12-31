BEGIN;
DO $$
DECLARE
  sitting uuid := gen_random_uuid();
  candidate uuid := gen_random_uuid();
  lease uuid := gen_random_uuid();
  payment uuid;
  badge uuid;
  copy uuid;
  state jsonb;
  tag constant text := 'junior-cognitive-assessment';
  en constant text := 'Junior — Cognitive Assessment';
  ar constant text := 'التقييم المعرفي للناشئين';
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,recovery_request_id,expires_at,lifecycle_duration_seconds,
      candidate_name,candidate_name_ar,answers,item_codes,answer_key,domains)
    SELECT sitting,candidate,tag,gen_random_uuid(),now(),4500,'Badge Tester','مختبر',
      jsonb_agg(NULL::int),array_agg('test-'||i),array_agg(0),array_agg('numerical'::text)
    FROM generate_series(1,40) g(i);
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,tag,true,en,ar)->>'status'='unavailable';
  payment:=(public.reserve_exam_payment(sitting,candidate,
    '{"amountCents":54000,"rate":"54.0","asOf":"2026-12-31T00:00:00Z","source":"test"}')->>'id')::uuid;
  UPDATE public.exam_payments SET paymob_order_id=101,integration_id=202 WHERE id=payment;
  ASSERT public.record_exam_payment_event(303,101,202,54000,'EGP','paid')='paid';
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,tag,true,en,ar)->>'status'='unavailable';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),lease)->>'state'='IN_PROGRESS';
  ASSERT public.mindproof_official_action(sitting,candidate,'submit',gen_random_uuid(),lease)->>'state'='SUBMITTING';
  ASSERT public.mindproof_complete_official(sitting)->>'state'='COMPLETED';
  INSERT INTO public.exam_results VALUES(sitting,'Badge Tester',now(),'valid',now()+interval '24 months');

  ASSERT public.mindproof_manage_completion_badge(sitting,gen_random_uuid(),tag,true,en,ar)->>'status'='unavailable';
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,'manager-cognitive-assessment',true,en,ar)->>'status'='unavailable';
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,tag,NULL,en,ar)->>'status'='private';
  ASSERT NOT EXISTS (SELECT 1 FROM public.mindproof_completion_badges WHERE session_id=sitting);
  badge:=(public.mindproof_manage_completion_badge(sitting,candidate,tag,true,en,ar)->>'badgeId')::uuid;
  ASSERT badge IS NOT NULL;
  ASSERT (public.mindproof_manage_completion_badge(sitting,candidate,tag,true,en,ar)->>'badgeId')::uuid=badge;
  state:=public.mindproof_verify_completion_badge(badge);
  ASSERT state->>'status'='valid' AND state->>'name'='Badge Tester' AND state->>'nameAr'='مختبر';
  ASSERT state->>'titleEn'=en AND state->>'titleAr'=ar;
  ASSERT (state - ARRAY['status','name','nameAr','titleEn','titleAr','completedOn','validUntil'])='{}'::jsonb;
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,tag,false,en,ar)->>'status'='private';
  ASSERT public.mindproof_verify_completion_badge(badge)->>'status'='unavailable';
  copy:=(public.mindproof_manage_completion_badge(sitting,candidate,tag,true,en,ar)->>'badgeId')::uuid;
  ASSERT copy IS DISTINCT FROM badge;
  ASSERT public.mindproof_verify_completion_badge(badge)->>'status'='unavailable';
  UPDATE public.exam_results SET certificate_status='revoked' WHERE session_id=sitting;
  ASSERT public.mindproof_verify_completion_badge(copy)->>'status'='unavailable';
  ASSERT public.mindproof_manage_completion_badge(sitting,candidate,tag,false,en,ar)->>'status'='private';
  ASSERT NOT has_table_privilege('anon','public.mindproof_completion_badges','SELECT');
  ASSERT NOT has_function_privilege('authenticated','public.mindproof_manage_completion_badge(uuid,uuid,text,boolean,text,text)','EXECUTE');
  ASSERT has_function_privilege('anon','public.mindproof_verify_completion_badge(uuid)','EXECUTE');
  RAISE NOTICE 'Completion badge: private by default, owner-only publication, replay, bilingual score-free verification and withdrawal passed';
END
$$;
ROLLBACK;
