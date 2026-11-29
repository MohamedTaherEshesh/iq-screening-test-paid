# OMS-DEV-036: Admin price reaches the exam page and the sandbox checkout

Status: BUILT on DEV branch feature/oms-dev-063-045-report-cert (with OMS-DEV-045/063), AI checks passed 2026-11-29. Waiting for: owner deploys exam-payment, then a sandbox payment test with price USD 15.

## Requirement (UAT Master Register V1.2)
Admin price change from USD 10 to 15 reaches the exam and the sandbox checkout; the charged amount matches.

## Findings 2026-11-29
- Deployed exam-payment v22 hard-codes USD 10 (PRICE_USD_CENTS=1000). On 28 Nov 10:22Z an IQ payment was charged USD 10 while the price table said 15. The branch base (e63eeef) already prices from current_exam_price, so the deploy fixes this.
- Paymob item name always said "OMSAZE USD10 converted to EGP" (reported by Codex review TECHNICAL_RECOVERY_2026-11-29).
- quote fell back to the default exam's price when the session was unknown, so a candidate could see another exam's price and then be refused at create.

## Change
- payment-test-contract.ts: item name shows the real USD price ("OMSAZE MindProof exam USD 15 converted to EGP — SANDBOX test").
- index.ts quote: unknown or unfinished session returns 409, same as create. The client always sends testId.

## Impacted areas
Edge function exam-payment only (index.ts, _shared/payment-test-contract.ts).

## Rollback
Redeploy exam-payment from e63eeef.

## Test script
AI 2026-11-29: itemName(1500) = "...USD 15...", itemName(1250) = "...USD 12.50...", no price = no amount: PASS. Type check of payment-test-contract.ts: PASS.
Owner after deploy: set Price to USD 15 in admin; the exam page button shows 15; the Paymob sandbox page shows the item with USD 15 and the EGP amount of 15 USD; after payment exam_payments.usd_cents = 1500.
