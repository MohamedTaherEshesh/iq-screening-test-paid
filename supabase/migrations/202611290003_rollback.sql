-- Rollback of OMS-MND-261129-15 (proposed).
begin;
drop function if exists public.release_report_email(uuid);
drop function if exists public.claim_report_email(uuid);
drop index if exists public.exam_payments_transaction_uq;
drop index if exists public.exam_payments_paymob_order_uq;
commit;
