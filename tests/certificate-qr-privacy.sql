BEGIN;
DO $$
DECLARE
  id uuid:=gen_random_uuid();
  account uuid:=gen_random_uuid();
  lease uuid:=gen_random_uuid();
  payment uuid;
  result jsonb;
  code constant text:='MP-TEST-ABCD-2345';
  exam constant text:='junior-cognitive-assessment';
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,recovery_request_id,expires_at,lifecycle_duration_seconds,candidate_name,candidate_name_ar,
     answers,item_codes,answer_key,domains)
    SELECT id,account,exam,gen_random_uuid(),now(),4500,'Fixture Candidate','مرشح تجريبي',
      jsonb_agg(NULL::int),array_agg('qr-'||i),array_agg(0),array_agg('numerical'::text)
    FROM generate_series(1,40) g(i);
  payment:=(public.reserve_exam_payment(id,account,
    '{"amountCents":54000,"rate":"54.0","asOf":"2026-12-31T00:00:00Z","source":"fixture"}')->>'id')::uuid;
  UPDATE public.exam_payments p SET paymob_order_id=110,integration_id=220 WHERE p.id=payment;
  ASSERT public.record_exam_payment_event(330,110,220,54000,'EGP','paid')='paid';
  ASSERT public.mindproof_official_action(id,account,'open',gen_random_uuid(),lease)->>'state'='IN_PROGRESS';
  ASSERT public.mindproof_official_action(id,account,'submit',gen_random_uuid(),lease)->>'state'='SUBMITTING';
  ASSERT public.mindproof_complete_official(id)->>'state'='COMPLETED';
  INSERT INTO public.exam_results(session_id,candidate_name,submitted_at,certificate_status,certificate_valid_until,verification_code)
    VALUES(id,'Fixture Candidate',now(),'valid',now()+interval '24 months',code);
  ASSERT public.verify_certificate(code)='{"status":"not_found"}'::jsonb;
  ASSERT public.mindproof_manage_completion_badge(id,account,exam,true,'Junior — Cognitive Assessment','التقييم المعرفي للناشئين')->>'status'='published';
  result:=public.verify_certificate(code);
  ASSERT result->>'status'='valid' AND result->>'record_type'='completion' AND result->>'percentile_band'='not_yet_normed';
  ASSERT result->>'nameAr'='مرشح تجريبي' AND result->>'titleAr'='التقييم المعرفي للناشئين';
  ASSERT (result-ARRAY['status','record_type','percentile_band','name','nameAr','titleEn','titleAr','completedOn','validUntil'])='{}'::jsonb;
  ASSERT public.mindproof_manage_completion_badge(id,account,exam,false,'Junior — Cognitive Assessment','التقييم المعرفي للناشئين')->>'status'='private';
  ASSERT public.verify_certificate(code)='{"status":"not_found"}'::jsonb;
  ASSERT public.verify_certificate('MP-TEST-ABCD-2346')->>'status'='legacy-fixture';
  ASSERT has_function_privilege('anon','public.verify_certificate(text)','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.verify_legacy_certificate_before_qr_privacy(text)','EXECUTE');
  RAISE NOTICE 'Official certificate QR stays private until published, returns only safe fields, and becomes private again after withdrawal';
END
$$;
ROLLBACK;
