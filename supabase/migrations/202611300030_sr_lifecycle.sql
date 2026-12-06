-- OMS-MND-261201-21..28: corporate service request lifecycle, the steps the earlier changes did not cover.
--   -21 internal assignment: OMSAZE staff list, automatic assignment on submission (fewest open requests), reassignment history, SLA dates
--   -22 customer communication: free messages both ways, emails to the company (new message, status change) and to the assigned staff
--   -23 corporate assessment invitations: the company invites a candidate from its paid seats (booking), the exam engine reports start / finish
--   -24 service delivery: progress per request (granted / booked / used / remaining), "delivered" when every seat is used or by admin decision
--   -25 per-request financial reconciliation: invoice = agreed, paid in full, payments matched, ERP posted, seats granted, no refund pending
--   -26 closure: close only when delivered and reconciled (or admin override with a reason), closure email, reopen with a reason
--   -27 corporate customer master to ERP: an ERP 'customer' message when a company is activated or its billing data changes
--   -28 service request dashboard: stages, SLA breaches, workload per staff member, pipeline and cycle time
-- The request status list is NOT changed ('paid' stays the last commercial status); delivery and closure are separate columns, so
-- every existing page, balance and admin action keeps working. Lifecycle stage = q2c_request_stage().
-- Needs: 202611300010, 012, 020, 021, 022. Rollback: 202611300030_rollback.sql
begin;

-- ---------------------------------------------------------------- shared lists
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings','checkout','reconciliation','staff','invite','customer'));
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check
  check (kind in ('quotation_sent','invoice_issued','request_received','payment_received',
                  'message_posted','status_changed','request_closed','staff_alert','assessment_invite'));
alter table public.corporate_erp_outbox drop constraint if exists corporate_erp_outbox_kind_check;
alter table public.corporate_erp_outbox add constraint corporate_erp_outbox_kind_check
  check (kind in ('invoice','payment','invoice_void','customer','request_closed'));
alter table public.corporate_request_messages drop constraint if exists corporate_request_messages_kind_check;
alter table public.corporate_request_messages add constraint corporate_request_messages_kind_check
  check (kind in ('question','answer','note','counteroffer','counter_reply','message'));

alter table public.corporate_q2c_settings add column if not exists sla_response_hours int not null default 24 check (sla_response_hours between 1 and 720);
alter table public.corporate_q2c_settings add column if not exists sla_quote_hours int not null default 72 check (sla_quote_hours between 1 and 2160);
alter table public.corporate_q2c_settings add column if not exists auto_assign boolean not null default true;
alter table public.corporate_q2c_settings add column if not exists notify_staff boolean not null default true;
-- the admin settings action also accepts the four new settings (everything else as in 202611300012)
create or replace function public.q2c_settings_set(p jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old jsonb; s public.corporate_q2c_settings; host text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Settings must be an object'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('email_enabled','email_reply_to','email_bcc','erp_mode','erp_url','erp_auth','erp_secret_name','erp_timeout_ms',
                                                    'sla_response_hours','sla_quote_hours','auto_assign','notify_staff')) then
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
    sla_response_hours = coalesce((p ->> 'sla_response_hours')::int, sla_response_hours),
    sla_quote_hours = coalesce((p ->> 'sla_quote_hours')::int, sla_quote_hours),
    auto_assign     = coalesce((p ->> 'auto_assign')::boolean, auto_assign),
    notify_staff    = coalesce((p ->> 'notify_staff')::boolean, notify_staff),
    updated_by = left(p_by, 200), updated_at = clock_timestamp()
  where id = 1 returning * into s;
  perform public.q2c_log('settings', 'q2c', 'changed', jsonb_build_object('before', old, 'after', to_jsonb(s) - 'id' - 'updated_by' - 'updated_at'), p_by);
  return to_jsonb(s) - 'id';
end $$;

