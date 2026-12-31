BEGIN;

CREATE TYPE public.mindproof_lifecycle_state AS ENUM
  ('REGISTERED', 'PAID_READY', 'IN_PROGRESS', 'SUBMITTING', 'COMPLETED');

ALTER TABLE public.university_challenge_sessions
  ADD COLUMN lifecycle_state public.mindproof_lifecycle_state,
  ADD COLUMN lifecycle_payment_id uuid REFERENCES public.exam_payments(id),
  ADD COLUMN lifecycle_duration_seconds integer CHECK (lifecycle_duration_seconds BETWEEN 60 AND 21600),
  ADD COLUMN remaining_seconds integer CHECK (remaining_seconds >= 0),
  ALTER COLUMN started_at DROP NOT NULL;
ALTER TABLE public.university_challenge_sessions
  ALTER COLUMN lifecycle_state SET DEFAULT 'REGISTERED';

CREATE TABLE public.mindproof_lifecycle_transitions (
  sitting_id uuid NOT NULL REFERENCES public.university_challenge_sessions(id),
  transition_key text NOT NULL,
  from_state public.mindproof_lifecycle_state,
  to_state public.mindproof_lifecycle_state NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (sitting_id, transition_key),
  UNIQUE (sitting_id, to_state)
);

CREATE TABLE public.mindproof_lifecycle_links (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  sitting_id uuid NOT NULL REFERENCES public.university_challenge_sessions(id),
  purpose public.mindproof_lifecycle_state NOT NULL
    CHECK (purpose IN ('PAID_READY','IN_PROGRESS','SUBMITTING')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX mindproof_lifecycle_links_sitting ON public.mindproof_lifecycle_links(sitting_id);

CREATE TABLE public.mindproof_lifecycle_jobs (
  sitting_id uuid NOT NULL REFERENCES public.university_challenge_sessions(id),
  kind text NOT NULL CHECK (kind IN ('paid-ready','interrupted','submission-notice','submission','documents')),
  run_after timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_until timestamptz,
  claim_key uuid,
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  attempts integer NOT NULL DEFAULT 0,
  finished_at timestamptz,
  PRIMARY KEY (sitting_id, kind)
);
CREATE INDEX mindproof_lifecycle_jobs_due ON public.mindproof_lifecycle_jobs(run_after)
  WHERE finished_at IS NULL;

ALTER TABLE public.mindproof_lifecycle_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mindproof_lifecycle_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mindproof_lifecycle_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mindproof_lifecycle_transitions, public.mindproof_lifecycle_links,
  public.mindproof_lifecycle_jobs FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.university_challenge_sessions DROP CONSTRAINT mindproof_submitted_requires_answer;
ALTER TABLE public.university_challenge_sessions ADD CONSTRAINT mindproof_submitted_requires_answer CHECK (
  NOT submitted OR lifecycle_state IS NOT DISTINCT FROM 'COMPLETED'::public.mindproof_lifecycle_state
  OR jsonb_path_exists(answers, '$[*] ? (@.type() == "number")')
) NOT VALID;

DROP TRIGGER mindproof_supersede_open_attempt ON public.university_challenge_sessions;
DROP TRIGGER trg_mindproof_sitting_notice ON public.university_challenge_sessions;

CREATE FUNCTION public.mindproof_guard_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.lifecycle_state IS DISTINCT FROM 'REGISTERED' OR NEW.lifecycle_payment_id IS NOT NULL
      OR NEW.submitted OR NEW.result IS NOT NULL OR NEW.lifecycle_duration_seconds IS NULL
      OR cardinality(NEW.item_codes) NOT BETWEEN 40 AND 80
      OR cardinality(NEW.answer_key) IS DISTINCT FROM cardinality(NEW.item_codes)
      OR cardinality(NEW.domains) IS DISTINCT FROM cardinality(NEW.item_codes)
      OR jsonb_array_length(NEW.answers) IS DISTINCT FROM cardinality(NEW.item_codes)
      OR jsonb_path_exists(NEW.answers, '$[*] ? (@.type() != "null")')
      OR NEW.recovery_request_id IS NULL THEN
      RAISE EXCEPTION 'Invalid official registration' USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.candidate_id::text,42));
    IF EXISTS (SELECT 1 FROM public.university_challenge_sessions s WHERE s.candidate_id=NEW.candidate_id
      AND s.item_codes && NEW.item_codes) THEN
      RAISE EXCEPTION 'The selected paper contains a question already reserved for this candidate' USING ERRCODE = '23514';
    END IF;
    NEW.started_at := NULL;
    NEW.remaining_ms := NEW.lifecycle_duration_seconds * 1000;
    NEW.remaining_seconds := NEW.lifecycle_duration_seconds;
    NEW.question_index := 0;
    NEW.clock_lease := NULL;
    NEW.clock_checkpoint_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.lifecycle_state IS NULL THEN
    IF NEW.lifecycle_state IS NOT NULL OR NEW.lifecycle_payment_id IS DISTINCT FROM OLD.lifecycle_payment_id
      OR (NOT OLD.submitted AND (NEW.submitted OR NEW.answers IS DISTINCT FROM OLD.answers
        OR NEW.clock_lease IS DISTINCT FROM OLD.clock_lease)) THEN
      RAISE EXCEPTION 'Legacy open sittings cannot continue' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.lifecycle_state IS NULL
    OR NEW.candidate_id IS DISTINCT FROM OLD.candidate_id
    OR NEW.exam_tag IS DISTINCT FROM OLD.exam_tag
    OR NEW.lifecycle_duration_seconds IS DISTINCT FROM OLD.lifecycle_duration_seconds
    OR NEW.item_codes IS DISTINCT FROM OLD.item_codes
    OR NEW.answer_key IS DISTINCT FROM OLD.answer_key OR NEW.domains IS DISTINCT FROM OLD.domains
    OR (OLD.lifecycle_payment_id IS NOT NULL AND NEW.lifecycle_payment_id IS DISTINCT FROM OLD.lifecycle_payment_id)
    OR (OLD.lifecycle_state = 'COMPLETED' AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Immutable official sitting data' USING ERRCODE = '23514';
  END IF;

  IF NEW.lifecycle_state IS DISTINCT FROM OLD.lifecycle_state AND (
       NOT ((OLD.lifecycle_state = 'REGISTERED' AND NEW.lifecycle_state = 'PAID_READY')
         OR (OLD.lifecycle_state = 'PAID_READY' AND NEW.lifecycle_state = 'IN_PROGRESS')
         OR (OLD.lifecycle_state = 'IN_PROGRESS' AND NEW.lifecycle_state = 'SUBMITTING')
         OR (OLD.lifecycle_state = 'SUBMITTING' AND NEW.lifecycle_state = 'COMPLETED'))
       OR NOT EXISTS (SELECT 1 FROM public.mindproof_lifecycle_transitions t
         WHERE t.sitting_id = OLD.id AND t.from_state = OLD.lifecycle_state AND t.to_state = NEW.lifecycle_state)
  ) THEN
    RAISE EXCEPTION 'Invalid official sitting transition' USING ERRCODE = '23514';
  END IF;

  IF NEW.lifecycle_state <> 'REGISTERED' AND NOT EXISTS (
    SELECT 1 FROM public.exam_payments p WHERE p.id = NEW.lifecycle_payment_id AND p.test_id = OLD.id
      AND p.candidate_id = OLD.candidate_id AND p.state = 'paid' AND p.transaction_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'The official sitting requires verified payment' USING ERRCODE = '23514';
  END IF;

  IF (NEW.lifecycle_state IN ('REGISTERED','PAID_READY') AND
       (NEW.started_at IS NOT NULL OR NEW.answers IS DISTINCT FROM OLD.answers OR NEW.clock_lease IS NOT NULL))
    OR (NEW.lifecycle_state IN ('SUBMITTING','COMPLETED') AND NEW.answers IS DISTINCT FROM OLD.answers)
    OR (NEW.submitted IS DISTINCT FROM (NEW.lifecycle_state = 'COMPLETED'))
    OR ((NEW.result IS NOT NULL) IS DISTINCT FROM (NEW.lifecycle_state = 'COMPLETED')) THEN
    RAISE EXCEPTION 'Invalid fields for official sitting state' USING ERRCODE = '23514';
  END IF;
  NEW.remaining_seconds := ceil(NEW.remaining_ms/1000.0);
  RETURN NEW;
END
$$;
CREATE TRIGGER mindproof_guard_lifecycle BEFORE INSERT OR UPDATE ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.mindproof_guard_lifecycle();

CREATE FUNCTION public.mindproof_register_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  INSERT INTO public.mindproof_lifecycle_transitions(sitting_id,transition_key,to_state)
  VALUES (NEW.id, NEW.recovery_request_id::text, 'REGISTERED');
  RETURN NEW;
END
$$;
CREATE TRIGGER mindproof_register_lifecycle AFTER INSERT ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.mindproof_register_lifecycle();

ALTER FUNCTION public.reserve_exam_payment(uuid,uuid,jsonb) RENAME TO reserve_exam_payment_before_pay_first;
CREATE FUNCTION public.reserve_exam_payment(p_test_id uuid,p_candidate uuid,p_quote jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  sitting public.university_challenge_sessions;
  payment public.exam_payments;
  price_ref bigint;
  usd integer;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions
  WHERE id=p_test_id AND candidate_id=p_candidate FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF sitting.lifecycle_state IS NULL THEN
    RETURN public.reserve_exam_payment_before_pay_first(p_test_id,p_candidate,p_quote);
  END IF;

  SELECT * INTO payment FROM public.exam_payments WHERE test_id=p_test_id AND candidate_id=p_candidate;
  IF FOUND THEN RETURN to_jsonb(payment) || jsonb_build_object('existing', true); END IF;
  IF sitting.lifecycle_state <> 'REGISTERED' THEN RETURN NULL; END IF;
  IF p_quote->>'scope' = 'omsaze-exam-price-v2' THEN
    price_ref := public.assert_exam_price_quote(p_quote,sitting.exam_tag);
    usd := (p_quote->>'usdCents')::integer;
  ELSE
    PERFORM public.assert_sandbox_usd_quote(p_quote);
    usd := 1000;
  END IF;
  INSERT INTO public.exam_payments(candidate_id,test_id,amount_cents,usd_cents,fx_rate,fx_as_of,fx_source,price_id)
  VALUES (p_candidate,p_test_id,(p_quote->>'amountCents')::integer,usd,
    (p_quote->>'rate')::numeric,(p_quote->>'asOf')::timestamptz,p_quote->>'source',price_ref)
  RETURNING * INTO payment;
  RETURN to_jsonb(payment) || jsonb_build_object('existing', false);
END
$$;

ALTER FUNCTION public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text)
  RENAME TO record_exam_payment_event_before_pay_first;
CREATE FUNCTION public.record_exam_payment_event(
  p_txn bigint,p_order bigint,p_integration bigint,p_amount integer,p_currency text,p_outcome text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  payment public.exam_payments;
  sitting public.university_challenge_sessions;
  outcome text;
BEGIN
  SELECT * INTO payment FROM public.exam_payments WHERE paymob_order_id=p_order;
  IF NOT FOUND THEN RETURN 'invalid'; END IF;
  SELECT * INTO sitting FROM public.university_challenge_sessions WHERE id=payment.test_id FOR UPDATE;
  IF NOT FOUND OR sitting.candidate_id IS DISTINCT FROM payment.candidate_id THEN RETURN 'invalid'; END IF;
  IF p_currency IS DISTINCT FROM 'EGP' OR p_amount IS DISTINCT FROM payment.amount_cents
    OR p_integration IS NULL OR p_integration IS DISTINCT FROM payment.integration_id
    OR p_outcome IS NULL OR p_outcome NOT IN ('pending','failed','paid','refunded','voided')
    OR p_txn IS NULL OR p_txn <= 0 THEN RETURN 'invalid'; END IF;
  PERFORM pg_advisory_xact_lock(p_txn);
  IF EXISTS (SELECT 1 FROM public.exam_payments WHERE transaction_id=p_txn AND id<>payment.id)
    THEN RETURN 'conflict'; END IF;
  outcome := public.record_exam_payment_event_before_pay_first(p_txn,p_order,p_integration,p_amount,p_currency,p_outcome);
  IF outcome = 'paid' AND sitting.lifecycle_state = 'REGISTERED' THEN
    SELECT * INTO payment FROM public.exam_payments WHERE id=payment.id;
    IF payment.state <> 'paid' OR payment.transaction_id IS DISTINCT FROM p_txn THEN
      RAISE EXCEPTION 'Verified transaction does not match the paid order';
    END IF;
    INSERT INTO public.mindproof_lifecycle_transitions(sitting_id,transition_key,from_state,to_state)
    VALUES (sitting.id, 'paymob:' || p_txn, 'REGISTERED','PAID_READY');
    UPDATE public.university_challenge_sessions SET lifecycle_state='PAID_READY',lifecycle_payment_id=payment.id
    WHERE id=sitting.id;
    INSERT INTO public.mindproof_lifecycle_jobs(sitting_id,kind) VALUES(sitting.id,'paid-ready');
  END IF;
  RETURN outcome;
END
$$;

CREATE FUNCTION public.mindproof_official_action(
  p_id uuid,p_candidate uuid,p_action text,p_key uuid,p_lease uuid,
  p_index integer DEFAULT NULL,p_answer integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  sitting public.university_challenge_sessions;
  stamp timestamptz;
  elapsed bigint;
  remaining bigint;
  next_state public.mindproof_lifecycle_state;
  total integer;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions
  WHERE id=p_id AND candidate_id=p_candidate FOR UPDATE;
  IF NOT FOUND OR sitting.lifecycle_state IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF p_key IS NULL OR p_lease IS NULL OR p_action IS NULL
    OR p_action NOT IN ('open','heartbeat','answer','pause','submit','timeout') THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  total := cardinality(sitting.item_codes);
  IF (p_index IS NOT NULL AND (p_index < 0 OR p_index >= total))
    OR (p_action='answer' AND (p_index IS NULL OR p_answer NOT BETWEEN 0 AND 3)) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF EXISTS (SELECT 1 FROM public.mindproof_lifecycle_transitions WHERE sitting_id=p_id AND transition_key=p_key::text) THEN
    IF sitting.lifecycle_state='IN_PROGRESS' AND (p_action<>'open' OR sitting.clock_lease IS DISTINCT FROM p_lease)
      THEN RETURN jsonb_build_object('status','inactive','state',sitting.lifecycle_state); END IF;
    RETURN jsonb_build_object('status','replayed','state',sitting.lifecycle_state,
      'remainingMs',greatest(0,sitting.remaining_ms-least(15000,
        floor(extract(epoch FROM (clock_timestamp()-sitting.clock_checkpoint_at))*1000)::bigint)),
      'questionIndex',sitting.question_index,'answers',sitting.answers);
  END IF;
  IF sitting.lifecycle_state NOT IN ('PAID_READY','IN_PROGRESS')
    OR (sitting.lifecycle_state='PAID_READY' AND p_action<>'open') THEN
    RETURN jsonb_build_object('status','invalid_transition','state',sitting.lifecycle_state);
  END IF;

  stamp := clock_timestamp();
  elapsed := greatest(0, floor(extract(epoch FROM (stamp-sitting.clock_checkpoint_at))*1000)::bigint);
  remaining := greatest(0, sitting.remaining_ms - least(elapsed,15000));
  IF sitting.lifecycle_state='PAID_READY' THEN
    INSERT INTO public.mindproof_lifecycle_transitions(sitting_id,transition_key,from_state,to_state)
    VALUES (p_id,p_key::text,'PAID_READY','IN_PROGRESS');
    UPDATE public.university_challenge_sessions
      SET lifecycle_state='IN_PROGRESS',started_at=stamp,
        expires_at=stamp+make_interval(secs=>lifecycle_duration_seconds),
        clock_checkpoint_at=stamp,clock_lease=p_lease
      WHERE id=p_id RETURNING * INTO sitting;
    INSERT INTO public.mindproof_lifecycle_jobs(sitting_id,kind,run_after)
    VALUES (p_id,'interrupted',stamp+interval '30 seconds') ON CONFLICT DO NOTHING;
  ELSE
    IF p_action<>'open' AND sitting.clock_lease IS DISTINCT FROM p_lease THEN
      RETURN jsonb_build_object('status','inactive','state',sitting.lifecycle_state);
    END IF;
    IF p_action='open' AND sitting.clock_lease IS NOT NULL AND sitting.clock_lease<>p_lease AND elapsed<15000 THEN
      RETURN jsonb_build_object('status','active_elsewhere','state',sitting.lifecycle_state);
    END IF;
    IF p_action='answer' AND elapsed<=15000 AND (remaining>0 OR elapsed<=sitting.remaining_ms+3000) THEN
      sitting.answers := jsonb_set(sitting.answers,ARRAY[p_index::text],coalesce(to_jsonb(p_answer),'null'::jsonb),false);
    ELSIF p_action='answer' AND remaining>0 THEN
      RETURN jsonb_build_object('status','inactive','state',sitting.lifecycle_state);
    END IF;
    next_state := 'IN_PROGRESS';
    IF p_action='submit' OR (remaining=0 AND elapsed>=sitting.remaining_ms+3000) THEN
      next_state := 'SUBMITTING';
      INSERT INTO public.mindproof_lifecycle_transitions(sitting_id,transition_key,from_state,to_state)
      VALUES (p_id,p_key::text,'IN_PROGRESS','SUBMITTING');
      INSERT INTO public.mindproof_lifecycle_jobs(sitting_id,kind)
      VALUES (p_id,'submission'),(p_id,'submission-notice');
      UPDATE public.mindproof_lifecycle_links SET revoked_at=stamp WHERE sitting_id=p_id AND used_at IS NULL;
      -- Persist an answer accepted inside the grace window before freezing the snapshot.
      UPDATE public.university_challenge_sessions SET answers=sitting.answers WHERE id=p_id;
    END IF;
    IF next_state='IN_PROGRESS' AND remaining=0 THEN
      -- Keep the original checkpoint so repeated heartbeats cannot extend the ingress grace.
      UPDATE public.university_challenge_sessions SET answers=sitting.answers,
        question_index=coalesce(p_index,sitting.question_index)
      WHERE id=p_id RETURNING * INTO sitting;
      RETURN jsonb_build_object('status','ok','state','IN_PROGRESS','remainingMs',0,
        'questionIndex',sitting.question_index,'answers',sitting.answers);
    END IF;
    UPDATE public.university_challenge_sessions
      SET lifecycle_state=next_state,remaining_ms=remaining,answers=sitting.answers,
        question_index=coalesce(p_index,sitting.question_index),
        expires_at=CASE WHEN next_state='IN_PROGRESS' AND p_action<>'pause'
          THEN stamp+remaining*interval '1 millisecond' ELSE expires_at END,
        clock_lease=CASE WHEN next_state='SUBMITTING' OR p_action='pause' THEN NULL ELSE p_lease END,
        clock_checkpoint_at=CASE WHEN next_state='SUBMITTING' OR p_action='pause' THEN NULL ELSE stamp END
      WHERE id=p_id RETURNING * INTO sitting;
    IF next_state='IN_PROGRESS' THEN
      INSERT INTO public.mindproof_lifecycle_jobs(sitting_id,kind,run_after)
      VALUES (p_id,'interrupted',CASE WHEN p_action='pause' THEN stamp ELSE stamp+interval '30 seconds' END)
      ON CONFLICT (sitting_id,kind) DO UPDATE SET run_after=excluded.run_after,
        generation=CASE WHEN mindproof_lifecycle_jobs.finished_at IS NULL THEN mindproof_lifecycle_jobs.generation ELSE gen_random_uuid() END,
        attempts=CASE WHEN mindproof_lifecycle_jobs.finished_at IS NULL THEN mindproof_lifecycle_jobs.attempts ELSE 0 END,
        finished_at=NULL
        WHERE mindproof_lifecycle_jobs.claimed_until IS NULL;
    END IF;
  END IF;
  RETURN jsonb_build_object('status','ok','state',sitting.lifecycle_state,'remainingMs',sitting.remaining_ms,
    'questionIndex',sitting.question_index,'answers',sitting.answers);
END
$$;

CREATE FUNCTION public.mindproof_complete_official(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  sitting public.university_challenge_sessions;
  domain_counts jsonb;
  total integer;
  correct integer;
  skipped integer;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR sitting.lifecycle_state IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF sitting.lifecycle_state='COMPLETED' THEN RETURN jsonb_build_object('status','replayed','state',sitting.lifecycle_state); END IF;
  IF sitting.lifecycle_state<>'SUBMITTING' THEN RETURN jsonb_build_object('status','invalid_transition','state',sitting.lifecycle_state); END IF;
  SELECT jsonb_object_agg(domain,jsonb_build_object('total',n,'correct',right_count,
     'incorrect',n-right_count-skipped_count,'unanswered',skipped_count)),
    sum(n),sum(right_count),sum(skipped_count) INTO domain_counts,total,correct,skipped
  FROM (
    SELECT sitting.domains[i] AS domain,count(*) AS n,
      count(*) FILTER (WHERE sitting.answers->(i-1)=to_jsonb(sitting.answer_key[i])) AS right_count,
      count(*) FILTER (WHERE sitting.answers->>(i-1) IS NULL) AS skipped_count
    FROM generate_subscripts(sitting.item_codes,1) AS item(i) GROUP BY 1
  ) counts;
  INSERT INTO public.mindproof_lifecycle_transitions(sitting_id,transition_key,from_state,to_state)
  VALUES (p_id,'score:'||p_id,'SUBMITTING','COMPLETED');
  UPDATE public.university_challenge_sessions
    SET lifecycle_state='COMPLETED',submitted=true,submitted_at=clock_timestamp(),
      result=jsonb_build_object('correct',correct,'incorrect',total-correct-skipped,'unanswered',skipped,
        'total',total,'percentCorrect',round(correct*100.0/total),'perDomain',domain_counts,'timedOut',sitting.remaining_ms=0)
    WHERE id=p_id;
  INSERT INTO public.mindproof_lifecycle_jobs(sitting_id,kind) VALUES (p_id,'documents');
  RETURN jsonb_build_object('status','ok','state','COMPLETED','paymentId',sitting.lifecycle_payment_id);
END
$$;

CREATE FUNCTION public.mindproof_issue_official_link(
  p_id uuid,p_candidate uuid,p_hash text,p_purpose public.mindproof_lifecycle_state
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  PERFORM 1 FROM public.university_challenge_sessions
    WHERE id=p_id AND candidate_id=p_candidate AND (lifecycle_state=p_purpose OR
      (lifecycle_state='COMPLETED' AND p_purpose='SUBMITTING')) FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.mindproof_lifecycle_links WHERE token_hash=p_hash AND sitting_id=p_id AND purpose=p_purpose)
    THEN RETURN true; END IF;
  UPDATE public.mindproof_lifecycle_links SET revoked_at=clock_timestamp()
    WHERE sitting_id=p_id AND used_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.mindproof_lifecycle_links(token_hash,sitting_id,purpose,expires_at)
    VALUES (p_hash,p_id,p_purpose,clock_timestamp()+interval '30 minutes');
  RETURN true;
END
$$;

CREATE FUNCTION public.mindproof_redeem_official_link(p_id uuid,p_candidate uuid,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  sitting public.university_challenge_sessions;
  accepted text;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions
    WHERE id=p_id AND candidate_id=p_candidate FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid_link'); END IF;
  UPDATE public.mindproof_lifecycle_links SET used_at=clock_timestamp()
    WHERE token_hash=p_hash AND sitting_id=p_id AND revoked_at IS NULL AND used_at IS NULL
      AND expires_at>clock_timestamp()
      AND (purpose=sitting.lifecycle_state OR (purpose='SUBMITTING' AND sitting.lifecycle_state='COMPLETED'))
  RETURNING token_hash INTO accepted;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid_link'); END IF;
  RETURN jsonb_build_object('status','ok','state',sitting.lifecycle_state,'testId',sitting.id);
END
$$;

CREATE FUNCTION public.mindproof_revoke_official_links(p_id uuid,p_candidate uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  revoked integer;
BEGIN
  PERFORM 1 FROM public.university_challenge_sessions WHERE id=p_id AND candidate_id=p_candidate FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  UPDATE public.mindproof_lifecycle_links SET revoked_at=clock_timestamp()
    WHERE sitting_id=p_id AND used_at IS NULL AND revoked_at IS NULL;
  GET DIAGNOSTICS revoked=ROW_COUNT;
  RETURN revoked;
END
$$;

CREATE FUNCTION public.mindproof_claim_official_job() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  job public.mindproof_lifecycle_jobs;
  sitting public.university_challenge_sessions;
  expired record;
BEGIN
  -- A heartbeat gap pauses a sitting unless the allotted time ran out before the gap.
  FOR expired IN SELECT s.id,s.candidate_id,s.clock_lease FROM public.university_challenge_sessions s
    WHERE s.lifecycle_state='IN_PROGRESS' AND s.clock_lease IS NOT NULL AND s.remaining_ms<=15000
      AND s.clock_checkpoint_at + (s.remaining_ms+3000)*interval '1 millisecond'<=clock_timestamp()
    ORDER BY s.clock_checkpoint_at LIMIT 10 FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public.mindproof_official_action(expired.id,expired.candidate_id,'timeout',gen_random_uuid(),expired.clock_lease);
  END LOOP;

  SELECT * INTO job FROM public.mindproof_lifecycle_jobs
    WHERE finished_at IS NULL AND run_after<=clock_timestamp() AND attempts<8
      AND (claimed_until IS NULL OR claimed_until<=clock_timestamp())
    ORDER BY CASE kind WHEN 'submission' THEN 0 WHEN 'documents' THEN 1 ELSE 2 END, run_after
    LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.mindproof_lifecycle_jobs
    SET claimed_until=clock_timestamp()+interval '5 minutes',claim_key=gen_random_uuid(),attempts=attempts+1
    WHERE sitting_id=job.sitting_id AND kind=job.kind RETURNING * INTO job;
  SELECT * INTO sitting FROM public.university_challenge_sessions WHERE id=job.sitting_id;
  RETURN jsonb_build_object('id',sitting.id,'kind',job.kind,'claimKey',job.claim_key,'generation',job.generation,
    'candidateId',sitting.candidate_id,'paymentId',sitting.lifecycle_payment_id,'state',sitting.lifecycle_state,
    'language',sitting.language,'examTag',sitting.exam_tag,'candidateNo',sitting.candidate_no);
END
$$;

CREATE FUNCTION public.mindproof_finish_official_job(p_id uuid,p_kind text,p_claim uuid,p_ok boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  UPDATE public.mindproof_lifecycle_jobs SET
    finished_at=CASE WHEN p_ok THEN clock_timestamp() ELSE NULL END,
    run_after=CASE WHEN p_ok THEN run_after ELSE clock_timestamp()+least(attempts*attempts,30)*interval '1 minute' END,
    claim_key=NULL,claimed_until=NULL
  WHERE sitting_id=p_id AND kind=p_kind AND claim_key=p_claim AND finished_at IS NULL;
  RETURN FOUND;
END
$$;

REVOKE ALL ON FUNCTION public.mindproof_guard_lifecycle(), public.mindproof_register_lifecycle(),
  public.reserve_exam_payment_before_pay_first(uuid,uuid,jsonb),
  public.record_exam_payment_event_before_pay_first(bigint,bigint,bigint,integer,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reserve_exam_payment(uuid,uuid,jsonb),
  public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text),
  public.mindproof_official_action(uuid,uuid,text,uuid,uuid,integer,integer),
  public.mindproof_complete_official(uuid),
  public.mindproof_issue_official_link(uuid,uuid,text,public.mindproof_lifecycle_state),
  public.mindproof_redeem_official_link(uuid,uuid,text),
  public.mindproof_revoke_official_links(uuid,uuid),
  public.mindproof_claim_official_job(),public.mindproof_finish_official_job(uuid,text,uuid,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_exam_payment(uuid,uuid,jsonb),
  public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text),
  public.mindproof_official_action(uuid,uuid,text,uuid,uuid,integer,integer),
  public.mindproof_complete_official(uuid),
  public.mindproof_issue_official_link(uuid,uuid,text,public.mindproof_lifecycle_state),
  public.mindproof_redeem_official_link(uuid,uuid,text),
  public.mindproof_revoke_official_links(uuid,uuid),
  public.mindproof_claim_official_job(),public.mindproof_finish_official_job(uuid,text,uuid,boolean)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
