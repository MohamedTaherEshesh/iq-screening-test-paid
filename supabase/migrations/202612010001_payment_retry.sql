-- OMS-DEF-261130-PAY-01: Paymob payment recovery (retry, three permitted attempts, duplicate-payment guard).
-- PROPOSED, not applied. Run only with the owner's approval. Works on the live omsaze-staging schema of 1 Dec 2026
-- (before the DEV package) and after 202611300002 (checkout quotes): quote steps run only when a quote is linked.
-- Rollback: 202612010001_rollback.sql
--
-- Found on 2026-12-01 (order 666721972): Paymob's checkout lets the payer try again inside the same order.
-- The first card attempt (txn 585024884) failed; the second (txn 585025634) was refused by our callback with 409
-- because exam_payments allowed only ONE transaction per order. Had that retry succeeded, the money would have been
-- taken while the report stayed locked. After a failure the candidate could also never start a new checkout
-- (exam-payment answered "This payment attempt already exists").
--
-- What changes:
--   * exam_payment_orders: every Paymob order ever created for a payment (old checkouts stay traceable).
--   * exam_payment_transactions: every Paymob transaction, once (txn id is unique, so repeated callbacks are no-ops).
--   * exam_payments.failed_attempts: failed card attempts for this exam (all checkouts together).
--   * record_exam_payment_event: accepts a new transaction on the same order while the payment is not paid;
--     accepts callbacks for an older order of the same payment; a second SUCCESS after the payment is already paid
--     is recorded as 'duplicate' (needs a refund) instead of being lost; refund/void only acts on the paying txn.
--     The quote is kept open while attempts remain and released when they are used up.
--   * reopen_exam_payment: exam-payment calls it when a candidate presses Pay again after a failure. Allowed while
--     failed_attempts < 3 (the permitted three); keeps the locked amount and quote.
begin;

alter table public.exam_payments add column if not exists failed_attempts int not null default 0;