-- ---------------------------------------------------------------- -21 staff and assignment
create table if not exists public.corporate_staff (
  email       text primary key check (email = lower(email) and email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  role        text not null check (role in ('admin','sales','finance','delivery')),
  active      boolean not null default true,
  updated_by  text not null,
  updated_at  timestamptz not null default clock_timestamp()
);
alter table public.corporate_service_requests add column if not exists assignee_email text references public.corporate_staff(email);
alter table public.corporate_service_requests add column if not exists assigned_at timestamptz;
alter table public.corporate_service_requests add column if not exists first_response_at timestamptz;
alter table public.corporate_service_requests add column if not exists sla_response_due timestamptz;
alter table public.corporate_service_requests add column if not exists sla_quote_due timestamptz;
alter table public.corporate_service_requests add column if not exists delivered_at timestamptz;
alter table public.corporate_service_requests add column if not exists delivered_by text;
alter table public.corporate_service_requests add column if not exists delivery_note text check (char_length(delivery_note) <= 500);
alter table public.corporate_service_requests add column if not exists closed_at timestamptz;
alter table public.corporate_service_requests add column if not exists closed_by text;
alter table public.corporate_service_requests add column if not exists close_note text check (char_length(close_note) <= 500);
alter table public.corporate_service_requests add column if not exists reopen_count int not null default 0;

create table if not exists public.corporate_request_assignments (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.corporate_service_requests(id) on delete cascade,
  assignee_email text references public.corporate_staff(email),
  assigned_by text not null,
  note        text check (char_length(note) <= 500),
  assigned_at timestamptz not null default clock_timestamp()
);
create index if not exists corporate_request_assignments_req on public.corporate_request_assignments (request_id, assigned_at);

create or replace function public.q2c_staff_set(p jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.corporate_staff; e text := lower(btrim(p ->> 'email'));
begin
  if e is null or e !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'Staff email is not valid'; end if;
  insert into public.corporate_staff (email, name, role, active, updated_by)
  values (e, btrim(coalesce(p ->> 'name', e)), coalesce(p ->> 'role', 'sales'), coalesce((p ->> 'active')::boolean, true), left(p_by, 200))
  on conflict (email) do update set name = coalesce(btrim(p ->> 'name'), corporate_staff.name), role = coalesce(p ->> 'role', corporate_staff.role),
     active = coalesce((p ->> 'active')::boolean, corporate_staff.active), updated_by = left(p_by, 200), updated_at = clock_timestamp()
  returning * into s;
  perform public.q2c_log('staff', s.email, 'saved', to_jsonb(s) - 'updated_at', p_by);
  return to_jsonb(s);
end $$;

-- SLA dates on every new request (settings in corporate_q2c_settings).
create or replace function public.q2c_request_sla() returns trigger language plpgsql security definer set search_path = '' as $$
declare st public.corporate_q2c_settings;
begin
  select * into st from public.corporate_q2c_settings where id = 1;
  new.sla_response_due := coalesce(new.created_at, clock_timestamp()) + make_interval(hours => coalesce(st.sla_response_hours, 24));
  new.sla_quote_due := coalesce(new.created_at, clock_timestamp()) + make_interval(hours => coalesce(st.sla_quote_hours, 72));
  return new;
end $$;
drop trigger if exists q2c_request_sla on public.corporate_service_requests;
create trigger q2c_request_sla before insert on public.corporate_service_requests for each row execute function public.q2c_request_sla();

-- Staff alert email (assigned staff, or nobody when unassigned / alerts off).
create or replace function public.q2c_staff_alert(p_request bigint, p_what text, p_ref_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests; on_ boolean;
begin
  select notify_staff into on_ from public.corporate_q2c_settings where id = 1;
  select * into r from public.corporate_service_requests where id = p_request;
  if not coalesce(on_, true) or r.assignee_email is null then return; end if;
  insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language)
  values ('staff_alert', 'ALERT-' || p_what || '-' || p_ref_id, r.company_id, r.assignee_email, 'en')
  on conflict (kind, doc_no) do nothing;
end $$;

create or replace function public.q2c_assign_internal(r public.corporate_service_requests, p_assignee text, p_by text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.corporate_service_requests set assignee_email = p_assignee, assigned_at = case when p_assignee is null then null else clock_timestamp() end where id = r.id;
  insert into public.corporate_request_assignments (request_id, assignee_email, assigned_by, note) values (r.id, p_assignee, left(p_by, 200), left(p_note, 500));
  perform public.q2c_log('request', r.reference, case when p_assignee is null then 'unassigned' else 'assigned' end,
          jsonb_build_object('from', r.assignee_email, 'to', p_assignee, 'note', p_note), p_by);
  if p_assignee is not null then perform public.q2c_staff_alert(r.id, 'assigned', r.reference || '-' || (select count(*) from public.corporate_request_assignments where request_id = r.id)); end if;
end $$;

-- Automatic assignment: active sales staff with the fewest open requests (ties: name order). No staff -> stays unassigned.
create or replace function public.q2c_request_auto_assign() returns trigger language plpgsql security definer set search_path = '' as $$
declare who text; on_ boolean;
begin
  select auto_assign into on_ from public.corporate_q2c_settings where id = 1;
  if not coalesce(on_, true) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('q2c-auto-assign', 0));
  select s.email into who from public.corporate_staff s
   where s.active and s.role = 'sales'
   order by (select count(*) from public.corporate_service_requests x where x.assignee_email = s.email and x.closed_at is null
              and x.status not in ('rejected','cancelled')), s.name, s.email
   limit 1;
  if who is not null then perform public.q2c_assign_internal(new, who, 'auto-assign', 'automatic: fewest open requests'); end if;
  return new;
end $$;
drop trigger if exists q2c_request_auto_assign on public.corporate_service_requests;
create trigger q2c_request_auto_assign after insert on public.corporate_service_requests for each row execute function public.q2c_request_auto_assign();

create or replace function public.q2c_request_assign(p_reference text, p_assignee text, p_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); a text := lower(nullif(btrim(p_assignee), ''));
begin
  if r.closed_at is not null then raise exception 'Request is closed: reopen it first'; end if;
  if a is not null and not exists (select 1 from public.corporate_staff where email = a and active) then raise exception 'Unknown or inactive staff member'; end if;
  if a is not distinct from r.assignee_email then raise exception 'Request is already assigned to %', coalesce(a, 'nobody'); end if;
  perform public.q2c_assign_internal(r, a, p_by, p_note);
  return jsonb_build_object('reference', r.reference, 'assignee', a);
end $$;

-- First response = first thing OMSAZE does that the company can see (message, question, quotation sent, status out of 'new').
create or replace function public.q2c_mark_first_response(p_request bigint) returns void language sql security definer set search_path = '' as $$
  update public.corporate_service_requests set first_response_at = clock_timestamp() where id = p_request and first_response_at is null $$;
create or replace function public.q2c_first_response_on_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.side = 'omsaze' then perform public.q2c_mark_first_response(new.request_id); end if;
  return new;
end $$;
drop trigger if exists q2c_first_response_msg on public.corporate_request_messages;
create trigger q2c_first_response_msg after insert on public.corporate_request_messages for each row execute function public.q2c_first_response_on_message();
create or replace function public.q2c_first_response_on_quote() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.q2c_mark_first_response(new.request_id); return new; end $$;
drop trigger if exists q2c_first_response_quote on public.corporate_quotations;
create trigger q2c_first_response_quote after update of status on public.corporate_quotations
  for each row when (new.status = 'sent' and old.status = 'draft') execute function public.q2c_first_response_on_quote();

-- ---------------------------------------------------------------- -22 communication and status notifications
create or replace function public.q2c_message_post(p_reference text, p_body text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); m bigint; c public.corporate_accounts;
begin
  if r.closed_at is not null then raise exception 'Request is closed: reopen it first'; end if;
  insert into public.corporate_request_messages (request_id, side, kind, body, created_by) values (r.id, 'omsaze', 'message', btrim(p_body), left(p_by, 200)) returning id into m;
  select * into c from public.corporate_accounts where id = r.company_id;
  if lower(btrim(c.email)) ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language)
    values ('message_posted', 'MSG-' || m, r.company_id, lower(btrim(c.email)), coalesce(c.language, 'en'));
  end if;
  perform public.q2c_log('request', r.reference, 'message_sent', jsonb_build_object('message', m), p_by);
  return jsonb_build_object('reference', r.reference, 'message', m);
end $$;

create or replace function public.corporate_message_post(p_token text, p_reference text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); r public.corporate_service_requests; m bigint;
begin
  if cid is null then raise exception 'Sign-in required'; end if;
  select * into r from public.corporate_service_requests where reference = p_reference and company_id = cid for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if r.closed_at is not null then raise exception 'This request is closed. Please submit a new request or contact us.'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'Message must be 1 to 4000 characters'; end if;
  if (select count(*) from public.corporate_request_messages where request_id = r.id and side = 'company' and created_at > clock_timestamp() - interval '1 hour') >= 20 then
    raise exception 'Too many messages in one hour: please wait';
  end if;
  insert into public.corporate_request_messages (request_id, side, kind, body, created_by) values (r.id, 'company', 'message', btrim(p_body), 'company:' || cid) returning id into m;
  perform public.q2c_staff_alert(r.id, 'message', m::text);
  perform public.q2c_log('request', r.reference, 'company_message', jsonb_build_object('message', m), 'company:' || cid);
  return jsonb_build_object('reference', r.reference, 'message', m);
end $$;

-- Status emails. 'quoted' and 'paid' are already announced (quotation email, payment confirmation), so they are skipped,
-- except 'paid' set by hand on a request without an invoice. 'clarification' is announced by the question message email.
create or replace function public.q2c_status_notice(r public.corporate_service_requests, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.corporate_accounts; n int;
begin
  select * into c from public.corporate_accounts where id = r.company_id;
  if lower(btrim(c.email)) !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return; end if;
  select count(*) into n from public.corporate_email_outbox where kind in ('status_changed','request_closed') and doc_no like r.reference || ':' || p_status || ':%';
  insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language)
  values (case when p_status = 'closed' then 'request_closed' else 'status_changed' end, r.reference || ':' || p_status || ':' || (n + 1),
          r.company_id, lower(btrim(c.email)), coalesce(c.language, 'en'));
end $$;
create or replace function public.q2c_request_status_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'new' then perform public.q2c_mark_first_response(new.id); end if;
  if new.status in ('in_process','approved','rejected','cancelled')
     or (new.status = 'paid' and not exists (select 1 from public.corporate_invoices where request_id = new.id and status <> 'void')) then
    if not (old.status = 'clarification' and new.status = 'in_process') then perform public.q2c_status_notice(new, new.status); end if;
  end if;
  return new;
end $$;
drop trigger if exists q2c_request_status_changed on public.corporate_service_requests;
create trigger q2c_request_status_changed after update of status on public.corporate_service_requests
  for each row when (old.status is distinct from new.status) execute function public.q2c_request_status_changed();
-- the question message announces 'clarification'; mail the company for questions too
create or replace function public.q2c_question_notice() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.corporate_accounts; cid uuid;
begin
  if new.side <> 'omsaze' or new.kind <> 'question' then return new; end if;
  select company_id into cid from public.corporate_service_requests where id = new.request_id;
  select * into c from public.corporate_accounts where id = cid;
  if lower(btrim(c.email)) ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language)
    values ('message_posted', 'MSG-' || new.id, cid, lower(btrim(c.email)), coalesce(c.language, 'en')) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists q2c_question_notice on public.corporate_request_messages;
