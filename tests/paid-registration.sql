BEGIN;
DO $$
DECLARE
  sitting uuid:=gen_random_uuid();
  candidate uuid:=gen_random_uuid();
  register_key uuid:=gen_random_uuid();
  open_key uuid:=gen_random_uuid();
  lease uuid:=gen_random_uuid();
BEGIN
  INSERT INTO public.university_challenge_sessions
    (id,candidate_id,exam_tag,recovery_request_id,expires_at,lifecycle_duration_seconds,paid_registration_required,
      answers,item_codes,answer_key,domains)
  SELECT sitting,candidate,'junior-cognitive-assessment',gen_random_uuid(),now(),4500,true,
    jsonb_agg(NULL::integer),array_agg('registered-'||i),array_agg(0),array_agg('logical'::text)
  FROM generate_series(1,40) q(i);
  ASSERT public.mindproof_complete_paid_registration(sitting,candidate,register_key,'Synthetic QA',NULL,'2000-01-15','EG','Cairo')='payment_required';
  ASSERT public.mindproof_official_action(sitting,candidate,'open',open_key,lease)->>'status'='invalid_transition';
  ASSERT (SELECT lifecycle_state='REGISTERED' AND started_at IS NULL AND candidate_name IS NULL
    FROM public.university_challenge_sessions WHERE id=sitting);
  RAISE NOTICE 'Unpaid: no profile and no Question 1';

  INSERT INTO public.exam_payments(test_id,candidate_id,amount_cents,paymob_order_id,integration_id)
  VALUES(sitting,candidate,53447,763,764);
  ASSERT public.record_exam_payment_event(765,763,764,53447,'EGP','paid')='paid';
  ASSERT (SELECT lifecycle_state='PAID_READY' AND paid_registration_at IS NULL
    FROM public.university_challenge_sessions WHERE id=sitting);
  BEGIN
    PERFORM public.mindproof_official_action(sitting,candidate,'open',open_key,lease);
    RAISE EXCEPTION 'Clock started without required profile';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  ASSERT NOT EXISTS (SELECT FROM public.mindproof_lifecycle_transitions WHERE sitting_id=sitting AND to_state='IN_PROGRESS');
  RAISE NOTICE 'Verified payment: profile is available and Question 1 remains locked';

  ASSERT public.mindproof_complete_paid_registration(sitting,gen_random_uuid(),register_key,'Synthetic QA',NULL,'2000-01-15','EG','Cairo')='not_found';
  ASSERT public.mindproof_complete_paid_registration(sitting,candidate,register_key,'Synthetic QA','English','2000-01-15','EG','Cairo')='invalid';
  ASSERT public.mindproof_complete_paid_registration(sitting,candidate,register_key,'Synthetic QA','اسم تجريبي','2000-01-15','EG','Cairo')='ok';
  ASSERT public.mindproof_complete_paid_registration(sitting,candidate,register_key,'Synthetic QA','اسم تجريبي','2000-01-15','EG','Cairo')='replayed';
  ASSERT public.mindproof_complete_paid_registration(sitting,candidate,register_key,'Changed QA',NULL,'2000-01-15','EG','Cairo')='already_registered';
  ASSERT (SELECT started_at IS NULL AND candidate_name='Synthetic QA' FROM public.university_challenge_sessions WHERE id=sitting);
  ASSERT public.mindproof_official_action(sitting,candidate,'open',open_key,lease)->>'state'='IN_PROGRESS';
  ASSERT (SELECT started_at IS NOT NULL AND remaining_seconds=4500 FROM public.university_challenge_sessions WHERE id=sitting);
  RAISE NOTICE 'Profile saved once; entering Q1 starts the server clock';
END
$$;
ROLLBACK;
