# OMS-MND-261129-13 (PDF and email part): "IQ" replaced by MindProof Reasoning Score (MRS)

Owner request 2026-11-29 20:44Z: replace the customer-facing term "IQ" with "MindProof Reasoning Score (MRS)" in reports, certificates, emails and notifications, Arabic and English. Branding only: exam_tag `university-iq-preparation`, the internal `iq` field, scoring and stored records are unchanged. The web pages are on branch fix/oms-university-launch-readiness (same change ID, other thread).

## Change (exam-payment and exam-payment-webhook, branch feature/oms-dev-063-045-report-cert)
- exam-names.ts: "MindProof Reasoning Score (MRS) for Universities" / "مؤشر MindProof للاستدلال (MRS) للجامعات". Used by the report, certificate, email subject and body.
- Disclaimers: "IQ score" -> "intelligence test score", "IQ assessment" -> "intelligence assessment", "IQ estimate" -> "intelligence estimate" (certificate.ts, report-mail.ts PDF and email). Arabic already said "ذكاء".
- rtl-pdf.ts: brackets are mirrored on Arabic lines, so "(MRS)" prints correctly in Arabic PDFs (before, brackets came out reversed).

## Test
`bash CMC/tests/OMS-DEV-045-063.sh`: 38/38 PASS. Visual check of the Arabic cover and certificate: "(MRS)" faces the right way. grep: no customer-facing "IQ" left in both functions' PDF/email code.

## Rollback
Redeploy exam-payment and exam-payment-webhook from the previous commit (e8777e8).
