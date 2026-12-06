-- Rollback OMS-MND-261201-21..28 (202611300030). Run BEFORE 202611300022_rollback.sql.
-- Refuses while an invited candidate has started an assessment (their seat would be left booked).
-- Copies every new table and the new outbox / message / audit rows to cmc_backup_sr_lifecycle_* first.
begin;
do $$ begin
  if exists (select 1 from public.corporate_assessment_invites where status = 'started') then
    raise exception 'Rollback refused: % assessment invitation(s) are in progress; wait for them to finish or expire',
      (select count(*) from public.corporate_assessment_invites where status = 'started');
  end if;
end $$;
drop table if exists public.cmc_backup_sr_lifecycle_staff, public.cmc_backup_sr_lifecycle_assignments, public.cmc_backup_sr_lifecycle_invites,
  public.cmc_backup_sr_lifecycle_closures, public.cmc_backup_sr_lifecycle_requests, public.cmc_backup_sr_lifecycle_messages,
  public.cmc_backup_sr_lifecycle_email, public.cmc_backup_sr_lifecycle_erp, public.cmc_backup_sr_lifecycle_audit;
create table public.cmc_backup_sr_lifecycle_staff as table public.corporate_staff;
create table public.cmc_backup_sr_lifecycle_assignments as table public.corporate_request_assignments;
create table public.cmc_backup_sr_lifecycle_invites as table public.corporate_assessment_invites;
create table public.cmc_backup_sr_lifecycle_closures as table public.corporate_request_closures;
create table public.cmc_backup_sr_lifecycle_requests as select id, reference, assignee_email, assigned_at, first_response_at, sla_response_due, sla_quote_due,
  delivered_at, delivered_by, delivery_note, closed_at, closed_by, close_note, reopen_count from public.corporate_service_requests;
create table public.cmc_backup_sr_lifecycle_messages as select * from public.corporate_request_messages where kind = 'message';
create table public.cmc_backup_sr_lifecycle_email as select * from public.corporate_email_outbox
  where kind in ('message_posted','status_changed','request_closed','staff_alert','assessment_invite');
create table public.cmc_backup_sr_lifecycle_erp as select * from public.corporate_erp_outbox where kind in ('customer','request_closed');
create table public.cmc_backup_sr_lifecycle_audit as select * from public.corporate_q2c_audit where entity in ('staff','invite','customer');
revoke all on public.cmc_backup_sr_lifecycle_staff, public.cmc_backup_sr_lifecycle_assignments, public.cmc_backup_sr_lifecycle_invites,
  public.cmc_backup_sr_lifecycle_closures, public.cmc_backup_sr_lifecycle_requests, public.cmc_backup_sr_lifecycle_messages,
  public.cmc_backup_sr_lifecycle_email, public.cmc_backup_sr_lifecycle_erp, public.cmc_backup_sr_lifecycle_audit from public, anon, authenticated;

-- invited (not started) candidates: their booked seats go back to the balance
select public.corporate_cancel_booking(booking_id) from public.corporate_assessment_invites i
  join public.corporate_seat_bookings k on k.id = i.booking_id where i.status = 'invited' and k.status = 'booked';

drop trigger if exists q2c_request_sla on public.corporate_service_requests;
drop trigger if exists q2c_request_auto_assign on public.corporate_service_requests;
drop trigger if exists q2c_request_status_changed on public.corporate_service_requests;
drop trigger if exists q2c_closed_guard on public.corporate_service_requests;
drop trigger if exists q2c_first_response_msg on public.corporate_request_messages;
drop trigger if exists q2c_question_notice on public.corporate_request_messages;
drop trigger if exists q2c_company_reply_alert on public.corporate_request_messages;
drop trigger if exists q2c_first_response_quote on public.corporate_quotations;
drop trigger if exists q2c_customer_to_erp on public.corporate_accounts;

