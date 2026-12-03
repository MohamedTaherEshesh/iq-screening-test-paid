# OMS-DEF-261202-AR-REGISTRATION · Assessment registration language

The hosted assessment client renders the university registration and email-code screens in English even when a candidate selects Arabic. Apply the selected language through registration, including labels, validation, the human-check presentation and sign-in code. Preserve the existing stored field values, human-check token and verification payload.

Accept when the Arabic and English registration screens render with the corresponding direction, form values persist on switching, and a synthetic request and verification send the same API contract. Roll back by restoring the previous frontend build. Releases require the existing hosted regression gates.

## Evidence

- Base checkpoint `5d47cb4ff5182a9edafd5b034ca1e1b54af6a11b`.
- `node --test tests/email-verification-client.test.mjs tests/university-client.test.mjs tests/university-launch.test.mjs` passed 25 tests.
- `node tests/e2e/university-registration-localization.cjs` passed four Chromium scenarios with Playwright installed. MRS and UCS in English and Arabic retained registration details across language changes, showed local sign-in feedback and started a fixture-supplied 80-question, 40-minute session. The browser intercepted all provider calls.
- Hosted OTP, item allocation, Paymob and mail delivery remain to be verified on the integrated DEV build.

## Browser regression

`node tests/e2e/university-registration-localization.cjs` runs the candidate path through one saved answer, a locked result, the checkout quote and redirect, a resumed paid result, an email request and the certificate response. It runs MRS and UCS in both languages. With `OMSAZE_ASSESSMENT_TEST_ORIGIN` set to the exact Vercel preview origin, it serves the real preview UI and still intercepts provider and database calls. The fixture uses synthetic identity and question data and executes no payment or mail send.
