create index if not exists exam_payments_report_claim_idx
  on public.exam_payments (id) where report_emailed_at is null;
