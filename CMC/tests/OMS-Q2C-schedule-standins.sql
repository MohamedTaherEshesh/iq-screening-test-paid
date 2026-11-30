-- Stand-ins for Supabase's pg_cron, pg_net and Vault (shapes only) so 202611300013 can be tested on plain PostgreSQL.
create schema if not exists cron; create schema if not exists net; create schema if not exists vault;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid $$;
create function cron.unschedule(id bigint) returns boolean language sql as $$ delete from cron.job where jobid = id returning true $$;
create table net.requests (id bigserial primary key, url text, headers jsonb, body jsonb, timeout int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint
  language sql as $$ insert into net.requests (url, headers, body, timeout) values (url, headers, body, timeout_milliseconds) returning id $$;
create table vault.secrets (name text primary key, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
-- the real extensions are not installed here; make "create extension if not exists" a no-op for the test
