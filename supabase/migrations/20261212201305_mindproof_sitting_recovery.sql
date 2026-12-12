BEGIN;

ALTER TABLE public.university_challenge_sessions
  ADD COLUMN recovery_request_id uuid,
  ADD COLUMN remaining_ms bigint CHECK (remaining_ms >= 0),
  ADD COLUMN question_index integer NOT NULL DEFAULT 0 CHECK (question_index >= 0),
  ADD COLUMN clock_lease uuid,
  ADD COLUMN clock_checkpoint_at timestamptz;
CREATE UNIQUE INDEX sitting_recovery_request_idx
  ON public.university_challenge_sessions(candidate_id, exam_tag, recovery_request_id)
  WHERE recovery_request_id IS NOT NULL;

CREATE TABLE public.mindproof_sitting_pauses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sitting_id uuid NOT NULL REFERENCES public.university_challenge_sessions(id),
  paused_at timestamptz NOT NULL,
  resumed_at timestamptz CHECK (resumed_at >= paused_at),
  reason text NOT NULL CHECK (reason IN ('page_closed', 'heartbeat_lost'))
);
CREATE UNIQUE INDEX sitting_unclosed_pause_idx ON public.mindproof_sitting_pauses(sitting_id) WHERE resumed_at IS NULL;
ALTER TABLE public.mindproof_sitting_pauses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mindproof_sitting_pauses FROM PUBLIC, anon, authenticated;

CREATE TABLE public.mindproof_sitting_notices (
  sitting_id uuid NOT NULL REFERENCES public.university_challenge_sessions(id),
  kind text NOT NULL CHECK (kind IN ('recovery', 'payment')),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed')),
  sent_at timestamptz,
  PRIMARY KEY (sitting_id, kind)
);
ALTER TABLE public.mindproof_sitting_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mindproof_sitting_notices FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.mindproof_sitting_notices TO service_role;

CREATE FUNCTION public.queue_mindproof_sitting_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.candidate_id = '00000000-0000-4000-8000-000000000001'::uuid THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.recovery_request_id IS NOT NULL AND NOT NEW.submitted THEN
    INSERT INTO public.mindproof_sitting_notices(sitting_id,kind) VALUES (NEW.id,'recovery')
    ON CONFLICT DO NOTHING;
  ELSIF TG_OP = 'UPDATE' AND NEW.submitted AND NOT OLD.submitted AND NEW.result IS NOT NULL
    AND NEW.remaining_ms IS NOT NULL THEN
    INSERT INTO public.mindproof_sitting_notices(sitting_id,kind) VALUES (NEW.id,'payment')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_mindproof_sitting_notice() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_mindproof_sitting_notice AFTER INSERT OR UPDATE OF submitted
  ON public.university_challenge_sessions FOR EACH ROW EXECUTE FUNCTION public.queue_mindproof_sitting_notice();

