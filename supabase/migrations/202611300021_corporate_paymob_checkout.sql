-- OMS-MND-261130-36 = OMS-DEV-095: corporate invoices paid online with Paymob (SANDBOX only while testing), payment confirmation
-- email, and duplicate-payment prevention. PROPOSED, not applied. Needs 202611300010, 202611300012, 202611300020 and the
-- commerce engine (fx_convert, official CBE rates). Apply after 202611300020.
-- Rules:
--   * A checkout is for the OUTSTANDING amount of an issued / partially paid invoice, charged in EGP. A USD/SAR invoice is converted
--     with the official CBE rate in force (same fx_convert as the exam checkout); the rate evidence is stored on the checkout.
--   * At most one open checkout per invoice (unique index). A second click reuses the open one; a stale one is closed first.
--   * A Paymob transaction is recorded once (unique transaction id; payment reference PAYMOB-<transaction>), and only with the
--     exact EGP amount, currency and test integration of its checkout.
--   * If the invoice was meanwhile paid another way (bank transfer) or voided, a successful Paymob payment is NOT booked (no
--     overpayment): the checkout becomes needs_refund and shows on the admin reconciliation page.
--   * Payment confirmation: every recorded invoice payment (any method) queues one bilingual 'payment_received' email.
begin;
create table if not exists public.corporate_invoice_checkouts (
  id                   uuid primary key default gen_random_uuid(),
  invoice_id           bigint not null references public.corporate_invoices(id) on delete cascade,
  company_id           uuid not null references public.corporate_accounts(id) on delete cascade,
  invoice_amount_minor bigint not null check (invoice_amount_minor > 0),   -- outstanding in the invoice currency when the checkout started
  invoice_currency     text not null,
  amount_egp_cents     bigint not null check (amount_egp_cents between 100 and 100000000),
  fx                   jsonb,                                                 -- rate evidence for a non-EGP invoice
  status               text not null default 'creating' check (status in ('creating','ready','paid','failed','expired','superseded','needs_refund')),
  paymob_order_id      bigint unique,
  integration_id       bigint,
  transaction_id       bigint unique,
  checkout_url         text check (checkout_url is null or checkout_url ~ '^https://accept\.paymob\.com/'),
  payment_id           bigint references public.corporate_invoice_payments(id),
  note                 text,
  created_at           timestamptz not null default clock_timestamp(),
  expires_at           timestamptz not null default clock_timestamp() + interval '30 minutes',
  closed_at            timestamptz
);
create unique index if not exists corporate_invoice_checkouts_one_open on public.corporate_invoice_checkouts (invoice_id) where status in ('creating','ready');
create index if not exists corporate_invoice_checkouts_invoice on public.corporate_invoice_checkouts (invoice_id, created_at desc);
alter table public.corporate_invoice_checkouts enable row level security;
revoke all on public.corporate_invoice_checkouts from public, anon, authenticated;
grant select on public.corporate_invoice_checkouts to service_role;

alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings','checkout'));

