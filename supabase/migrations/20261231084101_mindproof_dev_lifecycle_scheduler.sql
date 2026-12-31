BEGIN;

-- This deployment recipe is for the isolated DEV database. The Vault secret is provisioned
-- alongside the DEV worker and is resolved at execution time, never stored in the cron command.
SELECT cron.schedule('mindproof-dev-official-lifecycle','30 seconds',$worker$
  SELECT net.http_post(
    url:='https://rluubfkzsjglbjalogar.supabase.co/functions/v1/exam-lifecycle-worker',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('content-type','application/json','x-omsaze-lifecycle-worker',decrypted_secret),
    timeout_milliseconds:=90000
  )
  FROM vault.decrypted_secrets WHERE name='mindproof_dev_lifecycle_worker';
$worker$);

COMMIT;
