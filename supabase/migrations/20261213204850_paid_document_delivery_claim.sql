-- OMS-MND-261213-04. Reuse the delivery claim from 6550c44 without the unrelated sitting-lifecycle changes.

ALTER TABLE public.exam_payments
  ADD COLUMN IF NOT EXISTS report_email_claim_id uuid,
  ADD COLUMN IF NOT EXISTS report_email_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS report_delivery_failure text;

CREATE OR REPLACE FUNCTION public.mindproof_claim_report_email(p_payment uuid,p_candidate uuid,p_resend boolean)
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

CREATE OR REPLACE FUNCTION public.mindproof_finish_report_email(p_payment uuid,p_claim uuid,p_sent boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.exam_payments SET report_email_claim_id=NULL,
    report_email_claimed_at=NULL,
    report_emailed_at=CASE WHEN p_sent THEN clock_timestamp() ELSE report_emailed_at END,
    report_delivery_failure=CASE WHEN p_sent THEN NULL ELSE report_delivery_failure END
  WHERE id=p_payment AND report_email_claim_id=p_claim;
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.mindproof_claim_report_email(uuid,uuid,boolean),
  public.mindproof_finish_report_email(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_claim_report_email(uuid,uuid,boolean),
  public.mindproof_finish_report_email(uuid,uuid,boolean) TO service_role;

CREATE TABLE IF NOT EXISTS public.paid_document_delivery_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.exam_payments(id),
  candidate_id uuid NOT NULL,
  candidate_number text,
  exam_tag text NOT NULL,
  payment_confirmed_at timestamptz,
  delivery_failure text NOT NULL,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.paid_document_delivery_incidents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paid_document_delivery_incidents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.paid_document_delivery_incidents TO service_role;

NOTIFY pgrst, 'reload schema';
