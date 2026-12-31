BEGIN;

CREATE TABLE public.mindproof_completion_badges (
  session_id uuid PRIMARY KEY REFERENCES public.university_challenge_sessions(id) ON DELETE CASCADE,
  badge_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  title_en text NOT NULL,
  title_ar text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mindproof_completion_badges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mindproof_completion_badges FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.mindproof_manage_completion_badge(
  p_session uuid, p_candidate uuid, p_exam text, p_publish boolean, p_title_en text, p_title_ar text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  sitting public.university_challenge_sessions;
  badge uuid;
BEGIN
  SELECT * INTO sitting FROM public.university_challenge_sessions
    WHERE id=p_session AND candidate_id=p_candidate AND exam_tag=p_exam FOR UPDATE;
  IF NOT FOUND OR sitting.lifecycle_state IS DISTINCT FROM 'COMPLETED' THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;

  -- Withdrawal stays available even after a refund or certificate expiry.
  IF p_publish IS FALSE THEN
    DELETE FROM public.mindproof_completion_badges WHERE session_id=p_session;
    RETURN jsonb_build_object('status','private');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.exam_results r JOIN public.exam_payments p ON p.id=sitting.lifecycle_payment_id
    WHERE r.session_id=p_session AND r.certificate_status='valid' AND r.certificate_valid_until>now()
      AND p.test_id=p_session AND p.candidate_id=p_candidate AND p.state='paid'
  ) THEN RETURN jsonb_build_object('status','unavailable'); END IF;

  SELECT badge_id INTO badge FROM public.mindproof_completion_badges WHERE session_id=p_session;
  IF badge IS NULL AND p_publish IS TRUE THEN
    INSERT INTO public.mindproof_completion_badges (session_id,title_en,title_ar)
      VALUES (p_session,p_title_en,p_title_ar) RETURNING badge_id INTO badge;
  END IF;
  IF badge IS NULL THEN RETURN jsonb_build_object('status','private'); END IF;
  RETURN jsonb_build_object('status','published','badgeId',badge);
END
$$;

CREATE FUNCTION public.mindproof_verify_completion_badge(p_badge uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'status','valid','name',r.candidate_name,'nameAr',NULLIF(s.candidate_name_ar,''),
      'titleEn',b.title_en,'titleAr',b.title_ar,
      'completedOn',to_char(r.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD'),
      'validUntil',to_char(r.certificate_valid_until AT TIME ZONE 'UTC','YYYY-MM-DD')
    )
    FROM public.mindproof_completion_badges b
    JOIN public.university_challenge_sessions s ON s.id=b.session_id
    JOIN public.exam_results r ON r.session_id=s.id
    JOIN public.exam_payments p ON p.id=s.lifecycle_payment_id AND p.test_id=s.id AND p.candidate_id=s.candidate_id
    WHERE b.badge_id=p_badge AND s.lifecycle_state='COMPLETED' AND p.state='paid'
      AND r.certificate_status='valid' AND r.certificate_valid_until>now()
  ),jsonb_build_object('status','unavailable'));
$$;

REVOKE ALL ON FUNCTION public.mindproof_manage_completion_badge(uuid,uuid,text,boolean,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_manage_completion_badge(uuid,uuid,text,boolean,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.mindproof_verify_completion_badge(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mindproof_verify_completion_badge(uuid) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
