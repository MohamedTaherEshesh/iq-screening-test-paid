-- OMS-DEV-083 (OMS-MND-261130-35) and OMS-DEV-095 (OMS-MND-261130-36): database test. DISPOSABLE PostgreSQL only.
-- Run after the chain + 202611300010 + 202611300012 + 202611300020 + 202611300021 (CMC/tests/OMS-DEV-PKG-083-095-098.sh builds it).
\set ON_ERROR_STOP 1
create temp table if not exists ctx (k text primary key, v text);
create or replace function pg_temp.ctx(k text) returns text language sql as $$ select v from ctx where ctx.k = $1 $$;
create or replace function pg_temp.put(k text, v text) returns void language sql as $$ insert into ctx values ($1, $2) on conflict (k) do update set v = excluded.v $$;
create or replace function pg_temp.fails(sql text, expect text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then
  if sqlerrm !~* expect then raise notice 'unexpected error for [%]: %', left(sql, 80), sqlerrm; return false; end if; return true; end $$;

-- ---------------------------------------------------------------- setup: one Arabic and one English company, prices, CBE rate
do $$
declare r jsonb; cid uuid; code text; tok text; i int; ref text; mail text;
begin
  for i in 1..2 loop
    mail := 'pay' || i || '@t30.example';
    r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', case i when 1 then 'شركة النيل للاختبار' else 'Delta Pay Co' end,
          'country', 'EG', 'contact_name', 'Test Person', 'email', mail, 'phone', '+20 1000000000', 'consent', 'yes'));
    ref := r ->> 'reference';
    select id into cid from public.corporate_accounts where reference = ref;
    update public.corporate_accounts set status = 'active', tax_no = '123-456-789', address = '1 Nile St', billing_email = 'ap' || i || '@t30.example',
           language = case i when 1 then 'ar' else 'en' end where id = cid;
    code := public.corporate_request_code(ref, mail) ->> 'code';
    tok := public.corporate_verify_code(ref, mail, code) ->> 'token';
    perform pg_temp.put('cid' || i, cid::text); perform pg_temp.put('tok' || i, tok);
  end loop;
  if not exists (select 1 from public.exam_prices where exam_tag = 'manager-reasoning-score' and price_type = 'individual') then
    insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
    values ('Price_Manager_MindProof_Reasoning_Score', 'manager-reasoning-score', 'USD', 2500, now() - interval '1 day', 'test', 'individual');
  end if;
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'test');
  perform public.fx_rate_record('USD', 'EGP', 50.00, 'sell', 'CBE-manual', 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '1 hour', 'test');
end $$;

-- ---------------------------------------------------------------- OMS-DEV-083 acknowledgment email
do $$
declare r jsonb; o public.corporate_email_outbox; d jsonb; n int; before int;
begin
  before := (select count(*) from public.corporate_email_outbox where kind = 'request_received');
  r := public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":10,"cognitive_manager":0},"notes":"Arabic company"}');
  perform pg_temp.put('reqA', r ->> 'reference');
  select * into o from public.corporate_email_outbox where kind = 'request_received' and doc_no = r ->> 'reference';
  assert o.id is not null, '083-1 acknowledgment queued automatically when the request is submitted';
  assert o.to_email = 'pay1@t30.example' and o.language = 'ar' and o.status = 'queued', '083-2 sent to the company admin email in the company language';
  d := public.q2c_request_ack_doc(r ->> 'reference');
  assert d ->> 'service_ar' = 'التقييم' and d ->> 'service_en' = 'Assessment' and (d ->> 'total')::int = 10, '083-3 content: service in EN and AR, total';
  assert jsonb_array_length(d -> 'lines') = 1 and d -> 'lines' -> 0 ->> 'name_ar' like 'مؤشر MindProof%', '083-4 lines with Arabic names, zero lines left out';
  r := public.corporate_request_service(pg_temp.ctx('tok2'), '{"service":"assessment","lines":{"mindproof_manager":6}}');
  perform pg_temp.put('reqB', r ->> 'reference');
  assert (select language from public.corporate_email_outbox where kind = 'request_received' and doc_no = r ->> 'reference') = 'en', '083-5 English company gets English first';
  assert (select count(*) from public.corporate_email_outbox where kind = 'request_received') = before + 2, '083-6 exactly one email per request';
  -- the same doc can never be queued twice (unique kind + doc_no), and the worker claims it once
  insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email) values ('request_received', r ->> 'reference', pg_temp.ctx('cid2')::uuid, 'x@t30.example') on conflict do nothing;
  assert (select count(*) from public.corporate_email_outbox where kind = 'request_received' and doc_no = r ->> 'reference') = 1, '083-7 no duplicate acknowledgment';
  -- a company whose email is unusable still saves its request; nothing is queued, the audit says why
  update public.corporate_accounts set email = 'broken@x.c1' where id = pg_temp.ctx('cid2')::uuid;
  -- (inserted directly: changing the company email closes its admin session, OMS-MND-261127-04 T24)
  insert into public.corporate_service_requests (reference, company_id, service_code, request_year, total_qty)
  values ('SR-TEST-NOMAIL', pg_temp.ctx('cid2')::uuid, 'assessment', 2026, 1);
  update public.corporate_accounts set email = 'pay2@t30.example' where id = pg_temp.ctx('cid2')::uuid;
  assert not exists (select 1 from public.corporate_email_outbox where doc_no = 'SR-TEST-NOMAIL'), '083-8 request saved, no email to an unusable address';
  assert exists (select 1 from public.corporate_q2c_audit where entity_no = 'SR-TEST-NOMAIL' and action = 'not_queued'), '083-8b reason recorded';
  assert not has_function_privilege('anon', 'public.q2c_request_ack_doc(text)', 'execute')
     and not has_function_privilege('authenticated', 'public.q2c_request_ack_doc(text)', 'execute')
     and has_function_privilege('service_role', 'public.q2c_request_ack_doc(text)', 'execute'), '083-9 content readable by the server only';
  raise notice 'PASS OMS-DEV-083 service request acknowledgment (9 checks)';
