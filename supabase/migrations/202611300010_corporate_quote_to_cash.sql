-- OMS-DEV-084..094, 099, 100  Corporate quotation-to-cash (CRM) on top of corporate service requests.
--   084 requirements clarification   085 quotation creation          086 quotation PDF (data: q2c_document)
--   087 quotation revision control    088 negotiation / counteroffers 089 company acceptance
--   090 final agreed price locking    091 purchase order upload       092 PO validation and approval
--   093 invoice + ERP outbox          094 invoice PDF (data: q2c_document)
--   099 outstanding collections       100 overdue payment reminders (queue, one send per stage, retry cap)
-- Reuses: corporate_service_requests / _lines (OMS-MND-261127-06), corporate_mark_request_paid (-07, opens the seat
-- balance when the invoice is fully paid), commerce_list_price + fx_convert + fx_amount (OMS-MND-261130-04 engine:
-- list price in force for the company and the CBE sell rate), commerce_policy tax_percent.
-- Needs: 202611270007, 202611290001, 202611300001. Rollback: 202611300010_rollback.sql
-- Company-side functions take the company session token (corporate_company_for_token) like corporate_portal.
-- Admin-side functions are service_role only (called by the corporate-q2c edge function after the admin token check).
begin;

-- ---------------------------------------------------------------- request states
alter table public.corporate_service_requests drop constraint if exists corporate_service_requests_status_check;
alter table public.corporate_service_requests add constraint corporate_service_requests_status_check
  check (status in ('new','in_process','clarification','quoted','approved','paid','rejected','cancelled'));

-- ---------------------------------------------------------------- audit (every Q2C action)
create table if not exists public.corporate_q2c_audit (
  id bigint generated always as identity primary key,
  entity text not null check (entity in ('request','quotation','po','invoice','payment','reminder','erp')),
  entity_no text not null,
  action text not null,
  detail jsonb,
  changed_by text not null,
  changed_at timestamptz not null default clock_timestamp()
);
create index if not exists corporate_q2c_audit_entity on public.corporate_q2c_audit (entity, entity_no, changed_at desc);
create or replace function public.q2c_log(p_entity text, p_no text, p_action text, p_detail jsonb, p_by text) returns void
language sql security definer set search_path = '' as $$
  insert into public.corporate_q2c_audit (entity, entity_no, action, detail, changed_by)
  values (p_entity, p_no, p_action, p_detail, left(coalesce(nullif(btrim(p_by), ''), 'system'), 200)) $$;

-- Corporate catalog item -> exam tag used by the price table (mindproof_manager -> manager-reasoning-score).
create or replace function public.q2c_item_exam_tag(p_item text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_item = 'mindproof_university' then 'university-iq-preparation'
    when p_item = 'cognitive_university' then 'university-cognitive-skills'
    when p_item ~ '^mindproof_[a-z_]+$' then replace(substr(p_item, 11), '_', '-') || '-reasoning-score'
    when p_item ~ '^cognitive_[a-z_]+$' then replace(substr(p_item, 11), '_', '-') || '-cognitive-assessment'
  end $$;

-- ---------------------------------------------------------------- 084 clarification messages
create table if not exists public.corporate_request_messages (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.corporate_service_requests(id) on delete cascade,
  side        text not null check (side in ('omsaze','company')),
  kind        text not null check (kind in ('question','answer','note','counteroffer','counter_reply')),
  reply_to    bigint references public.corporate_request_messages(id),
  quotation_id bigint,                                  -- counteroffers point at the revision they answer
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  proposal    jsonb,                                    -- counteroffer: {"lines": {item: unit_minor}, "currency": "USD"}
  created_by  text not null,
  created_at  timestamptz not null default clock_timestamp()
);
create index if not exists corporate_request_messages_req on public.corporate_request_messages (request_id, created_at);
create unique index if not exists corporate_request_messages_one_answer on public.corporate_request_messages (reply_to) where kind = 'answer';
create or replace function public.q2c_messages_no_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Messages are kept as sent'; end $$;
drop trigger if exists corporate_request_messages_frozen on public.corporate_request_messages;
create trigger corporate_request_messages_frozen before update or delete on public.corporate_request_messages
  for each row execute function public.q2c_messages_no_change();

-- ---------------------------------------------------------------- 085 / 087 quotations and revisions
create table if not exists public.corporate_quotations (
  id            bigint generated always as identity primary key,
  quote_no      text not null check (quote_no ~ '^QTN-[0-9]{6}-[0-9A-F]{5}$'),
  revision      int  not null check (revision between 1 and 50),
  request_id    bigint not null references public.corporate_service_requests(id) on delete cascade,
  company_id    uuid not null references public.corporate_accounts(id) on delete cascade,
  status        text not null default 'draft' check (status in ('draft','sent','countered','superseded','accepted','declined','withdrawn','expired')),
  currency      text not null references public.commerce_currencies(code),
  valid_until   timestamptz not null,
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 180),
  notes         text check (char_length(notes) <= 2000),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_percent   numeric(5,2) not null default 0 check (tax_percent between 0 and 50),
  tax_minor     bigint not null default 0 check (tax_minor >= 0),
  total_minor   bigint not null default 0 check (total_minor >= 0),
  fx            jsonb,                                  -- CBE rate snapshot used to convert list prices (null when same currency)
  revision_reason text check (char_length(revision_reason) <= 500),
  created_by    text not null,
  created_at    timestamptz not null default clock_timestamp(),
  sent_at       timestamptz, sent_by text,
  decided_at    timestamptz, decided_by text, decision_note text,
  unique (quote_no, revision)
);
create unique index if not exists corporate_quotations_one_live on public.corporate_quotations (request_id)
  where status in ('draft','sent','countered');
create unique index if not exists corporate_quotations_one_accepted on public.corporate_quotations (request_id) where status = 'accepted';
create index if not exists corporate_quotations_company on public.corporate_quotations (company_id, created_at desc);

create table if not exists public.corporate_quotation_lines (
  quotation_id  bigint not null references public.corporate_quotations(id) on delete cascade,
  line_no       int not null check (line_no between 1 and 100),
  item_code     text not null,
  exam_tag      text,
  name_en       text not null, name_ar text not null,
  quantity      int not null check (quantity between 1 and 1000000),
  list_price_id bigint,                                  -- exam_prices row in force when the line was priced
  list_currency text, list_unit_minor bigint,            -- list price in its own currency
  unit_minor    bigint not null check (unit_minor >= 0), -- offered unit price in the quotation currency
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  line_total_minor bigint not null check (line_total_minor >= 0),
  primary key (quotation_id, line_no),
  unique (quotation_id, item_code)
);

-- A quotation is editable only while it is a draft. After sending, only its status may move, and only forward.
create or replace function public.q2c_quotation_guard() returns trigger language plpgsql set search_path = '' as $$
declare keep text[] := array['status','sent_at','sent_by','decided_at','decided_by','decision_note'];
begin
  if tg_op = 'DELETE' then raise exception 'Quotations are kept (withdraw instead)'; end if;
  if old.status <> 'draft' and (to_jsonb(new) - keep) <> (to_jsonb(old) - keep) then
    raise exception 'Quotation % revision % was sent and cannot be changed (create a revision)', old.quote_no, old.revision;
  end if;
  if new.status <> old.status and not (
       (old.status = 'draft'     and new.status in ('sent','withdrawn','superseded'))
    or (old.status = 'sent'      and new.status in ('countered','accepted','declined','superseded','withdrawn','expired'))
    or (old.status = 'countered' and new.status in ('sent','superseded','withdrawn','expired'))) then
    raise exception 'Quotation % cannot go from % to %', old.quote_no, old.status, new.status;
  end if;
  return new;
end $$;
drop trigger if exists corporate_quotations_guard on public.corporate_quotations;
create trigger corporate_quotations_guard before update or delete on public.corporate_quotations
  for each row execute function public.q2c_quotation_guard();

create or replace function public.q2c_quotation_lines_guard() returns trigger language plpgsql set search_path = '' as $$
declare st text;
begin
  select status into st from public.corporate_quotations where id = coalesce(new.quotation_id, old.quotation_id);
  if st is distinct from 'draft' then raise exception 'Quotation lines are locked after sending'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists corporate_quotation_lines_guard on public.corporate_quotation_lines;
create trigger corporate_quotation_lines_guard before insert or update or delete on public.corporate_quotation_lines
  for each row execute function public.q2c_quotation_lines_guard();

-- ---------------------------------------------------------------- 090 agreed prices (locked on acceptance)
create table if not exists public.corporate_agreed_prices (
  id            bigint generated always as identity primary key,
  request_id    bigint not null references public.corporate_service_requests(id) on delete cascade,
  quotation_id  bigint not null references public.corporate_quotations(id),
  company_id    uuid not null references public.corporate_accounts(id) on delete cascade,
  item_code     text not null, exam_tag text,
  quantity      int not null, currency text not null,
  unit_minor    bigint not null, discount_percent numeric(5,2) not null, line_total_minor bigint not null,
  list_price_id bigint, list_currency text, list_unit_minor bigint,
  fx            jsonb,
  locked_at     timestamptz not null default clock_timestamp(),
  lock_hash     text not null,                          -- sha256 of the accepted quotation (all lines and totals)
  unique (request_id, item_code)
);
create or replace function public.q2c_agreed_no_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Agreed prices are locked'; end $$;
drop trigger if exists corporate_agreed_prices_locked on public.corporate_agreed_prices;
create trigger corporate_agreed_prices_locked before update or delete on public.corporate_agreed_prices
  for each row execute function public.q2c_agreed_no_change();

