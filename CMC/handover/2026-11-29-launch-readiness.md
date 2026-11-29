# Handover: University IQ and Cognitive launch readiness (Claude, 29 Nov 2026)

For ChatGPT Codex and the owner. Claude covered while Codex was out of credit. Nothing was deployed, no SQL was run
(read-only SELECTs only), no production or live branch was touched, nothing was merged.

## Where the work is
| Branch | Head | Owner of files | Content |
|---|---|---|---|
| fix/oms-university-launch-readiness | 4fd3d32 | Claude (this handover) | OMS-MND-261129-10 and -11: university-challenge, university-client.js, tests |
| feature/oms-dev-063-045-report-cert | d56980d | Claude, certificate thread | OMS-DEV-045 Arabic certificate, OMS-DEV-063 15-page report, report ID + QR, 80-question totals, MRS naming in PDFs and emails |
| fix/oms-dev-certificate-qr / fix/oms-release-report-safety-20261129 | e63eeef | Codex | base of both branches above (unchanged) |

Register: /mnt/project-files/omsaze/OMSAZE_114_Register_2026-11-29.xlsx (Dashboard, Register, Launch fixes, Question bank).
Not reachable: MohamedTaherEshesh/omsaze-staging-backend (Claude GitHub App has no access).

## Findings that block launch (all verified 29 Nov, read-only)
1. Live university-challenge v17: IQ is 70 questions/105 min, not 80; the 138 Critical thinking IQ questions are never used. Fixed in OMS-MND-261129-10.
2. Arabic exams show about 10 untranslated English non-verbal questions per section (english_only=true set on untranslated items). Fixed in OMS-MND-261129-10 (only linguistic items stay English).
3. Every branch built on develop writes university_challenge_sessions.candidate_gender, which does not exist (migration 202611260016 held). The first deploy would fail every exam start. Fixed in OMS-MND-261129-11.
4. Live exam-payment v22 hard-codes USD 10 (PRICE_USD_CENTS=1000). On 28 Nov 10:22Z an IQ exam was charged USD 10 while the price table said USD 15; price_id is null on all 23 payments. Fixed by deploying exam-payment from 38460a7 (dynamic current_exam_price code already in the repo).
5. OMS-DEV-045 / -063 earlier AI failures: fixed and tested on 38460a7 (38/38).

## Owner commands (Windows, C:\Users\DELL\iq-screening-test-paid). Review before running.
```
cd C:\Users\DELL\iq-screening-test-paid
git fetch origin
git checkout fix/oms-university-launch-readiness
git pull
npx supabase functions deploy university-challenge --project-ref cbklbucvidcutshhmwjy
git checkout feature/oms-dev-063-045-report-cert
git pull
npx supabase functions deploy exam-payment --project-ref cbklbucvidcutshhmwjy
npx supabase functions deploy exam-payment-webhook --project-ref cbklbucvidcutshhmwjy --no-verify-jwt
```
Side effects: university-challenge from develop-based code also activates the 18+ age check for University exams
(code only, OMS-MND-261126-16) and skips questions a person already got in a demo (OMS-MND-261127-21, DB applied).
Rollback: `git checkout fix/arabic-language` then redeploy the same three functions (restores v17 / v22 / v13 behaviour).
No database change is needed.

After the deploys, the web build of fix/oms-university-launch-readiness (dpl_Gn8XXYrz9vbfmwDcVai8v1UmzFZH) must be
aliased to staging.omsaze.com (manual alias; human-check only accepts that origin). Rollback alias: dpl_9gPfjnNB4LQzqWGqLCejZmcNMDsd.

## Open owner decisions
- Confirm the University IQ time for 80 questions. Implemented: 120 min (same 90 s per question as the approved 70/105).
- 38 of the 114 IDs (OMS-DEV-002..008, 011..029, 031..033, 103..111) have no description in Master Register V1.2 (corrected from 53). OMS-DEV-009 and 010 share one batch description and stay Blocked until real OTP and confirmation emails are shown.
  They cannot be built or tested until the original rows are supplied.
