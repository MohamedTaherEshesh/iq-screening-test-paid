-- Fixture for the delivery integration test: one Arabic company, one sent quotation (email due), one accepted quotation with an
-- invoice that is fully paid (invoice email due, ERP invoice + payment messages due). Throwaway database only.
\set ON_ERROR_STOP 1
do $$
declare r jsonb; cid uuid; code text; tok text; ref text; req text; q1 text; q2 text; inv text;
begin
  insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
  values ('Price_Manager_MindProof_Reasoning_Score', 'manager-reasoning-score', 'USD', 2500, now() - interval '1 day', 'test', 'individual');
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'test');
  r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', 'شركة النيل للاختبار', 'country', 'EG', 'contact_name', 'Test',
        'email', 'it@t32.example', 'phone', '+20 1000000002', 'consent', 'yes', 'language', 'ar'));
  ref := r ->> 'reference';
  select id into cid from public.corporate_accounts where reference = ref;
  update public.corporate_accounts set status = 'active', billing_email = 'ap@t32.example', tax_no = '9', address = 'Cairo' where id = cid;
  code := public.corporate_request_code(ref, 'it@t32.example') ->> 'code';
  tok := public.corporate_verify_code(ref, 'it@t32.example', code) ->> 'token';
  req := public.corporate_request_service(tok, '{"service":"assessment","lines":{"mindproof_manager":5}}') ->> 'reference';
  q1 := public.q2c_quote_create(req, '{}', 'admin') ->> 'quote_no';
  perform public.q2c_quote_send(q1, 'admin');
  req := public.corporate_request_service(tok, '{"service":"assessment","lines":{"mindproof_manager":3}}') ->> 'reference';
  q2 := public.q2c_quote_create(req, '{}', 'admin') ->> 'quote_no';
  perform public.q2c_quote_send(q2, 'admin');
  perform public.corporate_quote_accept(tok, q2, 1, 'Signer', 'CFO');
  inv := public.q2c_invoice_issue(q2, 'admin', 'PO waived for test') ->> 'invoice_no';
  perform public.q2c_invoice_record_payment(inv, (select total_minor from public.corporate_invoices where invoice_no = inv), 'bank_transfer', 'FIX-1', now(), 'admin');
  raise notice 'FIXTURE % sent, % accepted, % paid', q1, q2, inv;
end $$;