-- ---------------------------------------------------------------- 091 / 092 purchase orders
create table if not exists public.corporate_purchase_orders (
  id            bigint generated always as identity primary key,
  request_id    bigint not null references public.corporate_service_requests(id) on delete cascade,
  quotation_id  bigint not null references public.corporate_quotations(id),
  company_id    uuid not null references public.corporate_accounts(id) on delete cascade,
  po_number     text not null check (po_number ~ '^[A-Za-z0-9][A-Za-z0-9 ._/#-]{0,59}$'),
  po_date       date not null,
  amount_minor  bigint not null check (amount_minor > 0),
  currency      text not null,
  file_path     text not null check (file_path ~ '^po/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,160}$'),
  file_name     text not null check (char_length(file_name) between 1 and 200),
  file_mime     text not null check (file_mime in ('application/pdf','image/png','image/jpeg')),
  file_size     int not null check (file_size between 1 and 10485760),
  file_sha256   text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  checks        jsonb not null,                         -- automatic validation results at upload
  status        text not null default 'submitted' check (status in ('submitted','approved','rejected')),
  submitted_by  text not null,
  submitted_at  timestamptz not null default clock_timestamp(),
  reviewed_by   text, reviewed_at timestamptz, review_note text check (char_length(review_note) <= 1000)
);
create unique index if not exists corporate_po_one_active on public.corporate_purchase_orders (quotation_id) where status in ('submitted','approved');
create unique index if not exists corporate_po_number_per_company on public.corporate_purchase_orders (company_id, upper(po_number)) where status <> 'rejected';
create or replace function public.q2c_po_guard() returns trigger language plpgsql set search_path = '' as $$
declare keep text[] := array['status','reviewed_by','reviewed_at','review_note'];
begin
  if tg_op = 'DELETE' then raise exception 'Purchase orders are kept'; end if;
  if (to_jsonb(new) - keep) <> (to_jsonb(old) - keep) then raise exception 'Purchase order details cannot be changed'; end if;
  if old.status <> 'submitted' and new.status <> old.status then raise exception 'Purchase order is already %', old.status; end if;
  return new;
end $$;
drop trigger if exists corporate_purchase_orders_guard on public.corporate_purchase_orders;
create trigger corporate_purchase_orders_guard before update or delete on public.corporate_purchase_orders
  for each row execute function public.q2c_po_guard();

-- ---------------------------------------------------------------- 093 / 094 invoices, payments, ERP outbox
create table if not exists public.corporate_doc_counters (kind text not null, year int not null, last_no int not null default 0, primary key (kind, year));

create table if not exists public.corporate_invoices (
  id            bigint generated always as identity primary key,
  invoice_no    text not null unique check (invoice_no ~ '^INV-[0-9]{4}-[0-9]{6}$'),
  request_id    bigint not null references public.corporate_service_requests(id) on delete cascade,
  quotation_id  bigint not null references public.corporate_quotations(id),
  po_id         bigint references public.corporate_purchase_orders(id),
  company_id    uuid not null references public.corporate_accounts(id) on delete cascade,
  bill_to       jsonb not null,                         -- company name, tax no, address, billing email at issue time
  lines         jsonb not null,                         -- copied from the agreed prices
  currency      text not null,
  subtotal_minor bigint not null, tax_percent numeric(5,2) not null, tax_minor bigint not null, total_minor bigint not null check (total_minor > 0),
  issue_date    date not null, due_date date not null check (due_date >= issue_date),
  status        text not null default 'issued' check (status in ('issued','partially_paid','paid','void')),
  paid_minor    bigint not null default 0 check (paid_minor >= 0),
  paid_at       timestamptz,
  po_waiver_note text,                                  -- why no PO was required (admin), null when a PO was approved
  issued_by     text not null, issued_at timestamptz not null default clock_timestamp(),
  void_reason   text, voided_by text, voided_at timestamptz,
  check (paid_minor <= total_minor)
);
create unique index if not exists corporate_invoices_one_per_quotation on public.corporate_invoices (quotation_id) where status <> 'void';
create or replace function public.q2c_invoice_guard() returns trigger language plpgsql set search_path = '' as $$
declare keep text[] := array['status','paid_minor','paid_at','void_reason','voided_by','voided_at'];
begin
  if tg_op = 'DELETE' then raise exception 'Invoices are kept (void instead)'; end if;
  if (to_jsonb(new) - keep) <> (to_jsonb(old) - keep) then raise exception 'Issued invoice % cannot be changed', old.invoice_no; end if;
  if old.status in ('paid','void') and new.status <> old.status then raise exception 'Invoice % is already %', old.invoice_no, old.status; end if;
  if new.paid_minor < old.paid_minor then raise exception 'Paid amount cannot go down'; end if;
  return new;
end $$;
drop trigger if exists corporate_invoices_guard on public.corporate_invoices;
create trigger corporate_invoices_guard before update or delete on public.corporate_invoices
  for each row execute function public.q2c_invoice_guard();

create table if not exists public.corporate_invoice_payments (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references public.corporate_invoices(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  currency    text not null,
  method      text not null check (method in ('bank_transfer','paymob','cheque','cash','other')),
  payment_ref text not null check (char_length(payment_ref) between 3 and 120),
  received_at timestamptz not null,
  recorded_by text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  unique (method, payment_ref)
);
drop trigger if exists corporate_invoice_payments_frozen on public.corporate_invoice_payments;
create trigger corporate_invoice_payments_frozen before update or delete on public.corporate_invoice_payments
  for each row execute function public.q2c_messages_no_change();

-- ERP integration point: every issued invoice and every payment is written once to this outbox; a worker
-- (or the ERP itself) claims rows, sends them and acknowledges. No ERP endpoint is configured yet.
create table if not exists public.corporate_erp_outbox (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('invoice','payment','invoice_void')),
  doc_no      text not null,
  payload     jsonb not null,
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  attempts    int not null default 0,
  claimed_at  timestamptz, sent_at timestamptz, erp_ref text, last_error text,
  created_at  timestamptz not null default clock_timestamp(),
  unique (kind, doc_no)
);

-- ---------------------------------------------------------------- 099 collections, 100 reminders
create table if not exists public.corporate_collection_notes (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references public.corporate_invoices(id) on delete cascade,
  note        text not null check (char_length(btrim(note)) between 1 and 2000),
  promised_date date,
  created_by  text not null,
  created_at  timestamptz not null default clock_timestamp()
);
create table if not exists public.corporate_invoice_reminders (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references public.corporate_invoices(id) on delete cascade,
  stage       text not null check (stage in ('due_soon','overdue_1','overdue_7','overdue_14','overdue_30')),
  status      text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped','cancelled')),
  attempts    int not null default 0 check (attempts between 0 and 5),
  claimed_at  timestamptz, sent_at timestamptz, provider_id text, last_error text,
  created_at  timestamptz not null default clock_timestamp(),
  unique (invoice_id, stage)
);

-- ---------------------------------------------------------------- helpers
create or replace function public.q2c_request(p_reference text, p_lock boolean default false) returns public.corporate_service_requests
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests;
begin
  if p_lock then select * into r from public.corporate_service_requests where reference = p_reference for update;
  else select * into r from public.corporate_service_requests where reference = p_reference; end if;
  if r.id is null then raise exception 'Unknown request'; end if;
  return r;
end $$;

create or replace function public.q2c_latest(p_quote_no text, p_lock boolean default false) returns public.corporate_quotations
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations;
begin
  if p_lock then
    perform 1 from public.corporate_service_requests r join public.corporate_quotations x on x.request_id = r.id where x.quote_no = p_quote_no for update of r;
    select * into q from public.corporate_quotations where quote_no = p_quote_no order by revision desc limit 1 for update;
  else
    select * into q from public.corporate_quotations where quote_no = p_quote_no order by revision desc limit 1;
  end if;
  if q.id is null then raise exception 'Unknown quotation'; end if;
  return q;
end $$;

-- Totals of a draft from its lines.
create or replace function public.q2c_recalc(p_quotation bigint) returns public.corporate_quotations
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations; gross bigint; net bigint;
begin
  select coalesce(sum(quantity * unit_minor), 0), coalesce(sum(line_total_minor), 0) into gross, net
    from public.corporate_quotation_lines where quotation_id = p_quotation;
  update public.corporate_quotations set subtotal_minor = gross, discount_minor = gross - net,
         tax_minor = round(net * tax_percent / 100), total_minor = net + round(net * tax_percent / 100)
   where id = p_quotation returning * into q;
  return q;
end $$;

