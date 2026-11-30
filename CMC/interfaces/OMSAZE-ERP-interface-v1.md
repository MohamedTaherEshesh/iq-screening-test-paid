# OMSAZE external ERP interface, version 1 (prepared, not in use)

Change: OMS-MND-261130-37 (OMS-DEV-098). Status: **prepared for future use**. Today the only destination is the internal OMSAZE ERP
foundation (`corporate_q2c_settings.erp_mode = 'internal'`). No external system is called and nothing depends on one.

## How it is switched on later (owner decision, CMC change, DEV first)
1. Owner names the ERP, its HTTPS address and who owns it.
2. Secret `Q2C_ERP_SECRET` (32+ characters) is set on the corporate-q2c function (never shown in chat or files).
3. Admin page, Delivery: ERP mode `webhook`, address, auth `hmac_sha256` (default) or `bearer`, timeout 2 to 30 s.
4. Messages already queued are delivered in order; nothing is lost while the ERP is off or down.

## Transport
- `POST <erp_url>` with JSON body `{ "id": <outbox id>, "kind": "<kind>", "doc_no": "<document>", "attempt": <n>, "payload": { ... } }`.
- Headers: `content-type: application/json`, `user-agent: omsaze-q2c/1`, `idempotency-key: omsaze-erp-<kind>-<doc_no>` (same on every retry),
  `x-omsaze-timestamp: <unix seconds>`, and either `x-omsaze-signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>">` or `authorization: Bearer <secret>`.
- The ERP must reject a signature older than 5 minutes and must treat a repeated idempotency key as already processed.
- Answer: 2xx = accepted (optional JSON `{ "erp_ref": "..." }` is stored); 408, 425, 429, 5xx or no answer = retried with back-off
  (5 attempts, then "dead" on the admin Delivery page, requeue by hand); any other 4xx = refused for good (dead at once).
- Redirects are not followed. Only `https://` addresses are accepted.

## Messages (payload.schema)
| kind | schema | when | key fields |
|---|---|---|---|
| invoice | omsaze-erp-invoice-v1 | invoice issued | invoice_no, issue_date, due_date, customer (name, tax no, address, billing email, language), currency, lines, subtotal_minor, discount_minor, tax_percent, tax_minor, total_minor, quotation, po_number, service_request |
| payment | omsaze-erp-payment-v1 | payment recorded (bank transfer, Paymob, cheque, cash) | invoice_no, amount_minor, currency, method, payment_ref, received_at, invoice_status |
| invoice_void | omsaze-erp-invoice-void-v1 | invoice voided | invoice_no, reason |
| reconciliation | omsaze-erp-reconciliation-v1 | period signed off (export today, message later) | run_id, period_from, period_to, signed_off_by/at, note, exceptions, summary, payments[] with bank_line and erp_ref |

All amounts are integers in minor units (cents / piasters / halalas). Dates are ISO 8601. Field lists are fixed per version; a new
field means a new version (`-v2`), so an ERP built on v1 keeps working.

## Reconciliation checks behind the sign-off (q2c_reconciliation)
R1 invoice paid amount = sum of payments · R2 invoice status follows the amounts · R3 every payment reached the ERP · R4 every invoice reached the ERP ·
R5 every bank transfer is on the bank statement · R6 every statement credit is a customer payment or ignored with a note · R7 Paymob money to refund ·
R8 Paymob paid without a booked payment · R9 a paid invoice opened its service request balance (internal ERP foundation: corporate_request_ledger).

## Contract test
`tests/erp-interface-contract.test.ts` checks the envelope, headers and signature produced by the delivery worker, and that the field lists
above match `CMC/interfaces/omsaze-erp-v1.schema.json`.
