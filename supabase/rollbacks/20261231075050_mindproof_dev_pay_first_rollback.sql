BEGIN;

-- Before invoking this rollback, close entry and stop the lifecycle cron job.
-- A roll-forward is required after any official payment so its entitlement is preserved.
LOCK TABLE public.university_challenge_sessions IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.university_challenge_sessions WHERE lifecycle_state IS NOT NULL) THEN
    RAISE EXCEPTION 'Official sittings exist; rollback would remove their lifecycle. Roll forward.';
  END IF;
END
$$;

DROP FUNCTION public.mindproof_claim_official_job();
DROP FUNCTION public.mindproof_finish_official_job(uuid,text,uuid,boolean);
DROP FUNCTION public.mindproof_issue_official_link(uuid,uuid,text,public.mindproof_lifecycle_state);
DROP FUNCTION public.mindproof_redeem_official_link(uuid,uuid,text);
DROP FUNCTION public.mindproof_revoke_official_links(uuid,uuid);
DROP FUNCTION public.mindproof_complete_official(uuid);
DROP FUNCTION public.mindproof_official_action(uuid,uuid,text,uuid,uuid,integer,integer);
DROP FUNCTION public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text);
ALTER FUNCTION public.record_exam_payment_event_before_pay_first(bigint,bigint,bigint,integer,text,text)
  RENAME TO record_exam_payment_event;
GRANT EXECUTE ON FUNCTION public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text) TO service_role;
DROP FUNCTION public.reserve_exam_payment(uuid,uuid,jsonb);
ALTER FUNCTION public.reserve_exam_payment_before_pay_first(uuid,uuid,jsonb) RENAME TO reserve_exam_payment;
GRANT EXECUTE ON FUNCTION public.reserve_exam_payment(uuid,uuid,jsonb) TO service_role;

DROP TRIGGER mindproof_guard_lifecycle ON public.university_challenge_sessions;
DROP TRIGGER mindproof_register_lifecycle ON public.university_challenge_sessions;
DROP FUNCTION public.mindproof_guard_lifecycle();
DROP FUNCTION public.mindproof_register_lifecycle();
DROP TABLE public.mindproof_lifecycle_jobs,public.mindproof_lifecycle_links,public.mindproof_lifecycle_transitions;
ALTER TABLE public.university_challenge_sessions
  DROP CONSTRAINT mindproof_submitted_requires_answer,
  DROP COLUMN lifecycle_state,DROP COLUMN lifecycle_payment_id,DROP COLUMN lifecycle_duration_seconds,DROP COLUMN remaining_seconds,
  ALTER COLUMN started_at SET NOT NULL;
ALTER TABLE public.university_challenge_sessions ADD CONSTRAINT mindproof_submitted_requires_answer CHECK (
  NOT submitted OR jsonb_path_exists(answers,'$[*] ? (@.type() == "number")')
) NOT VALID;
DROP TYPE public.mindproof_lifecycle_state;

CREATE TRIGGER mindproof_supersede_open_attempt AFTER INSERT ON public.university_challenge_sessions
  FOR EACH ROW EXECUTE FUNCTION public.mindproof_supersede_open_attempt();
CREATE TRIGGER trg_mindproof_sitting_notice AFTER INSERT OR UPDATE OF submitted ON public.university_challenge_sessions
  FOR EACH ROW EXECUTE FUNCTION public.queue_mindproof_sitting_notice();

NOTIFY pgrst, 'reload schema';
COMMIT;
