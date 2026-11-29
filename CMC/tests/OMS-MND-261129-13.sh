#!/usr/bin/env bash
# OMS-MND-261129-13: customer-facing "IQ" replaced by "MindProof Reasoning Score (MRS)" (branding only).
set -u; cd "$(dirname "$0")/../.."; fail=0
ok(){ echo "PASS $1"; }; no(){ echo "FAIL $1"; fail=1; }
# 1. No customer-facing IQ word left in web pages/scripts (Iraq country code and code comments excepted).
left=$(grep -nE "\bIQ\b|معامل الذكاء" *.html *.js | grep -vE "'IQ','Iraq'|IQ:\['Baghdad|^[^:]+:[0-9]+:\s*//" || true)
[ -z "$left" ] && ok "no customer-facing IQ in web files" || { no "IQ still shown:"; echo "$left"; }
# 2. Brand name with MRS on exam page, verify page, demo, catalog (EN + AR).
for f in iq-prep.html verify.html demo.html assessment-catalog.js index.html; do
  grep -q "MindProof Reasoning Score (MRS)" $f && ok "$f EN name" || no "$f EN name"; done
for f in verify.html demo.html assessment-catalog.js index.html; do
  grep -q "مؤشر MindProof للاستدلال (MRS)" $f && ok "$f AR name" || no "$f AR name"; done
# 3. Internal identifiers unchanged.
grep -q 'examTag: "university-iq-preparation"' iq-prep-config.js && ok "exam tag unchanged" || no "exam tag changed"
grep -q "'university-iq-preparation'" verify.html && ok "verify map key unchanged" || no "verify key changed"
# 4. Scripts still parse.
for f in *.js; do node --check "$f" >/dev/null 2>&1 || no "syntax $f"; done; ok "all scripts parse"
[ $fail = 0 ] && echo "ALL TESTS PASSED" || { echo "TESTS FAILED"; exit 1; }
