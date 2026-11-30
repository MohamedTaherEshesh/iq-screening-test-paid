# OMSAZE consolidated DEV approval package, reconciled (30 Nov 2026, 16:45Z)

Prepared for owner approval. **Nothing in this package has been executed.** No SQL from steps 2 to 10 has run, no
edge function was deployed, no branch was merged, and Production was not touched. The single exception is listed
under "Already on staging" below.

Target: Supabase **omsaze-staging** (`cbklbucvidcutshhmwjy`), web **dev.omsaze.com** (Vercel project
omsaze-corporate-navy-preview, branch `develop`). Main and Production are out of scope.

## 1. What was recovered, and from where

The approval document written by the "Deploy OMSAZE on my domain" project could not be read: it lives in that
project's own files, which this project cannot open, and it is not committed to GitHub. This package is rebuilt from
the source of truth that project committed:

| Part | Repository / branch | Head |
|---|---|---|
| Backend (SQL, functions, tests, deploy scripts) | `iq-screening-test-paid` · `feature/oms-dev-package-261130` | `0348259` (functions pinned to `a20b564`) |
| Reconciliation branch (package + staging backup record) | `iq-screening-test-paid` · `dev/OMS-DEF-261130-q2c-deploy` | `340e0fb` |
| Website (admin 8 tabs / 24 sub-tabs, Q2C, Pay online, reconciliation) | `omsaze-corporate` · `dev/OMS-MND-261130-38` | `8d3251d` (contains develop `402ec97`, -14, -01, -07, -21, -36, -37) |

The 114 register (`OMSAZE_114_Register_2026-11-29.xlsx`) is in the other project's files and was not reachable, so
the "30 of 114" figure could not be checked line by line. The 114 IDs traceable in the commits are listed in section 3.

## 2. The corporate-q2c defect, reconciled

* Owner test: `admin-q2c.html` shows "Failed to fetch".
* Confirmed 16:23Z: `corporate-q2c` is not among the 16 staging edge functions.
* Root cause is wider: **none of the package database migrations were ever applied**. The last staging migration is
  `20261127213834`. corporate-q2c needs 11 of the 13 SQL files below (all except the restore point and the optional
  scheduler 013). Deploying only the function would still fail.
* Second cause for the DEV link: dev.omsaze.com serves `develop` (`402ec97`), which has no `admin-q2c.html`. The owner's
  test ran on a branch preview deployment, whose origin is not in the function's allow-list.
* corporate-q2c CORS allows exactly `https://dev.omsaze.com` and `https://preview.omsaze.com`. Every other origin gets
  403. There is no wildcard, and CORS stays on.
* Admin authentication is unchanged: corporate-q2c accepts only the admin-analytics 30-minute token
  (scope `omsaze-admin-analytics`, owner email). The admin pages sign in once through admin-analytics.

## 3. Content (change IDs)

| Area | CMC change IDs | 114 register IDs |
|---|---|---|
| Corporate Quotation to Cash | OMS-MND-261130-21..33 | OMS-DEV-084..094, 099, 100 |
| Service request acknowledgment (bilingual) | OMS-MND-261130-35 | OMS-DEV-083 |
| Corporate invoice Pay online (Paymob **sandbox**) | OMS-MND-261130-36 | OMS-DEV-095 |
| Bank / Paymob reconciliation, ERP interface v1 export | OMS-MND-261130-37 | OMS-DEV-098 |
| Admin in 8 tabs and 24 sub-tabs, EN/AR, phone layout | OMS-MND-261130-38 | ADMIN-112 |
| Dynamic assessment settings | OMS-MND-261129-14 | |
| One price table, levels, CBE currencies, promotions, pricing engine | OMS-MND-261129-01, OMS-MND-261130-01..05, -07 | |
| Payment hardening (checkout from pricing engine, unique Paymob order/txn, single report email claim) | OMS-MND-261130-06, OMS-MND-261129-15 (0003) | OMS-DEV-036 |
| Arabic/English reports and certificates, MRS naming, Arabic PDF runtime fix | OMS-MND-261129-13, OMS-MND-261130-34 | OMS-DEV-045, OMS-DEV-063 |

