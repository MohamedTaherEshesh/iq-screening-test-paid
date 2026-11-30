-- Rollback OMS-MND-261130-36 (202611300021). Run BEFORE 202611300020_rollback.sql.
-- Checkouts and payment-confirmation emails are copied to cmc_backup_corporate_checkout_* first. Paymob payments already booked
-- stay in corporate_invoice_payments (method paymob): money history is never removed.
begin;
drop table if exists public.cmc_backup_corporate_checkout_checkouts, public.cmc_backup_corporate_checkout_emails;
create table public.cmc_backup_corporate_checkout_checkouts as table public.corporate_invoice_checkouts;
create table public.cmc_backup_corporate_checkout_emails as select * from public.corporate_email_outbox where kind = 'payment_received';
revoke all on public.cmc_backup_corporate_checkout_checkouts, public.cmc_backup_corporate_checkout_emails from public, anon, authenticated;
drop trigger if exists q2c_email_on_payment on public.corporate_invoice_payments;
drop function if exists public.q2c_payment_mail_doc(text), public.q2c_email_enqueue_payment(), public.corporate_invoice_checkout_status(text,text),
  public.q2c_checkout_event(bigint,bigint,bigint,bigint,text,text), public.q2c_checkout_fail(uuid,text), public.q2c_checkout_attach(uuid,bigint,bigint,text),
  public.corporate_invoice_checkout_start(text,text), public.q2c_checkout_close_stale(bigint);
drop table if exists public.corporate_invoice_checkouts;
delete from public.corporate_email_outbox where kind = 'payment_received';
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check check (kind in ('quotation_sent','invoice_issued','request_received'));
delete from public.corporate_q2c_audit where entity = 'checkout';
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings'));
commit;