end $$;

-- ---------------------------------------------------------------- OMS-DEV-095 fixtures: an accepted quotation and an issued USD invoice
do $$
declare q jsonb; inv jsonb; i int; tok text; req text;
begin
  for i in 1..2 loop
    req := pg_temp.ctx(case i when 1 then 'reqA' else 'reqB' end); tok := pg_temp.ctx('tok' || i);
    q := public.q2c_quote_create(req, '{"currency":"USD","valid_days":30,"payment_terms_days":30}', 'admin@omsaze');
    perform public.q2c_quote_send(q ->> 'quote_no', 'admin@omsaze');
    perform public.corporate_quote_accept(tok, q ->> 'quote_no', 1, 'Mona Adel', 'CFO');
    inv := public.q2c_invoice_issue(q ->> 'quote_no', 'admin@omsaze', 'test: PO waived');
    perform pg_temp.put('inv' || i, inv ->> 'invoice_no');
  end loop;
end $$;

do $$
declare s jsonb; s2 jsonb; inv public.corporate_invoices; k public.corporate_invoice_checkouts; st text; p int;
begin
  select * into inv from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1');
  assert inv.currency = 'USD' and inv.status = 'issued', '095-0 fixture invoice issued in USD';
  -- start: amount = outstanding, converted with the official rate
  s := public.corporate_invoice_checkout_start(pg_temp.ctx('tok1'), inv.invoice_no);
  assert (s ->> 'amount_egp_cents')::bigint = round(inv.total_minor * 50.00) and (s ->> 'reuse')::boolean = false, '095-1 EGP amount = outstanding x CBE sell rate';
  assert pg_temp.fails(format('select public.corporate_invoice_checkout_start(%L, %L)', pg_temp.ctx('tok2'), inv.invoice_no), 'Unknown invoice'), '095-2 another company cannot pay this invoice';
  assert pg_temp.fails(format('select public.corporate_invoice_checkout_start(%L, %L)', pg_temp.ctx('tok1'), inv.invoice_no), 'being prepared'), '095-3 double click while preparing: refused, no second checkout';
  perform public.q2c_checkout_attach((s ->> 'checkout_id')::uuid, 900001, 4321, 'https://accept.paymob.com/unifiedcheckout/?publicKey=pk_test_x&clientSecret=csk_test_y');
  s2 := public.corporate_invoice_checkout_start(pg_temp.ctx('tok1'), inv.invoice_no);
  assert (s2 ->> 'reuse')::boolean and s2 ->> 'checkout_id' = s ->> 'checkout_id', '095-4 second click reuses the open checkout';
  assert (select count(*) from public.corporate_invoice_checkouts where invoice_id = inv.id and status in ('creating','ready')) = 1, '095-5 one open checkout per invoice';
  -- callbacks
  assert public.q2c_checkout_event(77001, 999999, 4321, 100, 'EGP', 'paid') = 'unknown', '095-6 unknown order ignored';
  assert public.q2c_checkout_event(77001, 900001, 4321, (s ->> 'amount_egp_cents')::bigint - 1, 'EGP', 'paid') = 'conflict', '095-7 wrong amount never booked';
  assert public.q2c_checkout_event(77001, 900001, 9999, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'paid') = 'conflict', '095-8 wrong integration never booked';
  assert public.q2c_checkout_event(77001, 900001, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'pending') = 'pending', '095-9 pending keeps it open';
  st := public.q2c_checkout_event(77001, 900001, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'paid');
  select * into inv from public.corporate_invoices where id = inv.id;
  assert st = 'paid' and inv.status = 'paid' and inv.paid_minor = inv.total_minor, '095-10 payment confirmed: invoice paid in full';
  assert exists (select 1 from public.corporate_invoice_payments where invoice_id = inv.id and method = 'paymob' and payment_ref = 'PAYMOB-77001'), '095-11 payment booked as Paymob with the transaction reference';
  assert public.q2c_checkout_event(77001, 900001, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'paid') = 'duplicate', '095-12 repeated callback: duplicate, nothing booked again';
  assert public.q2c_checkout_event(77002, 900001, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'paid') = 'needs_refund', '095-13 second transaction on a paid order flagged for refund';
  select count(*) into p from public.corporate_invoice_payments where invoice_id = inv.id;
  assert p = 1 and (select paid_minor from public.corporate_invoices where id = inv.id) = inv.total_minor, '095-14 still exactly one payment, never overpaid';
  assert pg_temp.fails(format('select public.corporate_invoice_checkout_start(%L, %L)', pg_temp.ctx('tok1'), inv.invoice_no), 'Invoice is paid'), '095-15 paid invoice cannot be paid again';
  assert exists (select 1 from public.corporate_email_outbox where kind = 'payment_received' and invoice_no = inv.invoice_no and to_email = 'ap1@t30.example' and language = 'ar'),
    '095-16 payment confirmation email queued (billing email, company language)';
  assert (public.q2c_payment_mail_doc((select doc_no from public.corporate_email_outbox where kind = 'payment_received' and invoice_no = inv.invoice_no)) ->> 'payment_ref') = 'PAYMOB-77001',
    '095-17 confirmation content found';
  assert (public.corporate_invoice_checkout_status(pg_temp.ctx('tok1'), inv.invoice_no) -> 'checkout' ->> 'status') = 'paid', '095-18 return page sees the paid state';
  raise notice 'PASS OMS-DEV-095 checkout, confirmation, duplicates (part 1, 18 checks)';
