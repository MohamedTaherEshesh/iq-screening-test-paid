-- PROPOSED (not applied): OMS-MND-261129-15 payment concurrency hardening. Needs owner approval before running.
-- 1) One payment row per Paymob order and per Paymob transaction (checked on 2026-11-29: no duplicates exist today).
-- 2) claim_report_email: only the first caller gets true, so two callbacks at the same moment cannot both send the report.
begin;
create unique index if not exists exam_payments_paymob_order_uq on public.exam_payments (paymob_order_id) where paymob_order_id is not null;
create unique index if not exists exam_payments_transaction_uq on public.exam_payments (transaction_id) where transaction_id is not null;
create or replace function public.claim_report_email(p_payment_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  with c as (update public.exam_payments set report_emailed_at = now()
             where id = p_payment_id and state = 'paid' and report_emailed_at is null returning 1)
  select exists (select 1 from c)
$$;
create or replace function public.release_report_email(p_payment_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.exam_payments set report_emailed_at = null where id = p_payment_id
$$;
revoke all on function public.claim_report_email(uuid), public.release_report_email(uuid) from public, anon, authenticated;
grant execute on function public.claim_report_email(uuid), public.release_report_email(uuid) to service_role;
commit;
-- Webhook use (code change owned by the certificate thread): if not claim_report_email(id) -> skip; send; on send failure -> release_report_email(id).
