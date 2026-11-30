#!/usr/bin/env bash
# OMS-DEV-084..094, 099, 100 corporate quotation-to-cash: full local test on a DISPOSABLE PostgreSQL 16 (never omsaze-staging).
# Builds the real migration chain from this repo (corporate 202611260006..202611270007, then 202611270009 and 202611290001
# from feature/corporate-services d7143e3, then 202611290002 and 202611300001), applies 202611300010, runs the database test,
# three concurrency tests and the rollback test.
# Usage: PSQL="psql -h <socket dir> -p <port> -U postgres" bash CMC/tests/OMS-DEV-084-100-q2c.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}
DB=omsaze_q2c_$$
TMP=$(mktemp -d)
cleanup() { $PSQL -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true; $PSQL -d postgres -qc "drop database if exists ${DB}_d" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
git show d7143e3:supabase/migrations/202611270009_service_role_grants_exam_prices.sql > "$TMP/u09.sql" 2>/dev/null \
  || git show origin/feature/corporate-services~2:supabase/migrations/202611270009_service_role_grants_exam_prices.sql > "$TMP/u09.sql"
git show d7143e3:supabase/migrations/202611290001_unified_prices.sql > "$TMP/u1.sql" 2>/dev/null \
  || git show origin/feature/corporate-services:supabase/migrations/202611290001_unified_prices.sql > "$TMP/u1.sql"
cat > "$TMP/base.sql" <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
-- stand-ins for hosted tables that are not created by this repo's migrations (shapes only)
create table public.question_bank (id uuid primary key default gen_random_uuid(), legacy_id text, exam_tags text[] not null, domain text not null,
  status text not null, prompt_en text, prompt_ar text, options_en jsonb, options_ar jsonb, correct_index int not null, english_only boolean not null default false,
  idea_fingerprint text, difficulty text);
insert into public.question_bank (legacy_id, exam_tags, domain, status, prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint)
select 'Q-'||d||'-'||i, array['university-iq-preparation','university-cognitive-skills'], d, 'reviewed_approved', 'Q '||d||' '||i, 'س '||d||' '||i,
       '["a","b","c","d"]', '["أ","ب","ج","د"]', 1, 'fp-'||d||'-'||i
from unnest(array['numerical','analytical','visual','spatial','logical','linguistic','creative','critical']) d, generate_series(1,14) i;
create table public.university_challenge_sessions (id uuid primary key, exam_tag text not null, item_codes text[] not null, started_at timestamptz not null, expires_at timestamptz not null);
-- exam_payments as on live omsaze-staging (read 30 Nov 03:10Z, see OMS-MND-261130-setup-live.sql), needed by 202611290003 / 202611300002
create table public.exam_payments (id uuid primary key default gen_random_uuid(), candidate_id uuid not null, test_id uuid not null unique references public.university_challenge_sessions(id),
  state text not null default 'creating' check (state in ('creating','ready','pending','paid','failed','refunded','voided')), paymob_order_id bigint, integration_id bigint, transaction_id bigint,
  checkout_url text, amount_cents integer not null, usd_cents integer not null default 1000, fx_rate numeric, fx_as_of timestamptz, fx_source text,
  created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(), report_emailed_at timestamptz, price_id bigint);
SQL
$PSQL -d postgres -qc "create database $DB" >/dev/null
run() { $PSQL -d $DB -q -v ON_ERROR_STOP=1 "$@"; }
for f in "$TMP/base.sql" supabase/migrations/202611260006_exam_price_variables.sql supabase/migrations/202611260012_corporate_accounts.sql \
         supabase/migrations/202611260014_corporate_registration_fields.sql supabase/migrations/202611270001_org_types.sql \
         supabase/migrations/202611270004_corporate_access_links.sql supabase/migrations/202611270006_corporate_service_requests.sql \
         supabase/migrations/202611270007_service_request_balance.sql "$TMP/u09.sql" "$TMP/u1.sql" \
         supabase/migrations/202611290002_exam_settings.sql supabase/migrations/202611300001_commerce_engine.sql \
         supabase/migrations/202611290003_payment_uniqueness.sql supabase/migrations/202611300002_checkout_quotes.sql; do
  run -f "$f" >/dev/null 2>&1 || { echo "FAIL chain at $f"; run -f "$f" 2>&1 | grep ERROR | head -3; exit 1; }
done
echo "chain built: 14 migrations, the pricing package order up to 202611300002 (0003 and 300002 included)"
$PSQL -d postgres -qc "create database ${DB}_d template $DB" >/dev/null   # clean copy for the delivery integration test
run -f supabase/migrations/202611300010_corporate_quote_to_cash.sql 2>&1 | grep -E "applied|ERROR" | sed 's/^ *//'
run -f CMC/tests/OMS-DEV-084-100-q2c.sql 2>&1 | grep -oE "NOTICE:  (PASS|SETUP).*|ERROR:.*|ALL Q2C TESTS PASSED" | sed 's/^NOTICE:  //'
# round 2: quotation/invoice emails, ERP destinations (202611300012)
run -f supabase/migrations/202611300012_q2c_delivery.sql 2>&1 | grep -E "applied|ERROR" | sed 's/^.*NOTICE: *//'
run -f CMC/tests/OMS-Q2C-delivery.sql 2>&1 | grep -oE "NOTICE:  (PASS|SETUP).*|ERROR:.*|ALL Q2C DELIVERY DB TESTS PASSED" | sed 's/^NOTICE:  //'

# ---- concurrency (separate sessions; the database test above left one sent quotation family to reuse) ----
prep() { run -tA -c "$1" | tail -1; }
# C1: two acceptances of the same revision at the same moment -> exactly one wins, one agreed price set
TOK=$(prep "select public.corporate_verify_code(r, 'q2c1@t30.example', public.corporate_request_code(r, 'q2c1@t30.example')->>'code')->>'token' from (select reference r from public.corporate_accounts where company_name='Nile Test Co') z")
REQ=$(prep "select (public.corporate_request_service('$TOK', '{\"service\":\"assessment\",\"lines\":{\"cognitive_manager\":7}}'))->>'reference'")
QNO=$(prep "select (public.q2c_quote_create('$REQ', '{}', 'admin'))->>'quote_no'")
prep "select public.q2c_quote_send('$QNO', 'admin')" >/dev/null
( run -tA -c "begin; select public.corporate_quote_accept('$TOK', '$QNO', 1, 'First Signer', ''); select pg_sleep(2); commit;" > "$TMP/a1" 2>&1 || true ) &
sleep 0.5
run -tA -c "select public.corporate_quote_accept('$TOK', '$QNO', 1, 'Second Signer', '')" > "$TMP/a2" 2>&1 || true
wait
AGREED=$(prep "select count(*) from public.corporate_agreed_prices a join public.corporate_quotations q on q.id = a.quotation_id where q.quote_no = '$QNO'")
if grep -q accepted "$TMP/a1" && grep -q "cannot be accepted" "$TMP/a2" && [ "$AGREED" = "1" ]; then
  echo "PASS C1 two simultaneous acceptances: first wins, second refused ('$(grep -o 'Quotation is [a-z]* and cannot be accepted' "$TMP/a2")'), 1 agreed price row"
else echo "FAIL C1"; cat "$TMP/a1" "$TMP/a2"; exit 1; fi

# C2: the same bank payment posted twice at the same moment -> one payment row
INV=$(prep "select (public.q2c_invoice_issue('$QNO', 'admin', 'test waiver'))->>'invoice_no'")
( run -tA -c "begin; select public.q2c_invoice_record_payment('$INV', 500, 'bank_transfer', 'CONC-REF-1', now(), 'a'); select pg_sleep(2); commit;" > "$TMP/p1" 2>&1 || true ) &
sleep 0.5
run -tA -c "select public.q2c_invoice_record_payment('$INV', 500, 'bank_transfer', 'CONC-REF-1', now(), 'b')" > "$TMP/p2" 2>&1 || true
wait
PAID=$(prep "select paid_minor || '/' || (select count(*) from public.corporate_invoice_payments p where p.invoice_id = i.id) from public.corporate_invoices i where invoice_no = '$INV'")
if [ "$PAID" = "500/1" ]; then echo "PASS C2 same payment posted twice at once: paid 500 once, 1 payment row (second: $(grep -o 'duplicate[^,]*' "$TMP/p2" || head -c 80 "$TMP/p2"))"
else echo "FAIL C2 $PAID"; cat "$TMP/p1" "$TMP/p2"; exit 1; fi

# C3: two reminder workers at the same moment -> each reminder claimed by one worker only
prep "insert into public.corporate_invoice_reminders (invoice_id, stage) select id, 'due_soon' from public.corporate_invoices where invoice_no = '$INV'" >/dev/null
( run -tA -c "begin; select jsonb_array_length(public.q2c_reminder_claim(10)); select pg_sleep(2); commit;" > "$TMP/r1" 2>&1 || true ) &
sleep 0.5
run -tA -c "select jsonb_array_length(public.q2c_reminder_claim(10))" > "$TMP/r2" 2>&1 || true
wait
R1=$(grep -E '^[0-9]+$' "$TMP/r1" | head -1); R2=$(grep -E '^[0-9]+$' "$TMP/r2" | head -1)
if [ "$((R1 + R2))" = "1" ]; then echo "PASS C3 two reminder workers at once: claims $R1 + $R2 = 1 (no duplicate email)"
else echo "FAIL C3 $R1 $R2"; exit 1; fi

# delivery integration: real database + real PDFs + the edge function's delivery workers (fake HTTP receivers)
for f in supabase/migrations/202611300010_corporate_quote_to_cash.sql supabase/migrations/202611300012_q2c_delivery.sql CMC/tests/OMS-Q2C-delivery-fixture.sql; do
  $PSQL -d ${DB}_d -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "FAIL delivery fixture at $f"; $PSQL -d ${DB}_d -q -f "$f" 2>&1 | grep ERROR | head -3; exit 1; }
