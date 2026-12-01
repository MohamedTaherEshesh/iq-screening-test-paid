# OMSAZE development and UAT governance

Apply these instructions across `omsaze-corporate`, `iq-screening-test-paid`, and `omsaze-staging-backend`. Follow each repository's existing CMC records and release controls. The corporate CMC handbook lives in `omsaze-corporate/CMC/README.md`.

## Development and recovery

- Fetch all branches, tags, and checkpoints before implementation. Record the upstream ref and full SHA for each recovered branch, deployed build, and related artifact. Reuse existing work, distinguish source evidence from deployed evidence, and preserve remote refs and author history.
- Start each approved change in an isolated Git worktree and DEV topic branch. Use the existing CMC ID or register a new one before implementation. Record the approved scope, affected repositories, dependencies, acceptance tests, and rollback. Put the CMC ID in each change commit and submit reviewed changes through pull requests.
- Use MindProof Reasoning Score (MRS) and UCS in customer-facing English and Arabic. Preserve referenced API keys, routes, product identifiers, and existing session contracts unless an approved migration changes them.
- Keep release manifests pinned to the exact frontend SHA, function versions, and checksummed migration sequence. Reconcile branches before combining overlapping changes and preserve the ability to roll back each component.

## Testing and integration

- Run existing tests first. Use synthetic candidates, disposable databases, Paymob sandbox, and isolated mail fixtures. Record test commands, pass and fail counts, commit, environment, and reproduction steps in the CMC evidence. Remove personal data and secrets from logs and screenshots.
- Require regression evidence for payment price and currency, callback idempotency, OTP request and verification, email delivery and attachments, and existing exam session resume before promoting any change to those flows. Preserve established admin sign-in, authorization, and provider behavior.
- Verify candidate, owner, and corporate journeys on the same DEV build, including relevant English and Arabic, desktop and phone, MRS and UCS cases. Verify report page count, content, QR link and certificate signature with synthetic data. Validate item-bank quality, localization, no-repeat behavior and answer-key isolation before publication.
- Use `https://dev.omsaze.com` for approved integrated UAT. Mark an enhancement green only when the expected build is available at a direct test URL and its prerequisites and relevant AI tests pass. Record owner acceptance separately using the owner's written result.

## Security, backups, and deployment

- Use least-privilege access and environment-specific credentials. Keep secrets, personal candidate data, answer keys, private fixtures, and signing materials out of public repos and artifacts. Preserve server-side authorization, strict origin allowlists, row-level security and audit records.
- Save and verify an access-controlled Git bundle, migration and function inventory, deployment ID, and rollback instructions before deployment. For database changes verify the restore point and test rollback on a disposable copy. Store evidence and approved backup artifacts under restricted access.
- Verify the project, target, commit, deployment permissions, and rollback before any deploy. Apply the recorded release order and approval gates, especially when DEV uses a shared staging backend. Validate the deployed commit and rerun the regression gates before offering owner UAT.
- Production, production data, production credentials, DNS, and production domain settings require explicit written owner approval. Follow the existing staging and live transport procedures, protected branches, and owner merge requirements.
