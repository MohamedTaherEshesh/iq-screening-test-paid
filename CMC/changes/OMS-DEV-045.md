# OMS-DEV-045: Language-specific certificate signature and scan-safe QR

Status: BUILT on DEV branch feature/oms-dev-063-045-report-cert, AI tests passed 2026-11-29. Waiting for: owner deploys exam-payment and exam-payment-webhook from this branch, then owner human test (scan with a phone, open an Arabic and an English certificate). Nothing deployed, no database change.

## History
- 2026-11-27 (ChatGPT/Codex, commits dbbc4dd + 09ffb47 on fix/oms-dev-certificate-qr): one signature per language (EN certificate = EN signature, AR = AR signature) and a 4-module white quiet zone around the QR.
- 2026-11-29 independent UAT (OMSAZE Independent AI UAT Results, row OMS-DEV-045): AI FAIL. The Arabic certificate threw `TypeError: this.shaper.plan is not a function` at certificate.ts:92 in default Deno.

## Root cause and fix (2026-11-29, Claude)
Deno 2 removed `Object.prototype.__proto__`. @pdf-lib/fontkit builds its class inheritance with `subClass.__proto__ = superClass`, so the Arabic shaper loses its `plan()` method and every Arabic PDF fails. New file `_shared/proto-shim.ts` restores the standard accessor (as in Node and browsers) and is imported in omsaze-pdf-brand.ts before fontkit. Same file in both functions.

## Follow-up 2026-11-29 (coordination with thread "Recover and test 114 enhancements")
- exam-payment `certificate` action used a fixed `total = 70`. New University sessions have 80 questions (OMS-MND-261129-10, branch fix/oms-university-launch-readiness). The total now comes from the session (answer_key length, then item_codes length, then result.total; 70 only as a last resort). The webhook and resend paths already used answer_key length.
- Report labels and methods now include the 8th domain `critical` (Critical thinking / التفكير النقدي).

## Deploy note
Deployed exam-payment v22 still hard-codes PRICE_USD_CENTS=1000 (an IQ payment on 28 Nov 10:22Z was charged USD 10 while the price table said 15). The base of this branch (e63eeef) already reads the price from current_exam_price, so deploying exam-payment from this branch also fixes that price mismatch.

## Value added
Arabic certificates and reports render on any Deno version, including future Supabase Edge runtime upgrades; QR codes scan reliably; no duplicate signature.

## Impacted areas
Edge functions exam-payment and exam-payment-webhook: _shared/proto-shim.ts (new), _shared/omsaze-pdf-brand.ts (one import line), _shared/certificate.ts (from 09ffb47, unchanged today).

## Rollback
Redeploy both functions from fix/oms-dev-certificate-qr (e63eeef) or the previous deployed branch. The shim has no data effect.

## Test script
`bash CMC/tests/OMS-DEV-045-063.sh` (plain Deno, no --unsafe-proto, no network except npm, no DB, no mail).
AI results 2026-11-29: 38/38 PASS (26 render/page/signature/80-question checks + 12 QR decodes).
1. EN and AR certificate render from both functions' copies: 4/4 PASS.
2. Only the matching signature is placed (EN 700x273, AR 700x414): 4/4 PASS.
3. QR on every certificate and report decodes to the verify URL: 12/12 PASS (jsQR on 150 dpi renders).
Owner (human) after deploy:
4. Pay or resend a staging exam in English and in Arabic; open both certificates; one signature each.
5. Scan the QR with a phone; verify.html shows the same code as printed.
6. Resend the same exam: the code on the certificate does not change.

## Follow-up 2026-12-03 · Paid email signature

Work order [#3](https://github.com/MohamedTaherEshesh/iq-screening-test-paid/issues/3). The separate DEV candidate makes both paid email templates show a single signature selected by the exam language. English remains the fallback when the language is omitted. The mail providers, attachments, existing QR URLs, and document identifiers use the recovered implementation.

`deno test --cached-only CMC/tests/oms-dev-045-report-signature.test.ts` checks the direct and webhook email HTML without credentials or delivery. The six cases reproduced the duplicate signature on the baseline and passed after the change. Scoped rollback is to revert this email template change.

The paid path currently derives the certificate and report verification URL from the same certificate code. Independent document identifiers and status-only verification require a separate reviewed issuance and lookup contract with legacy QR compatibility. The standalone private issuer's distinct submission-based certificate IDs do not map to the paid path's report IDs. Hosted delivery and owner testing are pending.
