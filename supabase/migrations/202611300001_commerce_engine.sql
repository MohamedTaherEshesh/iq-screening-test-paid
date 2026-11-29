-- OMS-MND-261130-01..05: Fully dynamic assessment, pricing, currency and promotion management
-- (owner request 2026-11-29 22:58Z). One database engine, reused by Individual (B2C) and Corporate (B2B).
--
-- Depends on (apply first, in this order):
--   202611290001_unified_prices.sql   (OMS-MND-261129-01: one exam_prices table, price_set)
--   202611290002_exam_settings.sql    (OMS-MND-261129-14: versioned exam settings)
--
-- What this adds (nothing existing is dropped or rewritten; every new table is append-only or ledger-style):
--   -01 Three configuration levels: Individual, Corporate default, Company. assessment_scope_settings holds
--       versioned overrides (null = inherit). exam_settings gets an effective date. assessment_resolve() merges them.
--   -02 Currencies and exchange rates: commerce_currencies, fx_rates (history, source, effective date, verified),
--       fx_convert() with fresh / stale / expired status. Expired or unverified rates are never used silently.
--   -03 Promotions: quantity, date and combined, with reserved / used counters guarded by row locks and checks.
--   -04 One pricing engine: price_quote_create() writes an immutable price snapshot (list price, contract price,
--       promotion, exchange rate, tax, fees, payable amount) and reserves the promotion unit; confirm / release.
--   -05 Commerce policy (rate kind, freshness, tax, fees, stacking) and one audit log for every admin change.
-- Prices stay in exam_prices (new price type 'corporate_default'; currency USD, EGP or SAR). Individual prices
-- in a currency other than USD stay blocked until exam-payment uses price_quote_create (policy switch), because
-- today's live checkout treats every individual price as USD.
-- Rollback: 202611300001_rollback.sql
begin;

-- ---------------------------------------------------------------- audit (shared by all admin changes)
create table if not exists public.commerce_audit (
  id bigint generated always as identity primary key,
  area text not null check (area in ('scope_settings','price','fx','promotion','policy','quote')),
  object_id text not null,
  action text not null,
  old_values jsonb,
  new_values jsonb,
  changed_by text not null,
  changed_at timestamptz not null default clock_timestamp()
);

-- ---------------------------------------------------------------- -05 policy
create table if not exists public.commerce_policy (
  key text primary key,
  value jsonb not null,
  changed_by text not null default 'migration OMS-MND-261130-05',
  changed_at timestamptz not null default clock_timestamp()
);
insert into public.commerce_policy (key, value) values
  ('payment_currency',          '"EGP"'),             -- Paymob Egypt collects in EGP
  ('fx_rate_kind',              '"sell"'),            -- CBE published SELL rate (EGP per 1 unit) converts prices; owner may set buy / mid
  ('fx_allowed_sources',        '["CBE","CBE-manual"]'), -- only CBE rates; add "market-api" to allow the old provider
  ('fx_fresh_hours',            '96'),                -- CBE publishes on business days; 96 h covers a weekend
  ('fx_max_age_hours',          '168'),               -- older than 7 days = expired, no quote
  ('quote_ttl_minutes',         '15'),                -- price and rate are locked this long
  ('tax_percent',               '0'),                 -- VAT not charged today (owner to confirm)
  ('fee_minor',                 '0'),                 -- fixed fee in payment currency minor units
  ('promotion_stacking',        '"single"'),          -- one promotion per exam: highest priority, then highest discount
  ('non_usd_individual_prices', 'false')              -- switch on only after exam-payment uses price_quote_create
on conflict (key) do nothing;

-- ---------------------------------------------------------------- -02 currencies and exchange rates
create table if not exists public.commerce_currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name_en text not null, name_ar text not null,
  minor_units int not null default 2 check (minor_units between 0 and 3),
  active boolean not null default true
);
insert into public.commerce_currencies (code, name_en, name_ar) values
  ('USD','US Dollar','دولار أمريكي'), ('EGP','Egyptian Pound','جنيه مصري'), ('SAR','Saudi Riyal','ريال سعودي')
on conflict (code) do nothing;

create table if not exists public.fx_rates (
  id bigint generated always as identity primary key,
  base text not null references public.commerce_currencies(code),
  quote text not null references public.commerce_currencies(code),
  rate numeric(18,6) not null check (rate > 0 and rate < 1000000),
  rate_kind text not null check (rate_kind in ('buy','sell','mid','reference')),
  source text not null check (source in ('CBE','CBE-manual','market-api')),
  source_url text,
  effective_at timestamptz not null,           -- when the source published it (not when we read it)
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by text not null,
  verified boolean not null default false,
  note text,
  check (base <> quote),
  unique (base, quote, rate_kind, source, effective_at)
);
create index if not exists fx_rates_lookup on public.fx_rates (base, quote, rate_kind, effective_at desc);

create table if not exists public.fx_fetch_log (
  id bigint generated always as identity primary key,
  source text not null, ok boolean not null, detail text,
  at timestamptz not null default clock_timestamp()
);