create trigger q2c_question_notice after insert on public.corporate_request_messages for each row execute function public.q2c_question_notice();
-- company answers and counteroffers alert the assigned staff
create or replace function public.q2c_company_reply_alert() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.side = 'company' and new.kind in ('answer','counteroffer') then perform public.q2c_staff_alert(new.request_id, new.kind, new.id::text); end if;
  return new;
end $$;
drop trigger if exists q2c_company_reply_alert on public.corporate_request_messages;
create trigger q2c_company_reply_alert after insert on public.corporate_request_messages for each row execute function public.q2c_company_reply_alert();

-- Content of the lifecycle emails, read at send time by the delivery worker.
create or replace function public.q2c_lifecycle_mail_doc(p_kind text, p_doc_no text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.corporate_request_messages; r public.corporate_service_requests; c public.corporate_accounts; v record; ref text; st text;
begin
  if p_kind in ('message_posted') or (p_kind = 'staff_alert' and p_doc_no ~ '^ALERT-(message|answer|counteroffer)-') then
    select * into m from public.corporate_request_messages where id = (regexp_match(p_doc_no, '([0-9]+)$'))[1]::bigint;
    select * into r from public.corporate_service_requests where id = m.request_id;
  elsif p_kind = 'staff_alert' then
    ref := (regexp_match(p_doc_no, '^ALERT-assigned-(.+)-[0-9]+$'))[1];
    select * into r from public.corporate_service_requests where reference = ref;
  elsif p_kind = 'assessment_invite' then
    select i.*, a.company_name into v from public.corporate_assessment_invites i join public.corporate_accounts a on a.id = i.company_id where i.code = p_doc_no;
    if v.id is null then return null; end if;
    return jsonb_build_object('kind', p_kind, 'company', v.company_name, 'candidate', v.candidate_name, 'exam_tag', v.exam_tag, 'code', v.code,
             'expires_at', v.expires_at, 'language', v.language);
  else
    ref := split_part(p_doc_no, ':', 1); st := split_part(p_doc_no, ':', 2);
    select * into r from public.corporate_service_requests where reference = ref;
  end if;
  if r.id is null then return null; end if;
  select * into c from public.corporate_accounts where id = r.company_id;
  return jsonb_build_object('kind', p_kind, 'reference', r.reference, 'company', c.company_name, 'status', coalesce(st, r.status),
           'note', case when st = 'closed' then r.close_note when st = 'delivered' then r.delivery_note else r.status_note end,
           'message', case when m.id is not null then jsonb_build_object('side', m.side, 'kind', m.kind, 'body', m.body, 'at', m.created_at) end,
           'what', case when p_kind = 'staff_alert' then coalesce((regexp_match(p_doc_no, '^ALERT-([a-z]+)-'))[1], 'assigned') end,
           'assignee', r.assignee_email);
end $$;

-- ---------------------------------------------------------------- -23 corporate assessment invitations
create table if not exists public.corporate_assessment_invites (
  id            bigint generated always as identity primary key,
  code          text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  company_id    uuid not null references public.corporate_accounts(id) on delete cascade,
  booking_id    bigint not null unique references public.corporate_seat_bookings(id),
  request_id    bigint not null references public.corporate_service_requests(id),
  item_code     text not null,
  exam_tag      text not null,
  candidate_name  text not null check (char_length(btrim(candidate_name)) between 2 and 120),
  candidate_email text not null check (candidate_email = lower(candidate_email) and candidate_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  language      text not null default 'en' check (language in ('en','ar')),
  status        text not null default 'invited' check (status in ('invited','started','completed','cancelled','expired')),
  session_id    uuid unique,
  result        jsonb,                                     -- what the exam engine reports (e.g. score band, certificate code)
  invited_by    text not null,
  created_at    timestamptz not null default clock_timestamp(),
  expires_at    timestamptz not null,
  started_at    timestamptz, completed_at timestamptz, cancelled_at timestamptz
);
create index if not exists corporate_assessment_invites_company on public.corporate_assessment_invites (company_id, created_at desc);
create unique index if not exists corporate_assessment_invites_one_open on public.corporate_assessment_invites (company_id, candidate_email, exam_tag)
  where status in ('invited','started');

create or replace function public.q2c_invite_code() returns text language plpgsql volatile set search_path = '' as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; s text := ''; b bytea := extensions.gen_random_bytes(10); i int;
begin
  for i in 0..9 loop s := s || substr(a, 1 + (get_byte(b, i) % 32), 1); end loop;
  return s;
end $$;

-- Company invites one candidate: books a paid seat (oldest-expiring balance first), creates the invitation and queues its email.
create or replace function public.corporate_invite_candidate(p_token text, p_item text, p_name text, p_email text, p_language text default 'en') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); bk jsonb; k public.corporate_seat_bookings; inv public.corporate_assessment_invites;
        e text := lower(btrim(p_email)); tag text := public.q2c_item_exam_tag(p_item); v_code text; tries int := 0;
begin
  if cid is null then raise exception 'Sign-in required'; end if;
  if tag is null then raise exception 'Unknown assessment'; end if;
  if e is null or e !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'Candidate email is not valid'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then raise exception 'Candidate name must be 2 to 120 characters'; end if;
  if exists (select 1 from public.corporate_assessment_invites where company_id = cid and candidate_email = e and exam_tag = tag and status in ('invited','started')) then
    raise exception 'This candidate already has an open invitation for this assessment';
  end if;
  begin
    bk := public.corporate_book_seat(cid, p_item, null, 'invite');
  exception when others then
    if sqlerrm = 'no_balance' then raise exception 'No paid seat is available for this assessment'; end if; raise;
  end;
  select * into k from public.corporate_seat_bookings where id = (bk ->> 'booking')::bigint;
  loop
    v_code := public.q2c_invite_code(); tries := tries + 1;
    exit when not exists (select 1 from public.corporate_assessment_invites x where x.code = v_code) or tries > 5;
  end loop;
  insert into public.corporate_assessment_invites (code, company_id, booking_id, request_id, item_code, exam_tag, candidate_name, candidate_email, language, invited_by, expires_at)
  values (v_code, cid, k.id, k.request_id, p_item, tag, btrim(p_name), e, case when p_language = 'ar' then 'ar' else 'en' end, 'company:' || cid,
          least(clock_timestamp() + interval '30 days', (select valid_until from public.corporate_service_requests where id = k.request_id)))
  returning * into inv;
  update public.corporate_seat_bookings set ref = 'invite:' || inv.code where id = k.id;
  insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language) values ('assessment_invite', inv.code, cid, e, inv.language);
  perform public.q2c_log('invite', inv.code, 'invited', jsonb_build_object('exam', tag, 'request', bk ->> 'reference', 'to', e), 'company:' || cid);
  return jsonb_build_object('code', inv.code, 'exam_tag', tag, 'request', bk ->> 'reference', 'available_after', (bk ->> 'available')::int, 'expires_at', inv.expires_at);
