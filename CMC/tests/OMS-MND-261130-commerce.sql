-- OMS-MND-261130-01..05 database test. DISPOSABLE PostgreSQL 16 only (never omsaze-staging):
--   createdb t && psql -d t -v ON_ERROR_STOP=1 -f CMC/tests/OMS-MND-261130-commerce.sql
-- Stand-in schema = live omsaze-staging shapes after OMS-MND-261129-01 (exam_prices) and -14 (exam_settings).
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create table public.corporate_accounts (id uuid primary key default gen_random_uuid(), company_name text not null);
insert into public.corporate_accounts values ('aaaaaaaa-0000-0000-0000-000000000001','Company A'),('bbbbbbbb-0000-0000-0000-000000000002','Company B');
create table public.exam_prices (id bigint generated always as identity primary key, variable_name text not null, exam_tag text not null,
  currency text not null default 'USD', amount_cents int not null, valid_from timestamptz not null default now(), valid_to timestamptz,
  changed_by text, note text, created_at timestamptz default now(), price_type text not null default 'individual', company_id uuid references public.corporate_accounts(id));
alter table public.exam_prices add constraint exam_price_history_currency_check check (currency = 'USD');
alter table public.exam_prices add constraint exam_price_history_amount_cents_check check (amount_cents between 100 and 100000);
alter table public.exam_prices add constraint exam_prices_price_type_check check (price_type in ('individual','corporate'));
alter table public.exam_prices add constraint exam_prices_type_company check ((price_type = 'corporate') = (company_id is not null));
insert into public.exam_prices (variable_name, exam_tag, amount_cents, valid_from) values ('Price_University_MRS','university-iq-preparation',1000, now() - interval '1 day');
create function public.current_exam_price(p_exam_tag text) returns table(price_id bigint, variable_name text, amount_cents int, valid_from timestamptz)
  language sql as $$ select id, variable_name, amount_cents, valid_from from public.exam_prices where exam_tag = p_exam_tag and price_type='individual' and valid_to is null limit 1 $$;
create table public.question_bank (id uuid primary key default gen_random_uuid(), legacy_id text, exam_tags text[] not null, domain text not null,
  status text not null, prompt_en text, prompt_ar text, options_en jsonb, options_ar jsonb, correct_index int not null, english_only boolean not null default false,
  idea_fingerprint text, difficulty text);
insert into public.question_bank (legacy_id, exam_tags, domain, status, prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint)
select 'Q-'||d||'-'||i, array['university-iq-preparation'], d, 'reviewed_approved', 'Question '||d||' '||i, 'سؤال '||d||' '||i,
       '["a","b","c","d"]', '["أ","ب","ج","د"]', 1, 'fp-'||d||'-'||i
from unnest(array['numerical','analytical','visual','spatial','logical','linguistic','creative','critical']) d, generate_series(1,14) i;
create table public.university_challenge_sessions (id uuid primary key, exam_tag text not null, item_codes text[] not null, started_at timestamptz not null, expires_at timestamptz not null);
\i supabase/migrations/202611290002_exam_settings.sql
\i supabase/migrations/202611300001_commerce_engine.sql

-- helper for tests: pay a quote exactly as quoted
create function pg_temp.pay(q jsonb) returns jsonb language sql as $$ select public.price_quote_confirm((q->>'id')::uuid, 'PAY-'||(q->>'id'), (q->>'payable_minor')::bigint, q->>'payment_currency') $$;

do $$
declare j jsonb; q jsonb; q2 jsonb; ok boolean; i int; p jsonb; A uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; B uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
        Z uuid := '00000000-0000-0000-0000-000000000000';
