-- RECOVERED 2026-12-01 from omsaze-staging supabase_migrations.schema_migrations (version 20261127213112).
-- Author: Codex, applied 27 Nov 2026 21:31Z. ALREADY APPLIED on omsaze-staging. DO NOT RUN AGAIN. Statements verbatim.

create table erp.business_unit (
  code erp.business_unit_code primary key,
  name text not null,
  active boolean not null default true
);

create table erp.gl_account (
  code text primary key check (code ~ '^[0-9]{6}$'),
  name text not null,
  account_class text not null check (account_class in ('ASSET','LIABILITY','EQUITY','REVENUE','DIRECT_COST','OPERATING_EXPENSE','OTHER','TAX')),
  posting_allowed boolean not null default true,
  active boolean not null default true
);

create table erp.profit_center (
  code text primary key,
  name text not null,
  business_unit erp.business_unit_code not null references erp.business_unit(code),
  active boolean not null default true
);

create table erp.cost_center (
  code text primary key,
  name text not null,
  business_unit erp.business_unit_code not null references erp.business_unit(code),
  active boolean not null default true
);

alter table erp.business_unit enable row level security;
alter table erp.gl_account enable row level security;
alter table erp.profit_center enable row level security;
alter table erp.cost_center enable row level security;
revoke all on all tables in schema erp from public, anon, authenticated;

create or replace function erp.prevent_posted_journal_mutation()
returns trigger language plpgsql security invoker set search_path = erp, pg_temp as $$
begin
  if tg_table_name = 'journal_entry' and old.status in ('POSTED','REVERSED') then
    raise exception 'Posted or reversed journals are immutable; create a reversal instead';
  end if;
  if tg_table_name = 'journal_line' and exists (
    select 1 from erp.journal_entry j
    where j.id = old.journal_entry_id and j.status in ('POSTED','REVERSED')
  ) then
    raise exception 'Lines on posted or reversed journals are immutable';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create or replace function erp.validate_journal_posting()
returns trigger language plpgsql security invoker set search_path = erp, pg_temp as $$
begin
  if new.status = 'POSTED' and old.status <> 'POSTED' then
    perform erp.assert_journal_balanced(new.id);
    new.posted_at := coalesce(new.posted_at, now());
  end if;
  return new;
end;
$$;

create trigger journal_entry_immutable
before update or delete on erp.journal_entry
for each row execute function erp.prevent_posted_journal_mutation();

create trigger journal_line_immutable
before update or delete on erp.journal_line
for each row execute function erp.prevent_posted_journal_mutation();

create trigger journal_entry_posting_validation
before update of status on erp.journal_entry
for each row execute function erp.validate_journal_posting();

revoke all on function erp.prevent_posted_journal_mutation() from public, anon, authenticated;
revoke all on function erp.validate_journal_posting() from public, anon, authenticated;

insert into erp.business_unit (code, name) values
  ('ERP_ADVISORY','ERP Advisory'),
  ('ACADEMY','Academy'),
  ('MINDPROOF_ASSESSMENT','MindProof Assessment'),
  ('ENGINEERING','Engineering'),
  ('DIGITAL_SERVICES','Digital Services'),
  ('BUSINESS_ADVISORY','Business Advisory'),
  ('CORPORATE_SHARED','Corporate Shared Services')
on conflict (code) do nothing;

insert into erp.profit_center (code, name, business_unit) values
  ('PC-100','ERP Advisory','ERP_ADVISORY'),
  ('PC-200','Academy','ACADEMY'),
  ('PC-300','MindProof Assessment','MINDPROOF_ASSESSMENT'),
  ('PC-400','Engineering','ENGINEERING'),
  ('PC-500','Digital Services','DIGITAL_SERVICES'),
  ('PC-600','Business Advisory','BUSINESS_ADVISORY')
on conflict (code) do nothing;

insert into erp.cost_center (code, name, business_unit) values
  ('CC-100','ERP Advisory Delivery','ERP_ADVISORY'),
  ('CC-200','Academy Delivery','ACADEMY'),
  ('CC-300','MindProof Operations','MINDPROOF_ASSESSMENT'),
  ('CC-400','Engineering Delivery','ENGINEERING'),
  ('CC-500','Digital Services Delivery','DIGITAL_SERVICES'),
  ('CC-600','Business Advisory Delivery','BUSINESS_ADVISORY'),
  ('CC-900','Corporate Shared Services','CORPORATE_SHARED')
on conflict (code) do nothing;

insert into erp.gl_account (code, name, account_class, posting_allowed) values
  ('111000','Bank','ASSET',true),
  ('112100','Paymob Clearing','ASSET',true),
  ('113000','Accounts Receivable','ASSET',true),
  ('221000','Deferred Revenue','LIABILITY',true),
  ('410000','ERP Advisory Group','REVENUE',false),
  ('420000','Academy Group','REVENUE',false),
  ('430000','MindProof Assessment Group','REVENUE',false),
  ('431001','Junior Reasoning Revenue','REVENUE',true),
  ('431002','Junior Cognitive Revenue','REVENUE',true),
  ('431003','University Reasoning Revenue','REVENUE',true),
  ('431004','University Cognitive Revenue','REVENUE',true),
  ('431005','Manager Reasoning Revenue','REVENUE',true),
  ('431006','Manager Cognitive Revenue','REVENUE',true),
  ('431007','Senior Manager Reasoning Revenue','REVENUE',true),
  ('431008','Senior Manager Cognitive Revenue','REVENUE',true),
  ('431009','C Level Reasoning Revenue','REVENUE',true),
  ('431010','C Level Cognitive Revenue','REVENUE',true),
  ('611200','Gateway Processing Expense','OPERATING_EXPENSE',true)
on conflict (code) do nothing;

insert into erp.product (product_code, name, business_unit, revenue_gl_code, deferred_revenue_gl_code) values
  ('MP-JR-R','Junior Reasoning','MINDPROOF_ASSESSMENT','431001','221000'),
  ('MP-JR-C','Junior Cognitive','MINDPROOF_ASSESSMENT','431002','221000'),
  ('MP-UN-R','University Reasoning','MINDPROOF_ASSESSMENT','431003','221000'),
  ('MP-UN-C','University Cognitive','MINDPROOF_ASSESSMENT','431004','221000'),
  ('MP-MG-R','Manager Reasoning','MINDPROOF_ASSESSMENT','431005','221000'),
  ('MP-MG-C','Manager Cognitive','MINDPROOF_ASSESSMENT','431006','221000'),
  ('MP-SM-R','Senior Manager Reasoning','MINDPROOF_ASSESSMENT','431007','221000'),
  ('MP-SM-C','Senior Manager Cognitive','MINDPROOF_ASSESSMENT','431008','221000'),
  ('MP-CL-R','C Level Reasoning','MINDPROOF_ASSESSMENT','431009','221000'),
  ('MP-CL-C','C Level Cognitive','MINDPROOF_ASSESSMENT','431010','221000')
on conflict (product_code) do nothing;