create or replace function public.q2c_quote_json(q public.corporate_quotations) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(q) - 'company_id' || jsonb_build_object(
    'label', q.quote_no || '-R' || q.revision,
    'lines', coalesce((select jsonb_agg(to_jsonb(l) - 'quotation_id' order by l.line_no) from public.corporate_quotation_lines l where l.quotation_id = q.id), '[]'::jsonb)) $$;

-- Price one line: list price in force for the company -> quotation currency at the CBE sell rate; optional
-- negotiated unit price (quotation currency) and discount percent.
create or replace function public.q2c_price_line(p_company uuid, p_item text, p_qty int, p_currency text, p_unit_override bigint, p_discount numeric)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tag text := public.q2c_item_exam_tag(p_item); lp jsonb; fx jsonb; unit bigint; d numeric := coalesce(p_discount, 0);
begin
  if p_qty is null or p_qty < 1 or p_qty > 1000000 then raise exception 'Quantity must be 1 to 1000000'; end if;
  if d < 0 or d > 100 then raise exception 'Discount must be 0 to 100 percent'; end if;
  if tag is not null then lp := public.commerce_list_price(tag, p_company); end if;
  if lp is not null then
    fx := public.fx_convert(lp ->> 'currency', p_currency);
    if not (fx ->> 'usable')::boolean then raise exception 'Exchange rate not usable: %', fx ->> 'message'; end if;
  end if;
  if p_unit_override is not null then
    if p_unit_override < 0 or p_unit_override > 100000000 then raise exception 'Unit price out of range'; end if;
    unit := p_unit_override;
  elsif lp is not null then
    unit := public.fx_amount((lp ->> 'amount_minor')::bigint, lp ->> 'currency', p_currency, (fx ->> 'rate')::numeric);
  else
    raise exception 'No price is set for % (enter a unit price)', p_item;
  end if;
  return jsonb_build_object('exam_tag', tag, 'list_price_id', (lp ->> 'price_id')::bigint, 'list_currency', lp ->> 'currency',
    'list_unit_minor', (lp ->> 'amount_minor')::bigint, 'unit_minor', unit, 'discount_percent', d,
    'line_total_minor', round(p_qty * unit * (100 - d) / 100)::bigint, 'fx', case when fx ->> 'status' = 'same' then null else fx end);
end $$;

-- Fill a draft's lines. p_lines: {"item": {"quantity": n, "unit_minor": x, "discount_percent": d}} (all keys optional per item).
create or replace function public.q2c_fill_lines(q public.corporate_quotations, p_base jsonb, p_changes jsonb) returns public.corporate_quotations
language plpgsql security definer set search_path = '' as $$
declare k text; base jsonb; ch jsonb; priced jsonb; n int := 0; cat jsonb; fxs jsonb;
begin
  select items into cat from public.corporate_service_catalog s join public.corporate_service_requests r on r.service_code = s.code where r.id = q.request_id;
  if p_changes is not null and jsonb_typeof(p_changes) <> 'object' then raise exception 'Lines must be an object'; end if;
  for k in select jsonb_object_keys(coalesce(p_changes, '{}'::jsonb)) loop
    if not (p_base ? k) and not exists (select 1 from jsonb_array_elements(cat) x where x ->> 'code' = k) then raise exception 'Unknown item %', k; end if;
  end loop;
  for k in select distinct key from (select jsonb_object_keys(p_base) key union select jsonb_object_keys(coalesce(p_changes, '{}'::jsonb))) z order by 1 loop
    base := coalesce(p_base -> k, '{}'::jsonb); ch := coalesce(p_changes -> k, '{}'::jsonb);
    if jsonb_typeof(ch) = 'null' or coalesce((ch ->> 'quantity')::int, (base ->> 'quantity')::int, 0) = 0 then continue; end if;
    priced := public.q2c_price_line(q.company_id, k, coalesce((ch ->> 'quantity')::int, (base ->> 'quantity')::int), q.currency,
                coalesce((ch ->> 'unit_minor')::bigint, case when ch ? 'reprice' then null else (base ->> 'unit_minor')::bigint end),
                coalesce((ch ->> 'discount_percent')::numeric, (base ->> 'discount_percent')::numeric, 0));
    n := n + 1;
    insert into public.corporate_quotation_lines (quotation_id, line_no, item_code, exam_tag, name_en, name_ar, quantity, list_price_id,
        list_currency, list_unit_minor, unit_minor, discount_percent, line_total_minor)
    values (q.id, n, k, priced ->> 'exam_tag',
        coalesce((select x ->> 'name_en' from jsonb_array_elements(cat) x where x ->> 'code' = k), k),
        coalesce((select x ->> 'name_ar' from jsonb_array_elements(cat) x where x ->> 'code' = k), k),
        coalesce((ch ->> 'quantity')::int, (base ->> 'quantity')::int), (priced ->> 'list_price_id')::bigint, priced ->> 'list_currency',
        (priced ->> 'list_unit_minor')::bigint, (priced ->> 'unit_minor')::bigint, (priced ->> 'discount_percent')::numeric,
        (priced ->> 'line_total_minor')::bigint);
    if priced -> 'fx' is not null and priced -> 'fx' <> 'null'::jsonb then fxs := priced -> 'fx'; end if;
  end loop;
  if n = 0 then raise exception 'A quotation needs at least one line'; end if;
  update public.corporate_quotations set fx = fxs where id = q.id;
  return public.q2c_recalc(q.id);
end $$;

-- ---------------------------------------------------------------- 084 clarification workflow
create or replace function public.q2c_clarification_ask(p_reference text, p_question text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); m bigint;
begin
  if r.status not in ('new','in_process','clarification') then raise exception 'Questions can be asked only before a quotation is accepted (request is %)', r.status; end if;
  if exists (select 1 from public.corporate_quotations where request_id = r.id and status in ('sent','countered')) then
    raise exception 'A quotation is with the company: withdraw it before asking for clarification';
  end if;
  insert into public.corporate_request_messages (request_id, side, kind, body, created_by) values (r.id, 'omsaze', 'question', btrim(p_question), p_by) returning id into m;
  update public.corporate_service_requests set status = 'clarification', status_changed_at = clock_timestamp(), status_changed_by = left(p_by, 200) where id = r.id;
  perform public.q2c_log('request', r.reference, 'clarification_asked', jsonb_build_object('message', m), p_by);
  return jsonb_build_object('reference', r.reference, 'status', 'clarification', 'question', m);
end $$;

-- Company answers one open question; when no question is left open the request goes back to in_process.
create or replace function public.corporate_clarification_answer(p_token text, p_reference text, p_question bigint, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); r public.corporate_service_requests; m bigint; open_left int;
begin
  select * into r from public.corporate_service_requests where reference = p_reference and company_id = cid for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if not exists (select 1 from public.corporate_request_messages where id = p_question and request_id = r.id and kind = 'question') then raise exception 'Unknown question'; end if;
  if exists (select 1 from public.corporate_request_messages where reply_to = p_question and kind = 'answer') then raise exception 'This question is already answered'; end if;
  if coalesce(char_length(btrim(p_answer)), 0) = 0 then raise exception 'Answer required'; end if;
  insert into public.corporate_request_messages (request_id, side, kind, reply_to, body, created_by)
  values (r.id, 'company', 'answer', p_question, btrim(left(p_answer, 4000)), 'company:' || cid) returning id into m;
  select count(*) into open_left from public.corporate_request_messages q
   where q.request_id = r.id and q.kind = 'question' and not exists (select 1 from public.corporate_request_messages a where a.reply_to = q.id and a.kind = 'answer');
  if open_left = 0 and r.status = 'clarification' then
    update public.corporate_service_requests set status = 'in_process', status_changed_at = clock_timestamp(), status_changed_by = 'company' where id = r.id;
  end if;
  perform public.q2c_log('request', r.reference, 'clarification_answered', jsonb_build_object('question', p_question, 'open_left', open_left), 'company:' || cid);
  return jsonb_build_object('reference', r.reference, 'answer', m, 'open_questions', open_left,
                            'status', case when open_left = 0 and r.status = 'clarification' then 'in_process' else r.status end);
end $$;