end $$;

-- Company cancels an unused invitation: the seat goes back to AVAILABLE.
create or replace function public.corporate_invite_cancel(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); inv public.corporate_assessment_invites;
begin
  if cid is null then raise exception 'Sign-in required'; end if;
  select * into inv from public.corporate_assessment_invites where code = upper(btrim(p_code)) and company_id = cid for update;
  if inv.id is null then raise exception 'Unknown invitation'; end if;
  if inv.status <> 'invited' then raise exception 'Only an invitation that was not started can be cancelled (it is %)', inv.status; end if;
  update public.corporate_assessment_invites set status = 'cancelled', cancelled_at = clock_timestamp() where id = inv.id;
  perform public.corporate_cancel_booking(inv.booking_id);
  update public.corporate_email_outbox set status = 'cancelled', last_error = 'invitation cancelled' where kind = 'assessment_invite' and doc_no = inv.code and status in ('queued','failed');
  perform public.q2c_log('invite', inv.code, 'cancelled', null, 'company:' || cid);
  return jsonb_build_object('code', inv.code, 'status', 'cancelled');
end $$;

-- Candidate page (anyone with the code): what the invitation is for. Never shows other invitations.
create or replace function public.corporate_invite_lookup(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when i.id is null then null else jsonb_build_object('code', i.code, 'exam_tag', i.exam_tag, 'candidate', i.candidate_name, 'language', i.language,
           'company', a.company_name, 'status', case when i.status = 'invited' and i.expires_at <= clock_timestamp() then 'expired' else i.status end, 'expires_at', i.expires_at) end
    from (select 1) d left join public.corporate_assessment_invites i on i.code = upper(btrim(p_code))
    left join public.corporate_accounts a on a.id = i.company_id $$;

-- Exam engine hooks (service role; to be called by university-challenge when an invited candidate starts and submits).
create or replace function public.q2c_invite_start(p_code text, p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_assessment_invites;
begin
  select * into inv from public.corporate_assessment_invites where code = upper(btrim(p_code)) for update;
  if inv.id is null then raise exception 'Unknown invitation'; end if;
  if inv.status = 'started' and inv.session_id = p_session then return jsonb_build_object('code', inv.code, 'status', 'started', 'exam_tag', inv.exam_tag); end if;
  if inv.status <> 'invited' then raise exception 'Invitation is %', inv.status; end if;
  if inv.expires_at <= clock_timestamp() then                          -- kept (no exception), so the seat really goes back
    update public.corporate_assessment_invites set status = 'expired' where id = inv.id;
    perform public.corporate_cancel_booking(inv.booking_id);
    perform public.q2c_log('invite', inv.code, 'expired', jsonb_build_object('at_start', true), 'exam');
    return jsonb_build_object('code', inv.code, 'status', 'expired');
  end if;
  update public.corporate_assessment_invites set status = 'started', session_id = p_session, started_at = clock_timestamp() where id = inv.id;
  perform public.q2c_log('invite', inv.code, 'started', jsonb_build_object('session', p_session), 'exam');
  return jsonb_build_object('code', inv.code, 'status', 'started', 'exam_tag', inv.exam_tag, 'language', inv.language, 'candidate', inv.candidate_name);
end $$;

create or replace function public.q2c_invite_complete(p_session uuid, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_assessment_invites;
begin
  select * into inv from public.corporate_assessment_invites where session_id = p_session for update;
  if inv.id is null then return null; end if;                          -- not a corporate exam: nothing to do
  if inv.status = 'completed' then return jsonb_build_object('code', inv.code, 'status', 'completed', 'duplicate', true); end if;
  if inv.status <> 'started' then raise exception 'Invitation is %', inv.status; end if;
  update public.corporate_assessment_invites set status = 'completed', completed_at = clock_timestamp(), result = p_result where id = inv.id;
  perform public.corporate_use_booking(inv.booking_id, 'exam:' || p_session);   -- the seat leaves ACTUAL (ledger use row)
  perform public.q2c_log('invite', inv.code, 'completed', jsonb_build_object('session', p_session), 'exam');
  perform public.q2c_check_delivered(inv.request_id);
  return jsonb_build_object('code', inv.code, 'status', 'completed');
end $$;

-- Daily: invitations past their date free their seat.
create or replace function public.q2c_invites_expire() returns int language plpgsql security definer set search_path = '' as $$
declare i record; n int := 0;
begin
  for i in select * from public.corporate_assessment_invites where status = 'invited' and expires_at <= clock_timestamp() for update skip locked loop
    update public.corporate_assessment_invites set status = 'expired' where id = i.id;
    perform public.corporate_cancel_booking(i.booking_id);
    perform public.q2c_log('invite', i.code, 'expired', null, 'system'); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.corporate_assessments_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token);
begin
  if cid is null then raise exception 'Sign-in required'; end if;
  return jsonb_build_object(
    'balances', coalesce((select jsonb_agg(jsonb_build_object('reference', b.reference, 'item', b.item_code, 'exam_tag', public.q2c_item_exam_tag(b.item_code),
                 'granted', b.granted, 'used', b.used, 'booked', b.booked, 'available', b.available_balance, 'valid_until', b.valid_until, 'state', b.state) order by b.valid_until)
               from public.corporate_request_balances b where b.company_id = cid), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('code', i.code, 'exam_tag', i.exam_tag, 'item', i.item_code, 'candidate', i.candidate_name,
                 'email', i.candidate_email, 'status', case when i.status = 'invited' and i.expires_at <= clock_timestamp() then 'expired' else i.status end,
                 'created_at', i.created_at, 'expires_at', i.expires_at, 'completed_at', i.completed_at, 'result', i.result) order by i.created_at desc)
               from public.corporate_assessment_invites i where i.company_id = cid), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- -24 service delivery
create or replace function public.q2c_delivery_progress(p_request bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'granted', coalesce(sum(b.granted), 0), 'used', coalesce(sum(b.used), 0), 'booked', coalesce(sum(b.booked), 0),
    'remaining', coalesce(sum(b.actual_balance), 0), 'expired', coalesce(sum(b.actual_balance) filter (where b.state = 'expired'), 0),
    'percent', case when coalesce(sum(b.granted), 0) = 0 then 0 else round(100.0 * sum(b.used) / sum(b.granted)) end,
    'invites', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_assessment_invites where request_id = p_request group by status) z))
  from public.corporate_request_balances b where b.request_id = p_request $$;