drop function if exists public.corporate_sr_view(text), public.q2c_sr_detail(text), public.q2c_sr_dashboard(), public.q2c_customer_to_erp(),
  public.q2c_request_stage(public.corporate_service_requests), public.q2c_closed_guard(), public.q2c_request_reopen(text,text,text),
  public.q2c_request_close(text,text,text,boolean), public.q2c_request_reconcile(text), public.q2c_request_mark_delivered(text,text,text),
  public.q2c_check_delivered(bigint), public.q2c_delivery_progress(bigint), public.corporate_assessments_view(text), public.q2c_invites_expire(),
  public.q2c_invite_complete(uuid,jsonb), public.q2c_invite_start(text,uuid), public.corporate_invite_lookup(text), public.corporate_invite_cancel(text,text),
  public.corporate_invite_candidate(text,text,text,text,text), public.q2c_invite_code(), public.q2c_lifecycle_mail_doc(text,text),
  public.q2c_company_reply_alert(), public.q2c_question_notice(), public.q2c_request_status_changed(), public.q2c_status_notice(public.corporate_service_requests,text),
  public.corporate_message_post(text,text,text), public.q2c_message_post(text,text,text), public.q2c_first_response_on_quote(), public.q2c_first_response_on_message(),
  public.q2c_mark_first_response(bigint), public.q2c_request_assign(text,text,text,text), public.q2c_request_auto_assign(),
  public.q2c_assign_internal(public.corporate_service_requests,text,text,text), public.q2c_staff_alert(bigint,text,text), public.q2c_request_sla(),
  public.q2c_staff_set(jsonb,text);

drop table if exists public.corporate_request_closures, public.corporate_assessment_invites, public.corporate_request_assignments;
alter table public.corporate_service_requests drop column if exists assignee_email, drop column if exists assigned_at, drop column if exists first_response_at,
  drop column if exists sla_response_due, drop column if exists sla_quote_due, drop column if exists delivered_at, drop column if exists delivered_by,
  drop column if exists delivery_note, drop column if exists closed_at, drop column if exists closed_by, drop column if exists close_note, drop column if exists reopen_count;
drop table if exists public.corporate_staff;
alter table public.corporate_q2c_settings drop column if exists sla_response_hours, drop column if exists sla_quote_hours,
  drop column if exists auto_assign, drop column if exists notify_staff;

-- new rows out, then the lists as they were after 202611300022
alter table public.corporate_request_messages disable trigger corporate_request_messages_frozen;
delete from public.corporate_request_messages where kind = 'message';
alter table public.corporate_request_messages enable trigger corporate_request_messages_frozen;
delete from public.corporate_email_outbox where kind in ('message_posted','status_changed','request_closed','staff_alert','assessment_invite');
delete from public.corporate_erp_outbox where kind in ('customer','request_closed');
delete from public.corporate_q2c_audit where entity in ('staff','invite','customer');
alter table public.corporate_request_messages drop constraint if exists corporate_request_messages_kind_check;
alter table public.corporate_request_messages add constraint corporate_request_messages_kind_check
  check (kind in ('question','answer','note','counteroffer','counter_reply'));
alter table public.corporate_erp_outbox drop constraint if exists corporate_erp_outbox_kind_check;
alter table public.corporate_erp_outbox add constraint corporate_erp_outbox_kind_check check (kind in ('invoice','payment','invoice_void'));
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check
  check (kind in ('quotation_sent','invoice_issued','request_received','payment_received'));
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings','checkout','reconciliation'));

