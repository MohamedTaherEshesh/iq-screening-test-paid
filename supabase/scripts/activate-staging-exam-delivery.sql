-- Run only in Supabase project cbklbucvidcutshhmwjy after deploying both workers.
-- To stop dispatch while preserving the queue, run:
--   select cron.unschedule('omsaze-exam-delivery-v1');
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  token text;
begin
  perform pg_advisory_xact_lock(hashtext('omsaze-exam-delivery-v1'));
  select decrypted_secret into token from vault.decrypted_secrets
    where name='omsaze_exam_delivery_scheduler';

  if token is null then
    token := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
    perform vault.create_secret(token,'omsaze_exam_delivery_scheduler');
  end if;

  insert into omsaze_internal.exam_delivery_scheduler_auth
    values (sha256(convert_to(token,'UTF8'))) on conflict do nothing;
end;
$$;

select cron.schedule('omsaze-exam-delivery-v1','* * * * *',
  'select omsaze_internal.dispatch_exam_deliverables()');