-- Automatic "delivered" when every granted seat is used.
create or replace function public.q2c_check_delivered(p_request bigint) returns void language plpgsql security definer set search_path = '' as $$
declare p jsonb := public.q2c_delivery_progress(p_request); r public.corporate_service_requests;
begin
  select * into r from public.corporate_service_requests where id = p_request for update;
  if r.delivered_at is null and r.status = 'paid' and (p ->> 'granted')::int > 0 and (p ->> 'remaining')::int = 0 then
    update public.corporate_service_requests set delivered_at = clock_timestamp(), delivered_by = 'system', delivery_note = 'All seats used' where id = r.id returning * into r;
    perform public.q2c_log('request', r.reference, 'delivered', p, 'system');
    perform public.q2c_status_notice(r, 'delivered');
  end if;
end $$;

-- Admin marks delivered (e.g. seats left that the company will not use, or a non-seat service done). Needs a note.
create or replace function public.q2c_request_mark_delivered(p_reference text, p_by text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); p jsonb;
begin
  if r.status <> 'paid' then raise exception 'Only a paid request can be delivered (it is %)', r.status; end if;
  if r.delivered_at is not null then raise exception 'Request is already delivered'; end if;
  if coalesce(char_length(btrim(p_note)), 0) < 5 then raise exception 'A delivery note is required'; end if;
  p := public.q2c_delivery_progress(r.id);
  if (p ->> 'booked')::int > 0 then raise exception 'Seats are still booked (%): finish or cancel those invitations first', p ->> 'booked'; end if;
  update public.corporate_service_requests set delivered_at = clock_timestamp(), delivered_by = left(p_by, 200), delivery_note = left(btrim(p_note), 500) where id = r.id returning * into r;
  perform public.q2c_log('request', r.reference, 'delivered', p || jsonb_build_object('note', p_note), p_by);
  perform public.q2c_status_notice(r, 'delivered');
  return jsonb_build_object('reference', r.reference, 'delivered_at', r.delivered_at, 'progress', p);
end $$;

