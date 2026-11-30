-- Rollback OMS-MND-261129-01: back to two price tables. Keeps every price row (corporate rows go back to
-- corporate_price_history with new ids). Scheduled (future) prices stay as rows; review them after rollback.
begin;
drop view if exists public.exam_price_history;
drop view if exists public.corporate_price_history;
create table public.corporate_price_history (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.corporate_accounts(id) on delete cascade,
  exam_tag text not null, currency text not null default 'USD' check (currency = 'USD'),
  amount_cents int not null check (amount_cents between 100 and 100000),
  valid_from timestamptz not null, valid_to timestamptz, changed_by text, note text,
  created_at timestamptz not null default now(), check (valid_to is null or valid_to >= valid_from));
insert into public.corporate_price_history (company_id, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note, created_at)
select company_id, exam_tag, currency, amount_cents, valid_from, valid_to, changed_by, note, created_at from public.exam_prices where price_type = 'corporate';
create unique index corporate_price_one_open on public.corporate_price_history (company_id, exam_tag) where valid_to is null;
alter table public.corporate_price_history enable row level security;
revoke all on public.corporate_price_history from anon, authenticated;
delete from public.exam_prices where price_type = 'corporate';
drop index if exists public.exam_prices_one_open;
drop index if exists public.exam_prices_lookup;
alter table public.exam_prices drop constraint if exists exam_prices_type_company;
alter table public.exam_prices drop column company_id, drop column price_type;
alter table public.exam_prices rename to exam_price_history;
create unique index exam_price_one_open on public.exam_price_history(exam_tag) where valid_to is null;
drop function if exists public.set_exam_price(text, int, text, text, timestamptz);
drop function if exists public.set_corporate_price(uuid, text, int, text, text, timestamptz);
drop function if exists public.price_set(text, uuid, text, int, text, text, timestamptz);
-- Then re-run the bodies of set_exam_price (202611270009), set_corporate_price, current_corporate_price (202611260012)
-- and current_exam_price (202611260006), and grant execute on them to service_role.
commit;