done
if command -v deno >/dev/null && [ -n "${PGURL:-}" ]; then
  NO_COLOR=1 Q2C_TEST_PG="${PGURL%/}/${DB}_d" deno test -A --no-check tests/q2c-delivery.test.ts 2>&1 | grep -E "^(ok|FAILED)|passed|failed|integration:|error" | sed 's/^/  /' | tee "$TMP/deno"
  grep -q "integration: real DB.* ok" "$TMP/deno" && grep -q "| 0 failed" "$TMP/deno" && echo "PASS delivery integration (real DB, real PDFs, Resend and ERP receivers)" || { echo "FAIL delivery integration"; exit 1; }
else echo "SKIP delivery integration (set PGURL=postgres://user@host:port and install deno)"; fi

# C4: two email workers at the same moment -> each email claimed once (no duplicate mail)
prep "update public.corporate_email_outbox set status = 'cancelled' where status in ('queued','failed')" >/dev/null
prep "insert into public.corporate_email_outbox (kind, doc_no, invoice_no, company_id, to_email) select 'invoice_issued', 'C4-' || g, 'INV-C4', (select id from public.corporate_accounts limit 1), 'c4@t.example' from generate_series(1,6) g" >/dev/null
( run -tA -c "begin; select count(*) from public.q2c_email_claim(4); select pg_sleep(2); commit;" > "$TMP/e1" 2>&1 || true ) &
sleep 0.5
run -tA -c "select count(*) from public.q2c_email_claim(4)" > "$TMP/e2" 2>&1 || true
wait
E1=$(grep -E '^[0-9]+$' "$TMP/e1" | head -1); E2=$(grep -E '^[0-9]+$' "$TMP/e2" | head -1)
DUP=$(prep "select count(*) from public.corporate_email_outbox where doc_no like 'C4-%' and attempts > 1")
if [ "$((E1 + E2))" = "6" ] && [ "$DUP" = "0" ]; then echo "PASS C4 two email workers at once: claims $E1 + $E2 = 6 emails (limit 4 each), none claimed twice"
else echo "FAIL C4 $E1 $E2 dup=$DUP"; exit 1; fi