create or replace function public.commerce_policy_get(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$ select value from public.commerce_policy where key = p_key $$;

-- Record one published rate. Rates are history: never edited, a correction is a new row.
create or replace function public.fx_rate_record(p_base text, p_quote text, p_rate numeric, p_kind text, p_source text,
  p_source_url text, p_effective_at timestamptz, p_by text, p_verified boolean default true, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.fx_rates;
begin
  if coalesce(btrim(p_by), '') = '' then raise exception 'Administrator required'; end if;
  if p_effective_at is null or p_effective_at > clock_timestamp() + interval '1 day' then raise exception 'Effective date must not be in the future'; end if;
  insert into public.fx_rates (base, quote, rate, rate_kind, source, source_url, effective_at, recorded_by, verified, note)
  values (upper(p_base), upper(p_quote), p_rate, p_kind, p_source, p_source_url, p_effective_at, btrim(p_by), coalesce(p_verified, false), p_note)
  on conflict (base, quote, rate_kind, source, effective_at) do nothing
  returning * into r;
  if r.id is null then
    select * into r from public.fx_rates where base = upper(p_base) and quote = upper(p_quote) and rate_kind = p_kind and source = p_source and effective_at = p_effective_at;
    return to_jsonb(r) || jsonb_build_object('duplicate', true);
  end if;
  insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
  values ('fx', r.base || '/' || r.quote, 'record', to_jsonb(r), btrim(p_by));
  return to_jsonb(r);
end $$;

-- Latest usable row for one direction, under the policy (kind, allowed sources, verified only).
create or replace function public.fx_latest(p_base text, p_quote text, p_kind text default null) returns public.fx_rates
language sql stable security definer set search_path = '' as $$
  select r.* from public.fx_rates r
   where r.base = p_base and r.quote = p_quote and r.verified
     and r.rate_kind = coalesce(p_kind, public.commerce_policy_get('fx_rate_kind') #>> '{}')
     and r.source in (select jsonb_array_elements_text(public.commerce_policy_get('fx_allowed_sources')))
     and r.effective_at <= clock_timestamp() + interval '1 day'
   order by r.effective_at desc, r.id desc limit 1
$$;

-- Convert: how many units of p_to for 1 unit of p_from, with the evidence and its freshness.
-- status: same | fresh | stale (usable, warn) | expired (not usable) | missing (not usable).
create or replace function public.fx_convert(p_from text, p_to text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.fx_rates; b public.fx_rates; rate numeric; oldest timestamptz; src text; url text; age numeric; st text;
        fresh numeric := (public.commerce_policy_get('fx_fresh_hours') #>> '{}')::numeric;
        maxage numeric := (public.commerce_policy_get('fx_max_age_hours') #>> '{}')::numeric;
        kind text := public.commerce_policy_get('fx_rate_kind') #>> '{}';
begin
  if p_from = p_to then return jsonb_build_object('from', p_from, 'to', p_to, 'rate', 1, 'status', 'same', 'usable', true); end if;
  a := public.fx_latest(p_from, p_to);
  if a.id is not null then rate := a.rate; oldest := a.effective_at; src := a.source; url := a.source_url;
  else
    a := public.fx_latest(p_to, p_from);
    if a.id is not null then rate := 1 / a.rate; oldest := a.effective_at; src := a.source; url := a.source_url;
    elsif p_from <> 'EGP' and p_to <> 'EGP' then            -- cross rate through EGP (CBE publishes X/EGP)
      a := public.fx_latest(p_from, 'EGP'); b := public.fx_latest(p_to, 'EGP');
      if a.id is not null and b.id is not null then
        rate := a.rate / b.rate; oldest := least(a.effective_at, b.effective_at); src := a.source; url := a.source_url;
      end if;
    end if;
  end if;
  if rate is null then
    return jsonb_build_object('from', p_from, 'to', p_to, 'status', 'missing', 'usable', false, 'rate_kind', kind,
      'message', format('No verified %s rate for %s/%s from an allowed source', kind, p_from, p_to));
  end if;
  age := extract(epoch from (clock_timestamp() - oldest)) / 3600;
  st := case when age <= fresh then 'fresh' when age <= maxage then 'stale' else 'expired' end;
  return jsonb_build_object('from', p_from, 'to', p_to, 'rate', round(rate, 6), 'rate_kind', kind, 'source', src, 'source_url', url,
    'effective_at', oldest, 'age_hours', round(age, 1), 'status', st, 'usable', st <> 'expired',
    'message', case st when 'stale' then format('Rate is %s hours old (no newer published rate recorded)', round(age)) when 'expired' then 'Rate expired: record the latest published CBE rate' else null end);
end $$;

-- Amount in minor units of one currency -> minor units of another, half-up.
create or replace function public.fx_amount(p_minor bigint, p_from text, p_to text, p_rate numeric) returns bigint
language sql immutable set search_path = '' as $$ select round(p_minor * p_rate)::bigint $$;

-- ---------------------------------------------------------------- prices: corporate default level and currencies
alter table public.exam_prices drop constraint if exists exam_price_history_currency_check;
alter table public.exam_prices drop constraint if exists exam_prices_currency_fk;
alter table public.exam_prices add constraint exam_prices_currency_fk foreign key (currency) references public.commerce_currencies(code);
alter table public.exam_prices drop constraint if exists exam_prices_price_type_check;
alter table public.exam_prices add constraint exam_prices_price_type_check check (price_type in ('individual','corporate','corporate_default'));
alter table public.exam_prices drop constraint if exists exam_price_history_amount_cents_check;
alter table public.exam_prices drop constraint if exists exam_prices_amount_check;
alter table public.exam_prices add constraint exam_prices_amount_check check (amount_cents between 100 and 10000000);

-- Set a price at any level, in USD / EGP / SAR, now or from a date. Reuses price_set's rules (close the price in force,
-- cancel a not-yet-started one, keep history) and adds the currency and the Corporate default level.
create or replace function public.commerce_price_set(p_type text, p_company uuid, p_exam_tag text, p_amount_minor int, p_currency text,
  p_changed_by text, p_note text default null, p_valid_from timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := greatest(coalesce(p_valid_from, clock_timestamp()), clock_timestamp());
        z uuid := coalesce(p_company, '00000000-0000-0000-0000-000000000000'::uuid);
        cur public.exam_prices; nw public.exam_prices; n int := 0; cc text := upper(coalesce(p_currency, 'USD'));
begin
  if p_type not in ('individual','corporate','corporate_default') then raise exception 'Unknown price type'; end if;
  if (p_type = 'corporate') <> (p_company is not null) then raise exception 'Company price needs a company (and only company prices have one)'; end if;
  if coalesce(btrim(p_changed_by), '') = '' then raise exception 'Administrator required'; end if;
  if not exists (select 1 from public.commerce_currencies where code = cc and active) then raise exception 'Currency % is not enabled', cc; end if;
  if p_type = 'individual' and cc <> 'USD' and not coalesce((public.commerce_policy_get('non_usd_individual_prices'))::boolean, false) then
    raise exception 'Individual prices must be in USD until checkout uses the pricing engine (policy non_usd_individual_prices)';
  end if;
  if p_amount_minor is not null and (p_amount_minor < 100 or p_amount_minor > 10000000) then raise exception 'Price must be between 1 and 100000 %', cc; end if;
  if p_valid_from is not null and p_valid_from > clock_timestamp() + interval '2 years' then raise exception 'Start date must be within 2 years'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam-price:' || p_type || ':' || z::text || ':' || coalesce(p_exam_tag, ''), 61));
  if not exists (select 1 from public.exam_prices where exam_tag = p_exam_tag) and not exists (select 1 from public.exam_settings where exam_tag = p_exam_tag) then
    raise exception 'Unknown exam %', p_exam_tag;
  end if;
  if p_type = 'corporate' and not exists (select 1 from public.corporate_accounts where id = p_company) then raise exception 'Unknown company'; end if;
  update public.exam_prices set valid_to = valid_from, note = left(coalesce(note || ' ', '') || '(cancelled before start)', 500)
   where price_type = p_type and coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid) = z and exam_tag = p_exam_tag
     and valid_from >= t and (valid_to is null or valid_to > valid_from);
  get diagnostics n = row_count;
  select * into cur from public.exam_prices
   where price_type = p_type and coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid) = z and exam_tag = p_exam_tag
     and valid_from < t and (valid_to is null or valid_to > t) order by valid_from desc limit 1 for update;
  if found then
    if p_amount_minor is not null and cur.amount_cents = p_amount_minor and cur.currency = cc and cur.valid_to is null and n = 0 then
      return jsonb_build_object('changed', false, 'current', to_jsonb(cur));
    end if;
    update public.exam_prices set valid_to = t where id = cur.id;
  end if;
  if p_amount_minor is null then
    insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
    values ('price', p_type || ':' || z || ':' || p_exam_tag, 'close', to_jsonb(cur), jsonb_build_object('closed_at', t), btrim(p_changed_by));
    return jsonb_build_object('changed', found or n > 0, 'closed_at', t, 'cancelled', n);
  end if;
  insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, note, price_type, company_id)
  values (coalesce(cur.variable_name, (select variable_name from public.exam_prices where exam_tag = p_exam_tag order by id desc limit 1),
                   'Price_' || regexp_replace(initcap(p_exam_tag), '[^A-Za-z0-9]+', '_', 'g')),
          p_exam_tag, cc, p_amount_minor, t, left(btrim(p_changed_by), 200), left(p_note, 500), p_type, p_company)
  returning * into nw;
  insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
  values ('price', p_type || ':' || z || ':' || p_exam_tag, 'set', to_jsonb(cur), to_jsonb(nw), btrim(p_changed_by));
  return jsonb_build_object('changed', true, 'current', to_jsonb(nw), 'cancelled', n, 'scheduled', t > clock_timestamp() + interval '1 minute');
end $$;

-- Price list in force for a customer: company price > Corporate default > Individual (company customers);
-- Individual price for individual customers.
create or replace function public.commerce_list_price(p_exam_tag text, p_company uuid, p_at timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('price_id', p.id, 'price_type', p.price_type, 'amount_minor', p.amount_cents, 'currency', p.currency,
                            'variable', p.variable_name, 'valid_from', p.valid_from,
                            'contract', p.price_type = 'corporate')
    from public.exam_prices p
   where p.exam_tag = p_exam_tag and p.valid_from <= coalesce(p_at, clock_timestamp())
     and (p.valid_to is null or p.valid_to > coalesce(p_at, clock_timestamp()))
     and (p.price_type = 'individual'
          or (p_company is not null and p.price_type = 'corporate_default')
          or (p_company is not null and p.price_type = 'corporate' and p.company_id = p_company))
   order by case p.price_type when 'corporate' then 0 when 'corporate_default' then 1 else 2 end,
            p.valid_from desc
   limit 1
$$;

-- ---------------------------------------------------------------- -01 three configuration levels
alter table public.exam_settings add column if not exists effective_from timestamptz;
comment on column public.exam_settings.effective_from is 'OMS-MND-261130-01: version applies to new exams from this time (null = from creation).';

create table if not exists public.assessment_scope_settings (
  id bigint generated always as identity primary key,
  exam_tag text not null check (exam_tag ~ '^[a-z0-9-]{3,80}$'),
  scope text not null check (scope in ('individual','corporate','company')),
  company_id uuid references public.corporate_accounts(id) on delete cascade,
  version int not null check (version >= 1),
  name_en text, name_ar text,
  question_count int check (question_count is null or question_count between 10 and 300),
  duration_seconds int check (duration_seconds is null or duration_seconds between 60 and 21600),
  section_counts jsonb,                       -- {"numerical":12,...}: category distribution, sums to question_count
  active boolean,
  available_from timestamptz, available_to timestamptz,
  effective_from timestamptz not null default clock_timestamp(),
  changed_by text not null, note text,
  created_at timestamptz not null default clock_timestamp(),
  check ((scope = 'company') = (company_id is not null)),
  check (available_to is null or available_from is null or available_to > available_from)
);
create unique index if not exists assessment_scope_settings_version
  on public.assessment_scope_settings (exam_tag, scope, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), version);

-- Save a new version of one level. Null fields inherit from the level below. Bank capacity is checked on the merged result.
create or replace function public.assessment_scope_set(p_exam_tag text, p_scope text, p_company uuid, p_changes jsonb, p_changed_by text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare z uuid := coalesce(p_company, '00000000-0000-0000-0000-000000000000'::uuid); cur public.assessment_scope_settings; nw public.assessment_scope_settings;
        base public.exam_settings; merged jsonb; cap jsonb; cnt int; doms text[]; d text; lang text; need int; have int; short text[] := '{}'; sc jsonb; total int := 0;
begin
  if p_scope not in ('individual','corporate','company') then raise exception 'Unknown level'; end if;
  if (p_scope = 'company') <> (p_company is not null) then raise exception 'Company settings need a company'; end if;
  if coalesce(btrim(p_changed_by), '') = '' then raise exception 'Administrator required'; end if;
  if p_scope = 'company' and not exists (select 1 from public.corporate_accounts where id = p_company) then raise exception 'Unknown company'; end if;
  perform pg_advisory_xact_lock(hashtext('scope:' || p_exam_tag || ':' || p_scope || ':' || z::text));
  select * into base from public.exam_settings where exam_tag = p_exam_tag order by version desc limit 1;
  if base.id is null then raise exception 'Unknown exam'; end if;
  select * into cur from public.assessment_scope_settings
   where exam_tag = p_exam_tag and scope = p_scope and coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid) = z
   order by version desc limit 1;
  insert into public.assessment_scope_settings (exam_tag, scope, company_id, version, name_en, name_ar, question_count, duration_seconds,
      section_counts, active, available_from, available_to, effective_from, changed_by, note)
  values (p_exam_tag, p_scope, p_company, coalesce(cur.version, 0) + 1,
      nullif(btrim(p_changes ->> 'name_en'), ''), nullif(btrim(p_changes ->> 'name_ar'), ''),
      (p_changes ->> 'question_count')::int, (p_changes ->> 'duration_seconds')::int,
      case when jsonb_typeof(p_changes -> 'section_counts') = 'object' then p_changes -> 'section_counts' end,
      (p_changes ->> 'active')::boolean, (p_changes ->> 'available_from')::timestamptz, (p_changes ->> 'available_to')::timestamptz,
      greatest(coalesce((p_changes ->> 'effective_from')::timestamptz, clock_timestamp()), clock_timestamp()),
      btrim(p_changed_by), nullif(btrim(coalesce(p_note, '')), ''))
  returning * into nw;
  -- Validate the merged configuration as it will apply once this version is in force.
  merged := public.assessment_resolve(p_exam_tag, case when p_scope = 'company' then p_company when p_scope = 'corporate' then '00000000-0000-0000-0000-000000000000'::uuid end, nw.effective_from);
  cnt := (merged ->> 'question_count')::int; doms := array(select jsonb_array_elements_text(merged -> 'domains'));
  if cnt < cardinality(doms) then raise exception 'Question count must be at least the number of sections (%)', cardinality(doms); end if;
  sc := merged -> 'section_counts';
  if sc is not null and sc <> 'null'::jsonb then
    for d in select jsonb_object_keys(sc) loop
      if not d = any(doms) then raise exception 'Section % is not part of this exam', d; end if;
      if (sc ->> d)::int < 1 then raise exception 'Each section needs at least one question'; end if;
      total := total + (sc ->> d)::int;
    end loop;
    if total <> cnt or (select count(*) from jsonb_object_keys(sc)) <> cardinality(doms) then
      raise exception 'Category distribution must give every section a count and add up to % questions (now %)', cnt, total;
    end if;
  end if;
  cap := public.exam_bank_capacity(p_exam_tag, doms);
  foreach lang in array array['en','ar'] loop
    foreach d in array doms loop
      need := coalesce((sc ->> d)::int, public.exam_section_need(cnt, cardinality(doms)));
      have := coalesce((cap -> lang ->> d)::int, 0);
      if have < need then short := short || format('%s %s: %s of %s', d, lang, have, need); end if;
    end loop;
  end loop;
  if cardinality(short) > 0 then raise exception 'Not enough approved questions for % questions (needed per section, available): %', cnt, array_to_string(short, '; '); end if;
  insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
  values ('scope_settings', p_exam_tag || ':' || p_scope || ':' || z, case when cur.id is null then 'create' else 'update' end, to_jsonb(cur), to_jsonb(nw), btrim(p_changed_by));
  return to_jsonb(nw) || jsonb_build_object('resolved', merged, 'capacity', cap);
end $$;

-- The configuration that applies to one customer at one moment.
-- p_company: null = Individual; the zero uuid = Corporate default only; a company id = that company.
create or replace function public.assessment_resolve(p_exam_tag text, p_company uuid default null, p_at timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare at_ timestamptz := coalesce(p_at, clock_timestamp()); base public.exam_settings; r jsonb; lvl record; layers jsonb := '[]';
        zero uuid := '00000000-0000-0000-0000-000000000000';
begin
  select * into base from public.exam_settings where exam_tag = p_exam_tag and coalesce(effective_from, created_at) <= at_ order by version desc limit 1;
  if base.id is null then select * into base from public.exam_settings where exam_tag = p_exam_tag order by version asc limit 1; end if;
  if base.id is null then return null; end if;
  r := jsonb_build_object('exam_tag', p_exam_tag, 'segment', case when p_company is null then 'individual' else 'corporate' end,
    'company_id', case when p_company is null or p_company = zero then null else p_company end,
    'settings_version', base.version, 'question_count', base.question_count, 'duration_seconds', base.duration_seconds,
    'domains', to_jsonb(base.domains), 'active', base.active, 'passing_percent', base.passing_percent,
    'section_counts', null, 'name_en', null, 'name_ar', null, 'available_from', null, 'available_to', null);
  for lvl in
    select s.* from (
      select distinct on (scope) * from public.assessment_scope_settings
       where exam_tag = p_exam_tag and effective_from <= at_
         and (scope = 'individual'
              or (p_company is not null and scope = 'corporate')
              or (p_company is not null and p_company <> zero and scope = 'company' and company_id = p_company))
       order by scope, version desc) s
     order by case s.scope when 'individual' then 0 when 'corporate' then 1 else 2 end
  loop
    if lvl.scope = 'individual' and p_company is not null then
      -- Individual extras (name) still inherit; count/time/active/price for companies come from the corporate levels.
      r := r || jsonb_strip_nulls(jsonb_build_object('name_en', lvl.name_en, 'name_ar', lvl.name_ar));
      continue;
    end if;
    r := r || jsonb_strip_nulls(jsonb_build_object('name_en', lvl.name_en, 'name_ar', lvl.name_ar, 'question_count', lvl.question_count,
      'duration_seconds', lvl.duration_seconds, 'section_counts', lvl.section_counts, 'active', lvl.active,
      'available_from', lvl.available_from, 'available_to', lvl.available_to));
    -- a level that changes the count without its own distribution drops an inherited distribution
    if lvl.question_count is not null and lvl.section_counts is null then r := r || jsonb_build_object('section_counts', null); end if;
    layers := layers || jsonb_build_object('scope', lvl.scope, 'version', lvl.version);
  end loop;
  r := r || jsonb_build_object('layers', layers,
    'available_now', coalesce((r ->> 'active')::boolean, true)
       and (r ->> 'available_from' is null or (r ->> 'available_from')::timestamptz <= at_)
       and (r ->> 'available_to' is null or (r ->> 'available_to')::timestamptz > at_));
  return r;
end $$;

-- ---------------------------------------------------------------- -03 promotions
create sequence if not exists public.promotion_no;
create table if not exists public.promotions (
  id text primary key default ('PRM-' || lpad(nextval('public.promotion_no')::text, 4, '0')),
  name text not null check (length(btrim(name)) between 2 and 120),
  description text,
  segment text not null check (segment in ('individual','corporate','all')),
  company_ids uuid[],                         -- null = every eligible company
  exam_tags text[],                           -- null = every assessment
  exam_groups text[],                         -- prefixes, e.g. 'university' = every university-* assessment
  discount_percent numeric(5,2) not null check (discount_percent > 0 and discount_percent <= 100),
  promo_type text not null check (promo_type in ('quantity','date','combined')),
  starts_at timestamptz, ends_at timestamptz,
  max_quantity int check (max_quantity is null or max_quantity > 0),
  used_qty int not null default 0 check (used_qty >= 0),
  reserved_qty int not null default 0 check (reserved_qty >= 0),
  priority int not null default 100,
  active boolean not null default true,
  created_by text not null, created_at timestamptz not null default clock_timestamp(),
  check (promo_type = 'date' or max_quantity is not null),
  check (promo_type = 'quantity' or (starts_at is not null and ends_at is not null and ends_at > starts_at)),
  check (max_quantity is null or used_qty + reserved_qty <= max_quantity),
  check (segment <> 'individual' or company_ids is null)
);
create table if not exists public.promotion_ledger (
  id bigint generated always as identity primary key,
  promotion_id text not null references public.promotions(id),
  ref text not null,                          -- the price quote that holds the unit
  status text not null check (status in ('reserved','used','released','refunded')),
  expires_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  unique (promotion_id, ref)
);

-- Status shown in the admin page.
create or replace function public.promotion_status(p public.promotions, p_at timestamptz default null) returns text
language sql stable set search_path = '' as $$
  select case
    when not p.active then 'inactive'
    when p.starts_at is not null and coalesce(p_at, clock_timestamp()) < p.starts_at then 'scheduled'
    when p.ends_at is not null and coalesce(p_at, clock_timestamp()) >= p.ends_at then 'expired'
    when p.max_quantity is not null and p.used_qty >= p.max_quantity then 'exhausted'
    when p.max_quantity is not null and p.used_qty + p.reserved_qty >= p.max_quantity then 'fully reserved'
    else 'running' end
$$;
create or replace function public.promotion_json(p public.promotions) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object('status', public.promotion_status(p),
    'remaining', case when p.max_quantity is null then null else p.max_quantity - p.used_qty - p.reserved_qty end)
$$;

create or replace function public.promotion_save(p_values jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur public.promotions; nw public.promotions; mq int := (p_values ->> 'max_quantity')::int;
begin
  if coalesce(btrim(p_by), '') = '' then raise exception 'Administrator required'; end if;
  if p_values ? 'id' then
    select * into cur from public.promotions where id = p_values ->> 'id' for update;
    if not found then raise exception 'Unknown promotion'; end if;
    if mq is not null and mq < cur.used_qty + cur.reserved_qty then raise exception 'Maximum cannot be below used plus reserved (%)', cur.used_qty + cur.reserved_qty; end if;
    update public.promotions set
      name = coalesce(p_values ->> 'name', name), description = coalesce(p_values ->> 'description', description),
      discount_percent = case when cur.used_qty + cur.reserved_qty > 0 and (p_values ? 'discount_percent') and (p_values ->> 'discount_percent')::numeric <> discount_percent
                              then null else coalesce((p_values ->> 'discount_percent')::numeric, discount_percent) end,
      starts_at = case when p_values ? 'starts_at' then (p_values ->> 'starts_at')::timestamptz else starts_at end,
      ends_at = case when p_values ? 'ends_at' then (p_values ->> 'ends_at')::timestamptz else ends_at end,
      max_quantity = coalesce(mq, max_quantity), priority = coalesce((p_values ->> 'priority')::int, priority),
      active = coalesce((p_values ->> 'active')::boolean, active)
     where id = cur.id returning * into nw;
  else
    insert into public.promotions (name, description, segment, company_ids, exam_tags, exam_groups, discount_percent, promo_type, starts_at, ends_at, max_quantity, priority, active, created_by)
    values (btrim(p_values ->> 'name'), p_values ->> 'description', p_values ->> 'segment',
      case when jsonb_typeof(p_values -> 'company_ids') = 'array' and jsonb_array_length(p_values -> 'company_ids') > 0 then array(select jsonb_array_elements_text(p_values -> 'company_ids'))::uuid[] end,
      case when jsonb_typeof(p_values -> 'exam_tags') = 'array' and jsonb_array_length(p_values -> 'exam_tags') > 0 then array(select jsonb_array_elements_text(p_values -> 'exam_tags')) end,
      case when jsonb_typeof(p_values -> 'exam_groups') = 'array' and jsonb_array_length(p_values -> 'exam_groups') > 0 then array(select jsonb_array_elements_text(p_values -> 'exam_groups')) end,
      (p_values ->> 'discount_percent')::numeric, p_values ->> 'promo_type', (p_values ->> 'starts_at')::timestamptz, (p_values ->> 'ends_at')::timestamptz,
      mq, coalesce((p_values ->> 'priority')::int, 100), coalesce((p_values ->> 'active')::boolean, true), btrim(p_by))
    returning * into nw;
  end if;
  insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
  values ('promotion', nw.id, case when cur.id is null then 'create' else 'update' end, to_jsonb(cur), to_jsonb(nw), btrim(p_by));
  return public.promotion_json(nw);
exception when not_null_violation then
  raise exception 'Discount cannot change after the promotion has been used; end it and create a new one';
end $$;

-- Give back units whose checkout window passed (called before every reservation, so no scheduler is needed).
create or replace function public.promotion_release_expired(p_promotion text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; l record;
begin
  for l in select * from public.promotion_ledger where status = 'reserved' and expires_at <= clock_timestamp()
             and (p_promotion is null or promotion_id = p_promotion) for update skip locked loop
    update public.promotion_ledger set status = 'released', closed_at = clock_timestamp() where id = l.id;
    update public.promotions set reserved_qty = reserved_qty - 1 where id = l.promotion_id;
    update public.price_quotes set status = 'expired', released_at = clock_timestamp() where id::text = l.ref and status = 'open';
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- -04 pricing engine and immutable snapshots
create table if not exists public.price_quotes (
  id uuid primary key default gen_random_uuid(),
  ref text not null,                          -- caller key (test id, service request reference): one open quote per ref
  exam_tag text not null, segment text not null, company_id uuid,
  config jsonb not null,                      -- resolved count, time, sections, settings version at quote time
  list_price_id bigint not null, list_price_type text not null, list_currency text not null, list_minor bigint not null,
  promotion_id text, discount_percent numeric(5,2) not null default 0, discount_minor bigint not null default 0,
  net_minor bigint not null,                  -- in list currency, after discount
  payment_currency text not null,
  fx jsonb not null,                          -- rate, kind, source, effective date, status at quote time
  converted_minor bigint not null,
  tax_percent numeric(5,2) not null default 0, tax_minor bigint not null default 0, fee_minor bigint not null default 0,
  payable_minor bigint not null check (payable_minor >= 0),
  status text not null default 'open' check (status in ('open','confirmed','released','expired')),
  expires_at timestamptz not null,
  payment_ref text unique,
  promotion_shortfall boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  confirmed_at timestamptz, released_at timestamptz
);
create unique index if not exists price_quotes_one_open_per_ref on public.price_quotes (ref) where status = 'open';

-- Snapshots never change: only status, payment reference and their times may move, and only forward.
create or replace function public.price_quotes_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - array['status','payment_ref','confirmed_at','released_at','promotion_shortfall'])
     <> (to_jsonb(old) - array['status','payment_ref','confirmed_at','released_at','promotion_shortfall']) then
    raise exception 'Price snapshots cannot be changed';
  end if;
  -- open -> confirmed | released | expired; a late successful payment may still confirm a released / expired quote
  if new.status <> old.status and (old.status = 'confirmed' or (old.status in ('released','expired') and new.status <> 'confirmed')) then
    raise exception 'Quote % is already %', old.id, old.status;
  end if;
  return new;
end $$;
drop trigger if exists price_quotes_guard on public.price_quotes;
create trigger price_quotes_guard before update on public.price_quotes for each row execute function public.price_quotes_guard();
create or replace function public.price_quotes_no_delete() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Price snapshots cannot be deleted'; end $$;
drop trigger if exists price_quotes_no_delete on public.price_quotes;
create trigger price_quotes_no_delete before delete on public.price_quotes for each row execute function public.price_quotes_no_delete();

-- Best eligible promotion right now (no lock). Stacking policy 'single': one promotion, highest priority then discount.
create or replace function public.promotion_candidates(p_exam_tag text, p_company uuid, p_at timestamptz default null) returns setof public.promotions
language sql stable security definer set search_path = '' as $$
  select p.* from public.promotions p
   where p.active
     and (p.starts_at is null or p.starts_at <= coalesce(p_at, clock_timestamp()))
     and (p.ends_at is null or p.ends_at > coalesce(p_at, clock_timestamp()))
     and (p.max_quantity is null or p.used_qty + p.reserved_qty < p.max_quantity)
     and (p.segment = 'all' or (p.segment = 'individual' and p_company is null) or (p.segment = 'corporate' and p_company is not null))
     and (p.company_ids is null or p_company = any(p.company_ids))
     and ((p.exam_tags is null and p.exam_groups is null) or p_exam_tag = any(coalesce(p.exam_tags, '{}'))
          or exists (select 1 from unnest(coalesce(p.exam_groups, '{}')) g where p_exam_tag like g || '-%'))
   order by p.priority desc, p.discount_percent desc, p.created_at
$$;

create or replace function public.price_quote_json(q public.price_quotes) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(q) || jsonb_build_object(
    'list_amount', round(q.list_minor / 100.0, 2), 'net_amount', round(q.net_minor / 100.0, 2), 'payable_amount', round(q.payable_minor / 100.0, 2))
$$;

-- The one pricing sequence: 1 assessment + segment, 2 standard price, 3 contract price, 4 promotion eligibility,
-- 5 discount, 6 conversion to the payment currency, 7 tax and fees, 8 immutable snapshot (+ promotion unit reserved).
-- Same ref again while its quote is open = the same quote (idempotent). No browser value is used.
create or replace function public.price_quote_create(p_exam_tag text, p_company uuid, p_ref text, p_payment_currency text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cfg jsonb; lp jsonb; promo public.promotions; fx jsonb; q public.price_quotes; pc text; ttl int; disc bigint := 0; net bigint;
        conv bigint; taxp numeric; tax bigint; fee bigint; cand record;
begin
  if coalesce(btrim(p_ref), '') = '' or length(p_ref) > 120 then raise exception 'Quote reference required'; end if;
  pc := upper(coalesce(p_payment_currency, public.commerce_policy_get('payment_currency') #>> '{}'));
  perform pg_advisory_xact_lock(hashtext('quote:' || p_ref));
  select * into q from public.price_quotes where ref = p_ref and status = 'open' and expires_at > clock_timestamp();
  if found then return public.price_quote_json(q) || jsonb_build_object('reused', true); end if;
  update public.price_quotes set status = 'expired', released_at = clock_timestamp() where ref = p_ref and status = 'open';  -- stale open quote for this ref
  perform public.promotion_release_expired();
  cfg := public.assessment_resolve(p_exam_tag, p_company);
  if cfg is null then raise exception 'Unknown exam'; end if;
  if not (cfg ->> 'available_now')::boolean then raise exception 'This assessment is not available now'; end if;
  lp := public.commerce_list_price(p_exam_tag, p_company);
  if lp is null then raise exception 'No price is set for this assessment'; end if;
  -- promotion: lock the best candidate; if it filled up meanwhile, try the next one
  for cand in select c.id from public.promotion_candidates(p_exam_tag, p_company) c loop
    select * into promo from public.promotions where id = cand.id for update;
    if promo.active and (promo.max_quantity is null or promo.used_qty + promo.reserved_qty < promo.max_quantity)
       and (promo.ends_at is null or promo.ends_at > clock_timestamp()) then exit; end if;
    promo := null;
  end loop;
  if promo.id is not null then disc := round((lp ->> 'amount_minor')::bigint * promo.discount_percent / 100); end if;
  net := (lp ->> 'amount_minor')::bigint - disc;
  fx := public.fx_convert(lp ->> 'currency', pc);
  if not (fx ->> 'usable')::boolean then raise exception 'Exchange rate not usable: %', fx ->> 'message'; end if;
  conv := public.fx_amount(net, lp ->> 'currency', pc, (fx ->> 'rate')::numeric);
  taxp := (public.commerce_policy_get('tax_percent') #>> '{}')::numeric; tax := round(conv * taxp / 100);
  fee := (public.commerce_policy_get('fee_minor') #>> '{}')::bigint;
  ttl := (public.commerce_policy_get('quote_ttl_minutes') #>> '{}')::int;
  insert into public.price_quotes (ref, exam_tag, segment, company_id, config, list_price_id, list_price_type, list_currency, list_minor,
      promotion_id, discount_percent, discount_minor, net_minor, payment_currency, fx, converted_minor, tax_percent, tax_minor, fee_minor,
      payable_minor, expires_at)
  values (p_ref, p_exam_tag, case when p_company is null then 'individual' else 'corporate' end, p_company,
      cfg - 'layers', (lp ->> 'price_id')::bigint, lp ->> 'price_type', lp ->> 'currency', (lp ->> 'amount_minor')::bigint,
      promo.id, coalesce(promo.discount_percent, 0), disc, net, pc, fx, conv, taxp, tax, fee, conv + tax + fee,
      clock_timestamp() + make_interval(mins => ttl))
  returning * into q;
  if promo.id is not null then
    update public.promotions set reserved_qty = reserved_qty + 1 where id = promo.id;
    insert into public.promotion_ledger (promotion_id, ref, status, expires_at) values (promo.id, q.id::text, 'reserved', q.expires_at);
  end if;
  return public.price_quote_json(q);
end $$;

-- Payment succeeded (Paymob webhook) or corporate booking authorised. Checks amount and currency against the snapshot.
-- The same payment reference again = no change (duplicate callback). Never consumes a promotion unit twice.
create or replace function public.price_quote_confirm(p_quote uuid, p_payment_ref text, p_paid_minor bigint, p_paid_currency text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.price_quotes; l public.promotion_ledger; p public.promotions; short boolean := false;
begin
  if coalesce(btrim(p_payment_ref), '') = '' then raise exception 'Payment reference required'; end if;
  select * into q from public.price_quotes where id = p_quote for update;
  if not found then raise exception 'Unknown quote'; end if;
  if q.status = 'confirmed' then
    if q.payment_ref = p_payment_ref then return public.price_quote_json(q) || jsonb_build_object('duplicate', true); end if;
    raise exception 'Quote already paid by another payment';
  end if;
  if p_paid_minor <> q.payable_minor or upper(p_paid_currency) <> q.payment_currency then
    raise exception 'Paid amount % % does not match the quote % %', p_paid_minor, upper(p_paid_currency), q.payable_minor, q.payment_currency;
  end if;
  if q.promotion_id is not null then
    select * into l from public.promotion_ledger where promotion_id = q.promotion_id and ref = q.id::text for update;
    select * into p from public.promotions where id = q.promotion_id for update;
    if l.status = 'reserved' then
      update public.promotion_ledger set status = 'used', closed_at = clock_timestamp() where id = l.id;
      update public.promotions set reserved_qty = reserved_qty - 1, used_qty = used_qty + 1 where id = p.id;
    elsif l.status = 'released' then
      -- paid after the window: honour the locked price; take a unit only if one is left, else record the shortfall
      if p.max_quantity is null or p.used_qty + p.reserved_qty < p.max_quantity then
        update public.promotion_ledger set status = 'used', closed_at = clock_timestamp() where id = l.id;
        update public.promotions set used_qty = used_qty + 1 where id = p.id;
      else short := true; end if;
    end if;
  end if;
  update public.price_quotes set status = 'confirmed', payment_ref = p_payment_ref, confirmed_at = clock_timestamp(),
         promotion_shortfall = short where id = q.id returning * into q;
  insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
  values ('quote', q.id::text, 'confirm', jsonb_build_object('payment_ref', p_payment_ref, 'payable_minor', q.payable_minor, 'currency', q.payment_currency, 'promotion', q.promotion_id, 'shortfall', short), 'system');
  return public.price_quote_json(q);
end $$;

-- Payment failed or cancelled: the promotion unit goes back. Idempotent.
create or replace function public.price_quote_release(p_quote uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.price_quotes; l public.promotion_ledger;
begin
  select * into q from public.price_quotes where id = p_quote for update;
  if not found then raise exception 'Unknown quote'; end if;
  if q.status <> 'open' then return public.price_quote_json(q) || jsonb_build_object('unchanged', true); end if;
  if q.promotion_id is not null then
    select * into l from public.promotion_ledger where promotion_id = q.promotion_id and ref = q.id::text for update;
    if l.status = 'reserved' then
      update public.promotion_ledger set status = 'released', closed_at = clock_timestamp() where id = l.id;
      update public.promotions set reserved_qty = reserved_qty - 1 where id = q.promotion_id;
    end if;
  end if;
  update public.price_quotes set status = 'released', released_at = clock_timestamp() where id = q.id returning * into q;
  insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
  values ('quote', q.id::text, 'release', jsonb_build_object('reason', p_reason), 'system');
  return public.price_quote_json(q);
end $$;

-- Refund of a confirmed exam (controlled): the unit returns to the promotion only when the admin asks.
create or replace function public.price_quote_refund(p_quote uuid, p_return_unit boolean, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.price_quotes; l public.promotion_ledger;
begin
  if coalesce(btrim(p_by), '') = '' then raise exception 'Administrator required'; end if;
  select * into q from public.price_quotes where id = p_quote for update;
  if q.status <> 'confirmed' then raise exception 'Only a confirmed quote can be refunded'; end if;
  if p_return_unit and q.promotion_id is not null then
    select * into l from public.promotion_ledger where promotion_id = q.promotion_id and ref = q.id::text for update;
    if l.status = 'used' then
      update public.promotion_ledger set status = 'refunded', closed_at = clock_timestamp() where id = l.id;
      update public.promotions set used_qty = used_qty - 1 where id = q.promotion_id;
    end if;
  end if;
  insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
  values ('quote', q.id::text, 'refund', jsonb_build_object('unit_returned', p_return_unit and q.promotion_id is not null), btrim(p_by));
  return public.price_quote_json(q) || jsonb_build_object('unit_returned', p_return_unit and q.promotion_id is not null);
end $$;

create or replace function public.commerce_policy_set(p_key text, p_value jsonb, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old jsonb;
begin
  if coalesce(btrim(p_by), '') = '' then raise exception 'Administrator required'; end if;
  select value into old from public.commerce_policy where key = p_key for update;
  if not found then raise exception 'Unknown policy %', p_key; end if;
  if p_key = 'fx_rate_kind' and p_value #>> '{}' not in ('buy','sell','mid','reference') then raise exception 'Rate kind must be buy, sell, mid or reference'; end if;
  if p_key in ('fx_fresh_hours','fx_max_age_hours','quote_ttl_minutes','fee_minor') and (jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric < 0) then raise exception '% must be a number', p_key; end if;
  if p_key = 'quote_ttl_minutes' and (p_value #>> '{}')::numeric not between 5 and 60 then raise exception 'Checkout window must be 5 to 60 minutes'; end if;
  if p_key = 'tax_percent' and (jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric not between 0 and 50) then raise exception 'Tax must be 0 to 50 percent'; end if;
  if p_key = 'payment_currency' and not exists (select 1 from public.commerce_currencies where code = p_value #>> '{}' and active) then raise exception 'Unknown currency'; end if;
  if p_key = 'fx_allowed_sources' and (jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) = 0) then raise exception 'At least one rate source'; end if;
  if p_key = 'promotion_stacking' and p_value #>> '{}' <> 'single' then raise exception 'Only single (no stacking) is supported'; end if;
  update public.commerce_policy set value = p_value, changed_by = btrim(p_by), changed_at = clock_timestamp() where key = p_key;
  insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
  values ('policy', p_key, 'update', jsonb_build_object('value', old), jsonb_build_object('value', p_value), btrim(p_by));
  return jsonb_build_object('key', p_key, 'value', p_value);
end $$;

-- One row per assessment x level for the admin page (all the columns the owner listed).
create or replace function public.commerce_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare out jsonb := '[]'; e record; c record; cfg jsonb; lp jsonb; pr public.promotions; fx jsonb; pc text := public.commerce_policy_get('payment_currency') #>> '{}'; disc bigint; net bigint;
begin
  for e in select distinct exam_tag from public.exam_settings order by 1 loop
    for c in select null::uuid id, null::text name, 'individual' lvl
             union all select '00000000-0000-0000-0000-000000000000'::uuid, null, 'corporate'
             union all select distinct a.id, a.company_name, 'company' from public.corporate_accounts a
               where exists (select 1 from public.assessment_scope_settings s where s.company_id = a.id and s.exam_tag = e.exam_tag)
                  or exists (select 1 from public.exam_prices p where p.company_id = a.id and p.exam_tag = e.exam_tag and (p.valid_to is null or p.valid_to > now()))
    loop
      cfg := public.assessment_resolve(e.exam_tag, c.id);
      lp := public.commerce_list_price(e.exam_tag, c.id);
      pr := null;
      select * into pr from public.promotion_candidates(e.exam_tag, c.id) limit 1;
      disc := case when pr.id is null or lp is null then 0 else round((lp ->> 'amount_minor')::bigint * pr.discount_percent / 100) end;
      net := (lp ->> 'amount_minor')::bigint - disc;
      fx := case when lp is null then null else public.fx_convert(lp ->> 'currency', pc) end;
      out := out || jsonb_build_object('exam_tag', e.exam_tag, 'level', c.lvl, 'company_id', case when c.lvl = 'company' then c.id end, 'company', c.name,
        'name_en', cfg ->> 'name_en', 'name_ar', cfg ->> 'name_ar', 'question_count', cfg -> 'question_count', 'duration_seconds', cfg -> 'duration_seconds',
        'active', cfg -> 'active', 'available_now', cfg -> 'available_now', 'available_from', cfg -> 'available_from', 'available_to', cfg -> 'available_to',
        'section_counts', cfg -> 'section_counts', 'domains', cfg -> 'domains', 'settings_version', cfg -> 'settings_version', 'layers', cfg -> 'layers',
        'price', lp, 'payment_currency', pc, 'fx', fx,
        'standard_payment_minor', case when fx ->> 'usable' = 'true' then public.fx_amount((lp ->> 'amount_minor')::bigint, lp ->> 'currency', pc, (fx ->> 'rate')::numeric) end,
        'promotion', case when pr.id is null then null else public.promotion_json(pr) end,
        'final_minor', net,
        'final_payment_minor', case when fx ->> 'usable' = 'true' then public.fx_amount(net, lp ->> 'currency', pc, (fx ->> 'rate')::numeric) end);
    end loop;
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------- access: service role only (edge functions)
alter table public.commerce_audit enable row level security;
alter table public.commerce_policy enable row level security;
alter table public.commerce_currencies enable row level security;
alter table public.fx_rates enable row level security;
alter table public.fx_fetch_log enable row level security;
alter table public.assessment_scope_settings enable row level security;
alter table public.promotions enable row level security;
alter table public.promotion_ledger enable row level security;
alter table public.price_quotes enable row level security;
revoke all on public.commerce_audit, public.commerce_policy, public.commerce_currencies, public.fx_rates, public.fx_fetch_log,
  public.assessment_scope_settings, public.promotions, public.promotion_ledger, public.price_quotes from anon, authenticated;
grant select on public.commerce_audit, public.commerce_policy, public.commerce_currencies, public.fx_rates, public.fx_fetch_log,
  public.assessment_scope_settings, public.promotions, public.promotion_ledger, public.price_quotes to service_role;
grant insert on public.fx_fetch_log to service_role;
revoke all on sequence public.promotion_no from anon, authenticated;

do $$ declare f text; begin
  foreach f in array array[
    'commerce_policy_get(text)', 'fx_rate_record(text,text,numeric,text,text,text,timestamptz,text,boolean,text)', 'fx_latest(text,text,text)',
    'fx_convert(text,text)', 'commerce_price_set(text,uuid,text,int,text,text,text,timestamptz)', 'commerce_list_price(text,uuid,timestamptz)',
    'assessment_scope_set(text,text,uuid,jsonb,text,text)', 'assessment_resolve(text,uuid,timestamptz)', 'promotion_save(jsonb,text)',
    'promotion_release_expired(text)', 'promotion_candidates(text,uuid,timestamptz)', 'price_quote_create(text,uuid,text,text)',
    'price_quote_confirm(uuid,text,bigint,text)', 'price_quote_release(uuid,text)', 'price_quote_refund(uuid,boolean,text)',
    'commerce_policy_set(text,jsonb,text)', 'commerce_overview()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);   -- lesson 27 Nov: revoke from public also drops service_role
  end loop;
end $$;

commit;
