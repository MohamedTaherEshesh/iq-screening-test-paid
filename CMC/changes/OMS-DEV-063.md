# OMS-DEV-063: Expanded bilingual report, 15 pages (SWOT, career exposure, risk, 30-60-90 plan)

Status: BUILT on DEV branch feature/oms-dev-063-045-report-cert, AI tests passed 2026-11-29. Waiting for: owner deploys exam-payment and exam-payment-webhook from this branch, then owner human test of the PDF in the email. Nothing deployed, no database change.

## Requirement (UAT Master Register V1.2)
14-15 substantive pages; bilingual; evidence-based insights; charts; SWOT; career exploration; risk; 30/60/90-day actions; readable PDFs.

## History
- 2026-11-27 (ChatGPT/Codex, 0917a29 + e63eeef): added SWOT, talent/career and 30-60-90 pages; report went from 4 to 7 pages.
- 2026-11-29 independent UAT: AI FAIL, page count 7 in both languages.

## Change (2026-11-29, Claude)
Report is now 15 pages in English and Arabic, built on the existing pages (nothing removed):
1 Cover (name, exam, result, report ID, verification QR) | 2 Contents with page numbers + color legend | 3 Profile | 4 Domain radar | 5 Domain breakdown | 6 Response-pattern chart (correct / not correct / skipped per domain, with reading) | 7 Strengths in detail (60%+, with exercise) | 8 Development areas in detail (under 60%, method + exercise) | 9 SWOT | 10 Talent and career | 11 Risks and interpretation limits (6 factors rated Low/Medium/High from the data) | 12 Practice priorities and method | 13 30-60-90 plan | 14 12-week schedule | 15 Verification and sign-off (QR, report ID, data note, signature).
- Report ID = the certificate verification code, so the report and certificate verify on the same page and the ID stays the same on resend.
- Pages are numbered after ordering ("n / 15"); long content flows to a continuation page instead of throwing (the 7-page version threw "layout overflow" and would have stopped the email).
- Signature moved from page 4 to the last page (one signature, matching language).
- Arabic labels no longer use parentheses (they reverse in RTL).
- Email text lists the new contents.

## Impacted areas
Edge functions exam-payment and exam-payment-webhook: _shared/report-mail.ts, index.ts (passes verifyCode/verifyUrl to the report). No database, no web page.

## Rollback
Redeploy both functions from fix/oms-dev-certificate-qr (e63eeef) or the previously deployed branch.

## Test script
`bash CMC/tests/OMS-DEV-045-063.sh`. AI results 2026-11-29: 38/38 PASS, including an 80-question / 8-domain run (15 pages, EN and AR).
1. EN and AR report render from both functions: 4/4 PASS; 15 pages each: 4/4 PASS.
2. Only the matching signature on the report: 4/4 PASS.
3. 8 weak domains, no verify code, Arabic: renders without overflow (2/2 PASS).
4. QR on cover and last page decodes: PASS (part of 12/12).
5. Visual review of all 30 pages (EN + AR contact sheets): text inside margins, Arabic shaped right-to-left.
Owner (human) after deploy:
6. Receive the email in English and Arabic; the report has 15 pages; content reads correctly; QR scans.

## Follow-up 2026-12-03 · UCS output

Use the approved English and Arabic UCS names from assessment checkpoint `5d47cb4` in both paid report, certificate, and email paths and in the paid verification page. The assessment tag and existing QR contract stay compatible. The local PDF regression now renders synthetic 70-question UCS and 80-question MRS results through both payment paths using their respective exam tags. It checks the localized UCS label in the email and PDF, exact 15-page length, and the verification codes on the certificate and both report pages. Revert this scoped naming change to roll back.

Local Deno 2.9.6 and Poppler results: 34 render and email assertions, 8 PDF name extractions, 24 successful QR decodes and 8 QR-absence checks passed. Poppler separately counted one language-matching signature placement in each of the 16 documents. Hosted provider and owner UAT remain pending.