CREATE FUNCTION public.mindproof_sitting_clock(
  p_id uuid, p_candidate uuid, p_exam text, p_lease uuid, p_action text,
  p_index integer DEFAULT NULL, p_answer integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s public.university_challenge_sessions;
  stamp timestamptz;
  available bigint;
  total integer;
  correct integer;
  unanswered integer;
  by_domain jsonb;
  timed_out boolean;
BEGIN
  IF p_lease IS NULL OR p_action NOT IN ('open','checkpoint','answer','pause','finish','timeout') THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  SELECT * INTO s FROM public.university_challenge_sessions
  WHERE id=p_id AND candidate_id=p_candidate AND exam_tag=p_exam FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF s.submitted THEN RETURN jsonb_build_object('status','submitted'); END IF;
  stamp:=clock_timestamp();
  total:=cardinality(s.item_codes);
  IF p_index IS NOT NULL AND (p_index < 0 OR p_index >= total) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF p_action='answer' AND (p_index IS NULL OR (p_answer IS NOT NULL AND p_answer NOT BETWEEN 0 AND 3)) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  available:=coalesce(s.remaining_ms, greatest(0, floor(extract(epoch FROM (s.expires_at-stamp))*1000)::bigint));
  IF p_action='open' THEN
    IF s.clock_lease IS DISTINCT FROM p_lease AND s.clock_checkpoint_at IS NOT NULL THEN
      INSERT INTO public.mindproof_sitting_pauses(sitting_id,paused_at,reason)
      VALUES (p_id,s.clock_checkpoint_at,'heartbeat_lost') ON CONFLICT DO NOTHING;
    ELSIF s.clock_lease=p_lease AND s.clock_checkpoint_at IS NOT NULL THEN
      available:=greatest(0,available-greatest(0,floor(extract(epoch FROM (stamp-s.clock_checkpoint_at))*1000)::bigint));
    END IF;
    UPDATE public.mindproof_sitting_pauses SET resumed_at=stamp WHERE sitting_id=p_id AND resumed_at IS NULL;
    UPDATE public.university_challenge_sessions SET remaining_ms=available,clock_lease=p_lease,clock_checkpoint_at=stamp WHERE id=p_id;
    RETURN jsonb_build_object('status','ok','remainingMs',available,'questionIndex',s.question_index,'answers',s.answers);
  END IF;

  IF s.clock_lease IS DISTINCT FROM p_lease OR s.clock_checkpoint_at IS NULL THEN
    RETURN jsonb_build_object('status','inactive');
  END IF;
  available:=greatest(0,available-greatest(0,floor(extract(epoch FROM (stamp-s.clock_checkpoint_at))*1000)::bigint));
  IF p_action='answer' AND available>0 THEN
    s.answers:=jsonb_set(s.answers, ARRAY[p_index::text], coalesce(to_jsonb(p_answer),'null'::jsonb), false);
  END IF;
  IF p_action='pause' THEN
    INSERT INTO public.mindproof_sitting_pauses(sitting_id,paused_at,reason)
    VALUES (p_id,stamp,'page_closed') ON CONFLICT DO NOTHING;
  END IF;
  UPDATE public.university_challenge_sessions
  SET remaining_ms=available,question_index=coalesce(p_index,s.question_index),answers=s.answers,
      clock_lease=CASE WHEN p_action='pause' THEN NULL ELSE p_lease END,
      clock_checkpoint_at=CASE WHEN p_action='pause' THEN NULL ELSE stamp END
  WHERE id=p_id;

  timed_out:=available=0;
  IF p_action='timeout' AND NOT timed_out THEN
    RETURN jsonb_build_object('status','running','remainingMs',available);
  END IF;
  IF p_action IN ('finish','timeout') THEN
    SELECT count(*) FILTER (WHERE s.answers->(i-1)=to_jsonb(s.answer_key[i])),
           count(*) FILTER (WHERE s.answers->>(i-1) IS NULL)
    INTO correct,unanswered FROM generate_series(1,total) AS indexes(i);
    SELECT jsonb_object_agg(domain,jsonb_build_object('correct',n)) INTO by_domain
    FROM (SELECT s.domains[i] AS domain,
           count(*) FILTER (WHERE s.answers->(i-1)=to_jsonb(s.answer_key[i])) AS n
          FROM generate_series(1,total) AS indexes(i) GROUP BY 1) answers_by_domain;
    UPDATE public.university_challenge_sessions
    SET submitted=true,submitted_at=stamp,clock_lease=NULL,clock_checkpoint_at=NULL,
        result=jsonb_build_object('correct',correct,'unanswered',unanswered,
          'percentCorrect',round(correct*100.0/nullif(total,0)),
          'perDomain',coalesce(by_domain,'{}'::jsonb),'timedOut',timed_out)
    WHERE id=p_id RETURNING result INTO s.result;
    RETURN jsonb_build_object('status','submitted','result',s.result,'candidate_no',s.candidate_no,'total',total);
  END IF;
  RETURN jsonb_build_object('status',CASE WHEN p_action='answer' AND timed_out THEN 'expired' ELSE 'ok' END,
    'remainingMs',available,'questionIndex',coalesce(p_index,s.question_index),'answers',s.answers);
END;
$$;

REVOKE ALL ON FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