-- ---------------------------------------------------------------- 085 create, 087 revise, send, withdraw
-- p = {currency, valid_days, payment_terms_days, tax_percent, notes, lines: {item: {quantity, unit_minor, discount_percent}}}
create or replace function public.q2c_quote_create(p_reference text, p jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.corporate_service_requests := public.q2c_request(p_reference, true); q public.corporate_quotations; no text; i int := 0;
        cur text := upper(coalesce(p ->> 'currency', 'USD')); base jsonb;
begin
  if r.status in ('paid','rejected','cancelled','approved') then raise exception 'Request is %: no new quotation', r.status; end if;
  if r.status = 'clarification' then raise exception 'Request has open clarification questions'; end if;
  if exists (select 1 from public.corporate_quotations where request_id = r.id) then raise exception 'This request already has a quotation: create a revision'; end if;
  if not exists (select 1 from public.commerce_currencies where code = cur and active) then raise exception 'Currency % is not enabled', cur; end if;
  loop
    no := 'QTN-' || to_char(clock_timestamp() at time zone 'UTC', 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 5));
    exit when not exists (select 1 from public.corporate_quotations where quote_no = no);
    i := i + 1; if i > 5 then raise exception 'busy'; end if;
  end loop;
  insert into public.corporate_quotations (quote_no, revision, request_id, company_id, currency, valid_until, payment_terms_days, notes, tax_percent, created_by)
  values (no, 1, r.id, r.company_id, cur,
          clock_timestamp() + make_interval(days => coalesce((p ->> 'valid_days')::int, 30)),
          coalesce((p ->> 'payment_terms_days')::int, 30), nullif(btrim(p ->> 'notes'), ''),
          coalesce((p ->> 'tax_percent')::numeric, (public.commerce_policy_get('tax_percent') #>> '{}')::numeric, 0), left(p_by, 200))
  returning * into q;
  if coalesce((p ->> 'valid_days')::int, 30) not between 1 and 180 then raise exception 'Validity must be 1 to 180 days'; end if;
  select coalesce(jsonb_object_agg(l.item_code, jsonb_build_object('quantity', l.quantity)), '{}'::jsonb) into base
    from public.corporate_service_request_lines l where l.request_id = r.id and l.quantity > 0;
  q := public.q2c_fill_lines(q, base, p -> 'lines');
  if r.status = 'new' then update public.corporate_service_requests set status = 'in_process', status_changed_at = clock_timestamp(), status_changed_by = left(p_by, 200) where id = r.id; end if;
  perform public.q2c_log('quotation', q.quote_no || '-R1', 'created', jsonb_build_object('total', q.total_minor, 'currency', q.currency), p_by);
  return public.q2c_quote_json(q);
end $$;

-- New revision from the latest one (draft, sent or countered). Earlier revisions stay as they were (superseded).
create or replace function public.q2c_quote_revise(p_quote_no text, p jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.corporate_quotations := public.q2c_latest(p_quote_no, true); q public.corporate_quotations; base jsonb; r public.corporate_service_requests;
begin
  if old.status in ('accepted') then raise exception 'Agreed price is locked: quotation % was accepted', p_quote_no; end if;
  if old.status in ('declined','withdrawn','expired') and coalesce((p ->> 'reopen')::boolean, false) is false then
    raise exception 'Quotation is %; pass reopen to revise it', old.status;
  end if;
  select * into r from public.corporate_service_requests where id = old.request_id;
  if r.status in ('paid','rejected','cancelled','approved') then raise exception 'Request is %: no revision', r.status; end if;
  if old.revision >= 50 then raise exception 'Maximum 50 revisions'; end if;
  if coalesce(char_length(btrim(p ->> 'reason')), 0) = 0 then raise exception 'Revision reason required'; end if;
  if old.status in ('draft','sent','countered') then update public.corporate_quotations set status = 'superseded' where id = old.id; end if;
  insert into public.corporate_quotations (quote_no, revision, request_id, company_id, currency, valid_until, payment_terms_days, notes, tax_percent, revision_reason, created_by)
  values (old.quote_no, old.revision + 1, old.request_id, old.company_id, old.currency,
          case when p ? 'valid_days' then clock_timestamp() + make_interval(days => (p ->> 'valid_days')::int) else greatest(old.valid_until, clock_timestamp() + interval '7 days') end,
          coalesce((p ->> 'payment_terms_days')::int, old.payment_terms_days), coalesce(nullif(btrim(p ->> 'notes'), ''), old.notes),
          coalesce((p ->> 'tax_percent')::numeric, old.tax_percent), left(btrim(p ->> 'reason'), 500), left(p_by, 200))
  returning * into q;
  select jsonb_object_agg(item_code, jsonb_build_object('quantity', quantity, 'unit_minor', unit_minor, 'discount_percent', discount_percent)) into base
    from public.corporate_quotation_lines where quotation_id = old.id;
  q := public.q2c_fill_lines(q, base, p -> 'lines');
  if r.status = 'quoted' then update public.corporate_service_requests set status = 'in_process', status_changed_at = clock_timestamp(), status_changed_by = left(p_by, 200) where id = r.id; end if;
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'revised',
    jsonb_build_object('from_revision', old.revision, 'old_total', old.total_minor, 'new_total', q.total_minor, 'reason', q.revision_reason), p_by);
  return public.q2c_quote_json(q);
end $$;

create or replace function public.q2c_quote_send(p_quote_no text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations := public.q2c_latest(p_quote_no, true);
begin
  if q.status <> 'draft' then raise exception 'Only a draft can be sent (revision % is %)', q.revision, q.status; end if;
  if q.valid_until <= clock_timestamp() then raise exception 'Validity date has passed: revise the quotation'; end if;
  if q.total_minor <= 0 then raise exception 'Quotation total must be above zero'; end if;
  update public.corporate_quotations set status = 'sent', sent_at = clock_timestamp(), sent_by = left(p_by, 200) where id = q.id returning * into q;
  update public.corporate_service_requests set status = 'quoted', status_changed_at = clock_timestamp(), status_changed_by = left(p_by, 200) where id = q.request_id;
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'sent', jsonb_build_object('total', q.total_minor, 'currency', q.currency, 'valid_until', q.valid_until), p_by);
  return public.q2c_quote_json(q);
end $$;

create or replace function public.q2c_quote_withdraw(p_quote_no text, p_by text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations := public.q2c_latest(p_quote_no, true);
begin
  if q.status not in ('draft','sent','countered') then raise exception 'Quotation is %', q.status; end if;
  update public.corporate_quotations set status = 'withdrawn', decided_at = clock_timestamp(), decided_by = left(p_by, 200), decision_note = left(p_note, 500) where id = q.id returning * into q;
  update public.corporate_service_requests set status = 'in_process', status_changed_at = clock_timestamp(), status_changed_by = left(p_by, 200) where id = q.request_id and status = 'quoted';
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'withdrawn', jsonb_build_object('note', p_note), p_by);
  return public.q2c_quote_json(q);
end $$;

-- ---------------------------------------------------------------- 088 negotiation and counteroffers
-- Company proposes prices on the revision it received: p = {revision, message, lines: {item: unit_minor}}.
create or replace function public.corporate_quote_counter(p_token text, p_quote_no text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); q public.corporate_quotations; k text; m bigint; rounds int;
begin
  q := public.q2c_latest(p_quote_no, true);
  if q.company_id <> cid then raise exception 'Unknown quotation'; end if;
  if q.status <> 'sent' then raise exception 'Quotation is % (a counteroffer needs a sent quotation)', q.status; end if;
  if (p ->> 'revision')::int is distinct from q.revision then raise exception 'A newer revision exists: open revision %', q.revision; end if;
  if q.valid_until <= clock_timestamp() then raise exception 'Quotation has expired'; end if;
  if jsonb_typeof(p -> 'lines') <> 'object' then raise exception 'Proposed prices required'; end if;
  for k in select jsonb_object_keys(p -> 'lines') loop
    if not exists (select 1 from public.corporate_quotation_lines where quotation_id = q.id and item_code = k) then raise exception 'Unknown item %', k; end if;
    if jsonb_typeof(p -> 'lines' -> k) <> 'number' or (p -> 'lines' ->> k)::numeric < 0 or (p -> 'lines' ->> k)::numeric <> round((p -> 'lines' ->> k)::numeric) then
      raise exception 'Proposed unit prices must be whole minor units';
    end if;
  end loop;
  select count(*) into rounds from public.corporate_request_messages where request_id = q.request_id and kind = 'counteroffer';
  if rounds >= 10 then raise exception 'Maximum 10 counteroffers per request'; end if;
  insert into public.corporate_request_messages (request_id, side, kind, quotation_id, body, proposal, created_by)
  values (q.request_id, 'company', 'counteroffer', q.id, coalesce(nullif(btrim(left(p ->> 'message', 4000)), ''), 'Counteroffer'),
          jsonb_build_object('revision', q.revision, 'currency', q.currency, 'lines', p -> 'lines'), 'company:' || cid)
  returning id into m;
  update public.corporate_quotations set status = 'countered' where id = q.id;
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'countered', jsonb_build_object('message', m, 'lines', p -> 'lines'), 'company:' || cid);
  return jsonb_build_object('quote_no', q.quote_no, 'revision', q.revision, 'status', 'countered', 'counteroffer', m);
end $$;

-- OMSAZE answers the latest counteroffer: 'reject' (the sent revision stands, back to sent) or 'accept'
-- (a new draft revision at the proposed prices, ready to send). A middle price = q2c_quote_revise with own prices.
create or replace function public.q2c_counter_respond(p_quote_no text, p_decision text, p_note text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations := public.q2c_latest(p_quote_no, true); c public.corporate_request_messages; lines jsonb; k text; res jsonb;
begin
  if q.status <> 'countered' then raise exception 'No counteroffer is waiting (quotation is %)', q.status; end if;
  select * into c from public.corporate_request_messages where quotation_id = q.id and kind = 'counteroffer' order by id desc limit 1;
  if p_decision = 'reject' then
    update public.corporate_quotations set status = 'sent' where id = q.id returning * into q;
    insert into public.corporate_request_messages (request_id, side, kind, reply_to, quotation_id, body, created_by)
    values (q.request_id, 'omsaze', 'counter_reply', c.id, q.id, coalesce(nullif(btrim(p_note), ''), 'Counteroffer declined; the sent quotation stands.'), left(p_by, 200));
    perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'counter_rejected', jsonb_build_object('counteroffer', c.id), p_by);
    return public.q2c_quote_json(q);
  elsif p_decision = 'accept' then
    lines := '{}'::jsonb;
    for k in select jsonb_object_keys(c.proposal -> 'lines') loop
      lines := lines || jsonb_build_object(k, jsonb_build_object('unit_minor', (c.proposal -> 'lines' ->> k)::bigint, 'discount_percent', 0));
    end loop;
    res := public.q2c_quote_revise(p_quote_no, jsonb_build_object('reason', 'Counteroffer accepted (message ' || c.id || ')', 'lines', lines), p_by);
    insert into public.corporate_request_messages (request_id, side, kind, reply_to, quotation_id, body, created_by)
    values (q.request_id, 'omsaze', 'counter_reply', c.id, (res ->> 'id')::bigint, coalesce(nullif(btrim(p_note), ''), 'Counteroffer accepted; revised quotation follows.'), left(p_by, 200));
    return res;
  end if;
  raise exception 'Decision must be accept or reject';
end $$;

-- ---------------------------------------------------------------- 089 acceptance and 090 price lock
create or replace function public.corporate_quote_accept(p_token text, p_quote_no text, p_revision int, p_signer_name text, p_signer_title text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); q public.corporate_quotations; h text; n int; who text;
begin
  q := public.q2c_latest(p_quote_no, true);
  if q.company_id <> cid then raise exception 'Unknown quotation'; end if;
  if p_revision is distinct from q.revision then raise exception 'A newer revision exists: open revision %', q.revision; end if;
  if q.status <> 'sent' then raise exception 'Quotation is % and cannot be accepted', q.status; end if;
  if q.valid_until <= clock_timestamp() then
    update public.corporate_quotations set status = 'expired' where id = q.id;
    raise exception 'Quotation has expired';
  end if;
  if coalesce(char_length(btrim(p_signer_name)), 0) < 2 then raise exception 'Name of the person accepting is required'; end if;
  who := left(btrim(p_signer_name), 120) || coalesce(' (' || nullif(left(btrim(p_signer_title), 120), '') || ')', '');
  update public.corporate_quotations set status = 'accepted', decided_at = clock_timestamp(), decided_by = 'company:' || who where id = q.id returning * into q;
  h := encode(sha256(convert_to(public.q2c_quote_json(q)::text, 'UTF8')), 'hex');
  insert into public.corporate_agreed_prices (request_id, quotation_id, company_id, item_code, exam_tag, quantity, currency, unit_minor, discount_percent,
      line_total_minor, list_price_id, list_currency, list_unit_minor, fx, lock_hash)
  select q.request_id, q.id, q.company_id, l.item_code, l.exam_tag, l.quantity, q.currency, l.unit_minor, l.discount_percent, l.line_total_minor,
         l.list_price_id, l.list_currency, l.list_unit_minor, q.fx, h
    from public.corporate_quotation_lines l where l.quotation_id = q.id;
  get diagnostics n = row_count;
  -- the request now carries what was agreed: quantities follow the accepted lines (the original request lines are
  -- kept in the audit row below); approved = ready for PO / invoice
  perform public.q2c_log('request', (select reference from public.corporate_service_requests where id = q.request_id), 'lines_replaced_by_quotation',
    jsonb_build_object('original_lines', (select jsonb_object_agg(item_code, quantity) from public.corporate_service_request_lines where request_id = q.request_id),
                       'quotation', q.quote_no || '-R' || q.revision), 'company:' || cid);
  delete from public.corporate_service_request_lines where request_id = q.request_id;
  insert into public.corporate_service_request_lines (request_id, item_code, quantity)
  select q.request_id, item_code, quantity from public.corporate_quotation_lines where quotation_id = q.id;
  update public.corporate_service_requests set status = 'approved', total_qty = (select sum(quantity) from public.corporate_quotation_lines where quotation_id = q.id),
         status_changed_at = clock_timestamp(), status_changed_by = 'company:' || who, status_note = 'Quotation ' || q.quote_no || '-R' || q.revision || ' accepted'
   where id = q.request_id;
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'accepted', jsonb_build_object('by', who, 'total', q.total_minor, 'currency', q.currency, 'lock_hash', h, 'lines', n), 'company:' || cid);
  return jsonb_build_object('quote_no', q.quote_no, 'revision', q.revision, 'status', 'accepted', 'total_minor', q.total_minor, 'currency', q.currency, 'lock_hash', h);
end $$;

create or replace function public.corporate_quote_decline(p_token text, p_quote_no text, p_revision int, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); q public.corporate_quotations;
begin
  q := public.q2c_latest(p_quote_no, true);
  if q.company_id <> cid then raise exception 'Unknown quotation'; end if;
  if p_revision is distinct from q.revision then raise exception 'A newer revision exists: open revision %', q.revision; end if;
  if q.status <> 'sent' then raise exception 'Quotation is %', q.status; end if;
  update public.corporate_quotations set status = 'declined', decided_at = clock_timestamp(), decided_by = 'company', decision_note = left(p_reason, 500) where id = q.id;
  update public.corporate_service_requests set status = 'in_process', status_changed_at = clock_timestamp(), status_changed_by = 'company' where id = q.request_id;
  perform public.q2c_log('quotation', q.quote_no || '-R' || q.revision, 'declined', jsonb_build_object('reason', p_reason), 'company:' || cid);
  return jsonb_build_object('quote_no', q.quote_no, 'revision', q.revision, 'status', 'declined');
end $$;

-- Expire sent quotations past their validity (run by the daily job before reminders).
create or replace function public.q2c_expire_quotations() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with x as (update public.corporate_quotations set status = 'expired' where status in ('sent','countered') and valid_until <= clock_timestamp() returning request_id, quote_no, revision)
  select count(*) into n from x;
  update public.corporate_service_requests r set status = 'in_process' where status = 'quoted'
     and not exists (select 1 from public.corporate_quotations q where q.request_id = r.id and q.status in ('sent','countered'));
  return n;
end $$;

-- ---------------------------------------------------------------- 091 PO upload (file stored by the edge function first)
-- p = {po_number, po_date, amount_minor, currency, file_path, file_name, file_mime, file_size, file_sha256}
create or replace function public.corporate_po_submit(p_token text, p_quote_no text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); q public.corporate_quotations; po public.corporate_purchase_orders; chk jsonb; d date;
begin
  select * into q from public.corporate_quotations where quote_no = p_quote_no and status = 'accepted';
  if q.id is null or q.company_id <> cid then raise exception 'No accepted quotation %', p_quote_no; end if;
  perform 1 from public.corporate_service_requests where id = q.request_id for update;
  if exists (select 1 from public.corporate_purchase_orders where quotation_id = q.id and status in ('submitted','approved')) then
    raise exception 'A purchase order is already under review or approved for this quotation';
  end if;
  if (p ->> 'file_path') not like 'po/' || cid::text || '/%' then raise exception 'File does not belong to this company'; end if;
  begin d := (p ->> 'po_date')::date; exception when others then raise exception 'PO date is not a date'; end;
  chk := jsonb_build_object(
    'amount_matches', (p ->> 'amount_minor')::bigint = q.total_minor,
    'currency_matches', upper(p ->> 'currency') = q.currency,
    'date_not_future', d <= (clock_timestamp() at time zone 'Africa/Cairo')::date,
    'date_after_quotation', d >= (q.created_at at time zone 'Africa/Cairo')::date - 30,
    'number_unique', not exists (select 1 from public.corporate_purchase_orders where company_id = cid and upper(po_number) = upper(btrim(p ->> 'po_number')) and status <> 'rejected'),
    'expected_total_minor', q.total_minor, 'expected_currency', q.currency);
  if not (chk ->> 'number_unique')::boolean then raise exception 'This PO number was already used by your company'; end if;
  insert into public.corporate_purchase_orders (request_id, quotation_id, company_id, po_number, po_date, amount_minor, currency, file_path, file_name,
      file_mime, file_size, file_sha256, checks, submitted_by)
  values (q.request_id, q.id, cid, btrim(p ->> 'po_number'), d, (p ->> 'amount_minor')::bigint, upper(p ->> 'currency'), p ->> 'file_path',
      left(p ->> 'file_name', 200), p ->> 'file_mime', (p ->> 'file_size')::int, lower(p ->> 'file_sha256'), chk, 'company:' || cid)
  returning * into po;
  perform public.q2c_log('po', po.id::text, 'submitted', jsonb_build_object('quote', q.quote_no, 'po_number', po.po_number, 'checks', chk), 'company:' || cid);
  return jsonb_build_object('po_id', po.id, 'status', po.status, 'checks', chk);
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then raise exception 'Purchase order details are not valid';
end $$;

-- ---------------------------------------------------------------- 092 PO validation and approval
-- Approve only when every automatic check passed, unless p_override with a note (kept in the audit).
create or replace function public.q2c_po_review(p_po bigint, p_decision text, p_note text, p_by text, p_override boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare po public.corporate_purchase_orders; failed text[];
begin
  select * into po from public.corporate_purchase_orders where id = p_po for update;
  if po.id is null then raise exception 'Unknown purchase order'; end if;
  if po.status <> 'submitted' then raise exception 'Purchase order is already %', po.status; end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject'; end if;
  select array_agg(key) into failed from jsonb_each(po.checks) where jsonb_typeof(value) = 'boolean' and value = 'false'::jsonb;
  if p_decision = 'approve' and failed is not null and not coalesce(p_override, false) then
    raise exception 'PO checks failed: % (reject, or approve with override and a note)', array_to_string(failed, ', ');
  end if;
  if (p_decision = 'reject' or p_override) and coalesce(char_length(btrim(p_note)), 0) = 0 then raise exception 'A note is required'; end if;
  update public.corporate_purchase_orders set status = case p_decision when 'approve' then 'approved' else 'rejected' end,
         reviewed_by = left(p_by, 200), reviewed_at = clock_timestamp(), review_note = left(p_note, 1000)
   where id = po.id returning * into po;
  perform public.q2c_log('po', po.id::text, po.status, jsonb_build_object('failed_checks', failed, 'override', coalesce(p_override, false), 'note', p_note), p_by);
  return jsonb_build_object('po_id', po.id, 'status', po.status, 'failed_checks', coalesce(to_jsonb(failed), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- 093 invoice generation + ERP outbox
create or replace function public.q2c_next_no(p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare y int := extract(year from clock_timestamp() at time zone 'Africa/Cairo')::int; n int;
begin
  insert into public.corporate_doc_counters (kind, year, last_no) values (p_kind, y, 1)
  on conflict (kind, year) do update set last_no = public.corporate_doc_counters.last_no + 1
  returning last_no into n;
  return 'INV-' || y || '-' || lpad(n::text, 6, '0');
end $$;

-- Invoice from the agreed prices. Needs an approved PO unless p_po_waiver_note explains why none is required.
create or replace function public.q2c_invoice_issue(p_quote_no text, p_by text, p_po_waiver_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.corporate_quotations; po public.corporate_purchase_orders; c public.corporate_accounts; inv public.corporate_invoices;
        sub bigint; net bigint; tax bigint; lines jsonb; tday date := (clock_timestamp() at time zone 'Africa/Cairo')::date;
begin
  select * into q from public.corporate_quotations where quote_no = p_quote_no and status = 'accepted';
  if q.id is null then raise exception 'No accepted quotation %', p_quote_no; end if;
  perform 1 from public.corporate_service_requests where id = q.request_id for update;
  if exists (select 1 from public.corporate_invoices where quotation_id = q.id and status <> 'void') then raise exception 'An invoice already exists for this quotation'; end if;
  select * into po from public.corporate_purchase_orders where quotation_id = q.id and status = 'approved';
  if po.id is null and coalesce(char_length(btrim(p_po_waiver_note)), 0) = 0 then raise exception 'An approved purchase order is required (or a PO waiver note)'; end if;
  select * into c from public.corporate_accounts where id = q.company_id;
  select coalesce(sum(quantity * unit_minor), 0), coalesce(sum(line_total_minor), 0),
         jsonb_agg(jsonb_build_object('item_code', item_code, 'exam_tag', exam_tag, 'quantity', quantity, 'unit_minor', unit_minor,
                   'discount_percent', discount_percent, 'line_total_minor', line_total_minor,
                   'name_en', (select name_en from public.corporate_quotation_lines l where l.quotation_id = q.id and l.item_code = a.item_code),
                   'name_ar', (select name_ar from public.corporate_quotation_lines l where l.quotation_id = q.id and l.item_code = a.item_code)) order by id)
    into sub, net, lines from public.corporate_agreed_prices a where a.quotation_id = q.id;
  tax := round(net * q.tax_percent / 100);
  if net + tax <> q.total_minor then raise exception 'Agreed prices do not match the accepted quotation total'; end if;
  insert into public.corporate_invoices (invoice_no, request_id, quotation_id, po_id, company_id, bill_to, lines, currency, subtotal_minor,
      tax_percent, tax_minor, total_minor, issue_date, due_date, po_waiver_note, issued_by)
  values (public.q2c_next_no('invoice'), q.request_id, q.id, po.id, q.company_id,
      jsonb_build_object('company_name', c.company_name, 'reference', c.reference, 'tax_no', c.tax_no, 'registration_no', c.registration_no,
                         'address', c.address, 'city', c.city, 'country', c.country, 'billing_email', coalesce(c.billing_email, c.email),
                         'contact_name', c.contact_name, 'language', c.language),
      lines, q.currency, sub, q.tax_percent, tax, net + tax, tday, tday + q.payment_terms_days,
      case when po.id is null then left(btrim(p_po_waiver_note), 500) end, left(p_by, 200))
  returning * into inv;
  insert into public.corporate_erp_outbox (kind, doc_no, payload)
  values ('invoice', inv.invoice_no, jsonb_build_object('schema', 'omsaze-erp-invoice-v1', 'invoice_no', inv.invoice_no, 'issue_date', inv.issue_date,
          'due_date', inv.due_date, 'customer', inv.bill_to, 'currency', inv.currency, 'lines', inv.lines, 'subtotal_minor', inv.subtotal_minor,
          'discount_minor', inv.subtotal_minor - net, 'tax_percent', inv.tax_percent, 'tax_minor', inv.tax_minor, 'total_minor', inv.total_minor,
          'quotation', q.quote_no || '-R' || q.revision, 'po_number', po.po_number, 'service_request', (select reference from public.corporate_service_requests where id = q.request_id)));
  perform public.q2c_log('invoice', inv.invoice_no, 'issued', jsonb_build_object('total', inv.total_minor, 'currency', inv.currency, 'po', po.po_number, 'waiver', inv.po_waiver_note), p_by);
  return to_jsonb(inv);
end $$;

-- Record a payment against an invoice. Same (method, ref) twice = no change (duplicate bank line / callback).
-- When the invoice is fully paid the service request is marked paid and its seat balance opens (OMS-MND-261127-07).
create or replace function public.q2c_invoice_record_payment(p_invoice_no text, p_amount_minor bigint, p_method text, p_ref text, p_received_at timestamptz, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_invoices; pay public.corporate_invoice_payments; r public.corporate_service_requests; usd int; opened jsonb;
begin
  select * into inv from public.corporate_invoices where invoice_no = p_invoice_no for update;
  if inv.id is null then raise exception 'Unknown invoice'; end if;
  select * into pay from public.corporate_invoice_payments where method = p_method and payment_ref = btrim(p_ref);
  if pay.id is not null then
    if pay.invoice_id <> inv.id or pay.amount_minor <> p_amount_minor then raise exception 'Payment reference % is already used', p_ref; end if;
    return to_jsonb(inv) || jsonb_build_object('duplicate', true);
  end if;
  if inv.status in ('paid','void') then raise exception 'Invoice is %', inv.status; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Amount must be above zero'; end if;
  if inv.paid_minor + p_amount_minor > inv.total_minor then raise exception 'Payment is more than the outstanding amount (%)', inv.total_minor - inv.paid_minor; end if;
  if p_received_at is null or p_received_at > clock_timestamp() + interval '1 day' then raise exception 'Received date must not be in the future'; end if;
  insert into public.corporate_invoice_payments (invoice_id, amount_minor, currency, method, payment_ref, received_at, recorded_by)
  values (inv.id, p_amount_minor, inv.currency, p_method, btrim(p_ref), p_received_at, left(p_by, 200)) returning * into pay;
  update public.corporate_invoices set paid_minor = paid_minor + p_amount_minor,
         status = case when paid_minor + p_amount_minor = total_minor then 'paid' else 'partially_paid' end,
         paid_at = case when paid_minor + p_amount_minor = total_minor then clock_timestamp() end
   where id = inv.id returning * into inv;
  update public.corporate_invoice_reminders set status = 'cancelled' where invoice_id = inv.id and status in ('queued','failed') and inv.status = 'paid';
  insert into public.corporate_erp_outbox (kind, doc_no, payload)
  values ('payment', inv.invoice_no || '/' || pay.id, jsonb_build_object('schema', 'omsaze-erp-payment-v1', 'invoice_no', inv.invoice_no, 'amount_minor', pay.amount_minor,
          'currency', pay.currency, 'method', pay.method, 'payment_ref', pay.payment_ref, 'received_at', pay.received_at, 'invoice_status', inv.status));
  if inv.status = 'paid' then
    select * into r from public.corporate_service_requests where id = inv.request_id;
    if r.status = 'approved' then
      usd := case when inv.currency = 'USD' and inv.total_minor <= 100000000 then inv.total_minor end;
      opened := public.corporate_mark_request_paid(r.reference, p_by, 12, usd, inv.invoice_no);
    end if;
  end if;
  perform public.q2c_log('payment', inv.invoice_no, 'recorded', jsonb_build_object('amount', p_amount_minor, 'method', p_method, 'ref', p_ref, 'status', inv.status), p_by);
  return to_jsonb(inv) || jsonb_build_object('payment_id', pay.id, 'balance_opened', opened);
end $$;

create or replace function public.q2c_invoice_void(p_invoice_no text, p_reason text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_invoices;
begin
  select * into inv from public.corporate_invoices where invoice_no = p_invoice_no for update;
  if inv.id is null then raise exception 'Unknown invoice'; end if;
  if inv.paid_minor > 0 then raise exception 'Invoice has payments and cannot be voided'; end if;
  if inv.status = 'void' then raise exception 'Invoice is already void'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) = 0 then raise exception 'A reason is required'; end if;
  update public.corporate_invoices set status = 'void', void_reason = left(p_reason, 500), voided_by = left(p_by, 200), voided_at = clock_timestamp() where id = inv.id returning * into inv;
  update public.corporate_invoice_reminders set status = 'cancelled' where invoice_id = inv.id and status in ('queued','failed');
  insert into public.corporate_erp_outbox (kind, doc_no, payload) values ('invoice_void', inv.invoice_no, jsonb_build_object('schema', 'omsaze-erp-invoice-void-v1', 'invoice_no', inv.invoice_no, 'reason', inv.void_reason));
  perform public.q2c_log('invoice', inv.invoice_no, 'voided', jsonb_build_object('reason', p_reason), p_by);
  return to_jsonb(inv);
end $$;

-- ERP worker: claim rows (never two workers on one row), then acknowledge each. 5 attempts, then left failed for a person.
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

-- ---------------------------------------------------------------- 099 collections
create or replace view public.corporate_receivables with (security_invoker = true) as
  select i.invoice_no, i.company_id, i.bill_to ->> 'company_name' as company_name, i.currency, i.total_minor, i.paid_minor,
         i.total_minor - i.paid_minor as outstanding_minor, i.issue_date, i.due_date, i.status,
         greatest((clock_timestamp() at time zone 'Africa/Cairo')::date - i.due_date, 0) as days_overdue,
         case when (clock_timestamp() at time zone 'Africa/Cairo')::date <= i.due_date then 'current'
              when (clock_timestamp() at time zone 'Africa/Cairo')::date - i.due_date <= 30 then '1_30'
              when (clock_timestamp() at time zone 'Africa/Cairo')::date - i.due_date <= 60 then '31_60'
              when (clock_timestamp() at time zone 'Africa/Cairo')::date - i.due_date <= 90 then '61_90'
              else '90_plus' end as bucket,
         (select max(sent_at) from public.corporate_invoice_reminders m where m.invoice_id = i.id and m.status = 'sent') as last_reminder_at,
         (select jsonb_build_object('note', n.note, 'promised_date', n.promised_date, 'at', n.created_at) from public.corporate_collection_notes n
           where n.invoice_id = i.id order by n.id desc limit 1) as last_note
    from public.corporate_invoices i where i.status in ('issued','partially_paid');

create or replace function public.q2c_collections() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'totals', coalesce((select jsonb_object_agg(currency, t) from (
        select currency, jsonb_build_object('outstanding_minor', sum(outstanding_minor), 'overdue_minor', sum(outstanding_minor) filter (where days_overdue > 0),
               'invoices', count(*), 'buckets', jsonb_build_object(
                  'current', coalesce(sum(outstanding_minor) filter (where bucket = 'current'), 0), '1_30', coalesce(sum(outstanding_minor) filter (where bucket = '1_30'), 0),
                  '31_60', coalesce(sum(outstanding_minor) filter (where bucket = '31_60'), 0), '61_90', coalesce(sum(outstanding_minor) filter (where bucket = '61_90'), 0),
                  '90_plus', coalesce(sum(outstanding_minor) filter (where bucket = '90_plus'), 0))) t
          from public.corporate_receivables group by currency) z), '{}'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(r) order by r.days_overdue desc, r.due_date) from public.corporate_receivables r), '[]'::jsonb)) $$;

create or replace function public.q2c_collection_note(p_invoice_no text, p_note text, p_promised_date date, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_invoices; n public.corporate_collection_notes;
begin
  select * into inv from public.corporate_invoices where invoice_no = p_invoice_no;
  if inv.id is null then raise exception 'Unknown invoice'; end if;
  insert into public.corporate_collection_notes (invoice_id, note, promised_date, created_by) values (inv.id, btrim(p_note), p_promised_date, left(p_by, 200)) returning * into n;
  perform public.q2c_log('invoice', inv.invoice_no, 'collection_note', jsonb_build_object('promised_date', p_promised_date), p_by);
  return to_jsonb(n);
end $$;

-- ---------------------------------------------------------------- 100 overdue payment reminders
-- Stages by days from the due date: due_soon -3, overdue_1 +1, overdue_7 +7, overdue_14 +14, overdue_30 +30.
-- Only the latest stage that has come is queued; earlier missed stages are marked skipped (never a burst of mails).
create or replace function public.q2c_reminders_enqueue(p_today date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare t date := coalesce(p_today, (clock_timestamp() at time zone 'Africa/Cairo')::date); i record; st text; n int := 0;
        stages text[] := array['due_soon','overdue_1','overdue_7','overdue_14','overdue_30']; offs int[] := array[-3,1,7,14,30]; k int;
begin
  for i in select * from public.corporate_invoices where status in ('issued','partially_paid') and total_minor > paid_minor loop
    st := null;
    for k in 1..5 loop if t - i.due_date >= offs[k] then st := stages[k]; end if; end loop;
    continue when st is null;
    continue when exists (select 1 from public.corporate_invoice_reminders where invoice_id = i.id and stage = st);
    insert into public.corporate_invoice_reminders (invoice_id, stage, status)
    select i.id, s, 'skipped' from unnest(stages[1:array_position(stages, st) - 1]) s
     where not exists (select 1 from public.corporate_invoice_reminders where invoice_id = i.id and stage = s)
    on conflict do nothing;
    insert into public.corporate_invoice_reminders (invoice_id, stage) values (i.id, st) on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Claim reminders to send. A reminder whose invoice was paid or voided meanwhile is cancelled instead.
create or replace function public.q2c_reminder_claim(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb := '[]'::jsonb; m record;
begin
  update public.corporate_invoice_reminders r set status = 'cancelled'
    from public.corporate_invoices i where i.id = r.invoice_id and r.status in ('queued','failed') and (i.status in ('paid','void') or i.paid_minor >= i.total_minor);
  for m in
    with c as (select id from public.corporate_invoice_reminders
                where status = 'queued' or (status = 'failed' and attempts < 5) or (status = 'sending' and claimed_at < clock_timestamp() - interval '10 minutes' and attempts < 5)
                order by id limit greatest(least(p_limit, 100), 1) for update skip locked)
    update public.corporate_invoice_reminders r set status = 'sending', attempts = attempts + 1, claimed_at = clock_timestamp()
      from c where r.id = c.id returning r.*
  loop
    out := out || jsonb_build_array((select jsonb_build_object('reminder_id', m.id, 'stage', m.stage, 'attempt', m.attempts, 'invoice_no', i.invoice_no,
             'to', i.bill_to ->> 'billing_email', 'company_name', i.bill_to ->> 'company_name', 'language', coalesce(i.bill_to ->> 'language', 'en'),
             'currency', i.currency, 'outstanding_minor', i.total_minor - i.paid_minor, 'total_minor', i.total_minor, 'due_date', i.due_date)
           from public.corporate_invoices i where i.id = m.invoice_id));
  end loop;
  return out;
end $$;

create or replace function public.q2c_reminder_done(p_id bigint, p_ok boolean, p_provider_id text, p_error text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.corporate_invoice_reminders; inv text;
begin
  update public.corporate_invoice_reminders set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then clock_timestamp() end,
         provider_id = left(p_provider_id, 120), last_error = case when p_ok then null else left(p_error, 500) end
   where id = p_id and status = 'sending' returning * into m;
  if m.id is null then raise exception 'Reminder is not being sent'; end if;
  select invoice_no into inv from public.corporate_invoices where id = m.invoice_id;
  perform public.q2c_log('reminder', inv || '/' || m.stage, m.status, jsonb_build_object('attempt', m.attempts, 'provider_id', m.provider_id, 'error', m.last_error), 'reminder-worker');
  return to_jsonb(m);
end $$;

-- ---------------------------------------------------------------- 086 / 094 document data for the PDFs
create or replace function public.q2c_document(p_kind text, p_no text, p_revision int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q public.corporate_quotations; c public.corporate_accounts; inv public.corporate_invoices; r public.corporate_service_requests; po public.corporate_purchase_orders;
begin
  if p_kind = 'quotation' then
    select * into q from public.corporate_quotations where quote_no = p_no and (p_revision is null or revision = p_revision) order by revision desc limit 1;
    if q.id is null then raise exception 'Unknown quotation'; end if;
    select * into c from public.corporate_accounts where id = q.company_id;
    select * into r from public.corporate_service_requests where id = q.request_id;
    return jsonb_build_object('kind', 'quotation', 'quotation', public.q2c_quote_json(q), 'request', r.reference,
      'company', jsonb_build_object('company_name', c.company_name, 'reference', c.reference, 'tax_no', c.tax_no, 'address', c.address, 'city', c.city,
                                    'country', c.country, 'contact_name', c.contact_name, 'email', coalesce(c.billing_email, c.email), 'language', c.language),
      'agreed', (select jsonb_build_object('lock_hash', min(lock_hash), 'locked_at', min(locked_at)) from public.corporate_agreed_prices where quotation_id = q.id));
  elsif p_kind = 'invoice' then
    select * into inv from public.corporate_invoices where invoice_no = p_no;
    if inv.id is null then raise exception 'Unknown invoice'; end if;
    select * into q from public.corporate_quotations where id = inv.quotation_id;
    select * into po from public.corporate_purchase_orders where id = inv.po_id;
    return jsonb_build_object('kind', 'invoice', 'invoice', to_jsonb(inv), 'quotation', q.quote_no || '-R' || q.revision, 'po_number', po.po_number,
      'request', (select reference from public.corporate_service_requests where id = inv.request_id),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('amount_minor', amount_minor, 'method', method, 'ref', payment_ref, 'received_at', received_at) order by id)
                            from public.corporate_invoice_payments where invoice_id = inv.id), '[]'::jsonb));
  end if;
  raise exception 'Unknown document kind';
end $$;

-- Company may download only its own documents.
create or replace function public.corporate_document(p_token text, p_kind text, p_no text, p_revision int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); owner uuid; st text;
begin
  if p_kind = 'quotation' then
    select company_id, status into owner, st from public.corporate_quotations where quote_no = p_no and (p_revision is null or revision = p_revision) order by revision desc limit 1;
    if st = 'draft' then owner := null; end if;   -- drafts are internal
  elsif p_kind = 'invoice' then select company_id into owner from public.corporate_invoices where invoice_no = p_no;
  end if;
  if owner is distinct from cid then raise exception 'Unknown document'; end if;
  return public.q2c_document(p_kind, p_no, p_revision);
end $$;

-- ---------------------------------------------------------------- company portal view and admin overview
create or replace function public.corporate_q2c_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token);
begin
  return jsonb_build_object(
    'requests', coalesce((select jsonb_agg(jsonb_build_object('reference', r.reference, 'status', r.status,
        'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'side', m.side, 'kind', m.kind, 'reply_to', m.reply_to, 'body', m.body,
                               'proposal', m.proposal, 'at', m.created_at) order by m.id) from public.corporate_request_messages m where m.request_id = r.id), '[]'::jsonb),
        'quotations', coalesce((select jsonb_agg(public.q2c_quote_json(q) order by q.revision desc) from public.corporate_quotations q
                                  where q.request_id = r.id and q.status <> 'draft'), '[]'::jsonb),
        'purchase_orders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'po_number', p.po_number, 'po_date', p.po_date, 'amount_minor', p.amount_minor,
                               'currency', p.currency, 'status', p.status, 'checks', p.checks, 'review_note', p.review_note, 'file_name', p.file_name) order by p.id desc)
                               from public.corporate_purchase_orders p where p.request_id = r.id), '[]'::jsonb),
        'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_no', i.invoice_no, 'status', i.status, 'currency', i.currency, 'total_minor', i.total_minor,
                               'paid_minor', i.paid_minor, 'issue_date', i.issue_date, 'due_date', i.due_date) order by i.id desc)
                               from public.corporate_invoices i where i.request_id = r.id and i.status <> 'void'), '[]'::jsonb))
        order by r.created_at desc)
      from public.corporate_service_requests r where r.company_id = cid), '[]'::jsonb));