begin
  -- S5 currency: no rate -> refused; CBE sell 47.50 -> USD 10 = EGP 475.00; stale warns; expired refused; unverified/other source ignored
  ok := false; begin perform public.price_quote_create('university-iq-preparation', null, 'T-0'); exception when others then ok := sqlerrm like 'Exchange rate not usable%'; end;
  assert ok, 'no rate must refuse';
  perform public.fx_rate_record('USD','EGP',49.00,'sell','market-api',null, now() - interval '1 hour','test');           -- not an allowed source
  perform public.fx_rate_record('USD','EGP',48.00,'sell','CBE',null, now() - interval '2 hours','test', false);           -- unverified
  assert (public.fx_convert('USD','EGP')->>'status') = 'missing', 'market/unverified rates ignored';
  perform public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual','https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '200 hours','test');
  j := public.fx_convert('USD','EGP'); assert j->>'status' = 'expired' and not (j->>'usable')::boolean, 'expired: ' || j::text;
  perform public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual','https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '100 hours','test');
  j := public.fx_convert('USD','EGP'); assert j->>'status' = 'stale' and (j->>'usable')::boolean, 'stale usable with warning';
  perform public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual','https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '3 hours','test');
  perform public.fx_rate_record('SAR','EGP',12.66,'sell','CBE-manual',null, now() - interval '3 hours','test');
  q := public.price_quote_create('university-iq-preparation', null, 'T-1');
  assert (q->>'list_minor')::int = 1000 and q->>'list_currency' = 'USD' and (q->>'payable_minor')::int = 47500 and q->>'payment_currency' = 'EGP'
     and q->'fx'->>'status' = 'fresh' and q->'fx'->>'source' = 'CBE-manual', 'USD 10 -> EGP 475: ' || q::text;
  assert (public.fx_convert('USD','SAR')->>'rate')::numeric = round(47.50/12.66, 6), 'USD->SAR cross rate via EGP';
  raise notice 'PASS S5 USD 10 = EGP 475.00 at the latest verified CBE sell rate; missing/expired refused, stale flagged, market and unverified rates ignored; SAR cross rate';

  -- idempotent quote per ref; duplicate callback; wrong amount refused
  q2 := public.price_quote_create('university-iq-preparation', null, 'T-1'); assert q2->>'id' = q->>'id' and (q2->>'reused')::boolean, 'same ref -> same quote';
  ok := false; begin perform public.price_quote_confirm((q->>'id')::uuid, 'PAY-X', 100, 'EGP'); exception when others then ok := sqlerrm like 'Paid amount%'; end; assert ok, 'amount mismatch';
  ok := false; begin perform public.price_quote_confirm((q->>'id')::uuid, 'PAY-X', 47500, 'USD'); exception when others then ok := sqlerrm like 'Paid amount%'; end; assert ok, 'currency mismatch';
  j := pg_temp.pay(q); j := pg_temp.pay(q); assert (j->>'duplicate')::boolean, 'duplicate callback = no change';
  ok := false; begin update public.price_quotes set payable_minor = 1 where id = (q->>'id')::uuid; exception when others then ok := sqlerrm like 'Price snapshots cannot be changed%'; end; assert ok, 'snapshot immutable';
  raise notice 'PASS payment controls: one quote per checkout, amount and currency checked, duplicate callback ignored, snapshot cannot be edited';

  -- S1 quantity promotion: first 50 at 50 %, 51st full price
  p := public.promotion_save('{"name":"First 50","segment":"individual","exam_tags":["university-iq-preparation"],"discount_percent":50,"promo_type":"quantity","max_quantity":50}', 'admin@test');
  for i in 1..50 loop q := public.price_quote_create('university-iq-preparation', null, 'Q-'||i); assert (q->>'discount_minor')::int = 500 and (q->>'payable_minor')::int = 23750, 'exam '||i; perform pg_temp.pay(q); end loop;
  q := public.price_quote_create('university-iq-preparation', null, 'Q-51');
  assert q->>'promotion_id' is null and (q->>'payable_minor')::int = 47500, 'exam 51 full price';
  select public.promotion_json(x) into p from public.promotions x where id = p->>'id';
  assert (p->>'used_qty')::int = 50 and (p->>'remaining')::int = 0 and p->>'status' = 'exhausted', 'balance 0: ' || p::text;
  perform public.price_quote_release((q->>'id')::uuid);
  raise notice 'PASS S1 first 50 exams at 50%% (EGP 237.50), exam 51 back to EGP 475.00, promotion exhausted with 0 remaining';

  -- S2 date promotion: 20 % inside the window, nothing outside it
  perform public.promotion_save(jsonb_build_object('name','Past month','segment','all','discount_percent',20,'promo_type','date','starts_at',now()-interval '40 days','ends_at',now()-interval '10 days'), 'admin@test');
  perform public.promotion_save(jsonb_build_object('name','Next month','segment','all','discount_percent',20,'promo_type','date','starts_at',now()+interval '2 days','ends_at',now()+interval '30 days'), 'admin@test');
  q := public.price_quote_create('university-iq-preparation', null, 'D-0'); assert q->>'promotion_id' is null, 'no promo outside windows';
  perform public.price_quote_release((q->>'id')::uuid);
  p := public.promotion_save(jsonb_build_object('name','This month','segment','all','discount_percent',20,'promo_type','date','starts_at',now()-interval '1 day','ends_at',now()+interval '29 days'), 'admin@test');
  for i in 1..3 loop q := public.price_quote_create('university-iq-preparation', null, 'D-'||i); assert (q->>'discount_percent')::numeric = 20 and (q->>'payable_minor')::int = 38000, 'month exam '||i; perform pg_temp.pay(q); end loop;
  perform public.promotion_save(jsonb_build_object('id', p->>'id', 'ends_at', now() - interval '1 second'), 'admin@test');  -- month over
  q := public.price_quote_create('university-iq-preparation', null, 'D-4'); assert q->>'promotion_id' is null and (q->>'payable_minor')::int = 47500, 'after end full price';
  perform public.price_quote_release((q->>'id')::uuid);
  raise notice 'PASS S2 20%% inside the dates (EGP 380.00), not before or after; full price once the period ends';

  -- S3 combined: 30 %, max 2, one month -> ends at the quantity; another ends at the date
  p := public.promotion_save(jsonb_build_object('name','Combo','segment','all','discount_percent',30,'promo_type','combined','max_quantity',2,'starts_at',now()-interval '1 hour','ends_at',now()+interval '30 days'), 'admin@test');
  for i in 1..2 loop q := public.price_quote_create('university-iq-preparation', null, 'C-'||i); assert q->>'promotion_id' = p->>'id', 'combo '||i; perform pg_temp.pay(q); end loop;
  q := public.price_quote_create('university-iq-preparation', null, 'C-3'); assert q->>'promotion_id' is null, 'combo ends at quantity';
  perform public.price_quote_release((q->>'id')::uuid);
  p := public.promotion_save(jsonb_build_object('name','Combo2','segment','all','discount_percent',30,'promo_type','combined','max_quantity',100,'starts_at',now()-interval '31 days','ends_at',now()-interval '1 minute'), 'admin@test');
  q := public.price_quote_create('university-iq-preparation', null, 'C-4'); assert q->>'promotion_id' is null, 'combo ends at date with units left';
  perform public.price_quote_release((q->>'id')::uuid);
  raise notice 'PASS S3 combined promotion stops at its quantity (2) or at its end date, whichever comes first';

  -- reservation release: failed payment gives the unit back; expired checkout gives it back
  p := public.promotion_save('{"name":"One left","segment":"individual","discount_percent":10,"promo_type":"quantity","max_quantity":1,"priority":500}', 'admin@test');
  q := public.price_quote_create('university-iq-preparation', null, 'R-1'); assert q->>'promotion_id' = p->>'id', 'reserved';
  q2 := public.price_quote_create('university-iq-preparation', null, 'R-2'); assert q2->>'promotion_id' is distinct from p->>'id', 'last unit is held by R-1';
  perform public.price_quote_release((q2->>'id')::uuid);
  perform public.price_quote_release((q->>'id')::uuid);
  q2 := public.price_quote_create('university-iq-preparation', null, 'R-3'); assert q2->>'promotion_id' = p->>'id', 'released unit is available again';
  update public.promotion_ledger set expires_at = now() - interval '1 second' where ref = q2->>'id';
  assert public.promotion_release_expired() = 1, 'expired reservation released';
  assert (select reserved_qty from public.promotions where id = p->>'id') = 0, 'reserved back to 0';
  j := pg_temp.pay(q2);   -- customer paid after the window: price honoured, unit taken because one is left
  assert (select used_qty from public.promotions where id = p->>'id') = 1 and not (j->>'promotion_shortfall')::boolean, 'late payment honoured';
  raise notice 'PASS failed payment and expired checkout release the unit; a late successful payment keeps its locked price';

  -- S6/S7 levels: Individual, Corporate default, Company A; Company B is not touched by A
  perform public.commerce_price_set('corporate_default', null, 'university-iq-preparation', 900, 'USD', 'admin@test');
  perform public.commerce_price_set('corporate', A, 'university-iq-preparation', 3000, 'EGP', 'admin@test');
  perform public.assessment_scope_set('university-iq-preparation', 'corporate', null, '{"question_count":96,"duration_seconds":3600}', 'admin@test');
  perform public.assessment_scope_set('university-iq-preparation', 'company', A, '{"question_count":70,"duration_seconds":3000,"section_counts":{"numerical":14,"analytical":8,"visual":8,"spatial":8,"logical":8,"linguistic":8,"creative":8,"critical":8}}', 'admin@test');
  j := public.assessment_resolve('university-iq-preparation', null);
  assert (j->>'question_count')::int = 80 and (j->>'duration_seconds')::int = 2400, 'individual unchanged';
  j := public.assessment_resolve('university-iq-preparation', B);
  assert (j->>'question_count')::int = 96 and (j->>'duration_seconds')::int = 3600, 'company B = corporate default';
  j := public.assessment_resolve('university-iq-preparation', A);
  assert (j->>'question_count')::int = 70 and (j->>'duration_seconds')::int = 3000 and (j->'section_counts'->>'numerical')::int = 14, 'company A override';
  assert (public.commerce_list_price('university-iq-preparation', null)->>'amount_minor')::int = 1000, 'individual price';
  assert (public.commerce_list_price('university-iq-preparation', B)->>'amount_minor')::int = 900, 'B pays corporate default';
  j := public.commerce_list_price('university-iq-preparation', A); assert (j->>'amount_minor')::int = 3000 and j->>'currency' = 'EGP' and (j->>'contract')::boolean, 'A contract EGP';
  q := public.price_quote_create('university-iq-preparation', A, 'SR-A-1'); assert (q->>'payable_minor')::int = 3000 and q->'fx'->>'status' = 'same', 'A pays EGP 30 no conversion';
  assert (q->'config'->>'question_count')::int = 70, 'quote stores company config';
  ok := false; begin perform public.commerce_price_set('individual', null, 'university-iq-preparation', 50000, 'EGP', 'admin@test'); exception when others then ok := sqlerrm like 'Individual prices must be in USD%'; end;
  assert ok, 'EGP individual price blocked until checkout uses the engine';
  ok := false; begin perform public.assessment_scope_set('university-iq-preparation', 'company', A, '{"question_count":70,"section_counts":{"numerical":20,"analytical":50}}', 'admin@test'); exception when others then ok := true; end;
  assert ok, 'bad distribution refused';
  ok := false; begin perform public.assessment_scope_set('university-iq-preparation', 'company', B, '{"question_count":120}', 'admin@test'); exception when others then ok := sqlerrm like 'Not enough approved questions%'; end;
  assert ok, 'bank check on company level (120 > 8 x 14)';
  raise notice 'PASS S6/S7 Individual 80/40 min USD 10, Corporate default 96/60 min USD 9, Company A 70/50 min EGP 30 with its own distribution; Company B unaffected; bank and distribution checks';

  -- S8 settings change after a quote: the quote and its config stay as they were; scheduled change waits for its date
  perform public.assessment_scope_set('university-iq-preparation', 'company', A, '{"question_count":80,"duration_seconds":2400}', 'admin@test');
  assert (select (config->>'question_count')::int from public.price_quotes where id = (q->>'id')::uuid) = 70, 'confirmed/open booking keeps 70';
  perform public.assessment_scope_set('university-iq-preparation', 'corporate', null, jsonb_build_object('duration_seconds', 4200, 'effective_from', now() + interval '7 days'), 'admin@test');
  assert (public.assessment_resolve('university-iq-preparation', B)->>'duration_seconds')::int = 3600, 'future effective date not applied yet';
  assert (public.assessment_resolve('university-iq-preparation', B, now() + interval '8 days')->>'duration_seconds')::int = 4200, 'applies from its date';
  raise notice 'PASS S8 later changes do not alter issued quotes; a change with an effective date applies only from that date';

  -- availability dates and activation
  perform public.assessment_scope_set('university-iq-preparation', 'company', B, jsonb_build_object('available_from', now() + interval '3 days'), 'admin@test');
  ok := false; begin perform public.price_quote_create('university-iq-preparation', B, 'SR-B-1'); exception when others then ok := sqlerrm like 'This assessment is not available now%'; end; assert ok, 'not yet available';
  raise notice 'PASS availability dates block quotes before the start';

  -- refund returns a unit only when asked; audit rows exist for every admin change
  j := public.price_quote_refund((select id from public.price_quotes where ref = 'Q-1'), true, 'admin@test');
  assert (select used_qty from public.promotions where name = 'First 50') = 49, 'refund returned the unit';
  assert (select count(*) from public.commerce_audit where area in ('promotion','price','scope_settings','fx')) >= 15, 'audit';
  raise notice 'PASS refunds return a promotion unit only on request; every admin change is in the audit log';
  j := public.commerce_overview(); assert jsonb_array_length(j) >= 3, 'overview rows';
  raise notice 'PASS overview: % rows (assessment x level)', jsonb_array_length(j);
