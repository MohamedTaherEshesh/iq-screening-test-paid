#!/usr/bin/env bash
# OMS-MND-261201-21..28 service request lifecycle (202611300030): full local test on a DISPOSABLE PostgreSQL 16 (never omsaze-staging).
# Builds the chain + 010 + 012 + 020 + 021 + 022 (via OMS-DEV-PKG-083-095-098.sh, KEEP_DB), then:
#   1. database test CMC/tests/OMS-SR-lifecycle.sql (122 checks), then the Deno email tests on that database (tests/q2c-lifecycle.test.ts)
#   2. regression: the 083/095 and 098 tests and the Q2C delivery test with 030 applied
#   3. concurrency CC1-CC4 in separate sessions
#   4. rollback: refused while an assessment is in progress, then schema identical to before 030, then 030 applies again
# Usage: PSQL="psql -h <socket dir> -p <port> -U postgres" [PGURL=postgres://postgres@127.0.0.1:<port>] bash CMC/tests/OMS-DEV-PKG-SR-lifecycle.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}
B=omsaze_srb_$$
DBS=()
cleanup() { for d in "$B" "${DBS[@]}"; do $PSQL -d postgres -qc "drop database if exists $d" >/dev/null 2>&1; done; rm -f /tmp/sr-cc-$$-*; }
trap cleanup EXIT
KEEP_DB=$B PSQL="$PSQL" bash CMC/tests/OMS-DEV-PKG-083-095-098.sh | grep -v "kept database"
# Supabase keeps pgcrypto in schema extensions (used by 202611260004 and 030); the throwaway server gets the same
$PSQL -d $B -qc "create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; grant usage on schema extensions to anon, authenticated, service_role" >/dev/null
fresh() { local d=${B}_$1; $PSQL -d postgres -qc "drop database if exists $d" >/dev/null 2>&1; $PSQL -d postgres -qc "create database $d template $B" >/dev/null; DBS+=("$d"); echo $d; }
run() { local d=$1; shift; $PSQL -d $d -q -v ON_ERROR_STOP=1 "$@"; }
M=supabase/migrations/202611300030_sr_lifecycle.sql
R=supabase/migrations/202611300030_rollback.sql

# ---- 1. database test
T=$(fresh t); run $T -f $M 2>&1 | grep -E "applied|ERROR" | sed 's/^.*NOTICE: *//'
run $T -f CMC/tests/OMS-SR-lifecycle.sql 2>&1 | grep -oE "NOTICE:  (PASS|SETUP).*|ERROR:.*|ALL SR LIFECYCLE DB TESTS PASSED" | sed 's/^NOTICE:  //'
# email worker on the same database: every lifecycle email kind rendered and sent to a fake Resend (Deno)
if command -v deno >/dev/null && [ -n "${PGURL:-}" ]; then
  NO_COLOR=1 Q2C_TEST_PG="${PGURL%/}/$T" deno test -A tests/q2c-lifecycle.test.ts 2>&1 | grep -E "^(ok|FAILED)|passed|failed|integration:|error" | sed 's/^/deno: /'
else echo "SKIP Deno lifecycle tests (set PGURL=postgres://user@host:port and install deno)"; fi

# ---- 2. regression of the earlier package tests with 030 in place
G=$(fresh g); run $G -f $M >/dev/null 2>&1
run $G -f CMC/tests/OMS-DEV-083-095.sql -f CMC/tests/OMS-DEV-098.sql 2>&1 | grep -oE "ERROR:.*|ALL OMS-DEV-.*PASSED" | sed 's/^/regression with 030: /'
G2=$(fresh g2); run $G2 -f $M >/dev/null 2>&1
run $G2 -f CMC/tests/OMS-SR-lifecycle-prices.sql >/dev/null
run $G2 -f CMC/tests/OMS-Q2C-delivery.sql 2>&1 | grep -oE "ERROR:.*|ALL Q2C DELIVERY DB TESTS PASSED" | sed 's/^/regression with 030: /'

