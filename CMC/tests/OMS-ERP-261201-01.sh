#!/usr/bin/env bash
# OMS-ERP-261201-01 ERP posting API: full local test on a DISPOSABLE PostgreSQL 16 (never omsaze-staging).
# Builds the erp schema from the 4 recovered Codex files (byte-identical to omsaze-staging), applies 202612010001,
# runs the database test, a parallel numbering test, and the rollback round trip (back to the exact Codex grants).
# Usage: PSQL="psql -h <socket dir> -p <port> -U postgres" bash CMC/tests/OMS-ERP-261201-01.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}
DB=omsaze_erp_$$
cleanup() { $PSQL -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT
$PSQL -d postgres -qc "create database $DB" >/dev/null
run() { $PSQL -d $DB -q -v ON_ERROR_STOP=1 "$@"; }
run -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  alter role service_role bypassrls; -- as on Supabase
end \$\$;"
for f in CMC/erp/recovered/2026112721*.sql; do run -f "$f"; done
snap() { run -At -c "select string_agg(format('%s:%s', c.relname, has_table_privilege('service_role', c.oid, 'SELECT')), ',' order by c.relname)
  || '|' || has_schema_privilege('service_role','erp','USAGE')
  || '|' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('erp','public') and p.proname like 'erp%' or p.proname in ('next_doc_no'))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'erp' and c.relkind = 'r'"; }
BEFORE=$(snap)
run -f supabase/migrations/202612010001_erp_posting_api.sql
echo "== database test"
run -f CMC/tests/OMS-ERP-261201-01.sql

echo "== parallel numbering (8 sessions x 25 journals)"
run -c "truncate erp.journal_line, erp.journal_entry, erp.status_history, erp.doc_counter cascade"
for s in $(seq 1 8); do
  ( for k in $(seq 1 25); do
      $PSQL -d $DB -q -v ON_ERROR_STOP=1 -c "set role service_role; select public.erp_post_journal(jsonb_build_object('posting_date','2026-12-05','source_type','PAR','source_id',gen_random_uuid(),'description','p','lines','[{\"gl_code\":\"111000\",\"debit\":1},{\"gl_code\":\"113000\",\"credit\":1}]'::jsonb))" >/dev/null
    done ) &
done
wait
N=$(run -At -c "select count(*)::text || '/' || count(distinct journal_number) || '/' || max(journal_number) from erp.journal_entry")
if [ "$N" = "200/200/JE-2026-000200" ]; then echo "PASS P1 200 parallel journals, 200 unique numbers, no gaps ($N)"; else echo "FAIL P1 $N"; exit 1; fi
TB=$(run -At -c "select (public.erp_trial_balance('2026-12-01','2026-12-31') ->> 'balanced')")
[ "$TB" = "true" ] && echo "PASS P2 trial balance still balanced" || { echo "FAIL P2"; exit 1; }

echo "== rollback"
if run -f supabase/migrations/202612010001_rollback.sql 2>/dev/null; then echo "FAIL R1 rollback ran while journals exist"; exit 1; else echo "PASS R1 rollback refuses while journals exist"; fi
run -c "truncate erp.journal_line, erp.journal_entry, erp.status_history cascade"
run -f supabase/migrations/202612010001_rollback.sql
AFTER=$(snap)
[ "$BEFORE" = "$AFTER" ] && echo "PASS R2 rollback returns grants and functions to the Codex state" || { echo "FAIL R2"; echo "$BEFORE"; echo "$AFTER"; exit 1; }
run -f supabase/migrations/202612010001_erp_posting_api.sql
echo "PASS R3 re-apply after rollback"
echo "ALL PASS"