-- ---------------------------------------------------------------- -25 per-request financial reconciliation
create or replace function public.q2c_request_reconcile(p_reference text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.corporate_service_requests; q public.corporate_quotations; inv public.corporate_invoices; chk jsonb := '[]'::jsonb;
        add_ jsonb; lines_qty int; granted int; unmatched int; erp_open int; refund int;
begin
  select * into r from public.corporate_service_requests where reference = p_reference;
  if r.id is null then raise exception 'Unknown request'; end if;
  select * into q from public.corporate_quotations where request_id = r.id and status = 'accepted';
  select * into inv from public.corporate_invoices where request_id = r.id and status <> 'void';
  select coalesce(sum(quantity), 0) into lines_qty from public.corporate_service_request_lines where request_id = r.id;
  select coalesce(sum(seats), 0) into granted from public.corporate_request_ledger where request_id = r.id and kind = 'grant';
  if inv.id is not null then
    select count(*) into unmatched from public.corporate_invoice_payments p where p.invoice_id = inv.id and p.method = 'bank_transfer'
      and not exists (select 1 from public.corporate_bank_statement_lines b where b.matched_payment_id = p.id and b.status = 'matched');
    select count(*) into refund from public.corporate_invoice_checkouts k where k.invoice_id = inv.id and k.status = 'needs_refund';
    select count(*) into erp_open from public.corporate_erp_outbox o where o.status <> 'sent'
      and (o.doc_no = inv.invoice_no or o.doc_no like inv.invoice_no || '/%');
  end if;
  add_ := jsonb_build_array(
    jsonb_build_object('check', 'paid', 'ok', r.status = 'paid', 'detail', r.status),
    jsonb_build_object('check', 'invoice_matches_agreed', 'ok', inv.id is null or inv.total_minor = q.total_minor,
                       'detail', case when inv.id is null then 'no invoice (paid by hand)' else inv.total_minor || ' vs ' || q.total_minor end),
    jsonb_build_object('check', 'invoice_paid_in_full', 'ok', inv.id is null or (inv.status = 'paid' and inv.paid_minor = inv.total_minor),
                       'detail', case when inv.id is null then '-' else inv.paid_minor || ' of ' || inv.total_minor end),
    jsonb_build_object('check', 'bank_payments_matched', 'ok', coalesce(unmatched, 0) = 0, 'detail', coalesce(unmatched, 0) || ' bank payment(s) without a matched statement line'),
    jsonb_build_object('check', 'no_refund_pending', 'ok', coalesce(refund, 0) = 0, 'detail', coalesce(refund, 0) || ' online payment(s) waiting for a refund'),
    jsonb_build_object('check', 'erp_posted', 'ok', coalesce(erp_open, 0) = 0, 'detail', coalesce(erp_open, 0) || ' ERP message(s) not delivered'),
    jsonb_build_object('check', 'seats_granted', 'ok', granted = lines_qty, 'detail', granted || ' granted for ' || lines_qty || ' requested'));
  chk := add_;
  return jsonb_build_object('reference', r.reference, 'ok', not exists (select 1 from jsonb_array_elements(chk) x where not (x ->> 'ok')::boolean),
                            'checks', chk, 'invoice', inv.invoice_no, 'checked_at', clock_timestamp());
end $$;

-- ---------------------------------------------------------------- -26 closure and reopening
create table if not exists public.corporate_request_closures (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.corporate_service_requests(id) on delete cascade,
  action      text not null check (action in ('closed','reopened')),
  reconcile   jsonb,
  delivery    jsonb,
  override    boolean not null default false,
  note        text check (char_length(note) <= 500),
  by_email    text not null,
  at          timestamptz not null default clock_timestamp()
);
create or replace function public.q2c_request_close(p_reference text, p_by text, p_note text default null, p_override boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); rec jsonb; del jsonb; why text := nullif(btrim(p_note), '');
begin
  if r.closed_at is not null then raise exception 'Request is already closed'; end if;
  if r.status in ('rejected','cancelled') then
    null;                                                               -- a rejected / cancelled request closes without checks
  else
    if r.status <> 'paid' then raise exception 'Only a paid, rejected or cancelled request can be closed (it is %)', r.status; end if;
    rec := public.q2c_request_reconcile(p_reference); del := public.q2c_delivery_progress(r.id);
    if (del ->> 'booked')::int > 0 then raise exception 'Seats are still booked: finish or cancel those invitations first'; end if;
    if r.delivered_at is null and not p_override then raise exception 'Request is not delivered yet (use override with a reason)'; end if;
    if not (rec ->> 'ok')::boolean and not p_override then raise exception 'Reconciliation checks failed (use override with a reason)'; end if;
    if p_override and coalesce(char_length(why), 0) < 10 then raise exception 'An override needs a reason of at least 10 characters'; end if;
  end if;
  update public.corporate_service_requests set closed_at = clock_timestamp(), closed_by = left(p_by, 200), close_note = left(why, 500) where id = r.id returning * into r;
  insert into public.corporate_request_closures (request_id, action, reconcile, delivery, override, note, by_email) values (r.id, 'closed', rec, del, p_override, left(why, 500), left(p_by, 200));
  insert into public.corporate_erp_outbox (kind, doc_no, payload)
  values ('request_closed', r.reference || ':' || (select count(*) from public.corporate_request_closures where request_id = r.id),
          jsonb_build_object('schema', 'omsaze-erp-request-closed-v1', 'reference', r.reference, 'status', r.status, 'closed_at', r.closed_at,
                             'reconciliation', rec, 'delivery', del, 'override', p_override));
  perform public.q2c_log('request', r.reference, 'closed', jsonb_build_object('override', p_override, 'note', why, 'reconciled', rec ->> 'ok'), p_by);
  perform public.q2c_status_notice(r, 'closed');
  return jsonb_build_object('reference', r.reference, 'closed_at', r.closed_at, 'override', p_override, 'reconcile', rec);
end $$;

create or replace function public.q2c_request_reopen(p_reference text, p_by text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true);
begin
  if r.closed_at is null then raise exception 'Request is not closed'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 10 then raise exception 'A reason of at least 10 characters is required'; end if;
  update public.corporate_service_requests set closed_at = null, closed_by = null, close_note = null, reopen_count = reopen_count + 1 where id = r.id;
  insert into public.corporate_request_closures (request_id, action, note, by_email) values (r.id, 'reopened', left(btrim(p_reason), 500), left(p_by, 200));
  perform public.q2c_log('request', r.reference, 'reopened', jsonb_build_object('reason', p_reason), p_by);
  return jsonb_build_object('reference', r.reference, 'reopened', true);
end $$;

-- Closed requests are read-only for the company and for the old status action.
create or replace function public.q2c_closed_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.closed_at is not null and new.closed_at is not null and new.status is distinct from old.status then
    raise exception 'Request % is closed: reopen it first', old.reference;
  end if;
  return new;
end $$;
drop trigger if exists q2c_closed_guard on public.corporate_service_requests;
create trigger q2c_closed_guard before update on public.corporate_service_requests for each row execute function public.q2c_closed_guard();

-- ---------------------------------------------------------------- lifecycle stage (one word per request, for pages and dashboard)
create or replace function public.q2c_request_stage(r public.corporate_service_requests) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when r.closed_at is not null then 'closed'
    when r.status in ('rejected','cancelled') then r.status
    when r.delivered_at is not null then 'delivered'
    when r.status = 'paid' and exists (select 1 from public.corporate_request_ledger l where l.request_id = r.id and l.kind = 'use') then 'delivering'
    when r.status = 'paid' then 'paid'
    when exists (select 1 from public.corporate_invoices i where i.request_id = r.id and i.status in ('issued','partially_paid')) then 'invoiced'
    when exists (select 1 from public.corporate_purchase_orders p where p.request_id = r.id and p.status in ('submitted','approved')) then 'purchase_order'
    when r.status = 'approved' then 'accepted'
    when r.status = 'quoted' then 'quoted'
    when r.status = 'clarification' then 'clarification'
    when r.status = 'in_process' then 'in_review'
    when r.assignee_email is not null then 'assigned'
    else 'submitted' end $$;

-- ---------------------------------------------------------------- -27 corporate customer master to ERP
create or replace function public.q2c_customer_to_erp() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if new.status <> 'active' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'active' and (old.company_name, old.tax_no, old.registration_no, old.address, old.city, old.country, old.billing_email, old.email)
     is not distinct from (new.company_name, new.tax_no, new.registration_no, new.address, new.city, new.country, new.billing_email, new.email) then return new; end if;
  select count(*) into n from public.corporate_erp_outbox where kind = 'customer' and doc_no like new.reference || ':v%';
  insert into public.corporate_erp_outbox (kind, doc_no, payload)
  values ('customer', new.reference || ':v' || (n + 1), jsonb_build_object('schema', 'omsaze-erp-customer-v1', 'customer_no', new.reference, 'version', n + 1,
          'name', new.company_name, 'tax_no', new.tax_no, 'registration_no', new.registration_no, 'address', new.address, 'city', new.city, 'country', new.country,
          'billing_email', coalesce(new.billing_email, new.email), 'language', new.language));
  perform public.q2c_log('customer', new.reference, 'sent_to_erp', jsonb_build_object('version', n + 1), 'system');
  return new;
end $$;
drop trigger if exists q2c_customer_to_erp on public.corporate_accounts;
create trigger q2c_customer_to_erp after insert or update on public.corporate_accounts for each row execute function public.q2c_customer_to_erp();

-- Internal ERP posting now also knows customers and closed requests (invoice / payment / void unchanged from 202611300012).
create or replace function public.q2c_erp_post_internal(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.corporate_erp_outbox; inv public.corporate_invoices; r public.corporate_service_requests; grants int;
begin
  select * into o from public.corporate_erp_outbox where id = p_id and status = 'sending';
  if o.id is null then raise exception 'Outbox row is not being sent'; end if;
  if o.kind = 'customer' then
    if not exists (select 1 from public.corporate_accounts where reference = o.payload ->> 'customer_no') then
      raise exception 'ERP foundation: customer % not found', o.payload ->> 'customer_no'; end if;
    return 'OMSAZE:CUST:' || (o.payload ->> 'customer_no') || ':v' || (o.payload ->> 'version');
  elsif o.kind = 'request_closed' then
    select * into r from public.corporate_service_requests where reference = o.payload ->> 'reference';
    if r.id is null then raise exception 'ERP foundation: request % not found', o.payload ->> 'reference'; end if;
    if r.closed_at is null then raise exception 'ERP foundation: request % was reopened', r.reference; end if;
    return 'OMSAZE:' || r.reference || ':closed';
  end if;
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

-- ---------------------------------------------------------------- -28 service request dashboard and admin detail
create or replace function public.q2c_sr_dashboard() returns jsonb
language sql stable security definer set search_path = '' as $$
  with rs as (select r.*, public.q2c_request_stage(r) stage from public.corporate_service_requests r)
  select jsonb_build_object(
    'stages', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) n from rs group by stage) z), '{}'::jsonb),
    'open', (select count(*) from rs where stage not in ('closed','rejected','cancelled')),
    'unassigned', (select count(*) from rs where assignee_email is null and stage not in ('closed','rejected','cancelled')),
    'sla_response_breached', (select count(*) from rs where first_response_at is null and sla_response_due < clock_timestamp() and stage not in ('closed','rejected','cancelled')),
    'sla_quote_breached', (select count(*) from rs where status in ('new','in_process','clarification') and sla_quote_due < clock_timestamp() and closed_at is null),
    'workload', coalesce((select jsonb_agg(jsonb_build_object('email', s.email, 'name', s.name, 'role', s.role, 'active', s.active,
                  'open', (select count(*) from rs where rs.assignee_email = s.email and stage not in ('closed','rejected','cancelled'))) order by s.name)
                from public.corporate_staff s), '[]'::jsonb),
    'pipeline', coalesce((select jsonb_object_agg(currency, total) from (select q.currency, sum(q.total_minor) total from public.corporate_quotations q
                  where q.status in ('sent','countered') group by q.currency) z), '{}'::jsonb),
    'won', coalesce((select jsonb_object_agg(currency, total) from (select q.currency, sum(q.total_minor) total from public.corporate_quotations q
                  where q.status = 'accepted' group by q.currency) z), '{}'::jsonb),
    'quote_win_rate', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where status = 'accepted') / count(*)) end
                  from public.corporate_quotations q where q.status in ('accepted','declined','expired','withdrawn')
                  and q.revision = (select max(revision) from public.corporate_quotations x where x.quote_no = q.quote_no)),
    'avg_days_to_close', (select round(avg(extract(epoch from closed_at - created_at)) / 86400, 1) from rs where closed_at is not null),
    'avg_hours_first_response', (select round(avg(extract(epoch from first_response_at - created_at)) / 3600, 1) from rs where first_response_at is not null),
    'invites', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_assessment_invites group by status) z), '{}'::jsonb),
    'requests', coalesce((select jsonb_agg(x order by x ->> 'created_at' desc) from (
                  select jsonb_build_object('reference', rs.reference, 'company', a.company_name, 'status', rs.status, 'stage', rs.stage, 'assignee', rs.assignee_email,
                    'created_at', rs.created_at, 'first_response_at', rs.first_response_at, 'sla_response_due', rs.sla_response_due, 'sla_quote_due', rs.sla_quote_due,
                    'response_late', rs.first_response_at is null and rs.sla_response_due < clock_timestamp() and rs.stage not in ('closed','rejected','cancelled'),
                    'quote_late', rs.status in ('new','in_process','clarification') and rs.sla_quote_due < clock_timestamp() and rs.closed_at is null,
                    'total_qty', rs.total_qty) x
                  from rs join public.corporate_accounts a on a.id = rs.company_id order by rs.created_at desc limit 300) z), '[]'::jsonb)) $$;

