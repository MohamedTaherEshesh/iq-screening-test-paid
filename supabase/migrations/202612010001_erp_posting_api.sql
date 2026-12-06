-- OMS-ERP-261201-01: server access to the Codex ERP foundation (schema erp) + General Ledger posting API.
-- Prerequisite: recovered migrations CMC/erp/recovered/20261127212934..213834 (already applied on omsaze-staging 27 Nov).
-- What it does:
--   1. Lets service_role (edge functions only) read/write the erp schema. Browser roles (anon, authenticated) stay locked out.
--      The erp schema is NOT added to the API's exposed schemas; access is only through the public.erp_* functions below.
--   2. Journal numbering (JE-YYYY-000001), one posting per source document (idempotent), GL/profit/cost centre validation,
--      business unit derived from the profit centre, reversal by a new journal (posted journals stay immutable).
--   3. Trial balance for a period (base for P&L, balance sheet and cash flow).
-- Nothing in this file moves money, sends email or changes any existing public table.
-- Rollback: 202612010001_rollback.sql
begin;

grant usage on schema erp to service_role;
grant select, insert, update on all tables in schema erp to service_role;
grant usage on all sequences in schema erp to service_role;
grant execute on function erp.assert_journal_balanced(uuid) to service_role;

-- DEFECT FIX (found 6 Dec 2026 by this test): the Codex trigger function (20261127213112) evaluates
-- old.journal_entry_id in one boolean expression even when fired on erp.journal_entry, which has no such column,
-- so EVERY update of a journal (including DRAFT -> POSTED) fails on omsaze-staging today. Same rules, split IFs.
create or replace function erp.prevent_posted_journal_mutation()
returns trigger language plpgsql security invoker set search_path = erp, pg_temp as $$
begin
  if tg_table_name = 'journal_entry' then
    if old.status in ('POSTED','REVERSED') then
      raise exception 'Posted or reversed journals are immutable; create a reversal instead';
    end if;
  elsif tg_table_name = 'journal_line' then
    if exists (select 1 from erp.journal_entry j where j.id = old.journal_entry_id and j.status in ('POSTED','REVERSED')) then
      raise exception 'Lines on posted or reversed journals are immutable';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function erp.prevent_posted_journal_mutation() from public, anon, authenticated;

create table if not exists erp.doc_counter (
  kind text not null, year int not null, last_no int not null default 0, primary key (kind, year)
);
alter table erp.doc_counter enable row level security;
revoke all on erp.doc_counter from public, anon, authenticated;
grant select, insert, update on erp.doc_counter to service_role;

-- one live (non-reversal) journal per source document: a retried webhook cannot post twice
create unique index if not exists journal_entry_one_per_source
  on erp.journal_entry (source_type, source_id) where source_id is not null and reversal_of_id is null;

create or replace function erp.next_doc_no(p_kind text, p_date date)
returns text language plpgsql security invoker set search_path = erp, pg_temp as $$
declare n int; y int := extract(year from p_date)::int;
begin
  insert into erp.doc_counter (kind, year, last_no) values (p_kind, y, 1)
  on conflict (kind, year) do update set last_no = erp.doc_counter.last_no + 1
  returning last_no into n;
  return p_kind || '-' || y || '-' || lpad(n::text, 6, '0');
end $$;

-- p = { posting_date, source_type, source_id (uuid, optional), description,
--       lines: [ { gl_code, debit | credit, profit_center_code?, cost_center_code?, business_unit?, product_code?,
--                  customer_id?, project_code?, sales_channel? } ] }
-- Returns { journal_number, journal_id, duplicate }.
create or replace function public.erp_post_journal(p jsonb, p_by uuid default null)
returns jsonb language plpgsql security definer set search_path = erp, pg_temp as $$
declare
  v_date date := coalesce((p ->> 'posting_date')::date, (clock_timestamp() at time zone 'Africa/Cairo')::date);
  v_src_type text := nullif(btrim(p ->> 'source_type'), '');
  v_src_id uuid := nullif(p ->> 'source_id', '')::uuid;
  v_desc text := nullif(btrim(p ->> 'description'), '');
  v_existing erp.journal_entry;
  v_id uuid; v_no text; l jsonb; i int := 0;
  v_debit numeric(18,2); v_credit numeric(18,2);
  v_gl erp.gl_account; v_pc erp.profit_center; v_cc erp.cost_center; v_bu erp.business_unit_code; v_prod uuid;
