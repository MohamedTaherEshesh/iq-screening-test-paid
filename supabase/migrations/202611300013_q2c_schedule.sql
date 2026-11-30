-- OMS-MND-261130-33 (114 register OMS-DEV-100) + -23/-31 retries: schedule the corporate-q2c jobs with pg_cron + pg_net.
--   omsaze-q2c-daily     06:00 UTC every day (08:00 Cairo in winter, 09:00 with summer time): expire quotations, queue and
--                        send overdue reminders, then deliver emails and ERP messages
--   omsaze-q2c-delivery  every 15 minutes: retry due quotation/invoice emails and ERP messages
-- The cron secret is NOT in this file and never appears in a cron command: it is read at run time from Supabase Vault
-- (secret name q2c_cron_secret) and must equal the edge-function secret Q2C_CRON_SECRET. Both are set by the owner with
-- CMC/deploy/OMS-Q2C-secrets.ps1 BEFORE this file runs; the file stops if the Vault secret is missing.
-- Needs: 202611300012 and the corporate-q2c function deployed. Rollback: 202611300013_rollback.sql
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'q2c_cron_secret' and char_length(decrypted_secret) >= 32) then
    raise exception 'Vault secret q2c_cron_secret (32+ characters) is missing: run CMC/deploy/OMS-Q2C-secrets.ps1 first';
  end if;
end $$;

create or replace function public.q2c_cron_call(p_job text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s text; rid bigint;
begin
  if p_job not in ('daily','delivery') then raise exception 'Unknown job'; end if;
  select decrypted_secret into s from vault.decrypted_secrets where name = 'q2c_cron_secret';
  if s is null then raise exception 'Vault secret q2c_cron_secret is missing'; end if;
  select net.http_post(
    url := 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/corporate-q2c',
    headers := jsonb_build_object('content-type', 'application/json', 'x-omsaze-cron-secret', s),
    body := jsonb_build_object('job', p_job),
    timeout_milliseconds := 60000) into rid;
  return rid;
end $$;
revoke all on function public.q2c_cron_call(text) from public, anon, authenticated, service_role;

-- re-running the file replaces the two jobs instead of adding copies
select cron.unschedule(jobid) from cron.job where jobname in ('omsaze-q2c-daily', 'omsaze-q2c-delivery');
select cron.schedule('omsaze-q2c-daily', '0 6 * * *', $cmd$select public.q2c_cron_call('daily')$cmd$);
select cron.schedule('omsaze-q2c-delivery', '*/15 * * * *', $cmd$select public.q2c_cron_call('delivery')$cmd$);

do $$ begin raise notice 'OMS q2c schedule (202611300013) applied: % jobs', (select count(*) from cron.job where jobname like 'omsaze-q2c-%'); end $$;
commit;
