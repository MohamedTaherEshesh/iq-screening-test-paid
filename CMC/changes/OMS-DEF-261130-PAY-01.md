# OMS-DEF-261130-PAY-01 — Paymob payment failure (order 666721972) and payment retry

Status: DEV-AI-PASS (local disposable PostgreSQL). Not applied to omsaze-staging. Needs owner approval for the SQL and the two edge-function deploys.

## What happened (evidence read from omsaze-staging, 1 Dec and 6 Dec 2026)
- 30 Nov 17:08:39Z: candidate c91e86a1… opened checkout, Paymob order 666721972, integration 6043584 (sandbox), 546.86 EGP.
- 17:09:08Z: first card attempt, txn 585024884, callback 200, recorded `failed`.
- 17:09:59Z and 17:11:01Z: second attempt on the SAME Paymob checkout, txn 585025634 (the one Paymob shows with
  "Merchant acquirer relationship does not support this Merchant Transaction Frequency"). Our webhook answered 409:
  `record_exam_payment_event` allowed only one transaction per order, so the retry was never recorded.

## Root cause
1. The decline itself is on the Paymob / acquirer side, not OMSAZE:
   - exam-payment v22 sent the same one-time intention (no card token, no subscription/recurring fields) that produced
     11 successful sandbox payments on 25–28 Nov on the same integration 6043584.
   - After the failure, the same integration took two more successful payments with no code change to the request:
     order 667967617 (1 Dec 22:09Z) and 670339382 (4 Dec 19:32Z), both paid, report emailed.
   - "Transaction Frequency" is the acquirer's CIT/MIT (one-off vs recurring/stored card) indicator. OMSAZE never sends it;
     Paymob sets it. Most likely the test card was submitted as a saved/stored card, or the sandbox acquirer route refused it.
     No owner action needed unless it happens again; if it repeats, raise a Paymob ticket with txn 585025634.
2. OMSAZE defects found while investigating (fixed in this change):
   - A retry inside the same Paymob checkout is refused (409). If that retry had SUCCEEDED, money would have been taken
     and the report stayed locked.
   - After one failure the candidate could never pay again ("This payment attempt already exists").
   - No limit on attempts; no log of every transaction; a second success for an already paid exam would be lost.

## Change
- SQL `supabase/migrations/202612010001_payment_retry.sql` (rollback `202612010001_rollback.sql`): order and transaction
  logs, `failed_attempts`, `reopen_exam_payment` (three attempts), new `record_exam_payment_event` (retries, late success on an
  earlier checkout, `duplicate` for a second charge, refund/void only for the paying txn), EXECUTE revoked from anon/authenticated
  (today anon can call the live callback function by default grant). Works on the live schema and after 202611300002.
- exam-payment: Pay again after `failed`/`voided` reopens the payment (same locked amount), new Paymob special_reference per
  checkout, `ATTEMPTS_EXHAUSTED` after three failures, status shows `attempts_left`.
- exam-payment-webhook: finds the payment for an earlier order; logs `duplicate` for refund instead of returning 409.

Value: no lost payments, candidate can retry, double charges are visible. Impacted: MindProof individual checkout only.
Rollback: run 202612010001_rollback.sql, redeploy exam-payment v23 / exam-payment-webhook v14.

## Tests
- `CMC/tests/OMS-DEF-261130-PAY-01-live-shape.sql`: reproduces the live 409 and the anon grant, then L1–L5 PASS.
- `CMC/tests/OMS-DEF-261130-PAY-01.sql` (on top of the pricing engine and checkout quotes): R1–R8 PASS.
- Still to do after the owner deploys: sandbox run on staging.omsaze.com — fail once with a decline test card, pay again, pay
  successfully on the 2nd/3rd attempt, check report email + certificate, then 3 failures -> ATTEMPTS_EXHAUSTED.