# ---- 3. concurrency
C=$(fresh c); run $C -f $M >/dev/null 2>&1
run $C -f CMC/tests/OMS-SR-lifecycle-cc-setup.sql 2>&1 | grep -E "ERROR" | head -3
v() { run $C -tA -c "select v from public.zz_sr_cc where k = '$1'"; }
T1=$(v tok1); T2=$(v tok2); TI=$(v tokInv); RC=$(v reqClose); SS=$(v session)
# CC1: six requests submitted at the same moment by two companies, two sales staff -> 3 and 3
for i in 1 2 3; do for t in $T1 $T2; do run $C -tA -c "select public.corporate_request_service('$t', '{\"service\":\"assessment\",\"lines\":{\"mindproof_manager\":1}}')->>'reference'" > /tmp/sr-cc-$$-a$i$t.txt 2>&1 & done; done; wait
W=$(run $C -tA -c "select string_agg(n::text, ',' order by n) from (select count(*) n from public.corporate_service_requests where assignee_email in ('cc-a@omsaze.test','cc-b@omsaze.test') and status = 'new' group by assignee_email) z")
[ "$W" = "3,3" ] && echo "PASS CC1 six simultaneous requests split 3/3 between two sales staff" || echo "FAIL CC1 split: $W ($(cat /tmp/sr-cc-$$-a* | grep -c ERROR) errors)"
# CC2: five simultaneous invitations against two paid seats -> exactly two
for i in 1 2 3 4 5; do run $C -tA -c "select public.corporate_invite_candidate('$TI', 'mindproof_manager', 'Candidate $i', 'cand$i@cc.example')->>'code'" > /tmp/sr-cc-$$-i$i.txt 2>&1 & done; wait
OK=$(cat /tmp/sr-cc-$$-i*.txt | grep -cE '^[A-HJ-NP-Z2-9]{10}$'); NO=$(cat /tmp/sr-cc-$$-i*.txt | grep -c "No paid seat")
BK=$(run $C -tA -c "select count(*) from public.corporate_seat_bookings k join public.corporate_assessment_invites i on i.booking_id = k.id where i.candidate_email like 'cand%@cc.example' and k.status = 'booked'")
[ "$OK" = 2 ] && [ "$NO" = 3 ] && [ "$BK" = 2 ] && echo "PASS CC2 five simultaneous invitations, two paid seats: 2 invited, 3 refused, 2 seats booked" || echo "FAIL CC2 ok=$OK refused=$NO booked=$BK"
# CC3: the exam engine reports the same completion twice at the same moment -> one seat used
for i in 1 2; do run $C -tA -c "select public.q2c_invite_complete('$SS', '{\"band\":\"high\"}')->>'status'" > /tmp/sr-cc-$$-x$i.txt 2>&1 & done; wait
U=$(run $C -tA -c "select count(*) from public.corporate_request_ledger where kind = 'use' and ref = 'exam:$SS'")
[ "$U" = 1 ] && [ "$(cat /tmp/sr-cc-$$-x*.txt | grep -c completed)" = 2 ] && echo "PASS CC3 duplicate completion at the same moment: one seat used" || echo "FAIL CC3 uses=$U $(cat /tmp/sr-cc-$$-x*.txt | tr '\n' ' ')"
# CC4: two staff close the same request at the same moment -> one closure
for i in 1 2; do run $C -tA -c "select public.q2c_request_close('$RC', 'staff$i@omsaze.test', 'done')->>'reference'" > /tmp/sr-cc-$$-c$i.txt 2>&1 & done; wait
N=$(run $C -tA -c "select count(*) from public.corporate_request_closures c join public.corporate_service_requests r on r.id = c.request_id where r.reference = '$RC'")
E=$(run $C -tA -c "select count(*) from public.corporate_erp_outbox where kind = 'request_closed' and doc_no like '$RC:%'")
[ "$N" = 1 ] && [ "$E" = 1 ] && grep -q "already closed" /tmp/sr-cc-$$-c*.txt && echo "PASS CC4 simultaneous closes: one closure, one ERP message, the other refused" || echo "FAIL CC4 closures=$N erp=$E"

# ---- 4. rollback
K=$(fresh k)
$PSQL -d $K -c "select 1" >/dev/null
dump() { pg_dump -h "$(echo $PSQL | sed -E 's/.*-h ([^ ]+).*/\1/')" -p "$(echo $PSQL | sed -E 's/.*-p ([^ ]+).*/\1/')" -U postgres -s -d $K \
           -T 'public.cmc_backup_*' | grep -v -E "^--|^$|(un)?restrict [A-Za-z0-9]+$" | sed -E 's/, ?$//' ; }
dump | sort > /tmp/sr-cc-$$-before.sql
run $K -f $M >/dev/null 2>&1
run $K -f CMC/tests/OMS-SR-lifecycle.sql >/dev/null 2>&1
run $K -c "update public.corporate_assessment_invites set status = 'started' where id = (select min(id) from public.corporate_assessment_invites where status = 'completed')" >/dev/null
O=$(run $K -f $R 2>&1); echo "$O" | grep -q "are in progress" && echo "PASS RB1 rollback refused while an assessment is in progress" || echo "FAIL RB1 rollback not refused: $O"
run $K -c "update public.corporate_assessment_invites set status = 'completed' where status = 'started'" >/dev/null
REQS=$(run $K -tA -c "select count(*) from public.corporate_service_requests")
run $K -f $R 2>&1 | grep -E "rolled back|ERROR" | sed 's/^.*NOTICE: *//'
# backup tables are left on purpose; compare everything else
dump | sort > /tmp/sr-cc-$$-after.sql
if diff -q /tmp/sr-cc-$$-before.sql /tmp/sr-cc-$$-after.sql >/dev/null; then echo "PASS RB2 schema after rollback is identical to before 030"; else echo "FAIL RB2 schema differs:"; diff /tmp/sr-cc-$$-before.sql /tmp/sr-cc-$$-after.sql | head -20; fi
BK=$(run $K -tA -c "select (select count(*) from public.cmc_backup_sr_lifecycle_invites) || '/' || (select count(*) from public.cmc_backup_sr_lifecycle_closures) || '/' || (select count(*) from public.cmc_backup_sr_lifecycle_email)")
[ "$(run $K -tA -c "select count(*) from public.corporate_service_requests")" = "$REQS" ] && [ "${BK%%/*}" -gt 0 ] && echo "PASS RB3 requests kept ($REQS), lifecycle data copied to cmc_backup_sr_lifecycle_* (invites/closures/emails $BK)" || echo "FAIL RB3 $REQS $BK"
run $K -f supabase/migrations/202611300022_rollback.sql >/dev/null 2>&1 && echo "PASS RB4 the next rollback in the chain (022) still runs" || echo "FAIL RB4 022 rollback"
R2=$(fresh r2); run $R2 -f $M >/dev/null 2>&1; run $R2 -f $R >/dev/null 2>&1
run $R2 -f $M 2>&1 | grep -q "applied" && echo "PASS RB5 030 applies again after its rollback" || echo "FAIL RB5 re-apply"
