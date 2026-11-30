-- OMS-MND-261130 owner condition (04:02Z): every frontend sharing omsaze-staging keeps working after the SQL step.
-- dev/preview corporate pages call corporate_exam_catalog / corporate_register (public RPC) and admin-analytics v5;
-- their price reads go through exam_price_history, current_corporate_price, set_exam_price, set_corporate_price.
-- Live bodies of those reads (30 Nov, pg_get_functiondef) are created BEFORE the migrations, then called AFTER them.
-- DISPOSABLE PostgreSQL only: psql -d <db> -v ON_ERROR_STOP=1 -v u1=supabase/migrations/202611290001_unified_prices.sql -f this file
\set ON_ERROR_STOP 1
\set QUIET 1
-- setup part 1 (live shapes) without the migrations
\o /dev/null
\ir OMS-MND-261130-setup-live.sql
\ir fixtures/live-objects-2026-11-30.sql
create or replace function public.corporate_exam_catalog() returns table(exam_tag text) language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$ select exam_tag from public.exam_price_history where valid_to is null order by exam_tag $function$;
create function public.reg_exam_known(tag text) returns boolean language sql stable security definer set search_path to 'public','pg_temp'
as $$ select exists (select 1 from public.exam_price_history h where h.exam_tag = tag and h.valid_to is null) $$;  -- the check inside corporate_register
create table before_state as select (select array_agg(exam_tag) from public.corporate_exam_catalog()) catalog,
  (select to_jsonb(x) from public.current_corporate_price('aaaaaaaa-0000-0000-0000-000000000001','university-iq-preparation') x) corp_price;
\i :u1
\i supabase/migrations/202611290002_exam_settings.sql
\i supabase/migrations/202611300001_commerce_engine.sql
\i supabase/migrations/202611290003_payment_uniqueness.sql
\i supabase/migrations/202611300002_checkout_quotes.sql
\o
do $$
declare b before_state; v jsonb; r jsonb;
begin
  select * into b from before_state;
  if (select array_agg(exam_tag) from public.corporate_exam_catalog()) is distinct from b.catalog then raise exception 'catalog changed'; end if;
  if not public.reg_exam_known('university-iq-preparation') or public.reg_exam_known('no-such-exam') then raise exception 'register check changed'; end if;
  select to_jsonb(x) into v from public.current_corporate_price('aaaaaaaa-0000-0000-0000-000000000001','university-iq-preparation') x;
  if v->>'amount_cents' <> b.corp_price->>'amount_cents' or v->>'source' <> b.corp_price->>'source' then raise exception 'company price changed % vs %', v, b.corp_price; end if;
  raise notice 'PASS corporate pages: exam catalog %, registration exam check and company price (%) unchanged after the SQL step', b.catalog, v->>'amount_cents';
  -- admin-analytics v5: reads the two old names with its own column lists, and calls the old 4/5-argument setters
  perform id, variable_name, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note from public.exam_price_history;
  perform id, company_id, exam_tag, amount_cents, valid_from, valid_to, changed_by, note from public.corporate_price_history;
  r := public.set_exam_price('university-cognitive-skills', 1100, 'admin', 'test');
  r := public.set_corporate_price('aaaaaaaa-0000-0000-0000-000000000001', 'university-iq-preparation', 1200, 'admin', 'test');
end $$;
-- next transaction, as the next admin request would be (a price starts at the clock time of its change)
do $$ begin
  if (select amount_cents from public.current_corporate_price('aaaaaaaa-0000-0000-0000-000000000001','university-iq-preparation')) <> 1200 then raise exception 'company price not applied'; end if;
  if (select amount_cents from public.current_exam_price('university-cognitive-skills')) <> 1100 then raise exception 'exam price not applied'; end if;
  raise notice 'PASS admin-analytics v5: price and company-price reads with its column lists, setPrice and setCorporatePrice calls work and apply';
  raise notice 'ALL SHARED-FRONTEND TESTS PASSED';
end $$;
