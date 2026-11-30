-- OMS-MND-261130 owner findings 4, 5, 6 (30 Nov 2026): official CBE rate only, USD list / EGP payment, VAT configurable.
-- DISPOSABLE PostgreSQL only. Same setup as OMS-MND-261130-06.sql (live shapes + 0001 0002 300001 0003 300002), then:
-- psql -d <throwaway> -v ON_ERROR_STOP=1 -v u1=supabase/migrations/202611290001_unified_prices.sql -f CMC/tests/OMS-MND-261130-currency-vat.sql
\set ON_ERROR_STOP 1
\ir OMS-MND-261130-setup.sql
do $$
declare t1 uuid := gen_random_uuid(); q jsonb; ok boolean;
begin
  insert into public.university_challenge_sessions (id, exam_tag, candidate_id, submitted, result) values (t1,'university-iq-preparation',gen_random_uuid(),true,'{}');
  -- 5. defaults: list prices in USD, payment in EGP, non-USD individual prices locked, VAT 0 until the owner decides
  if public.commerce_policy_get('payment_currency') #>> '{}' <> 'EGP' then raise exception 'payment currency not EGP'; end if;
  if (public.commerce_policy_get('non_usd_individual_prices'))::boolean then raise exception 'non-USD individual prices open'; end if;
  if (public.commerce_list_price('university-iq-preparation', null, now())->>'currency') <> 'USD' then raise exception 'list price not USD'; end if;
  ok := false; begin perform public.commerce_price_set('university-iq-preparation', null, 'individual', 1500, 'EGP', 'admin', null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'EGP individual price accepted while USD is the default'; end if;
  raise notice 'PASS 5 USD is the list currency (EGP individual price refused), EGP is the payment currency';

  -- 4. no rate, or a rate from a source that is not CBE, never prices a checkout
  ok := false; begin q := public.price_quote_create('university-iq-preparation', null, t1::text, 'EGP'); exception when others then ok := true; end;
  if not ok then raise exception 'quote created without any CBE rate: %', q; end if;
  ok := false; begin perform public.fx_rate_record('USD','EGP',54.84,'sell','cross-check','https://frankfurter.dev', now()-interval '1 hour','admin');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'a cross-check value was stored as a rate'; end if;
  perform public.fx_rate_record('USD','EGP',54.84,'sell','market-api','https://www.exchangerate-api.com', now()-interval '1 hour','admin');
  ok := false; begin q := public.price_quote_create('university-iq-preparation', null, t1::text, 'EGP'); exception when others then ok := true; end;
  if not ok then raise exception 'cross-check rate used for pricing: %', q; end if;
  perform public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual','https://www.cbe.org.eg', now()-interval '2 hours','admin');
  q := public.price_quote_create('university-iq-preparation', null, t1::text, 'EGP');
  if q->'fx'->>'source' <> 'CBE-manual' or (q->'fx'->>'rate')::numeric <> 47.50 then raise exception 'wrong rate used: %', q->'fx'; end if;
  raise notice 'PASS 4 no quote without a CBE rate; a cross-check value cannot be stored as a rate; a newer market rate (54.84) is ignored; the CBE rate 47.50 is used';

  -- 6. VAT: 0 by default, owner-set value applies to new quotes only, range 0..50, every change audited with who
  if (q->>'tax_minor')::int <> 0 then raise exception 'VAT charged by default'; end if;
  ok := false; begin perform public.commerce_policy_set('tax_percent', '14', ''); exception when others then ok := true; end;
  if not ok then raise exception 'VAT changed without an administrator'; end if;
  ok := false; begin perform public.commerce_policy_set('tax_percent', '75', 'admin'); exception when others then ok := true; end;
  if not ok then raise exception 'VAT 75%% accepted'; end if;
  perform public.commerce_policy_set('tax_percent', '14', 'owner');
  if not exists (select 1 from public.commerce_audit where area = 'policy' and object_id = 'tax_percent' and changed_by = 'owner') then raise exception 'VAT change not audited'; end if;
  if (public.price_quote_create('university-iq-preparation', null, t1::text, 'EGP')->>'tax_minor')::int <> 0 then raise exception 'open quote changed by VAT'; end if;
  raise notice 'PASS 6 VAT 0 by default; set only by a named administrator, 0-50%%, audited; an open quote is not changed';
  raise notice 'ALL CURRENCY/VAT TESTS PASSED';
end $$;