end $$;

create or replace function public.q2c_admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'requests', coalesce((select jsonb_agg(jsonb_build_object('reference', r.reference, 'company', c.company_name, 'status', r.status, 'total_qty', r.total_qty, 'created_at', r.created_at,
        'open_questions', (select count(*) from public.corporate_request_messages q where q.request_id = r.id and q.kind = 'question'
                             and not exists (select 1 from public.corporate_request_messages a where a.reply_to = q.id and a.kind = 'answer')),
        'quotation', (select public.q2c_quote_json(q) from public.corporate_quotations q where q.request_id = r.id order by q.revision desc limit 1),
        'messages', coalesce((select jsonb_agg(to_jsonb(m) - 'request_id' order by m.id) from public.corporate_request_messages m where m.request_id = r.id), '[]'::jsonb),
        'purchase_orders', coalesce((select jsonb_agg(to_jsonb(p) - 'company_id' order by p.id desc) from public.corporate_purchase_orders p where p.request_id = r.id), '[]'::jsonb),
        'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_no', i.invoice_no, 'status', i.status, 'currency', i.currency, 'total_minor', i.total_minor,
                     'paid_minor', i.paid_minor, 'due_date', i.due_date) order by i.id desc) from public.corporate_invoices i where i.request_id = r.id), '[]'::jsonb))
        order by r.created_at desc)
      from public.corporate_service_requests r join public.corporate_accounts c on c.id = r.company_id), '[]'::jsonb),
    'collections', public.q2c_collections(),
    'erp', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_erp_outbox group by status) z),
    'reminders', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_invoice_reminders group by status) z)) $$;

