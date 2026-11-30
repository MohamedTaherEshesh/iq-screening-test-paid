-- OMS-MND-261130-06: Individual checkout uses the pricing engine (price_quotes) and therefore the CBE rate
-- the administrator approved in the Admin Dashboard, instead of the market API in exam-payment.
-- PROPOSED, not applied. Run only with the owner's approval, AFTER 202611290001, 202611290002, 202611300001
-- and 202611290003 (payment hardening, OMS-MND-261129-15).
--
-- What changes:
--   * exam_payments.quote_id links a payment to its immutable price quote.
--   * reserve_exam_payment accepts the new quote scope 'omsaze-commerce-quote-v1' ({scope, quoteId}). The database
--     re-reads the quote: it must belong to this exam session (ref = test id), be open, unexpired, Individual, in EGP.
--     The amount comes from the quote row, never from the browser. The two old scopes stay accepted only while
--     the policy 'checkout_engine' is 'legacy' (switch back without redeploying).
--   * record_exam_payment_event (Paymob callback) confirms the quote on 'paid' (amount and currency checked again,
--     duplicate callback = no change), releases it on 'failed' / 'voided', and records refunds. Same transaction.
--   * release_exam_checkout: exam-payment calls it when Paymob refuses to create the checkout.
--   * report_email_due / report email claim: recovery list for the webhook retry (no duplicate delivery).
-- Rollback: 202611300002_rollback.sql
begin;

alter table public.exam_payments add column if not exists quote_id uuid references public.price_quotes(id);
create unique index if not exists exam_payments_quote_uq on public.exam_payments (quote_id) where quote_id is not null;
alter table public.exam_payments add column if not exists report_email_attempts int not null default 0;
alter table public.exam_payments add column if not exists report_email_error text;

-- Starts as 'legacy' so checkout keeps working while exam-payment is redeployed and the first CBE rate is recorded.
-- The administrator switches it to 'quotes' in the admin card (Rules) when both are done.
insert into public.commerce_policy (key, value) values ('checkout_engine', '"legacy"') on conflict (key) do nothing;

-- policy setter learns the new key (same body as 202611300001 plus one line)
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
  if p_key = 'checkout_engine' and p_value #>> '{}' not in ('quotes','legacy') then raise exception 'Checkout engine must be quotes or legacy'; end if;
  update public.commerce_policy set value = p_value, changed_by = btrim(p_by), changed_at = clock_timestamp() where key = p_key;
  insert into public.commerce_audit (area, object_id, action, old_values, new_values, changed_by)
  values ('policy', p_key, 'update', jsonb_build_object('value', old), jsonb_build_object('value', p_value), btrim(p_by));
  return jsonb_build_object('key', p_key, 'value', p_value);
end $$;