- Grant the Claude GitHub App access to omsaze-staging-backend if Codex work there must be checked.

## Tests to run after deploy (hosted, staging.omsaze.com)
For each of IQ-EN, IQ-AR, COG-EN, COG-AR on desktop and phone: human check, email OTP, start (expect 80/120 or 70/105),
timer and navigator, finish, locked result, Paymob sandbox payment (price must equal the price table), report and
certificate emails, certificate QR opens /verify.html with the right code, report has 15 pages and its own ID.

## Known quality debt (not blocking)
204 approved bank rows have no legacy_id (never issued); ~31% of rows have difficulty "unrated"; Arabic capacity is
about 4 Arabic IQ exams per person before the no-repeat rule stops new ones (smallest Arabic IQ section: 42 questions);
tests/university-client.test.mjs was already failing (3/3) before these changes because it predates the module import.

## Update 29 Nov 20:30Z: reconciliation with the latest Codex checkpoint
- Newest Codex commits on GitHub: omsaze-corporate recovery/2026-11-29-cmc-sign-in (c6209a8, c80ed3e, 17:57Z), test-only.
  Claude re-ran them: OMS-MND-261127-04 7/7 and -08 4/4 PASS locally; hosted DEV services.js carries the same contract.
- iq-screening-test-paid: no Codex commit after e63eeef (27 Nov). Owner PC copy (C:\Users\DELL\iq-screening-test-paid)
  is on feature/corporate-services 0cd4367 with no file changed after 27 Nov 13:27Z, so no uncommitted Codex work there.
- Supabase: no edge function deployed and no migration since 27 Nov 21:38Z (Codex ERP foundation migrations, preserved).
- Still missing: omsaze-staging-backend (Codex "supplemental suite and synthetic SQL validation", dad3c8c), not readable.
- New, not run: CMC/run/OMS-MND-261129-12-RUN.sql gives legacy codes to 204 approved questions so they can be issued.

## Update 29 Nov 20:50Z: omsaze-staging-backend (access granted by owner)
- Codex 29 Nov work found: recovery/2026-11-29-qa cd15b60 (OMSAZE-QA-01..05) and recovery/omsaze-certificates-20261129 f4002f5 (OMS-CERT-261129-01). Base: development dad3c8c.
- Claude re-ran: deno check 6 functions OK, deno test 25/25, node 48/48, certificate suite 8/8. All match Codex's recorded results.
- These branches target the legacy pipeline (start/submit-university-test, `submissions`, `staging_email_outbox`), which has 0 rows on omsaze-staging. The live University flow is iq-screening-test-paid (university-challenge + exam-payment). No file overlap; nothing overwritten.
- Two certificate systems now exist (Codex issue-certificate vs exam-payment certificate). Owner decision needed: one authoritative path. Claude recommends exam-payment for launch.
- No Codex branch has an 80-question IQ configuration.
- 29 Nov 20:34Z: certificate thread head e8777e8 fixes the Paymob 'USD10' label and the quote default-exam fallback (OMS-DEV-036 record).
- 29 Nov 20:50Z: OMS-MND-261129-13 (owner request 20:44Z) customer-facing "IQ" -> "MindProof Reasoning Score (MRS)", EN/AR, branding only.
  MindProof web 4c231f2 (13/13 checks; hosted preview mindproof-staging-3gjxe1nlm-distressed-units.vercel.app verified: exam page title/label and verify page show MRS);
  report/certificate/emails d56980d on feature/oms-dev-063-045-report-cert (38/38; Arabic bracket mirroring fixed) -> deploy exam-payment(+webhook) from d56980d;
  corporate site PR #40 to develop (10/10; preview omsaze-corporate-navy-preview-22mtb7c7j-distressed-units.vercel.app verified). Not changed: exam names stored in the DB service catalog (needs approved SQL).