begin
  if v_src_type is null or v_desc is null then raise exception 'source_type and description are required'; end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') < 2 then
    raise exception 'A journal needs at least two lines';
  end if;
  if v_src_id is not null then
    select * into v_existing from erp.journal_entry
     where source_type = v_src_type and source_id = v_src_id and reversal_of_id is null;
    if found then
      return jsonb_build_object('journal_number', v_existing.journal_number, 'journal_id', v_existing.id, 'duplicate', true);
    end if;
  end if;

  v_no := erp.next_doc_no('JE', v_date);
  insert into erp.journal_entry (journal_number, posting_date, source_type, source_id, description)
  values (v_no, v_date, left(v_src_type, 60), v_src_id, left(v_desc, 500)) returning id into v_id;

  for l in select * from jsonb_array_elements(p -> 'lines') loop
    i := i + 1;
    v_debit := coalesce((l ->> 'debit')::numeric, 0);
    v_credit := coalesce((l ->> 'credit')::numeric, 0);
    if v_debit < 0 or v_credit < 0 or (v_debit = 0) = (v_credit = 0) then
      raise exception 'Line %: exactly one of debit or credit must be a positive amount', i;
    end if;
    if v_debit <> round(v_debit, 2) or v_credit <> round(v_credit, 2) then
      raise exception 'Line %: amounts have at most 2 decimals', i;
    end if;
    select * into v_gl from erp.gl_account where code = l ->> 'gl_code';
    if not found or not v_gl.active then raise exception 'Line %: unknown or inactive GL account %', i, l ->> 'gl_code'; end if;
    if not v_gl.posting_allowed then raise exception 'Line %: GL account % is a group account (no posting)', i, v_gl.code; end if;
    v_bu := nullif(l ->> 'business_unit', '')::erp.business_unit_code;
    v_pc := null; v_cc := null; v_prod := null;
    if l ? 'profit_center_code' then
      select * into v_pc from erp.profit_center where code = l ->> 'profit_center_code' and active;
      if not found then raise exception 'Line %: unknown profit centre %', i, l ->> 'profit_center_code'; end if;
      if v_bu is not null and v_bu <> v_pc.business_unit then raise exception 'Line %: profit centre % is not in business unit %', i, v_pc.code, v_bu; end if;
      v_bu := v_pc.business_unit;
    end if;
    if l ? 'cost_center_code' then
      select * into v_cc from erp.cost_center where code = l ->> 'cost_center_code' and active;
      if not found then raise exception 'Line %: unknown cost centre %', i, l ->> 'cost_center_code'; end if;
      v_bu := coalesce(v_bu, v_cc.business_unit);
    end if;
    if v_gl.account_class in ('REVENUE','DIRECT_COST') and v_pc.code is null then
      raise exception 'Line %: revenue and direct cost lines need a profit centre', i;
    end if;
    if v_gl.account_class = 'OPERATING_EXPENSE' and v_cc.code is null then
      raise exception 'Line %: expense lines need a cost centre', i;
    end if;
    if l ? 'product_code' then
      select id into v_prod from erp.product where product_code = l ->> 'product_code';
      if not found then raise exception 'Line %: unknown product %', i, l ->> 'product_code'; end if;
    end if;
    insert into erp.journal_line (journal_entry_id, line_no, gl_code, debit, credit, business_unit, profit_center_code,
                                  cost_center_code, product_id, customer_id, project_code, sales_channel)
    values (v_id, i, v_gl.code, v_debit, v_credit, v_bu, v_pc.code, v_cc.code, v_prod,
            nullif(l ->> 'customer_id', '')::uuid, left(l ->> 'project_code', 60), left(l ->> 'sales_channel', 60));
  end loop;

  -- the Codex trigger erp.validate_journal_posting() refuses an unbalanced journal here
  update erp.journal_entry set status = 'POSTED', posted_by = p_by where id = v_id;
  insert into erp.status_history (entity_type, entity_id, previous_status, new_status, source, actor_id)
  values ('JOURNAL', v_id, 'DRAFT', 'POSTED', 'ERP', p_by);
  return jsonb_build_object('journal_number', v_no, 'journal_id', v_id, 'duplicate', false);
end $$;