-- ---------------------------------------------------------------- security
alter table public.corporate_q2c_audit enable row level security;
alter table public.corporate_request_messages enable row level security;
alter table public.corporate_quotations enable row level security;
alter table public.corporate_quotation_lines enable row level security;
alter table public.corporate_agreed_prices enable row level security;
alter table public.corporate_purchase_orders enable row level security;
alter table public.corporate_doc_counters enable row level security;
alter table public.corporate_invoices enable row level security;
alter table public.corporate_invoice_payments enable row level security;
alter table public.corporate_erp_outbox enable row level security;
alter table public.corporate_collection_notes enable row level security;
alter table public.corporate_invoice_reminders enable row level security;
revoke all on public.corporate_q2c_audit, public.corporate_request_messages, public.corporate_quotations, public.corporate_quotation_lines,
  public.corporate_agreed_prices, public.corporate_purchase_orders, public.corporate_doc_counters, public.corporate_invoices,
  public.corporate_invoice_payments, public.corporate_erp_outbox, public.corporate_collection_notes, public.corporate_invoice_reminders,
  public.corporate_receivables from anon, authenticated;
grant select on public.corporate_q2c_audit, public.corporate_request_messages, public.corporate_quotations, public.corporate_quotation_lines,
  public.corporate_agreed_prices, public.corporate_purchase_orders, public.corporate_invoices, public.corporate_invoice_payments,
  public.corporate_erp_outbox, public.corporate_collection_notes, public.corporate_invoice_reminders, public.corporate_receivables to service_role;

