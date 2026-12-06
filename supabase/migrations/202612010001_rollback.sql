-- Rollback for OMS-DEF-261130-PAY-01 (202612010001_payment_retry.sql).
-- Restores attach_exam_payment (live body) and record_exam_payment_event (202611300002 body), then removes the
-- retry objects. Payments made on a reopened checkout keep their final state in exam_payments.
begin;
create or replace function public.attach_exam_payment(p_test_id uuid, p_candidate uuid, p_order bigint, p_integration bigint, p_checkout text)
returns text language plpgsql set search_path to '' as $$
begin
  if p_order<=0 or p_integration<=0 or p_checkout not like 'https://accept.paymob.com/unifiedcheckout/?publicKey=%' then return 'invalid'; end if;
  update public.exam_payments set paymob_order_id=p_order, integration_id=p_integration, checkout_url=p_checkout, state='ready', updated_at=clock_timestamp()
  where test_id=p_test_id and candidate_id=p_candidate and state='creating' and paymob_order_id is null;
  if not found then return 'conflict'; end if;
  return 'ok';
end $$;
-- Paymob callback. Body of the live function plus the quote steps at the end (same transaction).
create or replace function public.record_exam_payment_event(p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text)
returns text language plpgsql set search_path to '' as $$
declare p public.exam_payments; qs text; qid uuid;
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
  qid := (to_jsonb(p) ->> 'quote_id')::uuid;   -- same as 202611300002; also valid before that migration (no quote column)
  if qid is not null then
    select status into qs from public.price_quotes where id = qid;
    if p.state = 'paid' and qs <> 'confirmed' then
      perform public.price_quote_confirm(qid, 'paymob:' || p_order, p_amount, p_currency);
    elsif p.state in ('failed','voided') and qs = 'open' then
      perform public.price_quote_release(qid, 'Paymob ' || p.state);
    elsif p.state = 'refunded' and qs = 'confirmed' then
      insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
      values ('quote', qid::text, 'paymob-refund', jsonb_build_object('order', p_order, 'transaction', p_txn), 'Paymob callback');
    end if;
  end if;
  return p.state;
end $$;
drop function if exists public.reopen_exam_payment(uuid, uuid);
drop table if exists public.exam_payment_transactions;
drop table if exists public.exam_payment_orders;
alter table public.exam_payments drop column if exists failed_attempts;
revoke all on function public.attach_exam_payment(uuid, uuid, bigint, bigint, text), public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text) from public, anon, authenticated;
grant execute on function public.attach_exam_payment(uuid, uuid, bigint, bigint, text), public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text) to service_role;
commit;
