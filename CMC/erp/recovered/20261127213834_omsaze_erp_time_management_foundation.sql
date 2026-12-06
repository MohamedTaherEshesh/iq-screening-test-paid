-- RECOVERED 2026-12-01 from omsaze-staging supabase_migrations.schema_migrations (version 20261127213834).
-- Author: Codex, applied 27 Nov 2026 21:38Z. ALREADY APPLIED on omsaze-staging. DO NOT RUN AGAIN. Statements verbatim.

create type erp.project_status as enum ('DRAFT','ACTIVE','ON_HOLD','CLOSED','CANCELLED');
create type erp.timesheet_status as enum ('DRAFT','SUBMITTED','APPROVED','REJECTED','LOCKED');

create table erp.project (
  id uuid primary key default gen_random_uuid(),
  project_code text not null unique,
  name text not null,
  customer_id uuid references erp.customer(id),
  service_request_id uuid references erp.service_request(id),
  business_unit erp.business_unit_code not null,
  profit_center_code text references erp.profit_center(code),
  cost_center_code text references erp.cost_center(code),
  status erp.project_status not null default 'DRAFT',
  start_date date,
  end_date date,
  budget_amount numeric(18,2) check (budget_amount >= 0),
  currency_code char(3) not null default 'EGP',
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table erp.project_task (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references erp.project(id) on delete restrict,
  task_code text not null,
  name text not null,
  active boolean not null default true,
  unique (project_id, task_code)
);

create table erp.timesheet (
  id uuid primary key default gen_random_uuid(),
  timesheet_number text not null unique,
  employee_id uuid not null references erp.employee(id),
  week_start_date date not null,
  status erp.timesheet_status not null default 'DRAFT',
  submitted_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (employee_id, week_start_date)
);

create table erp.time_entry (
  id uuid primary key default gen_random_uuid(),
  timesheet_id uuid not null references erp.timesheet(id) on delete cascade,
  work_date date not null,
  project_id uuid references erp.project(id),
  project_task_id uuid references erp.project_task(id),
  cost_center_code text references erp.cost_center(code),
  hours numeric(5,2) not null check (hours > 0 and hours <= 24),
  billable boolean not null default false,
  description text not null,
  created_at timestamptz not null default now()
);

alter table erp.project enable row level security;
alter table erp.project_task enable row level security;
alter table erp.timesheet enable row level security;
alter table erp.time_entry enable row level security;
revoke all on all tables in schema erp from public, anon, authenticated;
