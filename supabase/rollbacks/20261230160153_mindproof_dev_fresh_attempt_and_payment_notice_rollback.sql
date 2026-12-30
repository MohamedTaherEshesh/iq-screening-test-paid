BEGIN;
DROP TRIGGER mindproof_supersede_open_attempt ON public.university_challenge_sessions;
DROP FUNCTION public.mindproof_supersede_open_attempt();
DROP FUNCTION public.mindproof_sitting_clock(uuid,uuid,text,uuid,text,integer,integer);
ALTER FUNCTION public.mindproof_sitting_clock_before_fresh_attempt(uuid,uuid,text,uuid,text,integer,integer)
  RENAME TO mindproof_sitting_clock;

CREATE OR REPLACE FUNCTION public.queue_mindproof_sitting_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.candidate_id = '00000000-0000-4000-8000-000000000001'::uuid THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NOT NEW.submitted THEN
    INSERT INTO public.mindproof_sitting_notices(sitting_id,kind) VALUES (NEW.id,'recovery') ON CONFLICT DO NOTHING;
  ELSIF TG_OP = 'UPDATE' AND NEW.submitted AND NOT OLD.submitted AND NEW.result IS NOT NULL
    AND jsonb_path_exists(NEW.answers, '$[*] ? (@.type() == "number")') THEN
    INSERT INTO public.mindproof_sitting_notices(sitting_id,kind) VALUES (NEW.id,'payment') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;
-- Keep existing closure history and remaining time.
NOTIFY pgrst, 'reload schema';
COMMIT;
