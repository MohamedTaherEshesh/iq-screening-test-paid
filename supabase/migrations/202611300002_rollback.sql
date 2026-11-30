-- OMS-MND-261130-06 rollback. Puts the live (29 Nov) bodies of reserve_exam_payment and record_exam_payment_event back,
-- switches the policy to 'legacy', and drops the new helpers. Payment rows and their quote links are kept (columns stay,
-- harmless) so paid history is never lost. Then redeploy exam-payment from d56980d.
begin;
update public.commerce_policy set value = '"legacy"', changed_by = 'rollback OMS-MND-261130-06', changed_at = clock_timestamp() where key = 'checkout_engine';

create or replace function public.reserve_exam_payment(p_test_id uuid, p_candidate uuid, p_quote jsonb)
returns jsonb language plpgsql set search_path to 'public', 'pg_temp' as $$
declare t public.exam_payments; s public.university_challenge_sessions; pid bigint; usd int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_test_id::text,29));
  select * into s from public.university_challenge_sessions where id = p_test_id;
  if not found or s.candidate_id <> p_candidate or s.submitted is not true or s.result is null then
    return null;
  end if;
  select * into t from public.exam_payments where test_id = p_test_id;
  if found then
    if t.candidate_id <> p_candidate then return null; end if;
    return to_jsonb(t) || jsonb_build_object('existing', true);
  end if;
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

create or replace function public.record_exam_payment_event(p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text)
returns text language plpgsql set search_path to '' as $$
declare p public.exam_payments;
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
  return p.state;
end $$;

drop function if exists public.release_exam_checkout(uuid, uuid);
drop function if exists public.report_email_failed(uuid, text);
drop function if exists public.report_email_due(int);
commit;
