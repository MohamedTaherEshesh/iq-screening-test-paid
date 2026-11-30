-- OMS-DEV-098 (OMS-MND-261130-37): reconciliation test. DISPOSABLE PostgreSQL only. Runs after CMC/tests/OMS-DEV-083-095.sql
-- (same database: two paid invoices, one by Paymob, one by bank transfer NBE-PAY-1 with a Paymob payment flagged for refund).
\set ON_ERROR_STOP 1
create or replace function pg_temp.codes(rep jsonb) returns text language sql as $$
  select coalesce(string_agg(distinct e ->> 'code', ',' order by e ->> 'code'), '') from jsonb_array_elements(rep -> 'exceptions') e $$;
do $$
declare rep jsonb; r jsonb; inv2 public.corporate_invoices; l bigint; pay bigint; run jsonb; exp jsonb; c text;
begin
  select * into inv2 from public.corporate_invoices where invoice_no = pg_temp.ctx('inv2');
  rep := public.q2c_reconciliation(current_date - 1, current_date);
  c := pg_temp.codes(rep);
  raise notice 'SETUP first report exceptions: %', c;
  assert c like '%R5%' and c like '%R7%', '098-1 open items found: bank transfer not on statement (R5), Paymob refund needed (R7)';
  assert (rep -> 'summary' -> 'paymob' ->> 'needs_refund')::int = 1 and jsonb_array_length(rep -> 'summary' -> 'payments') >= 2, '098-2 summary by method and Paymob state';
  -- statement: the bank transfer, an unrelated credit, and the same transfer pasted twice
  r := public.q2c_bank_lines_import(jsonb_build_array(
         jsonb_build_object('value_date', current_date, 'amount_minor', inv2.total_minor::text, 'currency', inv2.currency, 'bank_ref', 'nbe-pay-1', 'description', 'Delta Pay Co'),
         jsonb_build_object('value_date', current_date, 'amount_minor', '123400', 'currency', 'EGP', 'bank_ref', 'INT-CREDIT-77', 'description', 'Bank interest'),
         jsonb_build_object('value_date', current_date, 'amount_minor', inv2.total_minor::text, 'currency', inv2.currency, 'bank_ref', 'nbe-pay-1')), 'admin@omsaze');
  assert (r ->> 'added')::int = 2 and (r ->> 'duplicates_skipped')::int = 1 and (r ->> 'auto_matched')::int = 1, '098-3 import: duplicates skipped, transfer matched by reference';
  assert pg_temp.fails($q$select public.q2c_bank_lines_import('[{"value_date":"2026-11-30","amount_minor":"870.00","currency":"USD","bank_ref":"X-1"}]', 'a')$q$, 'digits only'), '098-4 amounts must be minor units (lesson "870.00")';
  assert pg_temp.fails(format('select public.q2c_bank_lines_import(%L, ''a'')', jsonb_build_array(jsonb_build_object('value_date', current_date + 1, 'amount_minor', '1', 'currency', 'USD', 'bank_ref', 'FUT-1'))), 'future'), '098-5 future value date refused';
  rep := public.q2c_reconciliation(current_date - 1, current_date); c := pg_temp.codes(rep);
  assert c not like '%R5%' and c like '%R6%', '098-6 matched transfer leaves R5; unrelated credit shows as R6';
  select id into l from public.corporate_bank_statement_lines where bank_ref = 'INT-CREDIT-77';
  select p.id into pay from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id where i.invoice_no = pg_temp.ctx('inv1');
  assert pg_temp.fails(format('select public.q2c_bank_match(%s, %s, ''a'')', l, pay), 'Only bank transfers'), '098-7 a Paymob payment is never matched to a bank line';
  assert pg_temp.fails(format('select public.q2c_bank_ignore(%s, ''a'', '''')', l), 'note is required'), '098-8 ignoring a credit needs a note';
  perform public.q2c_bank_ignore(l, 'admin@omsaze', 'Bank interest, not a customer payment');
  rep := public.q2c_reconciliation(current_date - 1, current_date); c := pg_temp.codes(rep);
  assert c not like '%R6%', '098-9 ignored credit leaves the exceptions';
  -- rule 2: same amount and date, different reference, only one candidate
  r := public.corporate_request_service(pg_temp.ctx('tok2'), '{"service":"assessment","lines":{"mindproof_manager":2}}');
  r := public.q2c_quote_create(r ->> 'reference', '{"currency":"USD"}', 'admin@omsaze');
  perform public.q2c_quote_send(r ->> 'quote_no', 'admin@omsaze');
  perform public.corporate_quote_accept(pg_temp.ctx('tok2'), r ->> 'quote_no', 1, 'Omar Said', 'Owner');
  r := public.q2c_invoice_issue(r ->> 'quote_no', 'admin@omsaze', 'test: PO waived');
  perform public.q2c_invoice_record_payment(r ->> 'invoice_no', 100, 'bank_transfer', 'CIB-REF-9', now(), 'admin@omsaze');
  r := public.q2c_bank_lines_import(jsonb_build_array(jsonb_build_object('value_date', current_date, 'amount_minor', '100', 'currency', 'USD', 'bank_ref', 'TRF 0099 CIB')), 'admin@omsaze');
  assert (r ->> 'auto_matched')::int = 1 and (select match_rule from public.corporate_bank_statement_lines where bank_ref = 'TRF 0099 CIB') = 'amount_date', '098-10 matched by amount and date when exactly one fits';
  -- ERP: a payment message failing for more than an hour is an exception
  update public.corporate_erp_outbox set status = 'failed', last_error = 'ERP endpoint not configured', created_at = now() - interval '2 hours'
   where id = (select min(id) from public.corporate_erp_outbox where kind = 'payment');
  rep := public.q2c_reconciliation(current_date - 1, current_date); c := pg_temp.codes(rep);
  assert c like '%R3%', '098-11 payment not delivered to the ERP is flagged (R3)';
  update public.corporate_erp_outbox set status = 'sent', erp_ref = 'OMSAZE:test', sent_at = now() where kind in ('payment','invoice');
  rep := public.q2c_reconciliation(current_date - 1, current_date); c := pg_temp.codes(rep);
  assert c not like '%R3%' and c not like '%R4%', '098-12 delivered ERP messages clear R3/R4';
  raise notice 'SETUP report before sign-off: % (% exceptions)', c, rep ->> 'exception_count';
  -- sign-off
  assert pg_temp.fails(format('select public.q2c_reconciliation_sign_off(%L, %L, ''a'')', current_date - 1, current_date), 'exceptions are open'), '098-13 cannot sign off open exceptions without a note';
  run := public.q2c_reconciliation_sign_off(current_date - 1, current_date, 'admin@omsaze', 'Paymob sandbox refund for INV pending, tracked');
  assert (run ->> 'exceptions')::int = (rep ->> 'exception_count')::int, '098-14 signed off with the note and the exception count kept';
  exp := public.q2c_reconciliation_export((run ->> 'run_id')::bigint);
  assert exp ->> 'schema' = 'omsaze-erp-reconciliation-v1' and jsonb_array_length(exp -> 'payments') >= 3, '098-15 export for an external ERP';
  assert exists (select 1 from jsonb_array_elements(exp -> 'payments') p where p ->> 'payment_ref' = 'NBE-PAY-1' and p -> 'bank_line' ->> 'rule' = 'reference'), '098-16 export shows the bank line behind each transfer';
  assert (select erp_mode from public.corporate_q2c_settings where id = 1) = 'internal', '098-17 internal ERP stays the destination (no external dependency)';
  assert not has_function_privilege('anon', 'public.q2c_reconciliation(date,date)', 'execute') and not has_function_privilege('authenticated', 'public.q2c_bank_lines_import(jsonb,text)', 'execute')
     and has_function_privilege('service_role', 'public.q2c_reconciliation_overview()', 'execute'), '098-18 admin server only';
  -- internal ERP foundation: a paid invoice whose request balance is not open is flagged (simulated break, then restored)
  update public.corporate_service_requests set status = 'approved' where id = (select request_id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1'));
  rep := public.q2c_reconciliation(current_date - 1, current_date);
  assert pg_temp.codes(rep) like '%R9%', '098-19 paid invoice without an open request balance is flagged (R9)';
  update public.corporate_service_requests set status = 'paid' where id = (select request_id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1'));
  assert pg_temp.codes(public.q2c_reconciliation(current_date - 1, current_date)) not like '%R9%', '098-20 R9 clears when the balance is open';
  raise notice 'PASS OMS-DEV-098 reconciliation (20 checks)';
end $$;
do $$ begin raise notice 'ALL OMS-DEV-098 DB TESTS PASSED'; end $$;
