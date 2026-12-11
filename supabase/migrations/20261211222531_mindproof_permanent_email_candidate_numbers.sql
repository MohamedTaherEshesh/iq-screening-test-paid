BEGIN;

CREATE SCHEMA mindproof_identity;
REVOKE ALL ON SCHEMA mindproof_identity FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE mindproof_identity.hash_key (
  singleton boolean PRIMARY KEY CHECK (singleton),
  secret bytea NOT NULL
);
INSERT INTO mindproof_identity.hash_key VALUES (true, extensions.gen_random_bytes(32));

CREATE TABLE mindproof_identity.candidates (
  email_hash bytea PRIMARY KEY CHECK (octet_length(email_hash) = 32),
  candidate_no text UNIQUE NOT NULL CHECK (candidate_no ~ '^MP-[0-9]{4}-[0-9]{6}$'),
  first_seen_at timestamptz NOT NULL,
  is_fixture boolean NOT NULL DEFAULT false
);
ALTER TABLE mindproof_identity.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE mindproof_identity.hash_key ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mindproof_identity FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION mindproof_identity.identity_hash(p_email text, p_fixture boolean)
RETURNS bytea LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT extensions.hmac(
    convert_to(CASE WHEN p_fixture THEN 'fixture:legacy-challenge-test-token'
         ELSE 'email:' || nullif(lower(btrim(p_email)), '') END, 'UTF8'),
    secret, 'sha256')
  FROM mindproof_identity.hash_key WHERE singleton
$$;

CREATE FUNCTION mindproof_identity.number_for(p_hash bytea, p_first timestamptz, p_fixture boolean)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_no text;
  v_year text;
  v_seq text;
BEGIN
  IF p_hash IS NULL THEN RAISE EXCEPTION 'Candidate email is missing' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(163471, hashtext(encode(p_hash, 'hex')));
  SELECT candidate_no INTO v_no FROM mindproof_identity.candidates WHERE email_hash = p_hash;
  IF FOUND THEN RETURN v_no; END IF;
  v_year := to_char(coalesce(p_first, now()) AT TIME ZONE 'UTC', 'YYYY');
  v_seq := 'candidate_no_' || v_year;
  IF to_regclass(format('%I.%I', 'mindproof_identity', v_seq)) IS NULL THEN
    PERFORM pg_advisory_xact_lock(163472, v_year::integer);
    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS mindproof_identity.%I AS integer MAXVALUE 999999 NO CYCLE', v_seq);
  END IF;
  v_no := 'MP-' || v_year || '-' || lpad(nextval(format('mindproof_identity.%I', v_seq)::regclass)::text, 6, '0');
  INSERT INTO mindproof_identity.candidates VALUES (p_hash, v_no, coalesce(p_first, now()), p_fixture);
  RETURN v_no;
END
$$;

CREATE FUNCTION mindproof_identity.auth_identity(p_id uuid)
RETURNS TABLE (email_hash bytea, is_fixture boolean)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT mindproof_identity.identity_hash(u.email, f.is_fixture), f.is_fixture
  FROM (SELECT coalesce(p_id = '00000000-0000-4000-8000-000000000001'::uuid, false) AS is_fixture) f
  LEFT JOIN auth.users u ON u.id = p_id
$$;

CREATE FUNCTION mindproof_identity.assign_record_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hash bytea;
  v_fixture boolean;
  v_started timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'submissions' THEN
    v_hash := mindproof_identity.identity_hash(NEW.email, false);
    v_fixture := false;
    v_started := coalesce(NEW.test_started_at, NEW.created_at);
  ELSE
    SELECT i.email_hash, i.is_fixture INTO v_hash, v_fixture
    FROM mindproof_identity.auth_identity(NEW.candidate_id) i;
    IF TG_TABLE_NAME = 'exam_results' THEN
      SELECT s.candidate_no INTO NEW.candidate_no FROM public.university_challenge_sessions s
      WHERE s.id = NEW.session_id AND s.candidate_id = NEW.candidate_id;
      v_started := coalesce(NEW.started_at, NEW.submitted_at);
    ELSIF TG_TABLE_NAME = 'exam_payments' THEN
      SELECT s.candidate_no INTO NEW.candidate_no FROM public.university_challenge_sessions s
      WHERE s.id = NEW.test_id AND s.candidate_id = NEW.candidate_id;
      v_started := NEW.created_at;
    ELSE
      NEW.candidate_no := NULL;
      v_started := NEW.started_at;
    END IF;
    IF TG_TABLE_NAME IN ('exam_results', 'exam_payments') AND NEW.candidate_no IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;
  NEW.candidate_no := mindproof_identity.number_for(v_hash, v_started, v_fixture);
  RETURN NEW;
END
$$;

CREATE FUNCTION mindproof_identity.prevent_identity_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.email_hash IS DISTINCT FROM OLD.email_hash OR NEW.candidate_no IS DISTINCT FROM OLD.candidate_no THEN
    RAISE EXCEPTION 'Candidate identity is permanent' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mindproof_identity FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.university_challenge_sessions ADD COLUMN candidate_no text REFERENCES mindproof_identity.candidates(candidate_no);
ALTER TABLE public.exam_payments ADD COLUMN candidate_no text REFERENCES mindproof_identity.candidates(candidate_no);
ALTER TABLE public.exam_results ADD COLUMN candidate_no text REFERENCES mindproof_identity.candidates(candidate_no);
ALTER TABLE public.submissions ADD COLUMN candidate_no text REFERENCES mindproof_identity.candidates(candidate_no);

