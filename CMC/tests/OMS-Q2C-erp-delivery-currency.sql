-- OMS-DEV-093. Disposable PostgreSQL only, after the ERP delivery currency migration.
\set ON_ERROR_STOP 1
begin;
insert into public.corporate_erp_outbox (kind, doc_no, payload)
values ('invoice', 'ERP-UAT-USD', '{"currency":"USD","total_minor":123456,"customer":{"email":"fixture@example.test"}}'),
       ('payment', 'ERP-UAT-EGP', '{"currency":"EGP","amount_minor":333,"payment_ref":"fixture-only"}'),
       ('payment', 'ERP-UAT-SAR', '{"currency":"SAR","amount_minor":9007199254740993}'),
       ('invoice_void', 'ERP-UAT-VOID', '{"currency":"USD","total_minor":123456}');
set local role service_role;
do $$
declare rows jsonb := public.q2c_delivery_overview() -> 'erp_items'; item jsonb;
begin
  select value into item from jsonb_array_elements(rows) where value ->> 'doc_no' = 'ERP-UAT-USD';
  assert item ->> 'currency' = 'USD' and item ->> 'amount_minor' = '123456', 'USD invoice keeps exact amount';
  assert not (item ?| array['customer','payload']), 'Overview does not expose the invoice payload';
  select value into item from jsonb_array_elements(rows) where value ->> 'doc_no' = 'ERP-UAT-EGP';
  assert item ->> 'currency' = 'EGP' and item ->> 'amount_minor' = '333', 'EGP payment keeps exact amount';
  assert not (item ?| array['payment_ref','payload']), 'Overview does not expose the payment payload';
  select value into item from jsonb_array_elements(rows) where value ->> 'doc_no' = 'ERP-UAT-SAR';
  assert item ->> 'currency' = 'SAR' and item -> 'amount_minor' = to_jsonb('9007199254740993'::text), 'SAR uses exact string minor units';
  select value into item from jsonb_array_elements(rows) where value ->> 'doc_no' = 'ERP-UAT-VOID';
  assert item ->> 'currency' is null and item ->> 'amount_minor' is null, 'Voids show no amount';
  assert not has_function_privilege('anon','public.q2c_delivery_overview()','EXECUTE'), 'Anonymous callers cannot read delivery';
  assert not has_function_privilege('authenticated','public.q2c_delivery_overview()','EXECUTE'), 'Regular authenticated callers cannot read delivery';
  raise notice 'PASS ERP overview: USD, EGP, SAR, void, exact minor units, restricted access';
end $$;
rollback;
