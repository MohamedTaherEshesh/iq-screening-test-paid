BEGIN;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='mindproof-dev-official-lifecycle';
COMMIT;
