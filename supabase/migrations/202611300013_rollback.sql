-- Rollback 202611300013: stop the two corporate-q2c schedules and remove the caller function.
-- Leaves pg_cron / pg_net enabled (other jobs may use them) and leaves the Vault secret (delete it in Dashboard > Vault if wanted).
begin;
select cron.unschedule(jobid) from cron.job where jobname in ('omsaze-q2c-daily', 'omsaze-q2c-delivery');
drop function if exists public.q2c_cron_call(text);
select 'q2c schedule (202611300013) rolled back' as result;
commit;
