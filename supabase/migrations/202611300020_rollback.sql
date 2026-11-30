-- Rollback OMS-MND-261130-35 (202611300020). Run BEFORE 202611300012_rollback.sql.
-- Keeps a copy of the acknowledgment emails in cmc_backup_sr_ack_outbox, then removes them and the new objects.
begin;
drop table if exists public.cmc_backup_sr_ack_outbox;
create table public.cmc_backup_sr_ack_outbox as select * from public.corporate_email_outbox where kind = 'request_received';
revoke all on public.cmc_backup_sr_ack_outbox from public, anon, authenticated;
drop trigger if exists q2c_email_on_request on public.corporate_service_requests;
drop function if exists public.q2c_email_enqueue_request(), public.q2c_request_ack_doc(text);
delete from public.corporate_email_outbox where kind = 'request_received';
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check check (kind in ('quotation_sent','invoice_issued'));
commit;
