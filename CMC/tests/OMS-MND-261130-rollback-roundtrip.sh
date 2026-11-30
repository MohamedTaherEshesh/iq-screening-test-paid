#!/usr/bin/env bash
# OMS-MND-261130 owner finding 2/7: does the full rollback restore the EXACT database structure that is live today?
# DISPOSABLE PostgreSQL only. Builds the live omsaze-staging shapes (setup of OMS-MND-261130-06.sql), dumps the schema,
# applies the 5 migrations in dependency order, then the 5 rollbacks in reverse order, dumps again and compares.
# Usage: PGHOST=<socket dir> PGPORT=<port> PGUSER=postgres bash CMC/tests/OMS-MND-261130-rollback-roundtrip.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DB=omsaze_roundtrip_$$; M=supabase/migrations; T=$(mktemp -d)
psql -q -d postgres -c "create database $DB" >/dev/null
trap 'psql -q -d postgres -c "drop database if exists $DB" >/dev/null; [ -n "${KEEP:-}" ] && cp "$T"/*.sql "$KEEP"/; rm -rf "$T"' EXIT
sed -n '1,67p' CMC/tests/OMS-MND-261130-06.sql > "$T/setup.sql"
cat CMC/tests/fixtures/live-objects-2026-11-30.sql >> "$T/setup.sql"
# live reserve_exam_payment / record_exam_payment_event bodies (the -06 rollback carries them verbatim)
sed -n '/^create or replace function public.reserve_exam_payment/,/^end \$\$;/p;/^create or replace function public.record_exam_payment_event/,/^end \$\$;/p' $M/202611300002_rollback.sql >> "$T/setup.sql"
run() { psql -q -X -v ON_ERROR_STOP=1 -d $DB -f "$1" >/dev/null 2>"$T/err" || { cat "$T/err"; echo "FAIL applying $1"; exit 1; }; }
dump() { pg_dump -s -d $DB --no-owner --no-privileges -n public | grep -vE '^--|^$|^SET |^SELECT pg_catalog' > "$1"; }
grants() { psql -X -At -d $DB -c "select grantee||' '||privilege_type||' '||table_name from information_schema.role_table_grants where table_schema='public' union all select grantee||' EXECUTE '||routine_name from information_schema.role_routine_grants where routine_schema='public' order by 1" > "$1"; }
run "$T/setup.sql"
psql -q -X -d $DB -c "insert into public.university_challenge_sessions(id,exam_tag,candidate_id,submitted,result) values ('11111111-1111-4111-8111-111111111111','university-iq-preparation','22222222-2222-4222-8222-222222222222',true,'{}');
 insert into public.exam_payments(candidate_id,test_id,state,amount_cents,usd_cents,paymob_order_id,integration_id) values ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','paid',74250,1500,900001,5)" >/dev/null
dump "$T/before.sql"; grants "$T/gbefore"
run $M/202611290000_cmc_snapshot.sql; echo "snapshot  202611290000_cmc_snapshot ($(psql -X -At -d $DB -c 'select count(*) from public.cmc_backup_oms_mnd_261130_snapshot') objects)"
psql -X -At -d $DB -c "select count(*)||' payments, '||count(*) filter (where state='paid')||' paid' from public.exam_payments" > "$T/pay_before"
for f in 202611290001_unified_prices 202611290002_exam_settings 202611300001_commerce_engine 202611290003_payment_uniqueness 202611300002_checkout_quotes; do run $M/$f.sql; echo "applied   $f"; done
for f in 202611300002 202611290003 202611300001 202611290002 202611290001; do run $M/${f}_rollback.sql; echo "rolled back $f"; done
echo "Differences after the 5 rollbacks alone (what the restore step must fix):"
psql -X -At -d $DB -c "select '  '||kind||' '||name||': '||difference from public.cmc_snapshot_verify() order by 1"
psql -q -X -v ON_ERROR_STOP=1 -d $DB -f $M/202611290000_cmc_restore.sql 2>&1 | sed 's/^psql:[^ ]* //' | grep -vE '^(BEGIN|COMMIT|DO|CREATE|ALTER|REVOKE)' || true
n=$(psql -X -At -d $DB -c "select count(*) from public.cmc_snapshot_verify()"); [ "$n" = 0 ] && echo "PASS cmc_snapshot_verify(): 0 differences" || { echo "FAIL cmc_snapshot_verify(): $n differences"; }
dump "$T/after.sql"; grants "$T/gafter"
psql -X -At -d $DB -c "select count(*)||' payments, '||count(*) filter (where state='paid')||' paid' from public.exam_payments" > "$T/pay_after"
# Full pg_dump of schema public, compared statement by statement. Only the CMC backup objects may differ
# (cmc_backup_* tables keep the old rows and dropped column values; cmc_snapshot_* are the read-only check functions).
python3 -I - "$T/before.sql" "$T/after.sql" <<'PY'
import re, sys
def stmts(f):
    out, cur, q = [], [], False
    for line in re.sub(r'\\(un)?restrict \S+', '', open(f).read()).splitlines():
        cur.append(line)
        if line.count('$$') % 2: q = not q
        if not q and line.rstrip().endswith(';'): out.append('\n'.join(cur).strip()); cur = []
    return {x for x in out if x}
b, a = stmts(sys.argv[1]), stmts(sys.argv[2])
cmc = lambda x: 'cmc_backup_' in x or 'cmc_snapshot' in x
kept = sorted({m for x in a - b if cmc(x) for m in re.findall(r'(cmc_backup_\w+|cmc_snapshot_\w+)', x)})
bad = [x for x in (a ^ b) if not cmc(x)]
print('Kept on purpose (CMC backup/check objects):', ', '.join(kept) or 'none')
if bad:
    print('FAIL schema differs from the live shape:'); [print('  ' + x[:200].replace('\n', ' ')) for x in bad]; sys.exit(1)
print(f'PASS pg_dump of schema public identical to the live shape ({len(b)} statements) apart from the CMC backup objects')
PY
diff <(grep -v cmc_ "$T/gbefore") <(grep -v cmc_ "$T/gafter") >/dev/null && echo "PASS privileges identical (information_schema grants, CMC backup objects excluded)" || { echo "FAIL privilege differences:"; diff <(grep -v cmc_ "$T/gbefore") <(grep -v cmc_ "$T/gafter") || true; }
diff "$T/pay_before" "$T/pay_after" >/dev/null && echo "PASS payment history kept: $(cat "$T/pay_after")" || echo "FAIL payment rows changed"
