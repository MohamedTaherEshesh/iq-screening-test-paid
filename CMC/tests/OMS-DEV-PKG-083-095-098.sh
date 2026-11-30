#!/usr/bin/env bash
# OMS-DEV-083 / 095 / 098 (OMS-MND-261130-35..37) on top of quotation-to-cash: full local test on a DISPOSABLE PostgreSQL 16 (never omsaze-staging).
# Builds the real migration chain from this repo (corporate 202611260006..202611270007, then 202611270009 and 202611290001
# from feature/corporate-services d7143e3, then 202611290002 and 202611300001), applies 202611300010, runs the database test,
# three concurrency tests and the rollback test.
# Usage: PSQL="psql -h <socket dir> -p <port> -U postgres" bash CMC/tests/OMS-DEV-084-100-q2c.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}
DB=${KEEP_DB:-omsaze_q2c_$$}   # KEEP_DB=<name>: build the chain + 083/095/098 and keep it for the UI end-to-end (no tests, no rollback)
TMP=$(mktemp -d)
cleanup() { [ -n "${KEEP_DB:-}" ] && { rm -rf "$TMP"; return; }; $PSQL -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true; $PSQL -d postgres -qc "drop database if exists ${DB}_d" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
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
for f in supabase/migrations/202611300010_corporate_quote_to_cash.sql supabase/migrations/202611300012_q2c_delivery.sql; do
  run -f "$f" >/dev/null 2>&1 || { echo "FAIL chain at $f"; exit 1; }
done
for f in 202611300020_sr_acknowledgment 202611300021_corporate_paymob_checkout 202611300022_q2c_reconciliation; do
  [ -f supabase/migrations/$f.sql ] || continue
  run -f supabase/migrations/$f.sql 2>&1 | grep -E "applied|ERROR" | sed 's/^.*NOTICE: *//'
done
[ -n "${KEEP_DB:-}" ] && { echo "kept database $DB for the UI end-to-end"; exit 0; }
# one session: 098 uses the documents and helper functions of the 083/095 test
run -f CMC/tests/OMS-DEV-083-095.sql -f CMC/tests/OMS-DEV-098.sql 2>&1 | grep -oE "NOTICE:  (PASS|NOTE|SETUP).*|ERROR:.*|ALL OMS-DEV-.*PASSED" | sed 's/^NOTICE:  //'
# ---- OMS-DEV-095 concurrency (separate sessions) ----
FIX=$(run -tA -c "do \$\$ declare r jsonb; cid uuid; tok text; q jsonb; inv jsonb; req text; begin
  r := public.corporate_register(jsonb_build_object('org_type','enterprise','company_name','Race Co','country','EG','contact_name','T P','email','race@t30.example','phone','+20 1000000000','consent','yes'));
  select id into cid from public.corporate_accounts where reference = r->>'reference';
  update public.corporate_accounts set status='active', tax_no='1', address='a', billing_email='ap-race@t30.example' where id = cid;
  tok := public.corporate_verify_code(r->>'reference','race@t30.example', public.corporate_request_code(r->>'reference','race@t30.example')->>'code')->>'token';
  req := public.corporate_request_service(tok, '{\"service\":\"assessment\",\"lines\":{\"mindproof_manager\":3}}')->>'reference';
  q := public.q2c_quote_create(req, '{\"currency\":\"USD\"}', 'admin'); perform public.q2c_quote_send(q->>'quote_no','admin');
  perform public.corporate_quote_accept(tok, q->>'quote_no', 1, 'A B', 'C');
  inv := public.q2c_invoice_issue(q->>'quote_no','admin','race test');
  create table if not exists public.zz_race(tok text, inv text); delete from public.zz_race; insert into public.zz_race values (tok, inv->>'invoice_no');
end \$\$; select tok || ' ' || inv from public.zz_race;" | tail -1)
RT=${FIX% *}; RI=${FIX#* }
for i in 1 2 3; do run -tA -c "select public.corporate_invoice_checkout_start('$RT', '$RI')->>'checkout_id'" > /tmp/race-s$i.txt 2>&1 & done; wait
OPEN=$(run -tA -c "select count(*) from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id=k.invoice_id where i.invoice_no='$RI' and k.status in ('creating','ready')")
[ "$OPEN" = 1 ] && echo "PASS 095-C1 three simultaneous starts: one open checkout" || echo "FAIL 095-C1 open checkouts: $OPEN"
CK=$(run -tA -c "select k.id||' '||k.amount_egp_cents from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id=k.invoice_id where i.invoice_no='$RI' and k.status='creating'")
run -tA -c "select public.q2c_checkout_attach('${CK% *}', 910001, 4321, 'https://accept.paymob.com/unifiedcheckout/?r=1')" >/dev/null
for i in 1 2 3; do run -tA -c "select public.q2c_checkout_event(88001, 910001, 4321, ${CK#* }, 'EGP', 'paid')" > /tmp/race-e$i.txt 2>&1 & done; wait
R=$(cat /tmp/race-e*.txt | sort | tr '\n' ' ')
PAYS=$(run -tA -c "select count(*) from public.corporate_invoice_payments p join public.corporate_invoices i on i.id=p.invoice_id where i.invoice_no='$RI'")
[ "$R" = "duplicate duplicate paid " ] && [ "$PAYS" = 1 ] && echo "PASS 095-C2 same callback three times at once: booked once ($R)" || echo "FAIL 095-C2 results: $R payments: $PAYS"
run -tA -c "select public.q2c_checkout_event(88002, 910001, 4321, ${CK#* }, 'EGP', 'paid')" | grep -q needs_refund && [ "$(run -tA -c "select count(*) from public.corporate_invoice_payments p join public.corporate_invoices i on i.id=p.invoice_id where i.invoice_no='$RI'")" = 1 ] \
  && echo "PASS 095-C3 a different second transaction is flagged, not booked" || echo "FAIL 095-C3"
run -qc "drop table if exists public.zz_race"

# privileges as the real roles: service_role can run the worker reads, anon cannot
run -tA -c "set role anon; select public.q2c_request_ack_doc('x');" >/dev/null 2>&1 && echo "FAIL anon can read acknowledgment content" || echo "PASS anon refused (q2c_request_ack_doc)"
run -tA -c "set role service_role; select count(*) from public.corporate_invoice_checkouts;" >/dev/null 2>&1 && echo "PASS service_role reads checkouts" || echo "FAIL service_role cannot read checkouts"
# rollback, newest first, then the q2c rollbacks must still work
for f in 202611300022 202611300021 202611300020; do
  [ -f supabase/migrations/${f}_rollback.sql ] || continue
  run -f supabase/migrations/${f}_rollback.sql >/dev/null 2>&1 && echo "PASS rollback $f" || { echo "FAIL rollback $f"; run -f supabase/migrations/${f}_rollback.sql 2>&1 | grep ERROR | head -2; }
done
run -tA -c "select conname, pg_get_constraintdef(oid) from pg_constraint where conname='corporate_email_outbox_kind_check'" | grep -q "'quotation_sent'::text, 'invoice_issued'::text\]" && echo "PASS outbox back to the 202611300012 shape" || echo "FAIL outbox constraint not restored"
for f in 202611300012 202611300010; do run -f supabase/migrations/${f}_rollback.sql >/dev/null 2>&1 && echo "PASS rollback $f after ours" || echo "FAIL rollback $f after ours"; done
