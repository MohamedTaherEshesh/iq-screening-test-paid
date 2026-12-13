BEGIN;

ALTER TABLE public.university_challenge_sessions
  ADD COLUMN single_page_attempt boolean NOT NULL DEFAULT false,
  ADD COLUMN abandoned_at timestamptz,
  ADD COLUMN abandoned_reason text,
  ADD CONSTRAINT mindproof_abandonment_check CHECK (
    (abandoned_at IS NULL AND abandoned_reason IS NULL)
    OR (abandoned_at IS NOT NULL AND abandoned_reason IS NOT NULL
        AND abandoned_reason IN ('page_closed','heartbeat_lost') AND NOT submitted)
  );

CREATE UNIQUE INDEX mindproof_one_active_single_page_sitting
  ON public.university_challenge_sessions(candidate_id,exam_tag)
  WHERE single_page_attempt AND NOT submitted AND abandoned_at IS NULL;

CREATE FUNCTION public.mindproof_abandon_sitting(p_id uuid,p_candidate uuid,p_exam text,p_lease uuid,p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.university_challenge_sessions; stamp timestamptz:=clock_timestamp();
BEGIN
  SELECT * INTO s FROM public.university_challenge_sessions
    WHERE id=p_id AND candidate_id=p_candidate AND exam_tag=p_exam FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF s.submitted THEN RETURN 'submitted'; END IF;
  IF s.abandoned_at IS NOT NULL THEN RETURN 'abandoned'; END IF;
  IF p_reason='page_closed' THEN
    IF p_lease IS NULL OR s.clock_lease IS DISTINCT FROM p_lease THEN RETURN 'inactive'; END IF;
  ELSIF p_reason='heartbeat_lost' THEN
    IF coalesce(s.clock_checkpoint_at,s.started_at)>stamp-interval '30 seconds' THEN RETURN 'active'; END IF;
  ELSE RETURN 'invalid';
  END IF;
  UPDATE public.university_challenge_sessions SET abandoned_at=stamp,abandoned_reason=p_reason,
    clock_lease=NULL,clock_checkpoint_at=NULL
    WHERE id=p_id;
  RETURN 'abandoned';
END $$;

CREATE FUNCTION public.mindproof_single_page_clock(
  p_id uuid,p_candidate uuid,p_exam text,p_lease uuid,p_action text,
  p_index integer DEFAULT NULL,p_answer integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.university_challenge_sessions;
BEGIN
  SELECT * INTO s FROM public.university_challenge_sessions
    WHERE id=p_id AND candidate_id=p_candidate AND exam_tag=p_exam FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF s.abandoned_at IS NOT NULL THEN RETURN jsonb_build_object('status','abandoned'); END IF;
  IF s.submitted THEN RETURN jsonb_build_object('status','submitted'); END IF;
  IF p_action IN ('checkpoint','answer','finish','timeout')
      AND s.clock_lease=p_lease AND s.clock_checkpoint_at<=clock_timestamp()-interval '30 seconds' THEN
    PERFORM public.mindproof_abandon_sitting(p_id,p_candidate,p_exam,NULL,'heartbeat_lost');
    RETURN jsonb_build_object('status','abandoned');
  END IF;

  IF p_action='open' AND (
    (s.clock_lease IS NOT NULL AND s.clock_lease IS DISTINCT FROM p_lease)
    OR EXISTS (SELECT FROM public.mindproof_sitting_pauses WHERE sitting_id=p_id AND resumed_at IS NULL)
  ) THEN RETURN jsonb_build_object('status','inactive'); END IF;
  RETURN public.mindproof_sitting_clock(p_id,p_candidate,p_exam,p_lease,p_action,p_index,p_answer);
END $$;

REVOKE ALL ON FUNCTION public.mindproof_abandon_sitting(uuid,uuid,text,uuid,text),
  public.mindproof_single_page_clock(uuid,uuid,text,uuid,text,integer,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_abandon_sitting(uuid,uuid,text,uuid,text),
  public.mindproof_single_page_clock(uuid,uuid,text,uuid,text,integer,integer) TO service_role;

ALTER TABLE public.exam_payments
  ADD COLUMN report_email_claim_id uuid,
  ADD COLUMN report_email_claimed_at timestamptz;

CREATE FUNCTION public.mindproof_claim_report_email(p_payment uuid,p_candidate uuid,p_resend boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claim uuid; stamp timestamptz:=clock_timestamp();
BEGIN
  UPDATE public.exam_payments SET report_email_claim_id=gen_random_uuid(),report_email_claimed_at=stamp
  WHERE id=p_payment AND candidate_id=p_candidate AND state='paid'
    AND (report_emailed_at IS NULL OR p_resend)
    AND (report_email_claim_id IS NULL OR report_email_claimed_at < stamp-interval '2 minutes')
  RETURNING report_email_claim_id INTO claim;
  RETURN claim;
END $$;

CREATE FUNCTION public.mindproof_finish_report_email(p_payment uuid,p_claim uuid,p_sent boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.exam_payments SET report_email_claim_id=NULL,
    report_email_claimed_at=NULL,
    report_emailed_at=CASE WHEN p_sent THEN clock_timestamp() ELSE report_emailed_at END
  WHERE id=p_payment AND report_email_claim_id=p_claim;
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.mindproof_claim_report_email(uuid,uuid,boolean),
  public.mindproof_finish_report_email(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_claim_report_email(uuid,uuid,boolean),
  public.mindproof_finish_report_email(uuid,uuid,boolean) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
