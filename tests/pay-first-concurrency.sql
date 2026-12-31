-- Run against the disposable PostgreSQL server at 127.0.0.1:55447.
DO $$ BEGIN
  IF current_database() !~ '^lifecycle_[a-z]+$' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR inet_server_port() IS DISTINCT FROM 55447 THEN RAISE EXCEPTION 'Disposable database required'; END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS dblink;
INSERT INTO public.university_challenge_sessions
  (id,candidate_id,exam_tag,recovery_request_id,expires_at,lifecycle_duration_seconds,answers,item_codes,answer_key,domains)
SELECT 'fe49d314-d5d1-4746-993d-e4073fda31ce','e227f67d-86bd-4e1e-be22-3eb5e3909996',
  'junior-cognitive-assessment',gen_random_uuid(),now(),4500,jsonb_agg(NULL::int),
  array_agg('concurrent-'||i),array_agg(0),array_agg('numerical'::text)
FROM generate_series(1,40) g(i);
INSERT INTO public.exam_payments(test_id,candidate_id,amount_cents,paymob_order_id,integration_id)
VALUES ('fe49d314-d5d1-4746-993d-e4073fda31ce','e227f67d-86bd-4e1e-be22-3eb5e3909996',54000,300,301);
DO $$
DECLARE
  conn text := 'host=127.0.0.1 port=55447 user=postgres dbname='||current_database();
  outcome_one text;
  outcome_two text;
  sitting uuid := 'fe49d314-d5d1-4746-993d-e4073fda31ce';
  candidate uuid := 'e227f67d-86bd-4e1e-be22-3eb5e3909996';
BEGIN
  PERFORM dblink_connect('payment_one',conn);
  PERFORM dblink_connect('payment_two',conn);
  PERFORM dblink_send_query('payment_one','select public.record_exam_payment_event(302,300,301,54000,''EGP'',''paid'')');
  PERFORM dblink_send_query('payment_two','select public.record_exam_payment_event(302,300,301,54000,''EGP'',''paid'')');
  SELECT outcome INTO outcome_one FROM dblink_get_result('payment_one') r(outcome text);
  SELECT outcome INTO outcome_two FROM dblink_get_result('payment_two') r(outcome text);
  ASSERT outcome_one='paid' AND outcome_two='paid';
  PERFORM dblink_disconnect('payment_one');
  PERFORM dblink_disconnect('payment_two');
  ASSERT (SELECT count(*)=1 FROM public.mindproof_lifecycle_transitions WHERE sitting_id=sitting AND to_state='PAID_READY');
  PERFORM dblink_connect('entry_one',conn);
  PERFORM dblink_connect('entry_two',conn);
  PERFORM dblink_send_query('entry_one',format(
    'select public.mindproof_official_action(%L,%L,''open'',gen_random_uuid(),gen_random_uuid())->>''status''',sitting,candidate));
  PERFORM dblink_send_query('entry_two',format(
    'select public.mindproof_official_action(%L,%L,''open'',gen_random_uuid(),gen_random_uuid())->>''status''',sitting,candidate));
  SELECT outcome INTO outcome_one FROM dblink_get_result('entry_one') r(outcome text);
  SELECT outcome INTO outcome_two FROM dblink_get_result('entry_two') r(outcome text);
  ASSERT ARRAY[outcome_one,outcome_two] @> ARRAY['ok','active_elsewhere'];
  ASSERT (SELECT count(*)=1 FROM public.mindproof_lifecycle_transitions WHERE sitting_id=sitting AND to_state='IN_PROGRESS');
  PERFORM dblink_disconnect('entry_one');
  PERFORM dblink_disconnect('entry_two');
  RAISE NOTICE 'Concurrent duplicate callbacks created one entitlement; concurrent entries granted one clock lease';
END
$$;
