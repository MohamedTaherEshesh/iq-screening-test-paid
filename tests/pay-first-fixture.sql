-- Disposable database only. Minimal pre-migration schema. No real accounts or payments.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$$;
CREATE TABLE public.university_challenge_sessions (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL, exam_tag text NOT NULL,
  recovery_request_id uuid, submitted boolean NOT NULL DEFAULT false, submitted_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  remaining_ms bigint, question_index integer NOT NULL DEFAULT 0, answers jsonb NOT NULL,
  item_codes text[] NOT NULL, answer_key integer[] NOT NULL, domains text[] NOT NULL,
  clock_lease uuid, clock_checkpoint_at timestamptz, result jsonb, language text DEFAULT 'en', candidate_no text,
  candidate_name text, candidate_name_ar text, candidate_birthdate date, candidate_country text, candidate_city text,
  CONSTRAINT mindproof_submitted_requires_answer CHECK
    (NOT submitted OR jsonb_path_exists(answers, '$[*] ? (@.type() == "number")'))
);
CREATE TABLE public.exam_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id uuid NOT NULL UNIQUE REFERENCES public.university_challenge_sessions(id),
  candidate_id uuid NOT NULL, amount_cents integer NOT NULL, state text NOT NULL DEFAULT 'creating',
  paymob_order_id bigint UNIQUE, integration_id bigint, transaction_id bigint, updated_at timestamptz,
  usd_cents integer, fx_rate numeric, fx_as_of timestamptz, fx_source text, price_id bigint
);
CREATE TABLE public.exam_results (
  session_id uuid PRIMARY KEY REFERENCES public.university_challenge_sessions(id),
  candidate_name text NOT NULL, submitted_at timestamptz NOT NULL,
  certificate_status text NOT NULL, certificate_valid_until timestamptz NOT NULL
);
CREATE FUNCTION public.mindproof_supersede_open_attempt() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
CREATE FUNCTION public.queue_mindproof_sitting_notice() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
CREATE TRIGGER mindproof_supersede_open_attempt AFTER INSERT ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.mindproof_supersede_open_attempt();
CREATE TRIGGER trg_mindproof_sitting_notice AFTER UPDATE ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.queue_mindproof_sitting_notice();
CREATE FUNCTION public.reserve_exam_payment(p_test_id uuid,p_candidate uuid,p_quote jsonb)
RETURNS jsonb LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
CREATE FUNCTION public.assert_sandbox_usd_quote(jsonb) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.assert_exam_price_quote(jsonb,text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
CREATE FUNCTION public.record_exam_payment_event(p_txn bigint,p_order bigint,p_integration bigint,p_amount integer,p_currency text,p_outcome text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE p public.exam_payments;
BEGIN
  SELECT * INTO p FROM public.exam_payments WHERE paymob_order_id=p_order;
  IF NOT FOUND THEN RETURN 'invalid'; END IF;
  IF p.integration_id<>p_integration OR p.amount_cents<>p_amount THEN RETURN 'conflict'; END IF;
  IF p.transaction_id IS NOT NULL AND p.transaction_id<>p_txn THEN RETURN 'conflict'; END IF;
  UPDATE public.exam_payments SET transaction_id=p_txn,
    state=CASE WHEN state='paid' AND p_outcome IN ('pending','failed') THEN state ELSE p_outcome END
    WHERE paymob_order_id=p_order RETURNING * INTO p;
  RETURN p.state;
END
$$;
