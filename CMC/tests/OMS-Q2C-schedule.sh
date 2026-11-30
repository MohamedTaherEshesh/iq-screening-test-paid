#!/usr/bin/env bash
# Local test of 202611300013 (schedule) and 202611300011 (PO bucket) with stand-ins for pg_cron / pg_net / Vault. Throwaway PostgreSQL only.
# Usage: PSQL="psql -h <socket> -p <port> -U postgres" bash CMC/tests/OMS-Q2C-schedule.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}; DB=omsaze_q2c_sched_$$; TMP=$(mktemp -d)
trap '$PSQL -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1; rm -rf "$TMP"' EXIT
$PSQL -d postgres -qc "create database $DB" >/dev/null
run() { $PSQL -d $DB -q -v ON_ERROR_STOP=1 "$@"; }
v() { run -tA -c "$1" | tail -1; }
run -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if; end \$\$;" >/dev/null
run -f CMC/tests/OMS-Q2C-schedule-standins.sql >/dev/null
# the stand-in has no extension packages: strip the two "create extension" lines for this local run only
grep -v '^create extension' supabase/migrations/202611300013_q2c_schedule.sql > "$TMP/s.sql"
if run -f "$TMP/s.sql" >/dev/null 2>"$TMP/e"; then echo "FAIL ran without a Vault secret"; exit 1; fi
grep -q "q2c_cron_secret (32+ characters) is missing" "$TMP/e" && echo "PASS S1 refuses to schedule while the Vault secret is missing"
[ "$(v "select count(*) from cron.job")" = "0" ] && echo "PASS S2 nothing scheduled after the refusal (transaction rolled back)"
SECRET=$(head -c 36 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=')
run -c "insert into vault.secrets values ('q2c_cron_secret', '$SECRET')" >/dev/null
run -f "$TMP/s.sql" >/dev/null 2>&1; run -f "$TMP/s.sql" >/dev/null 2>&1   # twice: must not duplicate jobs
[ "$(v "select string_agg(jobname || ' ' || schedule, ', ' order by jobname) from cron.job")" = "omsaze-q2c-daily 0 6 * * *, omsaze-q2c-delivery */15 * * * *" ] \
  && echo "PASS S3 two jobs (daily 06:00 UTC, delivery every 15 min); running the file twice does not duplicate them"
[ "$(v "select count(*) from cron.job where command like '%$SECRET%'")" = "0" ] && echo "PASS S4 the secret is not in any cron command"
run -c "select public.q2c_cron_call('daily'); select public.q2c_cron_call('delivery')" >/dev/null
OUT=$(v "select string_agg(url || ' ' || (body->>'job') || ' ' || (headers->>'x-omsaze-cron-secret' = '$SECRET')::text, '; ' order by id) from net.requests")
[ "$OUT" = "https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/corporate-q2c daily true; https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/corporate-q2c delivery true" ] \
  && echo "PASS S5 each job POSTs to corporate-q2c with its job name and the Vault secret header"
if run -c "select public.q2c_cron_call('drop')" >/dev/null 2>&1; then echo "FAIL unknown job accepted"; exit 1; else echo "PASS S6 unknown job refused"; fi
P=$(v "select has_function_privilege('anon','public.q2c_cron_call(text)','execute')::text || has_function_privilege('authenticated','public.q2c_cron_call(text)','execute')::text || has_function_privilege('service_role','public.q2c_cron_call(text)','execute')::text")
[ "$P" = "falsefalsefalse" ] && echo "PASS S7 only the database owner (pg_cron) can call it: not anon, authenticated or service_role"
run -f supabase/migrations/202611300013_rollback.sql >/dev/null 2>&1
[ "$(v "select count(*) from cron.job")/$(v "select count(*) from pg_proc where proname = 'q2c_cron_call'")" = "0/0" ] && echo "PASS S8 rollback removes both jobs and the function"
# PO bucket (202611300011) with a stand-in storage schema
run -c "create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects (id bigserial primary key, bucket_id text references storage.buckets(id), name text);" >/dev/null
run -f supabase/migrations/202611300011_corporate_po_bucket.sql >/dev/null; run -f supabase/migrations/202611300011_corporate_po_bucket.sql >/dev/null
[ "$(v "select count(*) || '/' || bool_and(not public) || '/' || min(file_size_limit) || '/' || min(array_to_string(allowed_mime_types, ',')) from storage.buckets where id = 'corporate-po'")" = "1/true/10485760/application/pdf,image/png,image/jpeg" ] \
  && echo "PASS B1 PO bucket private, 10 MB, PDF/PNG/JPEG only; re-run safe"
run -c "insert into storage.objects (bucket_id, name) values ('corporate-po', 'po/x.pdf')" >/dev/null
if run -f supabase/migrations/202611300011_rollback.sql >/dev/null 2>&1; then echo "FAIL bucket removed with files"; exit 1; else echo "PASS B2 bucket rollback refuses while PO files are stored"; fi
run -c "delete from storage.objects" >/dev/null; run -f supabase/migrations/202611300011_rollback.sql >/dev/null
[ "$(v "select count(*) from storage.buckets")" = "0" ] && echo "PASS B3 empty bucket rollback removes it"
echo "ALL Q2C SCHEDULE AND BUCKET TESTS PASSED"