end $$;

do $$
declare s jsonb; inv public.corporate_invoices; st text; r jsonb;
begin
  select * into inv from public.corporate_invoices where invoice_no = pg_temp.ctx('inv2');
  -- failed card: checkout closes, a new one can start
  s := public.corporate_invoice_checkout_start(pg_temp.ctx('tok2'), inv.invoice_no);
  perform public.q2c_checkout_attach((s ->> 'checkout_id')::uuid, 900002, 4321, 'https://accept.paymob.com/unifiedcheckout/?x=1');
  assert public.q2c_checkout_event(78001, 900002, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'failed') = 'failed', '095-19 declined card recorded as failed';
  s := public.corporate_invoice_checkout_start(pg_temp.ctx('tok2'), inv.invoice_no);
  assert not (s ->> 'reuse')::boolean, '095-20 new checkout after a failed one';
  perform public.q2c_checkout_attach((s ->> 'checkout_id')::uuid, 900003, 4321, 'https://accept.paymob.com/unifiedcheckout/?x=2');
  -- bank transfer of the full amount arrives first, then the Paymob success: no overpayment, refund flagged
  r := public.q2c_invoice_record_payment(inv.invoice_no, inv.total_minor, 'bank_transfer', 'NBE-PAY-1', now() - interval '5 minutes', 'admin@omsaze');
  st := public.q2c_checkout_event(78002, 900003, 4321, (s ->> 'amount_egp_cents')::bigint, 'EGP', 'paid');
  assert st = 'needs_refund', '095-21 Paymob success after a bank transfer is not booked';
  assert (select count(*) from public.corporate_invoice_payments where invoice_id = inv.id) = 1
     and (select paid_minor from public.corporate_invoices where id = inv.id) = inv.total_minor, '095-22 invoice not overpaid';
  assert (select status from public.corporate_invoice_checkouts where paymob_order_id = 900003) = 'needs_refund', '095-23 checkout shows needs_refund for the admin';
  -- expired checkout is closed on the next start; partial payment changes the amount
  assert not has_function_privilege('anon', 'public.q2c_checkout_event(bigint,bigint,bigint,bigint,text,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.corporate_invoice_checkout_start(text,text)', 'execute')
     and has_function_privilege('service_role', 'public.q2c_checkout_event(bigint,bigint,bigint,bigint,text,text)', 'execute'), '095-24 only the server can book callbacks';
  raise notice 'PASS OMS-DEV-095 failures, bank-first race, privileges (part 2, 6 checks)';
end $$;
do $$ begin raise notice 'ALL OMS-DEV-083/095 DB TESTS PASSED'; end $$;
