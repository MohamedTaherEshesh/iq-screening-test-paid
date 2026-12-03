#!/usr/bin/env bash
# OMS-DEV-045 + OMS-DEV-063: render checks in plain Deno, then QR decode of every PDF if poppler is installed.
set -euo pipefail
OUT="${1:-/tmp/oms-dev-045-063}"
deno run --allow-read --allow-write --allow-env --allow-net=registry.npmjs.org CMC/tests/OMS-DEV-045-063.ts "$OUT"
if command -v pdftotext >/dev/null; then
  for f in "$OUT"/*-ucs-*.pdf; do
    pdftotext -f 1 -l 1 "$f" - | grep -F 'UCS' >/dev/null
    echo "PASS UCS name is printed in $(basename "$f")"
  done
fi
if command -v pdftoppm >/dev/null; then
  for f in "$OUT"/*.pdf; do pdftoppm -r 150 -png -f 1 -l 1 "$f" "${f%.pdf}-p1"; done
  for f in "$OUT"/*-report-*.pdf; do n=$(pdfinfo "$f" | awk '/Pages/{print $2}'); pdftoppm -r 150 -png -f "$n" -l "$n" "$f" "${f%.pdf}-last"; done
  deno run --allow-read --allow-env --allow-net=registry.npmjs.org CMC/tests/qr-decode.ts "$OUT"
  for f in "$OUT"/verification-unavailable/*.pdf; do
    pdftoppm -r 150 -png -f 1 -l 1 "$f" "${f%.pdf}-p1"
    pdftoppm -r 150 -png -f 15 -l 15 "$f" "${f%.pdf}-last"
  done
  deno run --allow-read --allow-env --allow-net=registry.npmjs.org CMC/tests/qr-decode.ts "$OUT/verification-unavailable" --absent
else
  echo "SKIP QR decode: pdftoppm not installed (scan the PDFs in $OUT with a phone instead)"
fi
