BEGIN;

ALTER TABLE public.university_challenge_sessions ADD COLUMN IF NOT EXISTS abandoned_at timestamptz;

-- Only a successful insertion supersedes the previous open attempt.
CREATE FUNCTION public.mindproof_supersede_open_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.candidate_id::text || '/' || NEW.exam_tag, 0));
  UPDATE public.university_challenge_sessions
     SET abandoned_at=clock_timestamp(), remaining_ms=0,
         clock_lease=NULL, clock_checkpoint_at=NULL
   WHERE candidate_id=NEW.candidate_id AND exam_tag=NEW.exam_tag
     AND NOT submitted AND abandoned_at IS NULL AND id<>NEW.id;
  RETURN NEW;
END
$$;

CREATE TRIGGER mindproof_supersede_open_attempt AFTER INSERT ON public.university_challenge_sessions
FOR EACH ROW EXECUTE FUNCTION public.mindproof_supersede_open_attempt();
REVOKE ALL ON FUNCTION public.mindproof_supersede_open_attempt() FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer)
  RENAME TO mindproof_sitting_clock_before_fresh_attempt;

CREATE FUNCTION public.mindproof_sitting_clock(
  p_id uuid, p_candidate uuid, p_exam text, p_lease uuid, p_action text,
  p_index integer DEFAULT NULL, p_answer integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  s public.university_challenge_sessions;
  outcome jsonb;
BEGIN
  SELECT * INTO s FROM public.university_challenge_sessions
  WHERE id=p_id AND candidate_id=p_candidate AND exam_tag=p_exam FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF s.abandoned_at IS NOT NULL THEN RETURN jsonb_build_object('status','abandoned'); END IF;
  outcome:=public.mindproof_sitting_clock_before_fresh_attempt(
    p_id,p_candidate,p_exam,p_lease,p_action,p_index,p_answer);
  IF p_action='pause' AND outcome->>'status' IN ('ok','abandoned') THEN
    UPDATE public.university_challenge_sessions
       SET abandoned_at=clock_timestamp(), remaining_ms=0, clock_lease=NULL,clock_checkpoint_at=NULL
     WHERE id=p_id AND NOT submitted;
    RETURN jsonb_build_object('status','abandoned');
  END IF;
  RETURN outcome;
END
$$;
REVOKE ALL ON FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.queue_mindproof_sitting_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.candidate_id = '00000000-0000-4000-8000-000000000001'::uuid THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.submitted AND NOT OLD.submitted AND NEW.result IS NOT NULL
    AND NEW.abandoned_at IS NULL AND jsonb_path_exists(NEW.answers, '$[*] ? (@.type() == "number")') THEN
    INSERT INTO public.mindproof_sitting_notices(sitting_id,kind) VALUES (NEW.id,'payment')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