-- close checkouts that can no longer be paid (time over, invoice changed); called with the invoice row locked
create or replace function public.q2c_checkout_close_stale(p_invoice_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_invoices;
begin
  select * into inv from public.corporate_invoices where id = p_invoice_id;
  update public.corporate_invoice_checkouts k set
         status = case when k.status = 'creating' or k.expires_at <= clock_timestamp() then 'expired' else 'superseded' end,
         closed_at = clock_timestamp(),
         note = case when k.status = 'creating' then 'not attached to Paymob in time' when k.expires_at <= clock_timestamp() then 'time over'
                     else 'invoice changed (outstanding ' || (inv.total_minor - inv.paid_minor) || ', status ' || inv.status || ')' end
   where k.invoice_id = p_invoice_id and k.status in ('creating','ready')
     and (k.expires_at <= clock_timestamp()
          or (k.status = 'creating' and k.created_at < clock_timestamp() - interval '2 minutes')
          or inv.status in ('paid','void') or k.invoice_amount_minor <> inv.total_minor - inv.paid_minor);
end $$;

-- Company: start (or reuse) the online payment of one of its invoices. Returns what the edge function needs for Paymob.
create or replace function public.corporate_invoice_checkout_start(p_token text, p_invoice_no text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := public.corporate_company_for_token(p_token); inv public.corporate_invoices; k public.corporate_invoice_checkouts;
        fx jsonb; egp bigint; outstanding bigint;
begin
  select * into inv from public.corporate_invoices where invoice_no = p_invoice_no and company_id = cid for update;
  if inv.id is null then raise exception 'Unknown invoice'; end if;
  perform public.q2c_checkout_close_stale(inv.id);
  if inv.status in ('paid','void') then raise exception 'Invoice is %', inv.status; end if;
  outstanding := inv.total_minor - inv.paid_minor;
  select * into k from public.corporate_invoice_checkouts where invoice_id = inv.id and status in ('creating','ready');
  if k.id is not null then
    if k.status = 'ready' and k.expires_at > clock_timestamp() + interval '5 minutes' then
      return jsonb_build_object('reuse', true, 'checkout_id', k.id, 'checkout_url', k.checkout_url, 'amount_egp_cents', k.amount_egp_cents,
                                'invoice_no', inv.invoice_no, 'outstanding_minor', outstanding, 'currency', inv.currency);
    end if;
    if k.status = 'creating' then raise exception 'Online payment is already being prepared, try again in a minute'; end if;
    update public.corporate_invoice_checkouts set status = 'expired', closed_at = clock_timestamp(), note = 'replaced (less than 5 minutes left)' where id = k.id;
  end if;
  if inv.currency = 'EGP' then egp := outstanding;
  else
    fx := public.fx_convert(inv.currency, 'EGP');
    if not coalesce((fx ->> 'usable')::boolean, false) then raise exception 'Exchange rate %/EGP is not usable: %', inv.currency, coalesce(fx ->> 'message', 'missing'); end if;
    egp := public.fx_amount(outstanding, inv.currency, 'EGP', (fx ->> 'rate')::numeric);
  end if;
  if egp < 100 or egp > 100000000 then raise exception 'Amount is out of the online payment range'; end if;
  insert into public.corporate_invoice_checkouts (invoice_id, company_id, invoice_amount_minor, invoice_currency, amount_egp_cents, fx)
  values (inv.id, cid, outstanding, inv.currency, egp, fx) returning * into k;
  perform public.q2c_log('checkout', inv.invoice_no, 'started', jsonb_build_object('checkout', k.id, 'egp_cents', egp, 'outstanding', outstanding, 'rate', fx -> 'rate'), 'company:' || cid);
  return jsonb_build_object('reuse', false, 'checkout_id', k.id, 'amount_egp_cents', egp, 'invoice_no', inv.invoice_no, 'outstanding_minor', outstanding,
                            'currency', inv.currency, 'email', lower(btrim(inv.bill_to ->> 'billing_email')), 'company', inv.bill_to ->> 'company_name');
end $$;

-- Edge function: Paymob accepted the intention (or refused it).
create or replace function public.q2c_checkout_attach(p_id uuid, p_order bigint, p_integration bigint, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.corporate_invoice_checkouts;
begin
  update public.corporate_invoice_checkouts set status = 'ready', paymob_order_id = p_order, integration_id = p_integration, checkout_url = p_url
   where id = p_id and status = 'creating' returning * into k;
  if k.id is null then raise exception 'Checkout is not waiting for Paymob'; end if;
  return jsonb_build_object('checkout_id', k.id, 'checkout_url', k.checkout_url, 'amount_egp_cents', k.amount_egp_cents);
end $$;
create or replace function public.q2c_checkout_fail(p_id uuid, p_error text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.corporate_invoice_checkouts set status = 'failed', closed_at = clock_timestamp(), note = left(p_error, 300) where id = p_id and status = 'creating';
end $$;

-- Edge function (signed Paymob callback): one transaction event. Idempotent. Returns
--   paid | duplicate | pending | failed | needs_refund | unknown | conflict
create or replace function public.q2c_checkout_event(p_txn bigint, p_order bigint, p_integration bigint, p_amount bigint, p_currency text, p_outcome text) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.corporate_invoice_checkouts; inv public.corporate_invoices; r jsonb;
begin
  select * into k from public.corporate_invoice_checkouts where paymob_order_id = p_order for update;
  if k.id is null then return 'unknown'; end if;
  if p_currency <> 'EGP' or p_amount <> k.amount_egp_cents or p_integration is distinct from k.integration_id then
    perform public.q2c_log('checkout', k.id::text, 'conflict', jsonb_build_object('txn', p_txn, 'amount', p_amount, 'currency', p_currency, 'integration', p_integration), 'paymob');
    return 'conflict';
  end if;
  if k.transaction_id is not null then
    if k.transaction_id = p_txn then
      if p_outcome in ('refunded','voided') and k.status = 'paid' then
        perform public.q2c_log('checkout', k.id::text, 'refunded_at_paymob', jsonb_build_object('txn', p_txn, 'payment', k.payment_id), 'paymob');
        update public.corporate_invoice_checkouts set note = 'Paymob reports ' || p_outcome || ' after payment: admin must reverse' where id = k.id;
        return 'needs_refund';
      end if;
      return 'duplicate';
    end if;
    if p_outcome = 'paid' then   -- a second successful transaction on an order that is already settled: never book it twice
      perform public.q2c_log('checkout', k.id::text, 'second_payment', jsonb_build_object('txn', p_txn, 'first_txn', k.transaction_id), 'paymob');
      return 'needs_refund';
    end if;
    return 'duplicate';
  end if;
  if p_outcome = 'pending' then return 'pending'; end if;
  if p_outcome <> 'paid' then
    if k.status in ('creating','ready') then
      update public.corporate_invoice_checkouts set status = 'failed', closed_at = clock_timestamp(), note = 'Paymob: ' || p_outcome where id = k.id;
    end if;
    perform public.q2c_log('checkout', k.id::text, 'failed', jsonb_build_object('txn', p_txn, 'outcome', p_outcome), 'paymob');
    return 'failed';
  end if;
  -- paid: book it unless the invoice can no longer take exactly this amount
  select * into inv from public.corporate_invoices where id = k.invoice_id for update;
  if inv.status in ('paid','void') or inv.total_minor - inv.paid_minor < k.invoice_amount_minor then
    update public.corporate_invoice_checkouts set status = 'needs_refund', transaction_id = p_txn, closed_at = clock_timestamp(),
           note = format('paid at Paymob but invoice is %s with %s outstanding: refund %s EGP cents', inv.status, inv.total_minor - inv.paid_minor, p_amount)
     where id = k.id;
    perform public.q2c_log('checkout', inv.invoice_no, 'needs_refund', jsonb_build_object('checkout', k.id, 'txn', p_txn, 'egp_cents', p_amount), 'paymob');
    return 'needs_refund';
  end if;
  r := public.q2c_invoice_record_payment(inv.invoice_no, k.invoice_amount_minor, 'paymob', 'PAYMOB-' || p_txn, clock_timestamp(), 'paymob');
  update public.corporate_invoice_checkouts set status = 'paid', transaction_id = p_txn, payment_id = (r ->> 'payment_id')::bigint, closed_at = clock_timestamp()
   where id = k.id;
  perform public.q2c_log('checkout', inv.invoice_no, 'paid', jsonb_build_object('checkout', k.id, 'txn', p_txn, 'egp_cents', p_amount, 'invoice_status', r ->> 'status'), 'paymob');
  return 'paid';
end $$;

-- Company: state of the latest online payment of an invoice (return page after Paymob).
create or replace function public.corporate_invoice_checkout_status(p_token text, p_invoice_no text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('invoice_no', i.invoice_no, 'invoice_status', i.status, 'currency', i.currency, 'total_minor', i.total_minor, 'paid_minor', i.paid_minor,
           'checkout', (select jsonb_build_object('status', k.status, 'amount_egp_cents', k.amount_egp_cents, 'created_at', k.created_at, 'closed_at', k.closed_at)
                          from public.corporate_invoice_checkouts k where k.invoice_id = i.id order by k.created_at desc limit 1))
    from public.corporate_invoices i where i.invoice_no = p_invoice_no and i.company_id = public.corporate_company_for_token(p_token) $$;

-- Payment confirmation email (any recorded payment). One per payment.
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check
  check (kind in ('quotation_sent','invoice_issued','request_received','payment_received'));
create or replace function public.q2c_email_enqueue_payment() returns trigger language plpgsql security definer set search_path = '' as $$
declare inv public.corporate_invoices; addr text;
begin
  select * into inv from public.corporate_invoices where id = new.invoice_id;
  addr := lower(btrim(inv.bill_to ->> 'billing_email'));
  if addr is null or addr !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return new; end if;
  insert into public.corporate_email_outbox (kind, doc_no, invoice_no, company_id, to_email, language)
  values ('payment_received', inv.invoice_no || '/P' || new.id, inv.invoice_no, inv.company_id, addr, coalesce(inv.bill_to ->> 'language', 'en'))
  on conflict (kind, doc_no) do nothing;
  return new;
end $$;
drop trigger if exists q2c_email_on_payment on public.corporate_invoice_payments;
create trigger q2c_email_on_payment after insert on public.corporate_invoice_payments for each row execute function public.q2c_email_enqueue_payment();

create or replace function public.q2c_payment_mail_doc(p_doc_no text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('invoice_no', i.invoice_no, 'company', i.bill_to ->> 'company_name', 'currency', p.currency, 'amount_minor', p.amount_minor,
           'method', p.method, 'payment_ref', p.payment_ref, 'received_at', p.received_at, 'invoice_status', i.status,
           'total_minor', i.total_minor, 'paid_minor', i.paid_minor)
    from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id
   where i.invoice_no = split_part(p_doc_no, '/P', 1) and p.id = nullif(split_part(p_doc_no, '/P', 2), '')::bigint $$;

do $$ declare f text; begin
  foreach f in array array['q2c_checkout_close_stale(bigint)','corporate_invoice_checkout_start(text,text)','q2c_checkout_attach(uuid,bigint,bigint,text)',
    'q2c_checkout_fail(uuid,text)','q2c_checkout_event(bigint,bigint,bigint,bigint,text,text)','corporate_invoice_checkout_status(text,text)',
    'q2c_email_enqueue_payment()','q2c_payment_mail_doc(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
do $$ begin raise notice 'OMS-MND-261130-36 corporate Paymob checkout (202611300021) applied'; end $$;
commit;
