#!/usr/bin/env bash
# OMS-MND-261130-03 S4: two bookings at the same moment cannot both take the last promotion unit.
# DISPOSABLE PostgreSQL only. Usage: PSQL="psql -h <socket> -p <port> -U postgres" bash CMC/tests/OMS-MND-261130-concurrency.sh
set -euo pipefail
PSQL=${PSQL:-psql}
DB=omsaze_conc_$$
$PSQL -d postgres -qc "create database $DB" >/dev/null
trap '$PSQL -d postgres -qc "drop database if exists $DB" >/dev/null' EXIT
# same stand-in schema as the database test, up to the migrations
awk '/^\\set/ {next} {print} /^\\i supabase\/migrations\/202611300001_commerce_engine.sql$/ {exit}' CMC/tests/OMS-MND-261130-commerce.sql > /tmp/conc_setup_$$.sql
$PSQL -d $DB -q -v ON_ERROR_STOP=1 -f /tmp/conc_setup_$$.sql >/dev/null 2>&1
rm -f /tmp/conc_setup_$$.sql
$PSQL -d $DB -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
select public.fx_rate_record('USD','EGP',47.50,'sell','CBE-manual',null, now() - interval '1 hour','test');
select public.promotion_save('{"name":"Last unit","segment":"corporate","discount_percent":50,"promo_type":"quantity","max_quantity":1}', 'admin@test');
SQL
A=aaaaaaaa-0000-0000-0000-000000000001; B=bbbbbbbb-0000-0000-0000-000000000002
# Booking 1 takes the unit and holds its transaction open for 3 s; booking 2 starts 1 s later.
( $PSQL -d $DB -qtA -v ON_ERROR_STOP=1 -c "begin; select coalesce(public.price_quote_create('university-iq-preparation','$A','BOOK-1')->>'promotion_id','none'); select pg_sleep(3); commit;" | grep -v '^$' | head -1 > /tmp/conc_1_$$ ) &
sleep 1
START=$(date +%s.%N)
$PSQL -d $DB -qtA -v ON_ERROR_STOP=1 -c "select coalesce(public.price_quote_create('university-iq-preparation','$B','BOOK-2')->>'promotion_id','none')" > /tmp/conc_2_$$
WAITED=$(echo "$(date +%s.%N) - $START" | bc)
wait
R1=$(cat /tmp/conc_1_$$); R2=$(cat /tmp/conc_2_$$); rm -f /tmp/conc_1_$$ /tmp/conc_2_$$
STATE=$($PSQL -d $DB -qtA -c "select used_qty||'/'||reserved_qty||'/'||max_quantity from public.promotions")
echo "booking 1 promotion: $R1"
echo "booking 2 promotion: $R2 (waited ${WAITED}s for booking 1's lock)"
echo "promotion used/reserved/max: $STATE"
if [ "$R1" = "PRM-0001" ] && [ "$R2" = "none" ] && [ "$STATE" = "0/1/1" ]; then echo "PASS S4 two concurrent bookings: only one gets the last promotional unit"; else echo "FAIL S4"; exit 1; fi
