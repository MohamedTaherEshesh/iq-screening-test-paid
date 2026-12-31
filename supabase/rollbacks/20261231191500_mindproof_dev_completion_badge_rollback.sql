BEGIN;
-- Preserve published links until participants explicitly withdraw them.
LOCK TABLE public.mindproof_completion_badges IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mindproof_completion_badges) THEN
    RAISE EXCEPTION 'Preserve existing badge links. Restore the previous frontend and function instead.';
  END IF;
END
$$;
DROP FUNCTION public.mindproof_verify_completion_badge(uuid);
DROP FUNCTION public.mindproof_manage_completion_badge(uuid,uuid,text,boolean,text,text);
DROP TABLE public.mindproof_completion_badges;
NOTIFY pgrst,'reload schema';
COMMIT;