Traceable 114 IDs: 21 (084..094 = 11, plus 083, 095, 098, 099, 100, ADMIN-112, 036, 045, 063).

## 4. The 13 SQL files (SHA-256, full list in `SHA256SUMS.txt`)

Apply in this order. The order is the one the chain, rollback and package tests use.

| # | File | SHA-256 | Needed for Q2C | On staging |
|---|---|---|---|---|
| 0 | 202611290000_cmc_snapshot.sql (restore point)  | `a6ec151c6bfa910e17f8c64bf86a6825c008fabd821b1f9b7cb380af3dc48e3d` | yes | **applied 16:27Z** (read-only snapshot) |
| 1 | 202611290001_unified_prices.sql  | `0a4270ebaccb8979100234f75e71a7f3fe681d0eb8d171b538b1626940ac09bf` | yes | no |
| 2 | 202611290002_exam_settings.sql  | `aae0b31d48bb57498bda69f3fa928355ee7ff08063685a026f99bdf022650649` | yes (chain) | no |
| 3 | 202611300001_commerce_engine.sql  | `8d95426a4f63e2efdad1dbe1ceef15cc9da5a882d10157d13dbd02e285922688` | yes (`commerce_list_price`, `fx_convert`) | no |
| 4 | 202611290003_payment_uniqueness.sql  | `91f8825ba29bbefb86a54081dd562e436140985687ec39a84ff91e44707b375d` | yes (chain) | no |
| 5 | 202611300002_checkout_quotes.sql  | `52dbbf030184742c11ec7e6cdb7e8c61d5b9de9c0b0baf20fe101e4f37124663` | yes (chain) | no |
| 6 | 202611300010_corporate_quote_to_cash.sql  | `9d08301a424c0232e195aaea459362747439407029380b2dafb01b2dc4c199d5` | yes | no |
| 7 | 202611300011_corporate_po_bucket.sql  | `10de8688fd72d2e5309ffe18572cb66184955fc7bfc0f437bbf9ae0a630beba1` | yes | no |
| 8 | 202611300012_q2c_delivery.sql  | `4a900ace0387b976cd47a354272e7cf90649f36afebd04aa9a3c9943c68ff507` | yes | no |
| 9 | 202611300020_sr_acknowledgment.sql  | `ef31f98021bf7070a1ca512be046faa5c98d55855b6a50a06d678bbd06df15db` | yes | no |
| 10 | 202611300021_corporate_paymob_checkout.sql  | `16300854c27d3a08c7b84c9c8513c5361ce86c823f616286adfae8165ba7d237` | yes | no |
| 11 | 202611300022_q2c_reconciliation.sql  | `8188b4a83421830f907c8472b8d963b473db081f02f6754a3ca0bb01065beefa` | yes | no |
| 12 | 202611300013_q2c_schedule.sql (optional, needs `pg_cron`, `pg_net` and a Vault secret)  | `f6b417a64bc14e2e48af6263ec9e10168f32f3ccbcf2d2a97a471e7cdb446ea2` | no | no |

Rollback files (`sql/rollback/`) and `202611290000_cmc_restore.sql` have checksums in `SHA256SUMS.txt`.

## 5. Ten deployment steps (each one needs its own approval)

Functions are deployed with `deploy/OMS-DEV-PACKAGE-261130-functions.ps1`, pinned to commit
`a20b56416f3a55871bec30f808a8c5734b31c756`. The script refuses to run with local changes, never runs SQL and always
targets `cbklbucvidcutshhmwjy`.

