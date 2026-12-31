BEGIN;

ALTER TABLE public.university_challenge_sessions
  ADD COLUMN paid_registration_required boolean NOT NULL DEFAULT false,
  ADD COLUMN paid_registration_at timestamptz,
  ADD COLUMN paid_registration_key uuid;

CREATE FUNCTION public.mindproof_guard_paid_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.paid_registration_required IS DISTINCT FROM OLD.paid_registration_required THEN
    RAISE EXCEPTION 'Registration policy is immutable' USING ERRCODE='23514';
  END IF;
  IF NOT NEW.paid_registration_required THEN RETURN NEW; END IF;
  IF NEW.paid_registration_at IS NULL THEN
    IF NEW.lifecycle_state NOT IN ('REGISTERED','PAID_READY') OR NEW.paid_registration_key IS NOT NULL
      OR NEW.candidate_name IS NOT NULL OR NEW.candidate_name_ar IS NOT NULL
      OR NEW.candidate_birthdate IS NOT NULL OR NEW.candidate_country IS NOT NULL OR NEW.candidate_city IS NOT NULL
    THEN RAISE EXCEPTION 'Verified payment and registration are required before exam entry' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP='INSERT' OR NEW.paid_registration_key IS NULL THEN
    RAISE EXCEPTION 'Cannot register before the sitting is paid' USING ERRCODE='23514';
  END IF;
  IF OLD.paid_registration_at IS NULL THEN
    IF OLD.lifecycle_state<>'PAID_READY' OR NEW.lifecycle_state<>'PAID_READY'
      OR NOT EXISTS (SELECT 1 FROM public.exam_payments p WHERE p.id=OLD.lifecycle_payment_id
        AND p.test_id=OLD.id AND p.candidate_id=OLD.candidate_id AND p.state='paid' AND p.transaction_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Verified payment is required before registration' USING ERRCODE='23514'; END IF;
  ELSIF ROW(NEW.paid_registration_at,NEW.paid_registration_key,NEW.candidate_name,NEW.candidate_name_ar,
      NEW.candidate_birthdate,NEW.candidate_country,NEW.candidate_city) IS DISTINCT FROM
    ROW(OLD.paid_registration_at,OLD.paid_registration_key,OLD.candidate_name,OLD.candidate_name_ar,
      OLD.candidate_birthdate,OLD.candidate_country,OLD.candidate_city)
  THEN RAISE EXCEPTION 'Paid registration details are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER mindproof_guard_paid_registration BEFORE INSERT OR UPDATE ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.mindproof_guard_paid_registration();

CREATE FUNCTION public.mindproof_complete_paid_registration(
  p_id uuid,p_candidate uuid,p_key uuid,p_name text,p_name_ar text,p_birthdate date,p_country text,p_city text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE sitting public.university_challenge_sessions;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions
    WHERE id=p_id AND candidate_id=p_candidate FOR UPDATE;
  IF NOT FOUND OR NOT sitting.paid_registration_required THEN RETURN 'not_found'; END IF;
  IF p_key IS NULL OR length(btrim(coalesce(p_name,''))) NOT BETWEEN 2 AND 120
    OR (p_name_ar IS NOT NULL AND (length(btrim(p_name_ar)) NOT BETWEEN 2 AND 120 OR btrim(p_name_ar)!~'[ء-ي]'))
    OR p_birthdate IS NULL OR extract(year FROM age(current_date,p_birthdate)) NOT BETWEEN 5 AND 100
    OR length(btrim(coalesce(p_country,''))) NOT BETWEEN 2 AND 64 OR length(btrim(coalesce(p_city,''))) NOT BETWEEN 2 AND 80
  THEN RETURN 'invalid'; END IF;
  IF sitting.paid_registration_at IS NOT NULL THEN
    IF sitting.paid_registration_key=p_key AND ROW(sitting.candidate_name,sitting.candidate_name_ar,
        sitting.candidate_birthdate,sitting.candidate_country,sitting.candidate_city) IS NOT DISTINCT FROM
      ROW(btrim(p_name),btrim(p_name_ar),p_birthdate,btrim(p_country),btrim(p_city)) THEN RETURN 'replayed'; END IF;
    RETURN 'already_registered';
  END IF;
  IF sitting.lifecycle_state<>'PAID_READY' OR NOT EXISTS (SELECT 1 FROM public.exam_payments p
    WHERE p.id=sitting.lifecycle_payment_id AND p.test_id=sitting.id AND p.candidate_id=sitting.candidate_id
      AND p.state='paid' AND p.transaction_id IS NOT NULL) THEN RETURN 'payment_required'; END IF;
  UPDATE public.university_challenge_sessions SET candidate_name=btrim(p_name),candidate_name_ar=btrim(p_name_ar),
    candidate_birthdate=p_birthdate,candidate_country=btrim(p_country),candidate_city=btrim(p_city),
    paid_registration_at=clock_timestamp(),paid_registration_key=p_key WHERE id=p_id;
  RETURN 'ok';
END
$$;
REVOKE ALL ON FUNCTION public.mindproof_guard_paid_registration() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mindproof_complete_paid_registration(uuid,uuid,uuid,text,text,date,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_complete_paid_registration(uuid,uuid,uuid,text,text,date,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
