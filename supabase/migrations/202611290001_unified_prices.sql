-- OMS-MND-261129-01  One price table for Individual and Corporate prices (owner design 2026-11-27 17:57Z).
-- * exam_price_history is renamed exam_prices and gets price_type ('individual' | 'corporate') and company_id.
--   Every price is one row: valid_from .. valid_to. Payments keep their price_id link (same table, same ids).
-- * Activate from any date: a new price can start now or on a future date. The price in force closes at that
--   moment; a not-yet-started price that the new one replaces is cancelled (valid_to = valid_from), kept in history.
-- * In force = valid_from <= now and (valid_to is null or valid_to > now). Company price wins over the
--   Individual price; no price in force = the exam cannot be bought.
-- * Compatibility (no edge function redeploy needed): exam_price_history and corporate_price_history become
--   read-only views on exam_prices with the same columns. corporate_price_history was empty (checked 27 Nov).
-- Rollback: 202611290001_rollback.sql (keeps every price row).
begin;

-- 0) Backup copy (kept until the owner says it can go).
create table if not exists public.cmc_backup_oms_mnd_261129_01_prices as table public.exam_price_history;
revoke all on public.cmc_backup_oms_mnd_261129_01_prices from anon, authenticated;

-- 1) One table.
alter table public.exam_price_history rename to exam_prices;
alter index if exists public.exam_price_one_open rename to exam_prices_one_open_old;
alter table public.exam_prices
  add column if not exists price_type text not null default 'individual' check (price_type in ('individual', 'corporate')),
  add column if not exists company_id uuid references public.corporate_accounts(id) on delete cascade;
alter table public.exam_prices add constraint exam_prices_type_company check ((price_type = 'corporate') = (company_id is not null));
drop index if exists public.exam_prices_one_open_old;
create unique index exam_prices_one_open on public.exam_prices (price_type, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), exam_tag) where valid_to is null;
create index if not exists exam_prices_lookup on public.exam_prices (exam_tag, price_type, company_id, valid_from desc);
comment on table public.exam_prices is 'OMS-MND-261129-01: all exam prices. price_type individual (company_id null) or corporate (company_id set). In force: valid_from <= now < valid_to (or valid_to null). Cancelled before start: valid_to = valid_from.';

-- 2) Move company prices in (table was empty on 27 Nov; the insert keeps any row added since).
insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note, price_type, company_id)
select coalesce(public.exam_price_variable(c.exam_tag), 'Price_Company'), c.exam_tag, c.currency, c.amount_cents, c.valid_from, c.valid_to, c.changed_by, c.note, 'corporate', c.company_id
  from public.corporate_price_history c;
drop table public.corporate_price_history;

-- 3) Read-only views with the old names and columns (admin-analytics v4 reads these).
create view public.exam_price_history as
  select id, variable_name, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note, created_at
    from public.exam_prices where price_type = 'individual';
create view public.corporate_price_history as
  select id, company_id, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note, created_at
    from public.exam_prices where price_type = 'corporate';
revoke all on public.exam_price_history, public.corporate_price_history from anon, authenticated;
grant select on public.exam_price_history, public.corporate_price_history to service_role;
revoke all on public.exam_prices from anon, authenticated;
grant select on public.exam_prices to service_role;

-- 4) The one rule for setting a price (Individual or Corporate, now or from a date).
create or replace function public.price_set(p_type text, p_company uuid, p_exam_tag text, p_amount_cents int,
                                            p_changed_by text, p_note text, p_valid_from timestamptz)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t timestamptz := greatest(coalesce(p_valid_from, clock_timestamp()), clock_timestamp());
  z uuid := coalesce(p_company, '00000000-0000-0000-0000-000000000000'::uuid);
  v text := public.exam_price_variable(p_exam_tag); cur public.exam_prices; nw public.exam_prices; n int := 0;
