BEGIN;
DO $$
DECLARE
  sitting uuid := gen_random_uuid();
  candidate uuid := gen_random_uuid();
  payment uuid;
  lease uuid := gen_random_uuid();
  resumed_lease uuid := gen_random_uuid();
  begin_key uuid := gen_random_uuid();
  submit_key uuid := gen_random_uuid();
  snapshot jsonb;
  sample_token text := repeat('a',64);
  replacement text := repeat('b',64);
  before_state text;
  after_state text;
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,recovery_request_id,expires_at,lifecycle_duration_seconds,
      answers,item_codes,answer_key,domains)
    SELECT sitting,candidate,'junior-cognitive-assessment',gen_random_uuid(),now(),4500,
      jsonb_agg(NULL::int),array_agg('test-'||i),array_agg(0),array_agg(CASE WHEN i<=20 THEN 'numerical' ELSE 'logic' END)
    FROM generate_series(1,40) g(i);
  SELECT lifecycle_state INTO after_state FROM public.university_challenge_sessions WHERE id=sitting;
  ASSERT after_state='REGISTERED';
  ASSERT (SELECT started_at IS NULL AND remaining_ms=4500000 FROM public.university_challenge_sessions WHERE id=sitting);
  RAISE NOTICE 'registration: absent -> %',after_state;

  ASSERT public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),lease)->>'status'='invalid_transition';
  ASSERT public.mindproof_official_action(sitting,gen_random_uuid(),'open',gen_random_uuid(),lease)->>'status'='not_found';
  snapshot:=public.reserve_exam_payment(sitting,candidate,'{"amountCents":54000,"rate":"54.0","asOf":"2026-12-31T00:00:00Z","source":"test"}');
  payment:=(snapshot->>'id')::uuid;
  ASSERT payment IS NOT NULL;
  ASSERT (public.reserve_exam_payment(sitting,candidate,'{}')->>'id')::uuid=payment;
  UPDATE public.exam_payments SET paymob_order_id=11,integration_id=22 WHERE id=payment;
  ASSERT public.record_exam_payment_event(33,11,22,54001,'EGP','paid')='invalid';
  ASSERT public.record_exam_payment_event(33,11,22,54000,'USD','paid')='invalid';
  ASSERT public.record_exam_payment_event(33,12,22,54000,'EGP','paid')='invalid';
  ASSERT public.record_exam_payment_event(33,11,23,54000,'EGP','paid')='invalid';
  ASSERT public.record_exam_payment_event(33,11,22,54000,'EGP','pending')='pending';
  SELECT lifecycle_state INTO before_state FROM public.university_challenge_sessions WHERE id=sitting;
  ASSERT before_state='REGISTERED';
  ASSERT public.record_exam_payment_event(33,11,22,54000,'EGP','paid')='paid';
  ASSERT public.record_exam_payment_event(33,11,22,54000,'EGP','paid')='paid';
  SELECT lifecycle_state INTO after_state FROM public.university_challenge_sessions WHERE id=sitting;
  ASSERT after_state='PAID_READY';
  ASSERT (SELECT count(*)=1 FROM public.mindproof_lifecycle_transitions WHERE sitting_id=sitting AND to_state='PAID_READY');
  ASSERT (SELECT started_at IS NULL FROM public.university_challenge_sessions WHERE id=sitting);
  RAISE NOTICE 'verified payment: % -> %',before_state,after_state;

  ASSERT public.mindproof_issue_official_link(sitting,candidate,sample_token,'PAID_READY');
  ASSERT public.mindproof_issue_official_link(sitting,candidate,replacement,'PAID_READY');
  ASSERT public.mindproof_redeem_official_link(sitting,candidate,sample_token)->>'status'='invalid_link';
  ASSERT public.mindproof_redeem_official_link(sitting,gen_random_uuid(),replacement)->>'status'='invalid_link';
  ASSERT public.mindproof_redeem_official_link(sitting,candidate,replacement)->>'status'='ok';
  ASSERT public.mindproof_redeem_official_link(sitting,candidate,replacement)->>'status'='invalid_link';

  before_state:=after_state;
  snapshot:=public.mindproof_official_action(sitting,candidate,'open',begin_key,lease);
  after_state:=snapshot->>'state';
  ASSERT after_state='IN_PROGRESS' AND snapshot->>'questionIndex'='0';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',begin_key,lease)->>'status'='replayed';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),resumed_lease)->>'status'='active_elsewhere';
  ASSERT (SELECT started_at IS NOT NULL FROM public.university_challenge_sessions WHERE id=sitting);
  RAISE NOTICE 'question 1: % -> %',before_state,after_state;
  ASSERT public.mindproof_official_action(sitting,candidate,'answer',gen_random_uuid(),lease,7,1)->>'status'='ok';
  ASSERT public.mindproof_official_action(sitting,candidate,'pause',gen_random_uuid(),lease,7)->>'state'='IN_PROGRESS';
  ASSERT public.mindproof_issue_official_link(sitting,candidate,repeat('c',64),'IN_PROGRESS');
  UPDATE public.mindproof_lifecycle_links SET expires_at=clock_timestamp()-interval '1 second'
  WHERE token_hash=repeat('c',64);
  ASSERT public.mindproof_redeem_official_link(sitting,candidate,repeat('c',64))->>'status'='invalid_link';
  snapshot:=public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),resumed_lease);
  ASSERT snapshot->>'questionIndex'='7' AND snapshot->'answers'->>7='1';
  ASSERT (snapshot->>'remainingMs')::bigint BETWEEN 4499000 AND 4500000;
  ASSERT public.mindproof_official_action(sitting,candidate,'answer',gen_random_uuid(),lease,7,0)->>'status'='inactive';

  before_state:=after_state;
  snapshot:=public.mindproof_official_action(sitting,candidate,'submit',submit_key,resumed_lease);
  after_state:=snapshot->>'state';
  ASSERT after_state='SUBMITTING';
  ASSERT public.mindproof_official_action(sitting,candidate,'submit',submit_key,resumed_lease)->>'status'='replayed';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),resumed_lease)->>'status'='invalid_transition';
  RAISE NOTICE 'submission: % -> %',before_state,after_state;

  before_state:=after_state;
  ASSERT public.mindproof_issue_official_link(sitting,candidate,repeat('d',64),'SUBMITTING');
  snapshot:=public.mindproof_complete_official(sitting);
  after_state:=snapshot->>'state';
  ASSERT after_state='COMPLETED';
  ASSERT public.mindproof_complete_official(sitting)->>'status'='replayed';
  ASSERT public.mindproof_redeem_official_link(sitting,candidate,repeat('d',64))->>'state'='COMPLETED';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',gen_random_uuid(),resumed_lease)->>'status'='invalid_transition';
  SELECT result INTO snapshot FROM public.university_challenge_sessions WHERE id=sitting;
  ASSERT snapshot->>'correct'='0' AND snapshot->>'incorrect'='1' AND snapshot->>'unanswered'='39';
  ASSERT snapshot->'perDomain'->'numerical'->>'incorrect'='1';
  ASSERT snapshot->'perDomain'->'logic'->>'incorrect'='0';
  ASSERT (SELECT count(*)=1 FROM public.exam_payments WHERE test_id=sitting);
  ASSERT (SELECT count(*)=1 FROM public.mindproof_lifecycle_jobs WHERE sitting_id=sitting AND kind='documents');
  RAISE NOTICE 'asynchronous scoring: % -> %',before_state,after_state;
END
$$;
ROLLBACK;