create or replace function public.reserve_exam_payment(p_test_id uuid, p_candidate uuid, p_quote jsonb)
returns jsonb language plpgsql set search_path to 'public', 'pg_temp' as $$
declare t public.exam_payments; s public.university_challenge_sessions; pid bigint; usd int; q public.price_quotes; engine text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_test_id::text, 29));
  select * into s from public.university_challenge_sessions where id = p_test_id;
  if not found or s.candidate_id <> p_candidate or s.submitted is not true or s.result is null then
    return null;
  end if;
  select * into t from public.exam_payments where test_id = p_test_id;
  if found then
    if t.candidate_id <> p_candidate then return null; end if;
    return to_jsonb(t) || jsonb_build_object('existing', true);
  end if;
  engine := coalesce(public.commerce_policy_get('checkout_engine') #>> '{}', 'legacy');
  if p_quote->>'scope' = 'omsaze-commerce-quote-v1' then
    if (p_quote->>'quoteId') !~ '^[0-9a-f-]{36}$' then raise exception 'Refresh the quote and try again.'; end if;
    select * into q from public.price_quotes where id = (p_quote->>'quoteId')::uuid for update;
    if not found or q.ref <> p_test_id::text or q.exam_tag <> s.exam_tag or q.segment <> 'individual'
       or q.status <> 'open' or q.expires_at <= clock_timestamp() or q.payment_currency <> 'EGP'
       or q.payable_minor < 100 or q.payable_minor > 100000000 then
      raise exception 'Price changed or quote expired. Refresh the quote.';
    end if;
    insert into public.exam_payments(candidate_id, test_id, amount_cents, usd_cents, fx_rate, fx_as_of, fx_source, price_id, quote_id)
    values (p_candidate, p_test_id, q.payable_minor::int,
            case when q.list_currency = 'USD' then q.net_minor::int else 0 end,
            case when q.fx ->> 'status' = 'same' then 1 else (q.fx ->> 'rate')::numeric end,
            coalesce((q.fx ->> 'effective_at')::timestamptz, q.created_at),
            coalesce(q.fx ->> 'source', 'same-currency') || ' ' || coalesce(q.fx ->> 'rate_kind', ''),
            case when q.list_price_type = 'individual' then q.list_price_id else null end, q.id)
    returning * into t;
    return to_jsonb(t) || jsonb_build_object('existing', false);
  end if;
  if engine = 'quotes' then raise exception 'Refresh the quote and try again.'; end if;  -- old browser quote after the switch
  if p_quote->>'scope' = 'omsaze-exam-price-v2' then
    pid := public.assert_exam_price_quote(p_quote, s.exam_tag);
    usd := (p_quote->>'usdCents')::int;
  else
    perform public.assert_sandbox_usd_quote(p_quote);
    usd := 1000;
  end if;
  insert into public.exam_payments(candidate_id, test_id, amount_cents, usd_cents, fx_rate, fx_as_of, fx_source, price_id)
  values (p_candidate, p_test_id, (p_quote->>'amountCents')::int, usd, (p_quote->>'rate')::numeric, (p_quote->>'asOf')::timestamptz, p_quote->>'source', pid)
  returning * into t;
  return to_jsonb(t) || jsonb_build_object('existing', false);
end $$;

-- Paymob callback. Body of the live function plus the quote steps at the end (same transaction).
create or replace function public.record_exam_payment_event(p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text)
returns text language plpgsql set search_path to '' as $$
declare p public.exam_payments; qs text;
begin
  if p_txn<=0 or p_order<=0 or p_integration<=0 or p_amount<=0 or p_amount>100000000 or p_currency<>'EGP' or p_outcome not in ('pending','failed','paid','refunded','voided') then return 'invalid'; end if;
  select * into p from public.exam_payments where paymob_order_id=p_order;
  if not found then return 'invalid'; end if;
  if p.integration_id<>p_integration or p.amount_cents<>p_amount then return 'conflict'; end if;
  if p.transaction_id is not null and p.transaction_id<>p_txn then return 'conflict'; end if;
  perform pg_advisory_xact_lock(p_txn);
  update public.exam_payments set
    transaction_id = p_txn,
    state = case
      when state in ('refunded','voided') then state
      when p_outcome in ('refunded','voided','paid') then p_outcome
      when state = 'paid' then 'paid'
      else p_outcome
    end,
    updated_at = clock_timestamp()
  where paymob_order_id = p_order;
  select * into p from public.exam_payments where paymob_order_id=p_order;
  if p.quote_id is not null then
    select status into qs from public.price_quotes where id = p.quote_id;
    if p.state = 'paid' and qs <> 'confirmed' then
      perform public.price_quote_confirm(p.quote_id, 'paymob:' || p_order, p_amount, p_currency);
    elsif p.state in ('failed','voided') and qs = 'open' then
      perform public.price_quote_release(p.quote_id, 'Paymob ' || p.state);
    elsif p.state = 'refunded' and qs = 'confirmed' then
      insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
      values ('quote', p.quote_id::text, 'paymob-refund', jsonb_build_object('order', p_order, 'transaction', p_txn), 'Paymob callback');
    end if;
  end if;
  return p.state;
end $$;

-- Checkout could not be created at Paymob: free the quote (and its promotion unit) at once.
create or replace function public.release_exam_checkout(p_test_id uuid, p_candidate uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.exam_payments;
begin
  update public.exam_payments set state = 'failed', updated_at = clock_timestamp()
   where test_id = p_test_id and candidate_id = p_candidate and state = 'creating' returning * into p;
  if not found then return 'unchanged'; end if;
  if p.quote_id is not null then perform public.price_quote_release(p.quote_id, 'Paymob checkout not created'); end if;
  return 'released';
end $$;

-- Report email: claim once, record failures, and list what still needs sending (retry without duplicates).
create or replace function public.report_email_failed(p_payment_id uuid, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.exam_payments set report_emailed_at = null, report_email_attempts = report_email_attempts + 1,
         report_email_error = left(p_error, 300) where id = p_payment_id
$$;
create or replace function public.report_email_due(p_limit int default 20) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.exam_payments
   where state = 'paid' and report_emailed_at is null and report_email_attempts < 5 and updated_at < clock_timestamp() - interval '2 minutes'
   order by updated_at limit least(greatest(p_limit, 1), 50)
$$;

revoke all on function public.release_exam_checkout(uuid, uuid), public.report_email_failed(uuid, text), public.report_email_due(int)
  from public, anon, authenticated;
grant execute on function public.release_exam_checkout(uuid, uuid), public.report_email_failed(uuid, text), public.report_email_due(int),
  public.reserve_exam_payment(uuid, uuid, jsonb), public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text),
  public.commerce_policy_set(text, jsonb, text) to service_role;
revoke all on function public.reserve_exam_payment(uuid, uuid, jsonb), public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text)
  from public, anon, authenticated;
commit;