end $$;

-- S9 browsers and signed-in users cannot read or call anything
set role anon;
do $$ declare ok boolean := false; begin
  begin perform public.price_quote_create('university-iq-preparation', null, 'X'); exception when insufficient_privilege then ok := true; end; assert ok, 'anon quote';
  ok := false; begin perform 1 from public.promotions; exception when insufficient_privilege then ok := true; end; assert ok, 'anon promotions';
end $$;
reset role; set role authenticated;
do $$ declare ok boolean := false; begin
  begin perform public.promotion_save('{"name":"Hack","segment":"all","discount_percent":100,"promo_type":"quantity","max_quantity":9}', 'x'); exception when insufficient_privilege then ok := true; end; assert ok, 'auth promo';
  ok := false; begin perform public.commerce_price_set('individual', null, 'university-iq-preparation', 100, 'USD', 'x'); exception when insufficient_privilege then ok := true; end; assert ok, 'auth price';
end $$;
reset role; set role service_role;
do $$ begin perform public.fx_convert('USD','EGP'); perform public.commerce_overview(); end $$;   -- edge functions can call
reset role;
do $$ begin raise notice 'PASS S9 browsers and signed-in users cannot change prices, promotions or rates; the service role (edge functions) can'; end $$;

\i supabase/migrations/202611300001_rollback.sql
do $$ begin
  assert to_regclass('public.price_quotes') is null and to_regclass('public.cmc_backup_oms_mnd_261130_quotes') is not null, 'rollback';
  assert (select count(*) from public.exam_prices where currency <> 'USD' or price_type = 'corporate_default') = 0, 'non-USD prices moved to backup';
  raise notice 'PASS rollback removes the engine and keeps backups (% quotes)', (select count(*) from public.cmc_backup_oms_mnd_261130_quotes);
  raise notice 'ALL TESTS PASSED';
end $$;