create or replace function public.q2c_sr_detail(p_reference text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.corporate_service_requests;
begin
  select * into r from public.corporate_service_requests where reference = p_reference;
  if r.id is null then raise exception 'Unknown request'; end if;
  return jsonb_build_object('reference', r.reference, 'stage', public.q2c_request_stage(r), 'status', r.status, 'assignee', r.assignee_email, 'assigned_at', r.assigned_at,
    'first_response_at', r.first_response_at, 'sla_response_due', r.sla_response_due, 'sla_quote_due', r.sla_quote_due,
    'delivered_at', r.delivered_at, 'delivery_note', r.delivery_note, 'closed_at', r.closed_at, 'close_note', r.close_note, 'reopen_count', r.reopen_count,
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('to', a.assignee_email, 'by', a.assigned_by, 'note', a.note, 'at', a.assigned_at) order by a.id)
                     from public.corporate_request_assignments a where a.request_id = r.id), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'side', m.side, 'kind', m.kind, 'body', m.body, 'at', m.created_at) order by m.id)
                     from public.corporate_request_messages m where m.request_id = r.id), '[]'::jsonb),
    'delivery', public.q2c_delivery_progress(r.id),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('code', i.code, 'candidate', i.candidate_name, 'email', i.candidate_email, 'exam_tag', i.exam_tag,
                     'status', i.status, 'completed_at', i.completed_at) order by i.id) from public.corporate_assessment_invites i where i.request_id = r.id), '[]'::jsonb),
    'reconcile', case when r.status = 'paid' then public.q2c_request_reconcile(r.reference) end,
    'closures', coalesce((select jsonb_agg(jsonb_build_object('action', c.action, 'override', c.override, 'note', c.note, 'by', c.by_email, 'at', c.at) order by c.id)
                     from public.corporate_request_closures c where c.request_id = r.id), '[]'::jsonb));
