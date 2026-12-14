BEGIN;

ALTER TABLE public.university_challenge_sessions
  ADD COLUMN resume_token_hash text CHECK (resume_token_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN resume_token_expires_at timestamptz,
  ADD COLUMN resume_token_revoked_at timestamptz,
  ADD CONSTRAINT mindproof_resume_token_pair CHECK ((resume_token_hash IS NULL) = (resume_token_expires_at IS NULL));

CREATE TABLE mindproof_identity.resume_link_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_id uuid NOT NULL,
  account_id uuid NOT NULL,
  attempted_at timestamptz NOT NULL,
  reason text NOT NULL CHECK (reason IN (
    'ok','certificate_issued','rate_limited','unknown_sitting','wrong_account','missing_token','bad_token','expired','revoked'
  ))
);
ALTER TABLE mindproof_identity.resume_link_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mindproof_identity.resume_link_attempts FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX mindproof_resume_attempts_hour_idx ON mindproof_identity.resume_link_attempts(test_id,attempted_at)
  WHERE reason <> 'rate_limited';

CREATE FUNCTION public.check_mindproof_resume_link(p_id uuid,p_account uuid,p_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  s public.university_challenge_sessions;
  stamp timestamptz;
  outcome text;
BEGIN
  IF p_id IS NULL OR p_account IS NULL THEN RETURN 'bad_token'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,7861));
  stamp:=clock_timestamp();
  IF (SELECT count(*) FROM mindproof_identity.resume_link_attempts
      WHERE test_id=p_id AND attempted_at>stamp-interval '1 hour' AND reason<>'rate_limited')>=10 THEN
    outcome:='rate_limited';
  ELSE
    SELECT * INTO s FROM public.university_challenge_sessions WHERE id=p_id FOR SHARE;
    outcome:=CASE
      WHEN NOT FOUND THEN 'unknown_sitting'
      WHEN s.candidate_id IS DISTINCT FROM p_account THEN 'wrong_account'
      WHEN s.resume_token_hash IS NULL THEN 'missing_token'
      WHEN p_hash IS DISTINCT FROM s.resume_token_hash THEN 'bad_token'
      WHEN s.resume_token_expires_at <= stamp THEN 'expired'
      WHEN s.resume_token_revoked_at IS NOT NULL THEN 'revoked'
      ELSE 'ok'
    END;
    -- A revoked link cannot authorize another sitting or payment. A signed-in
    -- owner can navigate to the already-issued document through the normal gates.
    IF outcome='revoked' AND s.submitted AND EXISTS(
      SELECT 1 FROM public.exam_results r JOIN public.exam_payments p ON p.test_id=r.session_id
      WHERE r.session_id=p_id AND r.certificate_status='valid' AND r.certificate_issued_at IS NOT NULL
        AND p.candidate_id=p_account AND p.state='paid'
    ) THEN outcome:='certificate_issued'; END IF;
  END IF;
  INSERT INTO mindproof_identity.resume_link_attempts(test_id,account_id,attempted_at,reason)
  VALUES(p_id,p_account,stamp,outcome);
  RETURN outcome;
END
$$;
REVOKE ALL ON FUNCTION public.check_mindproof_resume_link(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_mindproof_resume_link(uuid,uuid,text) TO service_role;

CREATE FUNCTION mindproof_identity.revoke_issued_resume_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.certificate_issued_at IS NOT NULL AND NEW.certificate_status='valid' THEN
    UPDATE public.university_challenge_sessions
    SET resume_token_revoked_at=NEW.certificate_issued_at
    WHERE id=NEW.session_id AND candidate_id=NEW.candidate_id
      AND resume_token_hash IS NOT NULL AND resume_token_revoked_at IS NULL;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION mindproof_identity.revoke_issued_resume_link() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_mindproof_revoke_resume_link AFTER INSERT OR UPDATE OF certificate_status,certificate_issued_at
ON public.exam_results FOR EACH ROW EXECUTE FUNCTION mindproof_identity.revoke_issued_resume_link();

ALTER TABLE public.mindproof_sitting_notices
  ADD COLUMN delivery_first_attempt timestamptz,
  ADD COLUMN delivery_last_attempt timestamptz,
  ADD COLUMN delivery_attempt_id uuid,
  ADD COLUMN provider_message_id text,
  ADD COLUMN recipient_hash text;

CREATE FUNCTION public.claim_mindproof_link_email(p_id uuid,p_account uuid,p_recipient_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claim uuid; stamp timestamptz:=clock_timestamp();
BEGIN
  UPDATE public.mindproof_sitting_notices n
  SET state='sending',delivery_first_attempt=coalesce(n.delivery_first_attempt,stamp),
      delivery_last_attempt=stamp,delivery_attempt_id=gen_random_uuid(),
      recipient_hash=coalesce(n.recipient_hash,p_recipient_hash)
  WHERE n.sitting_id=p_id AND n.kind='recovery'
    AND (n.recipient_hash IS NULL OR n.recipient_hash=p_recipient_hash)
    AND EXISTS(SELECT 1 FROM public.university_challenge_sessions s
      WHERE s.id=n.sitting_id AND s.candidate_id=p_account AND s.resume_token_hash IS NOT NULL)
    AND (n.state='queued' OR (n.state IN ('failed','sending') AND n.delivery_last_attempt<stamp-interval '1 minute'
      AND n.delivery_first_attempt>stamp-interval '20 hours'))
  RETURNING n.delivery_attempt_id INTO claim;
  RETURN claim;
END
$$;
REVOKE ALL ON FUNCTION public.claim_mindproof_link_email(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mindproof_link_email(uuid,uuid,text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
