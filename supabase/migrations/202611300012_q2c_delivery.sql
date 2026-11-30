-- OMS-MND-261130-21..33 (114 register OMS-DEV-084..094, 099, 100), round 2: delivery.
--   * Quotation and invoice emails (086 / 094): queued by trigger when a quotation is sent or an invoice is issued,
--     sent by the corporate-q2c worker with the PDF attached. Retry with back-off, then "dead" for the admin to requeue.
--   * ERP delivery (093): configurable destination. 'internal' = post to the OMSAZE ERP foundation in this database
--     (customer master, service request, request ledger); 'webhook' = signed HTTPS POST to an external ERP; 'off' = hold.
--   * Every send, failure, give-up, requeue and settings change is written to corporate_q2c_audit.
-- No secret is stored in the database: settings hold only the NAME of the Supabase secret that signs ERP calls.
-- Needs: 202611300010. Rollback: 202611300012_rollback.sql
begin;

-- ---------------------------------------------------------------- audit entities
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings'));

-- ---------------------------------------------------------------- settings (one row, no secrets)
create table if not exists public.corporate_q2c_settings (
  id              int primary key default 1 check (id = 1),
  email_enabled   boolean not null default true,
  email_reply_to  text check (email_reply_to is null or email_reply_to ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  email_bcc       text check (email_bcc is null or email_bcc ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  erp_mode        text not null default 'internal' check (erp_mode in ('internal','webhook','off')),
  erp_url         text check (erp_url is null or (erp_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{2,5})?(/[^\s]*)?$' and char_length(erp_url) <= 300)),
  erp_auth        text not null default 'hmac_sha256' check (erp_auth in ('hmac_sha256','bearer')),
  erp_secret_name text not null default 'Q2C_ERP_SECRET' check (erp_secret_name ~ '^Q2C_[A-Z0-9_]{2,40}$'),
  erp_timeout_ms  int not null default 15000 check (erp_timeout_ms between 2000 and 30000),
  updated_by      text not null default 'migration',
  updated_at      timestamptz not null default clock_timestamp(),
  check (erp_mode <> 'webhook' or erp_url is not null)
);
insert into public.corporate_q2c_settings (id) values (1) on conflict do nothing;

create or replace function public.q2c_settings_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) - 'id' from public.corporate_q2c_settings s where id = 1 $$;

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

-- ---------------------------------------------------------------- back-off shared by email and ERP
-- attempt 1 fails -> retry in 5 min, 2 -> 30 min, 3 -> 2 h, 4 -> 12 h, 5 -> dead (admin requeues).
create or replace function public.q2c_backoff(p_attempts int) returns interval language sql immutable set search_path = '' as $$
  select case p_attempts when 1 then interval '5 minutes' when 2 then interval '30 minutes' when 3 then interval '2 hours' else interval '12 hours' end $$;

-- ---------------------------------------------------------------- 086 / 094 email outbox
create table if not exists public.corporate_email_outbox (
  id              bigint generated always as identity primary key,
  kind            text not null check (kind in ('quotation_sent','invoice_issued')),
  doc_no          text not null,                       -- QTN-...-R<n> or INV-...
  quote_no        text, revision int, invoice_no text,  -- what the worker renders as the PDF attachment
  company_id      uuid not null references public.corporate_accounts(id) on delete cascade,
  to_email        text not null check (to_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  language        text not null default 'en' check (language in ('en','ar')),
  status          text not null default 'queued' check (status in ('queued','sending','sent','failed','dead','cancelled')),
  attempts        int not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default clock_timestamp(),
  claimed_at      timestamptz, sent_at timestamptz, provider_id text, last_error text,
  created_at      timestamptz not null default clock_timestamp(),
  unique (kind, doc_no)
);
create index if not exists corporate_email_outbox_due on public.corporate_email_outbox (next_attempt_at) where status in ('queued','failed','sending');

create or replace function public.q2c_email_enqueue_quotation() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.corporate_accounts;
begin
  select * into c from public.corporate_accounts where id = new.company_id;
  insert into public.corporate_email_outbox (kind, doc_no, quote_no, revision, company_id, to_email, language)
  values ('quotation_sent', new.quote_no || '-R' || new.revision, new.quote_no, new.revision, new.company_id,
          lower(btrim(coalesce(c.billing_email, c.email))), coalesce(c.language, 'en'))
  on conflict (kind, doc_no) do nothing;
  perform public.q2c_log('email', new.quote_no || '-R' || new.revision, 'queued', jsonb_build_object('kind', 'quotation_sent'), 'system');
  return new;
end $$;
drop trigger if exists q2c_email_on_quote_sent on public.corporate_quotations;
create trigger q2c_email_on_quote_sent after update of status on public.corporate_quotations
  for each row when (old.status = 'draft' and new.status = 'sent') execute function public.q2c_email_enqueue_quotation();

create or replace function public.q2c_email_enqueue_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.corporate_email_outbox (kind, doc_no, invoice_no, company_id, to_email, language)
  values ('invoice_issued', new.invoice_no, new.invoice_no, new.company_id, lower(btrim(new.bill_to ->> 'billing_email')), coalesce(new.bill_to ->> 'language', 'en'))
  on conflict (kind, doc_no) do nothing;
  perform public.q2c_log('email', new.invoice_no, 'queued', jsonb_build_object('kind', 'invoice_issued'), 'system');
  return new;
end $$;
drop trigger if exists q2c_email_on_invoice on public.corporate_invoices;
create trigger q2c_email_on_invoice after insert on public.corporate_invoices for each row execute function public.q2c_email_enqueue_invoice();

-- A withdrawn / superseded / expired quotation or a void invoice must not be mailed any more.
create or replace function public.q2c_email_cancel_stale() returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with x as (
    update public.corporate_email_outbox e set status = 'cancelled', last_error = 'document no longer current'
     where e.status in ('queued','failed','dead') and (
       (e.kind = 'quotation_sent' and not exists (select 1 from public.corporate_quotations q where q.quote_no = e.quote_no and q.revision = e.revision and q.status in ('sent','countered','accepted')))
    or (e.kind = 'invoice_issued' and exists (select 1 from public.corporate_invoices i where i.invoice_no = e.invoice_no and i.status = 'void')))
    returning e.doc_no, e.kind)
  select count(*) into n from (select public.q2c_log('email', doc_no, 'cancelled', jsonb_build_object('kind', kind, 'reason', 'document no longer current'), 'system') from x) z;
  return n;
end $$;

create or replace function public.q2c_email_claim(p_limit int default 10) returns setof public.corporate_email_outbox
language plpgsql security definer set search_path = '' as $$
begin
  perform public.q2c_email_cancel_stale();
  return query
  update public.corporate_email_outbox o set status = 'sending', attempts = attempts + 1, claimed_at = clock_timestamp()
   where o.id in (select id from public.corporate_email_outbox
                   where attempts < 5 and ((status in ('queued','failed') and next_attempt_at <= clock_timestamp())
                      or (status = 'sending' and claimed_at < clock_timestamp() - interval '10 minutes'))
                   order by id limit greatest(least(p_limit, 50), 1) for update skip locked)
  returning o.*;
end $$;

-- p_permanent: the provider refused the mail for good (bad address, 4xx other than 408/429) -> dead at once.
create or replace function public.q2c_email_done(p_id bigint, p_ok boolean, p_provider_id text, p_error text, p_permanent boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_email_outbox; act text;
begin
  update public.corporate_email_outbox set
    status = case when p_ok then 'sent' when p_permanent or attempts >= 5 then 'dead' else 'failed' end,
    sent_at = case when p_ok then clock_timestamp() end,
    next_attempt_at = case when p_ok then next_attempt_at else clock_timestamp() + public.q2c_backoff(attempts) end,
    provider_id = left(p_provider_id, 120), last_error = case when p_ok then null else left(coalesce(p_error, 'unknown error'), 500) end
   where id = p_id and status = 'sending' returning * into o;
  if o.id is null then raise exception 'Email is not being sent'; end if;
  act := case o.status when 'sent' then 'sent' when 'dead' then 'gave_up' else 'retry_scheduled' end;
  perform public.q2c_log('email', o.doc_no, act, jsonb_build_object('kind', o.kind, 'to', o.to_email, 'attempt', o.attempts, 'provider_id', o.provider_id,
          'error', o.last_error, 'next_attempt_at', case when o.status = 'failed' then o.next_attempt_at end), 'email-worker');
  return to_jsonb(o);
end $$;

-- Admin: send again (dead / failed / sent / cancelled-by-mistake). Resets the attempt count; optional corrected address.
create or replace function public.q2c_email_requeue(p_id bigint, p_by text, p_to_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_email_outbox;
begin
  if p_to_email is not null and p_to_email !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'Email address is not valid'; end if;
  update public.corporate_email_outbox set status = 'queued', attempts = 0, next_attempt_at = clock_timestamp(), claimed_at = null, last_error = null,
         to_email = coalesce(lower(btrim(p_to_email)), to_email)
   where id = p_id and status in ('dead','failed','sent','cancelled') returning * into o;
  if o.id is null then raise exception 'Only a sent, failed, dead or cancelled email can be queued again'; end if;
  perform public.q2c_log('email', o.doc_no, 'requeued', jsonb_build_object('kind', o.kind, 'to', o.to_email), p_by);
  return to_jsonb(o);
end $$;

-- ---------------------------------------------------------------- 093 ERP outbox: back-off, dead letter, destinations
alter table public.corporate_erp_outbox add column if not exists next_attempt_at timestamptz not null default clock_timestamp();
alter table public.corporate_erp_outbox add column if not exists destination text;
alter table public.corporate_erp_outbox drop constraint if exists corporate_erp_outbox_status_check;
alter table public.corporate_erp_outbox add constraint corporate_erp_outbox_status_check check (status in ('pending','sending','sent','failed','dead'));

drop function if exists public.q2c_erp_claim(int);
create or replace function public.q2c_erp_claim(p_limit int default 20) returns setof public.corporate_erp_outbox
language plpgsql security definer set search_path = '' as $$
declare mode text := (select erp_mode from public.corporate_q2c_settings where id = 1);
begin
  if mode = 'off' then return; end if;
  return query
  update public.corporate_erp_outbox o set status = 'sending', attempts = attempts + 1, claimed_at = clock_timestamp(), destination = mode
   where o.id in (select id from public.corporate_erp_outbox
                   where attempts < 5 and ((status in ('pending','failed') and next_attempt_at <= clock_timestamp())
                      or (status = 'sending' and claimed_at < clock_timestamp() - interval '10 minutes'))
                   order by id limit greatest(least(p_limit, 100), 1) for update skip locked)
  returning o.*;
end $$;

drop function if exists public.q2c_erp_done(bigint, boolean, text, text);
create or replace function public.q2c_erp_done(p_id bigint, p_ok boolean, p_erp_ref text, p_error text, p_permanent boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_erp_outbox; act text;
begin
  update public.corporate_erp_outbox set
    status = case when p_ok then 'sent' when p_permanent or attempts >= 5 then 'dead' else 'failed' end,
    sent_at = case when p_ok then clock_timestamp() end,
    next_attempt_at = case when p_ok then next_attempt_at else clock_timestamp() + public.q2c_backoff(attempts) end,
    erp_ref = left(p_erp_ref, 120), last_error = case when p_ok then null else left(coalesce(p_error, 'unknown error'), 500) end
   where id = p_id and status = 'sending' returning * into o;
  if o.id is null then raise exception 'Outbox row is not being sent'; end if;
  act := case o.status when 'sent' then 'sent' when 'dead' then 'gave_up' else 'retry_scheduled' end;
  perform public.q2c_log('erp', o.kind || ':' || o.doc_no, act, jsonb_build_object('destination', o.destination, 'erp_ref', o.erp_ref, 'error', o.last_error,
          'attempt', o.attempts, 'next_attempt_at', case when o.status = 'failed' then o.next_attempt_at end), 'erp-worker');
  return to_jsonb(o);
end $$;

create or replace function public.q2c_erp_requeue(p_id bigint, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_erp_outbox;
begin
  update public.corporate_erp_outbox set status = 'pending', attempts = 0, next_attempt_at = clock_timestamp(), claimed_at = null, last_error = null
   where id = p_id and status in ('dead','failed') returning * into o;
  if o.id is null then raise exception 'Only a failed or dead ERP message can be queued again'; end if;
  perform public.q2c_log('erp', o.kind || ':' || o.doc_no, 'requeued', null, p_by);
  return to_jsonb(o);
end $$;

-- 'internal' destination: post the document to the OMSAZE ERP foundation in this database and return its reference.
-- invoice      -> the customer (corporate_accounts) and service request must match the invoice
-- payment      -> when the invoice is fully paid, the service request must be paid and its seat grants in corporate_request_ledger
-- invoice_void -> the invoice must be void and the request must not have been opened by it
-- Raises a readable error (worker records it and retries) when the foundation does not agree.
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

-- ---------------------------------------------------------------- admin view of deliveries
create or replace function public.q2c_delivery_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', public.q2c_settings_get(),
    'email', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_email_outbox group by status) z),
    'erp', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_erp_outbox group by status) z),
    'email_items', coalesce((select jsonb_agg(to_jsonb(e) order by e.id desc) from (select id, kind, doc_no, to_email, status, attempts, next_attempt_at, sent_at, last_error, created_at
                    from public.corporate_email_outbox order by id desc limit 100) e), '[]'::jsonb),
    'erp_items', coalesce((select jsonb_agg(to_jsonb(e) order by e.id desc) from (select id, kind, doc_no, destination, status, attempts, next_attempt_at, sent_at, erp_ref, last_error, created_at
                    from public.corporate_erp_outbox order by id desc limit 100) e), '[]'::jsonb)) $$;

-- ---------------------------------------------------------------- security
alter table public.corporate_q2c_settings enable row level security;
alter table public.corporate_email_outbox enable row level security;
revoke all on public.corporate_q2c_settings, public.corporate_email_outbox from public, anon, authenticated;
grant select, insert, update on public.corporate_q2c_settings, public.corporate_email_outbox to service_role;
do $$ declare f text; begin
  foreach f in array array['q2c_settings_get()','q2c_settings_set(jsonb,text)','q2c_backoff(int)','q2c_email_enqueue_quotation()','q2c_email_enqueue_invoice()',
    'q2c_email_cancel_stale()','q2c_email_claim(int)','q2c_email_done(bigint,boolean,text,text,boolean)','q2c_email_requeue(bigint,text,text)',
    'q2c_erp_claim(int)','q2c_erp_done(bigint,boolean,text,text,boolean)','q2c_erp_requeue(bigint,text)','q2c_erp_post_internal(bigint)','q2c_delivery_overview()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- already-sent quotations / issued invoices from before this change are NOT mailed retroactively.
do $$ begin raise notice 'OMS q2c delivery (202611300012) applied'; end $$;
commit;