# ---- rollback 202611300012 (must run before 202611300010's) ----
if run -c "select 1" -f supabase/migrations/202611300010_rollback.sql >/dev/null 2>"$TMP/rbo"; then echo "FAIL 010 rollback ran before 012 rollback"; exit 1; fi
grep -q "Run 202611300012_rollback.sql first" "$TMP/rbo" && echo "PASS rollback order guard: 010 rollback refuses while 012 objects exist"
run -f supabase/migrations/202611300012_rollback.sql >/dev/null 2>&1
R12=$(prep "select (to_regclass('public.corporate_email_outbox') is null)::text || '/' || (to_regclass('public.cmc_backup_q2c_delivery_corporate_email_outbox') is not null)::text
            || '/' || (select count(*) from information_schema.columns where table_name = 'corporate_erp_outbox' and column_name in ('next_attempt_at','destination'))
            || '/' || (select count(*) from pg_proc where proname = 'q2c_erp_done' and pronargs = 4)")
if [ "$R12" = "true/true/0/1" ]; then echo "PASS rollback 012: email outbox and settings removed, backups kept, ERP outbox and worker functions back to 202611300010"
else echo "FAIL rollback 012 $R12"; exit 1; fi

# ---- rollback ----
run -f supabase/migrations/202611300010_rollback.sql >/dev/null 2>&1
RB=$(prep "select (to_regclass('public.corporate_quotations') is null)::text || '/' || (to_regclass('public.cmc_backup_oms_dev_084_100_corporate_invoices') is not null)::text
            || '/' || (select count(*) from public.corporate_service_requests where status not in ('new','in_process','approved','paid','rejected','cancelled'))
            || '/' || (select count(*) from public.corporate_request_ledger)")
if [ "${RB%/*}" = "true/true/0" ]; then echo "PASS rollback: Q2C tables removed, backups kept, every request back in an OMS-MND-261127-07 state, seat ledger kept (${RB##*/} rows)"
else echo "FAIL rollback $RB"; exit 1; fi
echo "ALL OMS-DEV-084..100 LOCAL TESTS PASSED"