-- settings action and internal ERP posting exactly as in 202611300012
create or replace function public.q2c_settings_set(p jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old jsonb; s public.corporate_q2c_settings; host text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Settings must be an object'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('email_enabled','email_reply_to','email_bcc','erp_mode','erp_url','erp_auth','erp_secret_name','erp_timeout_ms')) then
    raise exception 'Unknown setting';
  end if;
  select * into s from public.corporate_q2c_settings where id = 1 for update;
  old := to_jsonb(s) - 'id' - 'updated_by' - 'updated_at';
  if p ? 'erp_url' and nullif(btrim(p ->> 'erp_url'), '') is not null then
    host := lower(substring(p ->> 'erp_url' from '^https://([^/:]+)'));
    if host is null then raise exception 'ERP address must start with https://'; end if;
    if host in ('localhost') or host ~ '^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|0\.)' or host ~ '\.(local|internal)$' then
      raise exception 'ERP address must be a public https address';
    end if;
  end if;
  update public.corporate_q2c_settings set
    email_enabled   = coalesce((p ->> 'email_enabled')::boolean, email_enabled),
    email_reply_to  = case when p ? 'email_reply_to' then nullif(btrim(p ->> 'email_reply_to'), '') else email_reply_to end,
    email_bcc       = case when p ? 'email_bcc' then nullif(btrim(p ->> 'email_bcc'), '') else email_bcc end,
    erp_mode        = coalesce(p ->> 'erp_mode', erp_mode),
    erp_url         = case when p ? 'erp_url' then nullif(btrim(p ->> 'erp_url'), '') else erp_url end,
    erp_auth        = coalesce(p ->> 'erp_auth', erp_auth),
    erp_secret_name = coalesce(p ->> 'erp_secret_name', erp_secret_name),
    erp_timeout_ms  = coalesce((p ->> 'erp_timeout_ms')::int, erp_timeout_ms),
    updated_by = left(p_by, 200), updated_at = clock_timestamp()
  where id = 1 returning * into s;
  perform public.q2c_log('settings', 'q2c', 'changed', jsonb_build_object('before', old, 'after', to_jsonb(s) - 'id' - 'updated_by' - 'updated_at'), p_by);
  return to_jsonb(s) - 'id';
end $$;
create or replace function public.q2c_erp_post_internal(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_erp_outbox; inv public.corporate_invoices; r public.corporate_service_requests; grants int;
begin
  select * into o from public.corporate_erp_outbox where id = p_id and status = 'sending';
  if o.id is null then raise exception 'Outbox row is not being sent'; end if;
  select * into inv from public.corporate_invoices where invoice_no = o.payload ->> 'invoice_no';
  if inv.id is null then raise exception 'ERP foundation: invoice % not found', o.payload ->> 'invoice_no'; end if;
  select * into r from public.corporate_service_requests where id = inv.request_id;
  if r.company_id <> inv.company_id or not exists (select 1 from public.corporate_accounts where id = inv.company_id) then
    raise exception 'ERP foundation: customer of invoice % does not match its service request', inv.invoice_no;
  end if;
  if o.kind = 'invoice' then
    return 'OMSAZE:' || r.reference || ':' || inv.invoice_no;
  elsif o.kind = 'payment' then
    if o.payload ->> 'invoice_status' = 'paid' then
      if r.status <> 'paid' then raise exception 'ERP foundation: request % is % although invoice % is paid', r.reference, r.status, inv.invoice_no; end if;
      select count(*) into grants from public.corporate_request_ledger where request_id = r.id and kind = 'grant';
      if grants = 0 then raise exception 'ERP foundation: request % has no seat grants', r.reference; end if;
      return 'OMSAZE:' || r.reference || ':paid:' || grants || '-grants';
    end if;
    return 'OMSAZE:' || r.reference || ':partial';
  else
    if inv.status <> 'void' then raise exception 'ERP foundation: invoice % is not void', inv.invoice_no; end if;
    return 'OMSAZE:' || r.reference || ':void';
  end if;
end $$;
revoke all on function public.q2c_erp_post_internal(bigint), public.q2c_settings_set(jsonb,text) from public, anon, authenticated;
grant execute on function public.q2c_erp_post_internal(bigint), public.q2c_settings_set(jsonb,text) to service_role;
do $$ begin raise notice 'OMS-MND-261201-21..28 rolled back (backups in cmc_backup_sr_lifecycle_*)'; end $$;
commit;