begin
  if p_type not in ('individual', 'corporate') then raise exception 'Unknown price type'; end if;
  if (p_type = 'corporate') <> (p_company is not null) then raise exception 'Company price needs a company'; end if;
  if p_amount_cents is not null and (p_amount_cents < 100 or p_amount_cents > 100000) then raise exception 'Price must be between 1 and 1000 USD'; end if;
  if p_valid_from is not null and p_valid_from > clock_timestamp() + interval '2 years' then raise exception 'Start date must be within 2 years'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam-price:' || p_type || ':' || z::text || ':' || coalesce(p_exam_tag, ''), 61));
  if v is null and not exists (select 1 from public.exam_prices where exam_tag = p_exam_tag) then raise exception 'Unknown exam %', p_exam_tag; end if;
  if p_type = 'corporate' and not exists (select 1 from public.corporate_accounts where id = p_company) then raise exception 'Unknown company'; end if;
  -- Cancel prices of this key that have not started by t (kept in history as zero-length rows).
  update public.exam_prices set valid_to = valid_from, note = left(coalesce(note || ' ', '') || '(cancelled before start)', 500)
   where price_type = p_type and coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid) = z and exam_tag = p_exam_tag
     and valid_from >= t and (valid_to is null or valid_to > valid_from);
  get diagnostics n = row_count;
  -- Close the price in force at t.
  select * into cur from public.exam_prices
   where price_type = p_type and coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid) = z and exam_tag = p_exam_tag
     and valid_from < t and (valid_to is null or valid_to > t) order by valid_from desc limit 1 for update;
  if found then
    if p_amount_cents is not null and cur.amount_cents = p_amount_cents and cur.valid_to is null and n = 0 then
      return jsonb_build_object('changed', false, 'current', to_jsonb(cur));
    end if;
    update public.exam_prices set valid_to = t where id = cur.id;
  end if;
  if p_amount_cents is null then  -- company price closed: the company pays the Individual price from t
    return jsonb_build_object('changed', found or n > 0, 'closed_at', t, 'cancelled', n);
  end if;
  insert into public.exam_prices (variable_name, exam_tag, amount_cents, valid_from, changed_by, note, price_type, company_id)
  values (coalesce(v, cur.variable_name, 'Price_Company'), p_exam_tag, p_amount_cents, t, left(p_changed_by, 200), left(p_note, 500), p_type, p_company)
  returning * into nw;
  return jsonb_build_object('changed', true, 'previous', case when cur.id is null then null else to_jsonb(cur) || jsonb_build_object('valid_to', t) end,
                            'current', to_jsonb(nw), 'cancelled', n, 'scheduled', t > clock_timestamp() + interval '1 minute');
end $$;
revoke all on function public.price_set(text, uuid, text, int, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.price_set(text, uuid, text, int, text, text, timestamptz) to service_role;

-- Old entry points keep their names and arguments (plus an optional start date).
drop function if exists public.set_exam_price(text, int, text, text);
create function public.set_exam_price(p_exam_tag text, p_amount_cents int, p_changed_by text, p_note text default null, p_valid_from timestamptz default null)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select public.price_set('individual', null, p_exam_tag, p_amount_cents, p_changed_by, p_note, p_valid_from)
$$;
revoke all on function public.set_exam_price(text, int, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_exam_price(text, int, text, text, timestamptz) to service_role;

drop function if exists public.set_corporate_price(uuid, text, int, text, text);
create function public.set_corporate_price(p_company uuid, p_exam_tag text, p_amount_cents int, p_changed_by text, p_note text default null, p_valid_from timestamptz default null)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select public.price_set('corporate', p_company, p_exam_tag, p_amount_cents, p_changed_by, p_note, p_valid_from)
$$;
revoke all on function public.set_corporate_price(uuid, text, int, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_corporate_price(uuid, text, int, text, text, timestamptz) to service_role;

-- 5) Price in force now.
create or replace function public.current_exam_price(p_exam_tag text)
returns table(price_id bigint, variable_name text, amount_cents int, valid_from timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select id, variable_name, amount_cents, valid_from from public.exam_prices
   where exam_tag = p_exam_tag and price_type = 'individual' and valid_from <= now() and (valid_to is null or valid_to > now())
   order by valid_from desc limit 1
$$;
revoke all on function public.current_exam_price(text) from public, anon, authenticated;
grant execute on function public.current_exam_price(text) to service_role;

create or replace function public.current_corporate_price(p_company uuid, p_exam_tag text)
returns table(source text, price_id bigint, amount_cents int, valid_from timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select case when price_type = 'corporate' then 'company' else 'global' end, id, amount_cents, valid_from from public.exam_prices
   where exam_tag = p_exam_tag and valid_from <= now() and (valid_to is null or valid_to > now())
     and (price_type = 'individual' or (price_type = 'corporate' and company_id = p_company))
   order by (price_type = 'corporate') desc, valid_from desc limit 1
$$;
revoke all on function public.current_corporate_price(uuid, text) from public, anon, authenticated;
grant execute on function public.current_corporate_price(uuid, text) to service_role;

select 'OMS-MND-261129-01 applied' as result,
  (select count(*) from public.exam_prices where price_type = 'individual') as individual_rows,
  (select count(*) from public.exam_prices where price_type = 'corporate') as corporate_rows,
  (select count(*) from public.cmc_backup_oms_mnd_261129_01_prices) as backup_rows;
commit;
