BEGIN;
LOCK TABLE public.university_challenge_sessions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.university_challenge_sessions WHERE paid_registration_required) THEN
    RAISE EXCEPTION 'Paid-registration sittings exist. Preserve the purchase and roll forward.';
  END IF;
END $$;
DROP TRIGGER mindproof_guard_paid_registration ON public.university_challenge_sessions;
DROP FUNCTION public.mindproof_guard_paid_registration();
DROP FUNCTION public.mindproof_complete_paid_registration(uuid,uuid,uuid,text,text,date,text,text);
ALTER TABLE public.university_challenge_sessions
  DROP COLUMN paid_registration_required,DROP COLUMN paid_registration_at,DROP COLUMN paid_registration_key;
NOTIFY pgrst,'reload schema';
COMMIT;