| Step | Action | Tool | Gate before the next step |
|---|---|---|---|
| 1 | Backup: confirm the restore point (`select count(*) from cmc_snapshot_verify()` = 0), save the function list and versions (done, `evidence/2026-11-30-pre-q2c-staging.md`) | read-only SQL | 0 differences |
| 2 | Pricing and settings SQL: files 1 → 2 → 3 → 4 → 5 | Supabase SQL | each file reports applied; Assessment start and Paymob sandbox quote still answer |
| 3 | Functions `-Step backend`: university-challenge, exam-settings | script | function list shows new versions |
| 4 | Functions `-Step payment`: exam-payment, exam-payment-webhook (with the -34 Arabic PDF fix) | script | sandbox payment + report email test |
| 5 | Function `-Step admin`: commerce-admin | script | admin Pricing card loads |
| 6 | Q2C SQL: files 6 → 7 → 8 → 9 → 10 → 11 | Supabase SQL | each file reports applied |
| 7 | Function `-Step q2c`: corporate-q2c (`--no-verify-jwt`, own admin/company token check) | script | OPTIONS from dev.omsaze.com = 204; from another origin = 403 |
| 8 | Hosted AI test on staging: service request → clarification → quotation → negotiation → acceptance and agreed price → PO → invoice → collection; Pay online sandbox; reconciliation; Assessment, Paymob and email regression; admin-analytics v6 sign-in | test scripts / browser | all pass, evidence saved |
| 9 | Web: pull request `dev/OMS-MND-261130-38` → `develop` (dev.omsaze.com), merged only after step 8 passes. **Never main.** | GitHub | `https://dev.omsaze.com/admin-q2c.html` loads data |
| 10 | Optional scheduler: `deploy/OMS-Q2C-secrets.ps1`, then file 12 (`202611300013`) | owner script + SQL | `cron.job` shows 2 omsaze-q2c jobs |

**Quotation to Cash only** (smallest fix for the defect): steps 1, 2, 6, 7, 8, 9. Steps 3 to 5 are not called by
corporate-q2c. The package was tested as a whole, though, so running all of 1 to 9 is the tested path.

## 6. Preserved, not touched by any step

* **admin-analytics v6** (deployed today, ezbr_sha256 `1de58164a41baa3d373dc762b60d21536319cb462270a7d6f163d7fe2fa628e3`, verify_jwt false) is not in any deploy step.
  Its allow-list is `dev.omsaze.com`, the two verified navy-preview deployments (`https://omsaze-corporate-navy-preview-deljj2xa4-distressed-units.vercel.app`, `https://omsaze-corporate-navy-preview-7t8th72to-distressed-units.vercel.app`),
  `preview.omsaze.com`, `omsaze.com` and `www.omsaze.com`.
  **Warning:** the repository copy of admin-analytics does not contain the two preview origins. Do not redeploy
  admin-analytics from the repository until those two origins are committed.
  Compatibility after step 2 was checked against the deployed v6 code. It reads `exam_price_history` and
  `corporate_price_history` (they become read-only views with the same columns), and it calls `set_exam_price` and
  `set_corporate_price` with the same arguments (the new optional start date has a default).
* Email functions (email-verification, verification-email-hook), paymob-test, paymob-test-webhook, qa-cycle and
  qa-cycle-webhook, human-check, track-visit, payment-dashboard, staging-owner-totals, start-university-test and
  submit-university-test are not redeployed by any step.

## 7. Rollback (corrected procedure)

1. **Web:** revert the step 9 merge commit on `develop`.
2. **Functions:** `.\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step rollback` restores exam-payment v22,
   exam-payment-webhook v13 and university-challenge v17 (commit `3b68e5d`), then deletes corporate-q2c, exam-settings
   and commerce-admin. admin-analytics is not touched.
3. **Q2C SQL, reverse order:** `202611300013_rollback` (only if step 10 ran) → `202611300022` → `202611300021` →
   `202611300020` → `202611300012` → `202611300011` → `202611300010`.
   * 011 refuses while purchase-order files exist: copy the `corporate-po` bucket first.
   * 010 refuses while 012 objects exist, and copies every Q2C table to `cmc_backup_oms_dev_084_100_*` before removing it.