-- These locks are already held by ALTER TABLE. Allocate oldest first across all sources.
DO $$
DECLARE item record;
BEGIN
  FOR item IN
    WITH history AS (
      SELECT i.email_hash,i.is_fixture,s.started_at AS happened
      FROM public.university_challenge_sessions s CROSS JOIN LATERAL mindproof_identity.auth_identity(s.candidate_id) i
      UNION ALL SELECT i.email_hash,i.is_fixture,coalesce(r.started_at,r.submitted_at)
      FROM public.exam_results r CROSS JOIN LATERAL mindproof_identity.auth_identity(r.candidate_id) i
      UNION ALL SELECT i.email_hash,i.is_fixture,p.created_at
      FROM public.exam_payments p CROSS JOIN LATERAL mindproof_identity.auth_identity(p.candidate_id) i
      UNION ALL SELECT mindproof_identity.identity_hash(l.email,false),false,coalesce(l.test_started_at,l.created_at)
      FROM public.submissions l
    )
    SELECT email_hash,is_fixture,min(happened) AS first_at FROM history
    GROUP BY email_hash,is_fixture ORDER BY min(happened),email_hash
  LOOP
    PERFORM mindproof_identity.number_for(item.email_hash,item.first_at,item.is_fixture);
  END LOOP;
END
$$;

UPDATE public.university_challenge_sessions s SET candidate_no = c.candidate_no
FROM mindproof_identity.candidates c
WHERE c.email_hash = (SELECT i.email_hash FROM mindproof_identity.auth_identity(s.candidate_id) i);

UPDATE public.exam_results r SET candidate_no = c.candidate_no
FROM mindproof_identity.candidates c
WHERE c.email_hash = (SELECT i.email_hash FROM mindproof_identity.auth_identity(r.candidate_id) i);

UPDATE public.exam_payments p SET candidate_no = c.candidate_no
FROM mindproof_identity.candidates c
WHERE c.email_hash = (SELECT i.email_hash FROM mindproof_identity.auth_identity(p.candidate_id) i);

UPDATE public.submissions l SET candidate_no = c.candidate_no
FROM mindproof_identity.candidates c WHERE c.email_hash = mindproof_identity.identity_hash(l.email,false);

ALTER TABLE public.university_challenge_sessions ALTER COLUMN candidate_no SET NOT NULL;
ALTER TABLE public.exam_results ALTER COLUMN candidate_no SET NOT NULL;
ALTER TABLE public.exam_payments ALTER COLUMN candidate_no SET NOT NULL;
ALTER TABLE public.submissions ALTER COLUMN candidate_no SET NOT NULL;

CREATE INDEX mindproof_sittings_candidate_no_idx ON public.university_challenge_sessions(candidate_no, started_at DESC);
CREATE INDEX mindproof_results_candidate_no_idx ON public.exam_results(candidate_no, submitted_at DESC);
CREATE INDEX mindproof_payments_candidate_no_idx ON public.exam_payments(candidate_no, created_at DESC);

CREATE TRIGGER immutable_candidate_identity BEFORE UPDATE OR DELETE ON mindproof_identity.candidates
FOR EACH ROW EXECUTE FUNCTION mindproof_identity.prevent_identity_change();
CREATE TRIGGER assign_candidate_number BEFORE INSERT ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION mindproof_identity.assign_record_number();
CREATE TRIGGER assign_candidate_number BEFORE INSERT ON public.exam_results
FOR EACH ROW EXECUTE FUNCTION mindproof_identity.assign_record_number();
CREATE TRIGGER assign_candidate_number BEFORE INSERT ON public.exam_payments
FOR EACH ROW EXECUTE FUNCTION mindproof_identity.assign_record_number();
CREATE TRIGGER assign_candidate_number BEFORE INSERT ON public.submissions
FOR EACH ROW EXECUTE FUNCTION mindproof_identity.assign_record_number();

CREATE OR REPLACE FUNCTION public.verify_certificate(p_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE c text; r public.exam_results;
BEGIN
  c := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF left(c, 2) = 'MP' THEN c := substr(c, 3); END IF;
  IF c !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$' THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  c := 'MP-' || substr(c, 1, 4) || '-' || substr(c, 5, 4) || '-' || substr(c, 9, 4);
  SELECT * INTO r FROM public.exam_results WHERE verification_code = c;
  IF NOT FOUND OR r.certificate_status = 'not_issued' THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF r.certificate_status = 'revoked' THEN RETURN jsonb_build_object('status', 'revoked', 'code', c); END IF;
  RETURN jsonb_build_object(
    'status', CASE WHEN r.certificate_valid_until < now() THEN 'expired' ELSE 'valid' END,
    'code',c,'candidate_no',r.candidate_no,'name',r.candidate_name,'exam',r.exam_tag,
    'correct',r.correct,'total',r.total_items,'percent',r.percent_correct,
    'exam_date',to_char(r.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD'),
    'issued_on',to_char(r.certificate_issued_at AT TIME ZONE 'UTC','YYYY-MM-DD'),
    'valid_until',to_char(r.certificate_valid_until AT TIME ZONE 'UTC','YYYY-MM-DD'));
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