do $$ declare f text; begin
  -- internal helpers and admin functions: service_role only (lesson 27 Nov: revoke from public also drops service_role)
  foreach f in array array[
    'q2c_log(text,text,text,jsonb,text)', 'q2c_item_exam_tag(text)', 'q2c_request(text,boolean)', 'q2c_latest(text,boolean)', 'q2c_recalc(bigint)',
    'q2c_quote_json(public.corporate_quotations)', 'q2c_price_line(uuid,text,int,text,bigint,numeric)', 'q2c_fill_lines(public.corporate_quotations,jsonb,jsonb)',
    'q2c_clarification_ask(text,text,text)', 'q2c_quote_create(text,jsonb,text)', 'q2c_quote_revise(text,jsonb,text)', 'q2c_quote_send(text,text)',
    'q2c_quote_withdraw(text,text,text)', 'q2c_counter_respond(text,text,text,text)', 'q2c_expire_quotations()', 'q2c_po_review(bigint,text,text,text,boolean)',
    'q2c_next_no(text)', 'q2c_invoice_issue(text,text,text)', 'q2c_invoice_record_payment(text,bigint,text,text,timestamptz,text)', 'q2c_invoice_void(text,text,text)',
    'q2c_erp_claim(int)', 'q2c_erp_done(bigint,boolean,text,text)', 'q2c_collections()', 'q2c_collection_note(text,text,date,text)',
    'q2c_reminders_enqueue(date)', 'q2c_reminder_claim(int)', 'q2c_reminder_done(bigint,boolean,text,text)', 'q2c_document(text,text,int)',
    'q2c_admin_overview()', 'corporate_po_submit(text,text,jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- company-side functions: the session token is the permission (same as corporate_portal)
  foreach f in array array[
    'corporate_clarification_answer(text,text,bigint,text)', 'corporate_quote_counter(text,text,jsonb)', 'corporate_quote_accept(text,text,int,text,text)',
    'corporate_quote_decline(text,text,int,text)', 'corporate_document(text,text,text,int)', 'corporate_q2c_view(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- the edge function needs the company id for the PO storage folder (po/<company id>/...): service_role only
grant execute on function public.corporate_company_for_token(text) to service_role;

select 'OMS-DEV-084..100 quote-to-cash applied' as result,
       (select count(*) from pg_proc where proname like 'q2c\_%' or proname in ('corporate_clarification_answer','corporate_quote_counter','corporate_quote_accept',
          'corporate_quote_decline','corporate_po_submit','corporate_document','corporate_q2c_view')) as functions;
commit;
