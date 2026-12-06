-- RECOVERED 2026-12-01 from omsaze-staging supabase_migrations.schema_migrations (version 20261127213807).
-- Author: Codex, applied 27 Nov 2026 21:38Z. ALREADY APPLIED on omsaze-staging. DO NOT RUN AGAIN. Statements verbatim.

create type erp.quotation_status as enum ('DRAFT','SENT','ACCEPTED','REJECTED','EXPIRED','SUPERSEDED');
create type erp.sales_order_status as enum ('DRAFT','CONFIRMED','IN_PROGRESS','DELIVERED','CLOSED','CANCELLED');
create type erp.purchase_request_status as enum ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED','CONVERTED');
create type erp.purchase_order_status as enum ('DRAFT','ISSUED','ACKNOWLEDGED','PART_RECEIVED','RECEIVED','CLOSED','CANCELLED');
create type erp.goods_receipt_status as enum ('DRAFT','ACCEPTED','REJECTED');
create type erp.supplier_invoice_status as enum ('DRAFT','RECEIVED','APPROVED','PART_PAID','PAID','DISPUTED','VOID');
create type erp.employee_status as enum ('ACTIVE','ON_LEAVE','SUSPENDED','TERMINATED');
create type erp.payroll_run_status as enum ('DRAFT','REVIEW','APPROVED','POSTED','PAID','VOID');

create table erp.quotation (
  id uuid primary key default gen_random_uuid(),
  quotation_number text not null unique,
  service_request_id uuid not null references erp.service_request(id),
  revision_no integer not null check (revision_no > 0),
  status erp.quotation_status not null default 'DRAFT',
  issue_date date,
  expiry_date date,
  total_amount numeric(18,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'EGP',
  estimated_direct_cost numeric(18,2) not null default 0 check (estimated_direct_cost >= 0),
  estimated_processing_fee numeric(18,2) not null default 0 check (estimated_processing_fee >= 0),
  estimated_overhead numeric(18,2) not null default 0 check (estimated_overhead >= 0),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (service_request_id, revision_no)
);

create table erp.sales_order (
  id uuid primary key default gen_random_uuid(),
  sales_order_number text not null unique,
  customer_id uuid not null references erp.customer(id),
  service_request_id uuid references erp.service_request(id),
  quotation_id uuid unique references erp.quotation(id),
  status erp.sales_order_status not null default 'DRAFT',
  customer_po_number text,
  order_date date not null default current_date,
  total_amount numeric(18,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'EGP',
  created_at timestamptz not null default now()
);

create table erp.supplier (
  id uuid primary key default gen_random_uuid(),
  external_supplier_id text unique,
  legal_name text not null,
  email text,
  phone text,
  tax_registration_number text,
  status text not null default 'ACTIVE' check (status in ('PROSPECT','ACTIVE','ON_HOLD','INACTIVE')),
  created_at timestamptz not null default now()
);

create table erp.purchase_request (
  id uuid primary key default gen_random_uuid(),
  request_number text not null unique,
  requesting_cost_center_code text references erp.cost_center(code),
  service_request_id uuid references erp.service_request(id),
  title text not null,
  status erp.purchase_request_status not null default 'DRAFT',
  requested_amount numeric(18,2) check (requested_amount >= 0),
  currency_code char(3) not null default 'EGP',
  requested_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table erp.purchase_order (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique,
  supplier_id uuid not null references erp.supplier(id),
  purchase_request_id uuid references erp.purchase_request(id),
  status erp.purchase_order_status not null default 'DRAFT',
  order_date date not null default current_date,
  total_amount numeric(18,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'EGP',
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table erp.goods_receipt (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  purchase_order_id uuid not null references erp.purchase_order(id),
  status erp.goods_receipt_status not null default 'DRAFT',
  receipt_date date not null default current_date,
  accepted_by uuid,
  accepted_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create table erp.supplier_invoice (
  id uuid primary key default gen_random_uuid(),
  supplier_invoice_number text not null,
  supplier_id uuid not null references erp.supplier(id),
  purchase_order_id uuid references erp.purchase_order(id),
  goods_receipt_id uuid references erp.goods_receipt(id),
  status erp.supplier_invoice_status not null default 'DRAFT',
  invoice_date date,
  due_date date,
  total_amount numeric(18,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'EGP',
  created_at timestamptz not null default now(),
  unique (supplier_id, supplier_invoice_number)
);

create table erp.department (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  cost_center_code text references erp.cost_center(code),
  active boolean not null default true
);

create table erp.job_position (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  department_id uuid references erp.department(id),
  active boolean not null default true
);

create table erp.employee (
  id uuid primary key default gen_random_uuid(),
  employee_number text not null unique,
  full_name text not null,
  work_email text unique,
  department_id uuid references erp.department(id),
  job_position_id uuid references erp.job_position(id),
  cost_center_code text references erp.cost_center(code),
  status erp.employee_status not null default 'ACTIVE',
  join_date date,
  termination_date date,
  created_at timestamptz not null default now()
);

create table erp.employee_compensation (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references erp.employee(id),
  effective_from date not null,
  effective_to date,
  gross_monthly_amount numeric(18,2) not null check (gross_monthly_amount >= 0),
  currency_code char(3) not null default 'EGP',
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from),
  unique (employee_id, effective_from)
);

create table erp.payroll_period (
  id uuid primary key default gen_random_uuid(),
  period_code text not null unique,
  start_date date not null,
  end_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','CLOSED')),
  check (end_date >= start_date)
);

create table erp.payroll_run (
  id uuid primary key default gen_random_uuid(),
  run_number text not null unique,
  payroll_period_id uuid not null references erp.payroll_period(id),
  status erp.payroll_run_status not null default 'DRAFT',
  total_gross numeric(18,2) not null default 0 check (total_gross >= 0),
  total_deductions numeric(18,2) not null default 0 check (total_deductions >= 0),
  total_net numeric(18,2) not null default 0 check (total_net >= 0),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

alter table erp.quotation enable row level security;
alter table erp.sales_order enable row level security;
alter table erp.supplier enable row level security;
alter table erp.purchase_request enable row level security;
alter table erp.purchase_order enable row level security;
alter table erp.goods_receipt enable row level security;
alter table erp.supplier_invoice enable row level security;
alter table erp.department enable row level security;
alter table erp.job_position enable row level security;
alter table erp.employee enable row level security;
alter table erp.employee_compensation enable row level security;
alter table erp.payroll_period enable row level security;
alter table erp.payroll_run enable row level security;
revoke all on all tables in schema erp from public, anon, authenticated;
