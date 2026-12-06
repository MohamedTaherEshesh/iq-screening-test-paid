-- RECOVERED 2026-12-01 from omsaze-staging supabase_migrations.schema_migrations (version 20261127212934).
-- Author: Codex, applied 27 Nov 2026 21:29Z. ALREADY APPLIED on omsaze-staging. DO NOT RUN AGAIN.
-- Kept outside supabase/migrations on purpose so no CLI push re-applies it. Statements below are verbatim.

-- OMSAZE ERP foundation. Apply only to an isolated project/environment.
-- Financial data lives in a non-exposed schema; no browser client receives write access.

create schema if not exists erp;
revoke all on schema erp from public, anon, authenticated;

create extension if not exists pgcrypto;

create type erp.business_unit_code as enum ('ERP_ADVISORY','ACADEMY','MINDPROOF_ASSESSMENT','ENGINEERING','DIGITAL_SERVICES','BUSINESS_ADVISORY','CORPORATE_SHARED');
create type erp.service_request_status as enum ('DRAFT','SUBMITTED','QUALIFIED','COSTING','QUOTED','NEGOTIATING','APPROVED','LOST','ON_HOLD','CLOSED');
create type erp.assessment_order_status as enum ('CREATED','EXAM_STARTED','EXAM_COMPLETED','PAYMENT_PENDING','PAYMENT_AUTHORIZED','PAID','PAYMENT_FAILED','PAYMENT_EXPIRED','PAYMENT_REFUNDED','REPORT_READY','DELIVERED','CLOSED');
create type erp.invoice_status as enum ('DRAFT','ISSUED','PART_PAID','PAID','VOID','OVERDUE');
create type erp.journal_status as enum ('DRAFT','POSTED','REVERSED');

create table erp.customer (
  id uuid primary key default gen_random_uuid(),
  external_crm_id text unique,
  legal_name text not null,
  email text,
  phone text,
  tax_registration_number text,
  status text not null default 'ACTIVE' check (status in ('PROSPECT','ACTIVE','ON_HOLD','INACTIVE')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table erp.product (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  name text not null,
  business_unit erp.business_unit_code not null,
  revenue_gl_code text not null,
  deferred_revenue_gl_code text not null,
  tax_code text not null default 'STANDARD',
  active boolean not null default true
);

create table erp.service_request (
  id uuid primary key default gen_random_uuid(),
  external_crm_id text unique,
  customer_id uuid not null references erp.customer(id),
  business_unit erp.business_unit_code not null,
  title text not null,
  status erp.service_request_status not null default 'DRAFT',
  estimated_value numeric(18,2),
  currency_code char(3) not null default 'EGP',
  owner_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table erp.assessment_order (
  id uuid primary key default gen_random_uuid(),
  external_submission_id text not null unique,
  customer_id uuid references erp.customer(id),
  candidate_email text not null,
  product_id uuid not null references erp.product(id),
  status erp.assessment_order_status not null default 'CREATED',
  amount numeric(18,2) not null check (amount >= 0),
  currency_code char(3) not null default 'EGP',
  paymob_order_id text unique,
  paid_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table erp.invoice (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  customer_id uuid not null references erp.customer(id),
  service_request_id uuid references erp.service_request(id),
  assessment_order_id uuid unique references erp.assessment_order(id),
  status erp.invoice_status not null default 'DRAFT',
  issue_date date,
  due_date date,
  total_amount numeric(18,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'EGP',
  created_at timestamptz not null default now()
);

create table erp.payment_event (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('PAYMOB','BANK','CASH','MANUAL')),
  provider_event_id text not null,
  provider_transaction_id text,
  assessment_order_id uuid references erp.assessment_order(id),
  invoice_id uuid references erp.invoice(id),
  event_type text not null,
  amount numeric(18,2),
  currency_code char(3),
  received_at timestamptz not null default now(),
  payload jsonb not null,
  verified boolean not null default false,
  unique (provider, provider_event_id)
);

create table erp.journal_entry (
  id uuid primary key default gen_random_uuid(),
  journal_number text not null unique,
  status erp.journal_status not null default 'DRAFT',
  posting_date date not null,
  source_type text not null,
  source_id uuid,
  reversal_of_id uuid unique references erp.journal_entry(id),
  description text not null,
  created_at timestamptz not null default now(),
  posted_at timestamptz,
  posted_by uuid
);

create table erp.journal_line (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references erp.journal_entry(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  gl_code text not null,
  debit numeric(18,2) not null default 0 check (debit >= 0),
  credit numeric(18,2) not null default 0 check (credit >= 0),
  business_unit erp.business_unit_code,
  profit_center_code text,
  cost_center_code text,
  product_id uuid references erp.product(id),
  customer_id uuid references erp.customer(id),
  project_code text,
  sales_channel text,
  check ((debit = 0) <> (credit = 0)),
  unique (journal_entry_id, line_no)
);

create table erp.status_history (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('SERVICE_REQUEST','ASSESSMENT_ORDER','INVOICE','PAYMENT','JOURNAL')),
  entity_id uuid not null,
  previous_status text,
  new_status text not null,
  reason text,
  source text not null check (source in ('CRM','ASSESSMENT','PAYMOB_WEBHOOK','ERP','MANUAL')),
  actor_id uuid,
  occurred_at timestamptz not null default now()
);

create table erp.integration_outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  aggregate_type text not null,
  aggregate_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'PENDING' check (status in ('PENDING','PROCESSING','DELIVERED','FAILED','DEAD_LETTER')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

-- Application roles connect through a server-side integration only. RLS is defense in depth.
alter table erp.customer enable row level security;
alter table erp.product enable row level security;
alter table erp.service_request enable row level security;
alter table erp.assessment_order enable row level security;
alter table erp.invoice enable row level security;
alter table erp.payment_event enable row level security;
alter table erp.journal_entry enable row level security;
alter table erp.journal_line enable row level security;
alter table erp.status_history enable row level security;
alter table erp.integration_outbox enable row level security;
revoke all on all tables in schema erp from public, anon, authenticated;

-- Posting gate: application must verify this before changing a journal to POSTED.
create or replace function erp.assert_journal_balanced(p_journal_id uuid)
returns void language plpgsql security invoker set search_path = erp, pg_temp as $$
declare v_debit numeric(18,2); v_credit numeric(18,2);
begin
  select coalesce(sum(debit),0), coalesce(sum(credit),0)
    into v_debit, v_credit from erp.journal_line where journal_entry_id = p_journal_id;
  if v_debit = 0 or v_debit <> v_credit then
    raise exception 'Journal % is not balanced (debit %, credit %)', p_journal_id, v_debit, v_credit;
  end if;
end;
$$;
revoke all on function erp.assert_journal_balanced(uuid) from public, anon, authenticated;
