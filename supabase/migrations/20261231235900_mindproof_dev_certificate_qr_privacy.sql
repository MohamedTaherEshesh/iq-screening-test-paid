BEGIN;

ALTER FUNCTION public.verify_certificate(text) RENAME TO verify_legacy_certificate_before_qr_privacy;
REVOKE ALL ON FUNCTION public.verify_legacy_certificate_before_qr_privacy(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.verify_certificate(p_code text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  code text;
  publication uuid;
  verification jsonb;
BEGIN
  code := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
  IF left(code,2)='MP' THEN code:=substr(code,3); END IF;
  IF code !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$' THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;
  code:='MP-'||substr(code,1,4)||'-'||substr(code,5,4)||'-'||substr(code,9,4);

  SELECT b.badge_id INTO publication
  FROM public.exam_results r
  JOIN public.university_challenge_sessions s ON s.id=r.session_id
  LEFT JOIN public.mindproof_completion_badges b ON b.session_id=s.id
  WHERE r.verification_code=code AND s.lifecycle_state IS NOT NULL;

  IF NOT FOUND THEN
    RETURN public.verify_legacy_certificate_before_qr_privacy(p_code);
  END IF;
  IF publication IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;

  verification:=public.mindproof_verify_completion_badge(publication);
  IF verification->>'status' IS DISTINCT FROM 'valid' THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;
  RETURN verification||jsonb_build_object('record_type','completion','percentile_band','not_yet_normed');
END
$$;

REVOKE ALL ON FUNCTION public.verify_certificate(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_certificate(text) TO anon, authenticated, service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
