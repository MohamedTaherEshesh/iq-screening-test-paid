-- Run only against a fresh disposable database with psql -X -v ON_ERROR_STOP=1.
\ir sitting-recovery.sql
ALTER TABLE public.university_challenge_sessions ADD COLUMN started_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE public.exam_payments (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL, state text NOT NULL, report_emailed_at timestamptz
);
\ir ../supabase/migrations/20261213145203_mindproof_abandoned_sittings.sql

DO $$
DECLARE
  candidate uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid();
  old uuid:=gen_random_uuid();
  next uuid:=gen_random_uuid();
  live uuid:=gen_random_uuid();
  payment uuid:=gen_random_uuid();
  lease uuid:=gen_random_uuid();
  claim uuid;
  exam text:='university-cognitive-skills';
BEGIN
  INSERT INTO public.university_challenge_sessions(id,candidate_id,exam_tag,remaining_ms,single_page_attempt)
  VALUES(old,candidate,exam,6300000,true);
  ASSERT mindproof_single_page_clock(old,candidate,exam,lease,'open')->>'status'='ok';
  ASSERT mindproof_single_page_clock(old,candidate,exam,gen_random_uuid(),'open')->>'status'='inactive';
  ASSERT mindproof_single_page_clock(old,candidate,exam,lease,'answer',1,2)->>'status'='ok';
  ASSERT mindproof_abandon_sitting(old,other,exam,lease,'page_closed')='not_found';
  ASSERT mindproof_abandon_sitting(old,candidate,exam,NULL,'heartbeat_lost')='active';
  ASSERT mindproof_abandon_sitting(old,candidate,exam,gen_random_uuid(),'page_closed')='inactive';
  ASSERT mindproof_abandon_sitting(old,candidate,exam,lease,'page_closed')='abandoned';
  ASSERT (SELECT abandoned_reason='page_closed' AND NOT submitted AND answers='[null,2,null]'::jsonb
    FROM public.university_challenge_sessions WHERE id=old);
  ASSERT mindproof_single_page_clock(old,candidate,exam,lease,'open')->>'status'='abandoned';
  ASSERT mindproof_single_page_clock(old,candidate,exam,lease,'finish')->>'status'='abandoned';

  INSERT INTO public.university_challenge_sessions(id,candidate_id,exam_tag,remaining_ms,single_page_attempt)
  VALUES(next,candidate,exam,6300000,true);
  ASSERT (SELECT question_index=0 AND remaining_ms=6300000 AND answers='[null,null,null]'::jsonb
    FROM public.university_challenge_sessions WHERE id=next);
  BEGIN
    INSERT INTO public.university_challenge_sessions(id,candidate_id,exam_tag,single_page_attempt)
    VALUES(gen_random_uuid(),candidate,exam,true);
    RAISE EXCEPTION 'Duplicate active sitting accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT mindproof_single_page_clock(next,candidate,exam,lease,'open')->>'status'='ok';
  UPDATE public.university_challenge_sessions SET clock_checkpoint_at=now()-interval '31 seconds' WHERE id=next;
  ASSERT mindproof_single_page_clock(next,candidate,exam,lease,'checkpoint',0)->>'status'='abandoned';
  ASSERT (SELECT abandoned_reason='heartbeat_lost' FROM public.university_challenge_sessions WHERE id=next);

  INSERT INTO public.university_challenge_sessions(id,candidate_id,exam_tag,submitted,single_page_attempt)
  VALUES(live,candidate,exam,true,true);
  ASSERT mindproof_abandon_sitting(live,candidate,exam,NULL,'heartbeat_lost')='submitted';
  ASSERT (SELECT abandoned_at IS NULL FROM public.university_challenge_sessions WHERE id=live);

  INSERT INTO public.exam_payments(id,candidate_id,state) VALUES(payment,candidate,'paid');
  ASSERT mindproof_claim_report_email(payment,other,false) IS NULL;
  claim:=mindproof_claim_report_email(payment,candidate,false);
  ASSERT claim IS NOT NULL AND mindproof_claim_report_email(payment,candidate,true) IS NULL;
  ASSERT NOT mindproof_finish_report_email(payment,gen_random_uuid(),true);
  ASSERT mindproof_finish_report_email(payment,claim,false);
  ASSERT (SELECT report_emailed_at IS NULL FROM public.exam_payments WHERE id=payment);
  claim:=mindproof_claim_report_email(payment,candidate,false);
  UPDATE public.exam_payments SET report_email_claimed_at=now()-interval '3 minutes' WHERE id=payment;
  ASSERT mindproof_claim_report_email(payment,candidate,false) IS DISTINCT FROM claim;
  ASSERT NOT mindproof_finish_report_email(payment,claim,true);
  SELECT report_email_claim_id INTO claim FROM public.exam_payments WHERE id=payment;
  ASSERT mindproof_finish_report_email(payment,claim,true);
  ASSERT mindproof_claim_report_email(payment,candidate,false) IS NULL;
END $$;

SELECT 'PASS single-page abandonment, preserved history, fresh 105-minute attempt, no payment interruption, email claim and retry' AS evidence;
