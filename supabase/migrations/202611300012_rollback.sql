-- Rollback 202611300012 (quotation/invoice emails, ERP destinations). Run BEFORE 202611300010_rollback.sql.
-- Backs up the email outbox, settings, ERP outbox and audit into cmc_backup_q2c_delivery_*, removes the new objects and
-- restores the ERP worker functions of 202611300010 exactly.
begin;
do $$ declare t text; begin
  foreach t in array array['corporate_email_outbox','corporate_q2c_settings','corporate_erp_outbox','corporate_q2c_audit'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop table if exists public.%I', 'cmc_backup_q2c_delivery_' || t);
      execute format('create table public.%I as table public.%I', 'cmc_backup_q2c_delivery_' || t, t);
      execute format('revoke all on public.%I from anon, authenticated', 'cmc_backup_q2c_delivery_' || t);
    end if;
  end loop;
end $$;
drop trigger if exists q2c_email_on_quote_sent on public.corporate_quotations;
drop trigger if exists q2c_email_on_invoice on public.corporate_invoices;
drop function if exists public.q2c_delivery_overview(), public.q2c_erp_post_internal(bigint), public.q2c_erp_requeue(bigint,text),
  public.q2c_erp_done(bigint,boolean,text,text,boolean), public.q2c_erp_claim(int), public.q2c_email_requeue(bigint,text,text),
  public.q2c_email_done(bigint,boolean,text,text,boolean), public.q2c_email_claim(int), public.q2c_email_cancel_stale(),
  public.q2c_email_enqueue_invoice(), public.q2c_email_enqueue_quotation(), public.q2c_backoff(int), public.q2c_settings_set(jsonb,text), public.q2c_settings_get();
drop table if exists public.corporate_email_outbox, public.corporate_q2c_settings;
update public.corporate_erp_outbox set status = 'failed' where status = 'dead';
alter table public.corporate_erp_outbox drop constraint if exists corporate_erp_outbox_status_check;
alter table public.corporate_erp_outbox add constraint corporate_erp_outbox_status_check check (status in ('pending','sending','sent','failed'));
alter table public.corporate_erp_outbox drop column if exists next_attempt_at, drop column if exists destination;
delete from public.corporate_q2c_audit where entity in ('email','settings');
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp'));
-- ERP worker functions exactly as in 202611300010
create or replace function public.q2c_erp_claim(p_limit int default 20) returns setof public.corporate_erp_outbox
language sql security definer set search_path = '' as $$
  update public.corporate_erp_outbox o set status = 'sending', attempts = attempts + 1, claimed_at = clock_timestamp()
   where o.id in (select id from public.corporate_erp_outbox
                   where (status = 'pending' or (status = 'failed' and attempts < 5) or (status = 'sending' and claimed_at < clock_timestamp() - interval '10 minutes' and attempts < 5))
                   order by id limit greatest(least(p_limit, 100), 1) for update skip locked)
  returning o.* $$;
create or replace function public.q2c_erp_done(p_id bigint, p_ok boolean, p_erp_ref text, p_error text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_erp_outbox;
begin
  update public.corporate_erp_outbox set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then clock_timestamp() end,
         erp_ref = left(p_erp_ref, 120), last_error = case when p_ok then null else left(p_error, 500) end
   where id = p_id and status = 'sending' returning * into o;
  if o.id is null then raise exception 'Outbox row is not being sent'; end if;
  perform public.q2c_log('erp', o.kind || ':' || o.doc_no, o.status, jsonb_build_object('erp_ref', o.erp_ref, 'error', o.last_error, 'attempts', o.attempts), 'erp-worker');
  return to_jsonb(o);
end $$;
revoke all on function public.q2c_erp_claim(int) from public, anon, authenticated;
revoke all on function public.q2c_erp_done(bigint,boolean,text,text) from public, anon, authenticated;
grant execute on function public.q2c_erp_claim(int), public.q2c_erp_done(bigint,boolean,text,text) to service_role;
select 'q2c delivery (202611300012) rolled back' as result;
commit;