create table if not exists public.exam_payment_orders (
  paymob_order_id bigint primary key,
  payment_id uuid not null references public.exam_payments(id) on delete cascade,
  checkout_no int not null,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.exam_payment_transactions (
  transaction_id bigint primary key,
  paymob_order_id bigint not null,
  payment_id uuid not null references public.exam_payments(id) on delete cascade,
  outcome text not null check (outcome in ('pending','failed','paid','refunded','voided','duplicate')),
  amount_cents int not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index if not exists exam_payment_transactions_payment_idx on public.exam_payment_transactions (payment_id);
alter table public.exam_payment_orders enable row level security;
alter table public.exam_payment_transactions enable row level security;
revoke all on public.exam_payment_orders, public.exam_payment_transactions from public, anon, authenticated;

-- Backfill what exists today.
insert into public.exam_payment_orders (paymob_order_id, payment_id, checkout_no)
  select paymob_order_id, id, 1 from public.exam_payments where paymob_order_id is not null on conflict do nothing;
insert into public.exam_payment_transactions (transaction_id, paymob_order_id, payment_id, outcome, amount_cents)
  select transaction_id, paymob_order_id, id, case when state in ('pending','failed','paid','refunded','voided') then state else 'failed' end, amount_cents
    from public.exam_payments where transaction_id is not null and paymob_order_id is not null on conflict do nothing;
update public.exam_payments set failed_attempts = 1 where state = 'failed' and transaction_id is not null and failed_attempts = 0;

-- Every attached order is remembered (same checks as the live function).
create or replace function public.attach_exam_payment(p_test_id uuid, p_candidate uuid, p_order bigint, p_integration bigint, p_checkout text)
returns text language plpgsql set search_path to '' as $$
declare p public.exam_payments; n int;
begin
  if p_order<=0 or p_integration<=0 or p_checkout not like 'https://accept.paymob.com/unifiedcheckout/?publicKey=%' then return 'invalid'; end if;
  update public.exam_payments set paymob_order_id=p_order, integration_id=p_integration, checkout_url=p_checkout, state='ready', updated_at=clock_timestamp()
   where test_id=p_test_id and candidate_id=p_candidate and state='creating' and paymob_order_id is null returning * into p;
  if not found then return 'conflict'; end if;
  select count(*)+1 into n from public.exam_payment_orders where payment_id = p.id;
  insert into public.exam_payment_orders (paymob_order_id, payment_id, checkout_no) values (p_order, p.id, n);
  return 'ok';
end $$;

-- Pay again after a failure: new checkout on the same payment row (same amount, same quote).
create or replace function public.reopen_exam_payment(p_test_id uuid, p_candidate uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.exam_payments;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_test_id::text, 29));
  select * into p from public.exam_payments where test_id = p_test_id and candidate_id = p_candidate for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if p.state = 'paid' then return jsonb_build_object('result', 'paid'); end if;
  if p.state not in ('failed', 'voided') then return jsonb_build_object('result', 'busy', 'state', p.state); end if;
  if p.failed_attempts >= 3 then return jsonb_build_object('result', 'exhausted', 'failed_attempts', p.failed_attempts); end if;
  update public.exam_payments set state = 'creating', paymob_order_id = null, transaction_id = null, checkout_url = null,
         updated_at = clock_timestamp() where id = p.id returning * into p;
  return to_jsonb(p) || jsonb_build_object('result', 'reopened', 'existing', false);
end $$;

-- Paymob callback (replaces the 202611300002 version; quote steps kept).
create or replace function public.record_exam_payment_event(p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text)
returns text language plpgsql set search_path to '' as $$
declare p public.exam_payments; pid uuid; prev text; qs text; result text; qid uuid;
begin
  if p_txn<=0 or p_order<=0 or p_integration<=0 or p_amount<=0 or p_amount>100000000 or p_currency<>'EGP' or p_outcome not in ('pending','failed','paid','refunded','voided') then return 'invalid'; end if;
  select payment_id into pid from public.exam_payment_orders where paymob_order_id = p_order;
  if pid is null then select id into pid from public.exam_payments where paymob_order_id = p_order; end if;
  if pid is null then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended(pid::text, 31));
  select * into p from public.exam_payments where id = pid for update;
  if p.integration_id<>p_integration or p.amount_cents<>p_amount then return 'conflict'; end if;

  select outcome into prev from public.exam_payment_transactions where transaction_id = p_txn;
  if prev is not null and prev = p_outcome then return p.state; end if;            -- repeated callback: no change
  if prev is null then
    insert into public.exam_payment_transactions (transaction_id, paymob_order_id, payment_id, outcome, amount_cents)
    values (p_txn, p_order, pid, p_outcome, p_amount);
  else
    update public.exam_payment_transactions set outcome = p_outcome, updated_at = clock_timestamp() where transaction_id = p_txn;
  end if;

  if p_outcome = 'paid' then
    if p.state = 'paid' and p.transaction_id is distinct from p_txn then
      update public.exam_payment_transactions set outcome = 'duplicate' where transaction_id = p_txn;
      result := 'duplicate';                                                        -- second charge: refund it
    else
      update public.exam_payments set state = 'paid', transaction_id = p_txn, paymob_order_id = p_order, updated_at = clock_timestamp() where id = pid;
    end if;
  elsif p_outcome in ('refunded','voided') then
    if p.transaction_id = p_txn and p.state in ('paid','pending','ready') then
      update public.exam_payments set state = p_outcome, updated_at = clock_timestamp() where id = pid;
    end if;
  elsif p_outcome = 'failed' then
    if p.state not in ('paid','refunded') and prev is null then
      update public.exam_payments set state = case when paymob_order_id = p_order then 'failed' else state end,
             transaction_id = case when paymob_order_id = p_order then p_txn else transaction_id end,
             failed_attempts = failed_attempts + 1, updated_at = clock_timestamp() where id = pid;
    end if;
  elsif p_outcome = 'pending' then
    if p.state in ('ready','failed') and p.paymob_order_id = p_order then
      update public.exam_payments set state = 'pending', transaction_id = p_txn, updated_at = clock_timestamp() where id = pid;
    end if;
  end if;

  select * into p from public.exam_payments where id = pid;
  qid := (to_jsonb(p) ->> 'quote_id')::uuid;      -- column exists only after 202611300002
  if qid is not null then
    select status into qs from public.price_quotes where id = qid;
    if p.state = 'paid' and qs <> 'confirmed' then
      perform public.price_quote_confirm(qid, 'paymob:' || p.paymob_order_id, p.amount_cents, p_currency);
    elsif ((p.state = 'failed' and p.failed_attempts >= 3) or p.state = 'voided') and qs = 'open' then
      perform public.price_quote_release(qid, 'Paymob ' || p.state);
    elsif p.state = 'refunded' and qs = 'confirmed' then
      insert into public.commerce_audit (area, object_id, action, new_values, changed_by)
      values ('quote', qid::text, 'paymob-refund', jsonb_build_object('order', p_order, 'transaction', p_txn), 'Paymob callback');
    end if;
  end if;
  return coalesce(result, p.state);
end $$;

revoke all on function public.reopen_exam_payment(uuid, uuid), public.attach_exam_payment(uuid, uuid, bigint, bigint, text),
  public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text) from public, anon, authenticated;
grant execute on function public.reopen_exam_payment(uuid, uuid), public.attach_exam_payment(uuid, uuid, bigint, bigint, text),
  public.record_exam_payment_event(bigint, bigint, bigint, integer, text, text) to service_role;
commit;