-- Reverses a posted journal with a new journal (debit and credit swapped). The original stays POSTED and unchanged.
create or replace function public.erp_reverse_journal(p_journal_number text, p_reason text, p_date date default null, p_by uuid default null)
returns jsonb language plpgsql security definer set search_path = erp, pg_temp as $$
declare o erp.journal_entry; v_id uuid; v_no text; v_date date;
begin
  if nullif(btrim(p_reason), '') is null then raise exception 'A reversal needs a reason'; end if;
  select * into o from erp.journal_entry where journal_number = p_journal_number for update;
  if not found then raise exception 'Journal % not found', p_journal_number; end if;
  if o.status <> 'POSTED' then raise exception 'Only posted journals can be reversed'; end if;
  if o.reversal_of_id is not null then raise exception 'A reversal journal cannot be reversed; post a new journal instead'; end if;
  if exists (select 1 from erp.journal_entry where reversal_of_id = o.id) then raise exception 'Journal % is already reversed', p_journal_number; end if;
  v_date := coalesce(p_date, (clock_timestamp() at time zone 'Africa/Cairo')::date);
  if v_date < o.posting_date then raise exception 'Reversal date cannot be before the original posting date'; end if;
  v_no := erp.next_doc_no('JE', v_date);
  insert into erp.journal_entry (journal_number, posting_date, source_type, source_id, reversal_of_id, description)
  values (v_no, v_date, o.source_type, o.source_id, o.id, left('Reversal of ' || o.journal_number || ': ' || btrim(p_reason), 500))
  returning id into v_id;
  insert into erp.journal_line (journal_entry_id, line_no, gl_code, debit, credit, business_unit, profit_center_code,
                                cost_center_code, product_id, customer_id, project_code, sales_channel)
  select v_id, line_no, gl_code, credit, debit, business_unit, profit_center_code, cost_center_code, product_id, customer_id, project_code, sales_channel
    from erp.journal_line where journal_entry_id = o.id;
  update erp.journal_entry set status = 'POSTED', posted_by = p_by where id = v_id;
  insert into erp.status_history (entity_type, entity_id, previous_status, new_status, reason, source, actor_id)
  values ('JOURNAL', o.id, 'POSTED', 'REVERSED_BY ' || v_no, left(p_reason, 500), 'ERP', p_by);
  return jsonb_build_object('journal_number', v_no, 'journal_id', v_id, 'reversal_of', o.journal_number);
end $$;

-- Trial balance for posted journals in [p_from, p_to], optionally for one business unit.
-- Opening = everything before p_from. Totals must balance (sum debit = sum credit).
create or replace function public.erp_trial_balance(p_from date, p_to date, p_business_unit text default null)
returns jsonb language sql stable security definer set search_path = erp, pg_temp as $$
  with l as (
    select jl.gl_code, je.posting_date, jl.debit, jl.credit
      from erp.journal_line jl join erp.journal_entry je on je.id = jl.journal_entry_id
     where je.status = 'POSTED' and je.posting_date <= p_to
       and (p_business_unit is null or jl.business_unit::text = p_business_unit)
  ), a as (
    select g.code, g.name, g.account_class,
           coalesce(sum(l.debit - l.credit) filter (where l.posting_date < p_from), 0) as opening,
           coalesce(sum(l.debit) filter (where l.posting_date >= p_from), 0) as debit,
           coalesce(sum(l.credit) filter (where l.posting_date >= p_from), 0) as credit
      from erp.gl_account g left join l on l.gl_code = g.code
     group by g.code, g.name, g.account_class
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'business_unit', p_business_unit,
    'accounts', coalesce(jsonb_agg(jsonb_build_object('gl_code', code, 'name', name, 'class', account_class,
        'opening', opening, 'debit', debit, 'credit', credit, 'closing', opening + debit - credit) order by code)
        filter (where opening <> 0 or debit <> 0 or credit <> 0), '[]'::jsonb),
    'total_debit', coalesce(sum(debit), 0), 'total_credit', coalesce(sum(credit), 0),
    'balanced', coalesce(sum(debit), 0) = coalesce(sum(credit), 0))
  from a
$$;

revoke all on function erp.next_doc_no(text, date) from public, anon, authenticated;
revoke all on function public.erp_post_journal(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.erp_reverse_journal(text, text, date, uuid) from public, anon, authenticated;
revoke all on function public.erp_trial_balance(date, date, text) from public, anon, authenticated;
-- LESSON 27 Nov: revoke from public also removes service_role, so grant it explicitly
grant execute on function erp.next_doc_no(text, date) to service_role;
grant execute on function public.erp_post_journal(jsonb, uuid) to service_role;
grant execute on function public.erp_reverse_journal(text, text, date, uuid) to service_role;
grant execute on function public.erp_trial_balance(date, date, text) to service_role;

commit;
