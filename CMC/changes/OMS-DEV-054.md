# OMS-DEV-054 · Independent document verification

Status: DEV candidate. Work order [#3](https://github.com/MohamedTaherEshesh/iq-screening-test-paid/issues/3). This proposal depends on the existing certificate verifier and payment lifecycle in `202611260004_certificate_verification.sql`.

Existing result rows keep their `MP-` code and QR link for both legacy documents. Once activated, new results receive an independently generated 80-bit `RP-` report code; the existing `MP-` certificate code and delivery authorization stay the same. Resends read the persisted report code. Both public lookups return only `status`. The public page routes `MP-` to the certificate lookup and `RP-` to the report lookup, removes the scanned code from the address bar, and sends it in a POST body.

## Release sequence and rollback

1. Record deployed function versions, existing verifier definition and access grants, schema and the backup checkpoint. Verify the compatible `/verify.html` candidate in both locales, including old `MP-` links. Retain the legacy certificate URL.
2. Apply the reviewed `CMC/proposals/20261203155219_separate_document_verification.sql` only to the approved DEV data target. It adds the nullable report code and status-only lookups. It does not initiate allocation.
3. Deploy and verify both paid rendering paths with `OMSAZE_REPORT_VERIFY_URL` set to the approved DEV `/verify.html` URL. This new setting affects only `RP-` report links. Validate the old and new routes with synthetic fixtures on the same DEV build.
4. Run the separate `CMC/proposals/20261203155223_activate_report_identifiers.sql` only after the UI, both function versions and the report URL are verified. It allocates report codes on new result inserts.

Rollback of activation is `alter table public.exam_results alter column report_verification_code drop default`. Preserve issued `RP-` codes and their verifier. Keep the compatible reader and page so previously issued documents remain valid. Before activation, the earlier paid functions can still read existing certificate codes. These proposals are outside the existing checksummed release chain.

## Local checks

- `node CMC/tests/oms-dev-054-document-db.cjs` uses a fresh disposable PostgreSQL cluster listening on `127.0.0.1:56347` with the `pg` Node package. It builds synthetic rows and applies the historical migration and both reviewed proposals. It checks 14 exact status-only results, allowed roles, uniqueness, rollout behavior and rollback continuity.
- `deno test --cached-only --allow-env=OMSAZE_REPORT_VERIFY_URL CMC/tests/oms-dev-054-report-code.test.ts CMC/tests/oms-dev-045-report-signature.test.ts` verifies both paid paths, legacy fallback, retry stability, lookup failure and signatures without mail delivery.
- `bash CMC/tests/OMS-DEV-045-063.sh` exercises independent DEV `RP-` report QRs, legacy `MP-` QRs, 15-page English and Arabic reports and absence of a QR when verification metadata is unavailable.
