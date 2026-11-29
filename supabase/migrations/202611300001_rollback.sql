-- Rollback of OMS-MND-261130-01..05. Keeps copies of everything recorded, then removes the engine.
-- Prices set in EGP/SAR or as Corporate default stay in the backup; they are removed from exam_prices so the
-- old USD-only rules can come back.
begin;
create table if not exists public.cmc_backup_oms_mnd_261130_prices as select * from public.exam_prices where price_type = 'corporate_default' or currency <> 'USD';
create table if not exists public.cmc_backup_oms_mnd_261130_fx as select * from public.fx_rates;
create table if not exists public.cmc_backup_oms_mnd_261130_promotions as select * from public.promotions;
create table if not exists public.cmc_backup_oms_mnd_261130_promotion_ledger as select * from public.promotion_ledger;
create table if not exists public.cmc_backup_oms_mnd_261130_quotes as select * from public.price_quotes;
create table if not exists public.cmc_backup_oms_mnd_261130_scope as select * from public.assessment_scope_settings;
create table if not exists public.cmc_backup_oms_mnd_261130_audit as select * from public.commerce_audit;
drop function if exists public.commerce_overview(), public.commerce_policy_set(text,jsonb,text), public.price_quote_refund(uuid,boolean,text),
  public.price_quote_release(uuid,text), public.price_quote_confirm(uuid,text,bigint,text), public.price_quote_create(text,uuid,text,text),
  public.price_quote_json(public.price_quotes), public.promotion_candidates(text,uuid,timestamptz), public.promotion_release_expired(text),
  public.promotion_save(jsonb,text), public.promotion_json(public.promotions), public.promotion_status(public.promotions,timestamptz),
  public.assessment_resolve(text,uuid,timestamptz), public.assessment_scope_set(text,text,uuid,jsonb,text,text),
  public.commerce_list_price(text,uuid,timestamptz), public.commerce_price_set(text,uuid,text,int,text,text,text,timestamptz),
  public.fx_amount(bigint,text,text,numeric), public.fx_convert(text,text), public.fx_latest(text,text,text),
  public.fx_rate_record(text,text,numeric,text,text,text,timestamptz,text,boolean,text), public.commerce_policy_get(text);
drop table if exists public.price_quotes, public.promotion_ledger, public.promotions, public.assessment_scope_settings,
  public.fx_fetch_log, public.fx_rates, public.commerce_policy, public.commerce_audit cascade;
drop function if exists public.price_quotes_guard(), public.price_quotes_no_delete();
drop sequence if exists public.promotion_no;
delete from public.exam_prices where price_type = 'corporate_default' or currency <> 'USD';
alter table public.exam_prices drop constraint if exists exam_prices_currency_fk;
alter table public.exam_prices drop constraint if exists exam_prices_price_type_check;
alter table public.exam_prices add constraint exam_prices_price_type_check check (price_type in ('individual','corporate'));
alter table public.exam_prices add constraint exam_price_history_currency_check check (currency = 'USD') not valid;
alter table public.exam_prices drop constraint if exists exam_prices_amount_check;
alter table public.exam_prices add constraint exam_price_history_amount_cents_check check (amount_cents between 100 and 100000) not valid;
drop table if exists public.commerce_currencies;
-- exam_settings.effective_from is kept (nullable, harmless).
commit;