end $$;

-- Company view: lifecycle stage and the message thread for each request.
create or replace function public.corporate_sr_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token);
begin
  if cid is null then raise exception 'Sign-in required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('reference', r.reference, 'stage', public.q2c_request_stage(r), 'status', r.status,
            'delivered_at', r.delivered_at, 'closed_at', r.closed_at, 'delivery', public.q2c_delivery_progress(r.id),
            'messages', coalesce((select jsonb_agg(jsonb_build_object('side', m.side, 'kind', m.kind, 'body', m.body, 'at', m.created_at) order by m.id)
                                  from public.corporate_request_messages m where m.request_id = r.id and m.kind in ('message','question','answer')), '[]'::jsonb))
            order by r.created_at desc) from public.corporate_service_requests r where r.company_id = cid), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- security
alter table public.corporate_staff enable row level security;
alter table public.corporate_request_assignments enable row level security;
alter table public.corporate_assessment_invites enable row level security;
alter table public.corporate_request_closures enable row level security;
revoke all on public.corporate_staff, public.corporate_request_assignments, public.corporate_assessment_invites, public.corporate_request_closures from public, anon, authenticated;
grant select on public.corporate_staff, public.corporate_request_assignments, public.corporate_assessment_invites, public.corporate_request_closures to service_role;
do $$ declare f text; begin
  -- service role only (admin pages through corporate-q2c, delivery worker, exam engine hooks)
  foreach f in array array['q2c_staff_set(jsonb,text)','q2c_request_sla()','q2c_staff_alert(bigint,text,text)',
    'q2c_assign_internal(public.corporate_service_requests,text,text,text)','q2c_request_auto_assign()','q2c_request_assign(text,text,text,text)',
    'q2c_mark_first_response(bigint)','q2c_first_response_on_message()','q2c_first_response_on_quote()','q2c_message_post(text,text,text)',
    'q2c_status_notice(public.corporate_service_requests,text)','q2c_request_status_changed()','q2c_question_notice()','q2c_company_reply_alert()',
    'q2c_lifecycle_mail_doc(text,text)','q2c_invite_code()','q2c_invite_start(text,uuid)','q2c_invite_complete(uuid,jsonb)','q2c_invites_expire()',
    'q2c_delivery_progress(bigint)','q2c_check_delivered(bigint)','q2c_request_mark_delivered(text,text,text)','q2c_request_reconcile(text)',
    'q2c_request_close(text,text,text,boolean)','q2c_request_reopen(text,text,text)','q2c_closed_guard()','q2c_request_stage(public.corporate_service_requests)',
    'q2c_customer_to_erp()','q2c_erp_post_internal(bigint)','q2c_settings_set(jsonb,text)','q2c_sr_dashboard()','q2c_sr_detail(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- company functions: the company session token is checked inside (like corporate_portal)
  foreach f in array array['corporate_message_post(text,text,text)','corporate_invite_candidate(text,text,text,text,text)','corporate_invite_cancel(text,text)',
    'corporate_assessments_view(text)','corporate_sr_view(text)','corporate_invite_lookup(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- existing open requests get SLA dates from their creation time; existing active companies are NOT sent to the ERP retroactively
update public.corporate_service_requests r set sla_response_due = r.created_at + make_interval(hours => s.sla_response_hours),
       sla_quote_due = r.created_at + make_interval(hours => s.sla_quote_hours)
  from public.corporate_q2c_settings s where s.id = 1 and r.sla_response_due is null;
do $$ begin raise notice 'OMS-MND-261201-21..28 service request lifecycle (202611300030) applied'; end $$;
commit;
