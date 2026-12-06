-- Manager prices and a CBE rate as the owner's admin page would set them (same values as OMS-DEV-084-100-q2c.sql). DISPOSABLE PostgreSQL only.
do $$ begin
  if not exists (select 1 from public.exam_prices where exam_tag = 'manager-reasoning-score' and price_type = 'individual') then
    insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
    values ('Price_Manager_MindProof_Reasoning_Score', 'manager-reasoning-score', 'USD', 2500, now() - interval '1 day', 'test', 'individual');
  end if;
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'test');
  perform public.fx_rate_record('USD', 'EGP', 47.50, 'sell', 'CBE-manual', 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '2 hours', 'test');
end $$;