4. **Pricing SQL, reverse order:** `202611300002` → `202611290003` → `202611300001` → `202611290002` → `202611290001`.
5. **Restore point:** run `202611290000_cmc_restore.sql`, then `select * from cmc_snapshot_verify()` must return 0 rows.
   The rollback is accepted only then.
6. To remove the restore point itself (only after a full rollback, or once the package is accepted):
   `drop function public.cmc_snapshot_verify(); drop function public.cmc_snapshot_state(); drop table public.cmc_backup_oms_mnd_261130_snapshot;`

Corrections compared with the earlier per-change rollback notes:

* The full order is now one sequence covering both parts. Q2C rollbacks run before the pricing rollbacks, because Q2C
  depends on `commerce_list_price` and `fx_convert`.
* The restore point is already on staging, so it is not re-created at step 1. It is only verified.
* The function rollback now also deletes corporate-q2c.

## 8. Test evidence (local, throwaway PostgreSQL 16, never staging)

Package regression at `340e0fb` (= `0348259` + staging backup record), run on 30 Nov at about 16:40Z:
**18 passed, 0 failed** (`evidence/local-regression/SUMMARY.txt`). The suites were commerce, chain, checkout-06,
consistency, currency-vat, shared-frontends, concurrency, rollback-roundtrip, q2c-db (34 checks), q2c-schedule,
083/095/098, Deno unit tests, PDF+QR (Deno 2.5.6), old/new page compatibility, university-launch-client,
pay-recon-ui-e2e, admin-tabs-e2e and mrs-branding.

* The "19/19" in the deploy script also includes a PDF run on an older Deno (`DENO_OLD`), which was not available here.
* The 8 Codex client tests fail the same way on their own original commit (they predate this package, known).

Q2C browser end-to-end (`evidence/q2c-ui-e2e.txt`, real admin page and company portal from `dev/OMS-MND-261130-38`):

* **11 flow steps passed:** clarification, answer, quotation revision with discount, quotation PDF, counteroffer,
  acceptance with 2 locked agreed prices, PO upload with mismatch shown, PO rejected then corrected and approved,
  invoice from the agreed price with PDF, invoice total equal to agreed, full payment marking the request paid.
* **1 assertion failed** in the email-delivery step. 5 emails were sent and none failed. The check that every
  delivered email has a PDF attachment fails, most likely because the test predates the OMS-DEV-083 acknowledgment
  email, which has no PDF. Not yet confirmed. This must be fixed and re-run before step 8.

Not tested yet (needs the approved deploy): hosted function, storage upload, Resend delivery, Paymob sandbox
callback, scheduler.

## 9. Open items for the owner

1. Approve or reject each of steps 1 to 10 (or the Q2C-only path 1, 2, 6, 7, 8, 9).
2. The Supabase confirmation prompt for SQL step 2 expires after 60 seconds. Be at the screen when it is sent.
3. Step 3 to 7 deploys run on your PC through Remote Control: corporate-q2c is about 1.9 MB, too large for the
   connector upload.
4. MRS web naming (`cmc/OMS-MND-261129-13`, `4ec48e4`) is **not** in `dev/OMS-MND-261130-38` or `develop`, so step 9
   does not publish it. Decide whether to merge it into the web branch first.
5. Commit the two admin-analytics v6 preview origins to the repository (separate change ID), so that a future deploy
   cannot drop them.
6. The registers (114 xlsx, CMC/register.csv) will be updated when steps are executed. No status was changed yet.

## Contents of this zip

`README_APPROVAL_PACKAGE.md` (this file) · `SHA256SUMS.txt` · `sql/` (13 files) · `sql/rollback/` (12 rollbacks +
restore) · `deploy/` (pinned function script, Q2C secrets script) · `evidence/` (staging backup record, local
regression output, Q2C browser E2E output and screenshots)
