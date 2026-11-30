#!/usr/bin/env bash
# Consolidated DEV package (30 Nov 2026): full local regression. DISPOSABLE PostgreSQL only, never omsaze-staging.
# Usage: PSQL="psql -h <socket> -p <port> -U postgres" [DENO_OLD=/path/to/deno-2.1.x] [SITE=/path/to/omsaze-corporate checkout] bash CMC/tests/OMS-DEV-PACKAGE-regression.sh <outdir>
set -uo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}; OUT=${1:-/tmp/oms-regression}; mkdir -p "$OUT"
U1=supabase/migrations/202611290001_unified_prices.sql
[ -f "$U1" ] || { git show d7143e3:$U1 > "$OUT/u1.sql"; U1="$OUT/u1.sql"; }
pass=0; fail=0; declare -a rows
rec() { if [ "$2" = 0 ]; then pass=$((pass+1)); rows+=("PASS  $1"); else fail=$((fail+1)); rows+=("FAIL  $1 (see $OUT/$3)"); fi; }
fresh() { local db=oms_reg_${1//-/_}_$$; $PSQL -d postgres -qc "drop database if exists $db" >/dev/null; $PSQL -d postgres -qc "create database $db" >/dev/null; echo $db; }
sqlt() { # name file -> runs in its own fresh database, fails on any ERROR or failed assert
  local db; db=$(fresh "$1"); $PSQL -d $db -v ON_ERROR_STOP=1 -v u1="$U1" -f "$2" > "$OUT/$1.txt" 2>&1; local rc=$?
  grep -q "ERROR" "$OUT/$1.txt" && rc=1; $PSQL -d postgres -qc "drop database if exists $db" >/dev/null; rec "$1" $rc "$1.txt"; }
# --- database tests (pricing package + checkout + currency/VAT + shared frontends) ---
sqlt commerce CMC/tests/OMS-MND-261130-commerce.sql
sqlt chain CMC/tests/OMS-MND-261130-chain.sql
sqlt checkout-06 CMC/tests/OMS-MND-261130-06.sql
sqlt consistency CMC/tests/OMS-MND-261130-consistency.sql
sqlt currency-vat CMC/tests/OMS-MND-261130-currency-vat.sql
sqlt shared-frontends CMC/tests/OMS-MND-261130-shared-frontends.sql
PSQL="$PSQL" bash CMC/tests/OMS-MND-261130-concurrency.sh > "$OUT/concurrency.txt" 2>&1; rc=$?; grep -qE "FAIL|ERROR" "$OUT/concurrency.txt" && rc=1; rec concurrency $rc concurrency.txt
PGHOST=${PGHOST:-/tmp/omsaze-pg} PGPORT=${PGPORT:-55432} PGUSER=postgres bash CMC/tests/OMS-MND-261130-rollback-roundtrip.sh > "$OUT/rollback-roundtrip.txt" 2>&1; rc=$?; grep -q "PASS" "$OUT/rollback-roundtrip.txt" || rc=1; rec rollback-roundtrip $rc rollback-roundtrip.txt
# --- quotation-to-cash (084..100) and anything added on top of it ---
PSQL="$PSQL" bash CMC/tests/OMS-DEV-084-100-q2c.sh > "$OUT/q2c.txt" 2>&1; rc=$?; grep -qE "^FAIL|ERROR" "$OUT/q2c.txt" && rc=1; rec q2c-db $rc q2c.txt
PSQL="$PSQL" bash CMC/tests/OMS-Q2C-schedule.sh > "$OUT/q2c-schedule.txt" 2>&1; rc=$?; grep -qE "^FAIL|ERROR" "$OUT/q2c-schedule.txt" && rc=1; rec q2c-schedule $rc q2c-schedule.txt
for t in CMC/tests/OMS-DEV-PKG-*.sh; do [ -f "$t" ] || continue; n=$(basename "$t" .sh); PSQL="$PSQL" bash "$t" > "$OUT/$n.txt" 2>&1; rc=$?; grep -qE "^FAIL|ERROR" "$OUT/$n.txt" && rc=1; rec "$n" $rc "$n.txt"; done
# --- edge-function unit tests (Deno) ---
deno test --allow-read --allow-env --allow-write --allow-net=registry.npmjs.org,localhost,127.0.0.1 tests/*.test.ts > "$OUT/deno-tests.txt" 2>&1; rec deno-unit-tests $? deno-tests.txt
# --- certificate + report PDFs, EN/AR, QR decode, on the current Deno and on the Supabase runtime family ---
bash CMC/tests/OMS-DEV-045-063.sh "$OUT/pdf-current" > "$OUT/pdf-current.txt" 2>&1; rc=$?; grep -q "ALL TESTS PASSED" "$OUT/pdf-current.txt" && grep -q "QR: ALL" "$OUT/pdf-current.txt" || rc=1; rec "pdf+qr deno $(deno --version | head -1 | cut -d' ' -f2)" $rc pdf-current.txt
if [ -n "${DENO_OLD:-}" ]; then d=$(mktemp -d); ln -sf "$DENO_OLD" "$d/deno"; PATH="$d:$PATH" bash CMC/tests/OMS-DEV-045-063.sh "$OUT/pdf-old" > "$OUT/pdf-old.txt" 2>&1; rc=$?
  grep -q "ALL TESTS PASSED" "$OUT/pdf-old.txt" && grep -q "QR: ALL" "$OUT/pdf-old.txt" || rc=1; rec "pdf+qr deno $("$DENO_OLD" --version | head -1 | cut -d' ' -f2)" $rc pdf-old.txt; fi
# --- web/client tests ---
node CMC/tests/OMS-MND-261130-compat.mjs > "$OUT/compat.txt" 2>&1; rec old-new-page-compat $? compat.txt
node --test tests/university-launch.test.mjs > "$OUT/node-tests.txt" 2>&1; rec university-launch-client $? node-tests.txt
# Codex tests from 09ffb47 (university-client, email-verification-client) never ran: they fail with "Cannot use import statement
# outside a module" on their own commit e63eeef too. Kept unchanged (Codex work is preserved) and reported, not counted.
node --test tests/university-client.test.mjs tests/email-verification-client.test.mjs > "$OUT/codex-client-tests.txt" 2>&1
rows+=("KNOWN codex client tests: $(grep -E '^# (pass|fail)' "$OUT/codex-client-tests.txt" | tr '\n' ' ')(pre-existing, same on e63eeef and fb0d28f)")
# --- browser end-to-end on the corporate site (needs SITE= a checkout of dev/OMS-MND-261130-38 and playwright + pg on NODE_PATH) ---
if [ -n "${SITE:-}" ]; then e=oms_reg_e2e_pay_$$; $PSQL -d postgres -qc "drop database if exists $e" >/dev/null 2>&1
  PSQL="$PSQL" KEEP_DB=$e bash CMC/tests/OMS-DEV-PKG-083-095-098.sh > "$OUT/pay-recon-ui-build.txt" 2>&1
  PGURL="postgres://postgres@/$e?host=${PGHOST:-/tmp/omsaze-pg}&port=${PGPORT:-55432}" OUT="$OUT/pay-recon-ui" node tests/e2e/pay-recon-ui-e2e.mjs > "$OUT/pay-recon-ui.txt" 2>&1; rc=$?
  grep -q "UI CHECKS PASSED" "$OUT/pay-recon-ui.txt" || rc=1; rec pay-recon-ui-e2e $rc pay-recon-ui.txt
  $PSQL -d postgres -qc "drop database if exists $e" >/dev/null 2>&1; $PSQL -d postgres -qc "drop database if exists ${e}_d" >/dev/null 2>&1
  e=oms_reg_e2e_adm_$$; $PSQL -d postgres -qc "drop database if exists $e" >/dev/null 2>&1   # OMS-MND-261130-38 admin tabs (SITE = dev/OMS-MND-261130-38)
  PSQL="$PSQL" KEEP_DB=$e bash CMC/tests/OMS-DEV-PKG-083-095-098.sh > "$OUT/admin-tabs-build.txt" 2>&1
  PGURL="postgres://postgres@/$e?host=${PGHOST:-/tmp/omsaze-pg}&port=${PGPORT:-55432}" OUT="$OUT/admin-tabs" node tests/e2e/admin-tabs-e2e.mjs > "$OUT/admin-tabs.txt" 2>&1; rc=$?
  grep -q "UI CHECKS PASSED" "$OUT/admin-tabs.txt" || rc=1; rec admin-tabs-e2e $rc admin-tabs.txt
  $PSQL -d postgres -qc "drop database if exists $e" >/dev/null 2>&1; $PSQL -d postgres -qc "drop database if exists ${e}_d" >/dev/null 2>&1; fi
bash CMC/tests/OMS-MND-261129-13.sh > "$OUT/mrs-branding.txt" 2>&1; rec mrs-branding $? mrs-branding.txt
printf '%s\n' "${rows[@]}" | tee "$OUT/SUMMARY.txt"; echo "commit $(git rev-parse --short HEAD): $pass passed, $fail failed" | tee -a "$OUT/SUMMARY.txt"
[ $fail = 0 ]
