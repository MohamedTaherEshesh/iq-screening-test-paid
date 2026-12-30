# OMS-INF-261218-01 — DEV exam entry and submitted sitting recovery

Owner-approved scope: a fresh attempt on entry, payment recovery for submitted
sittings, OTP timing and errors, puzzle accessibility, exam navigation and
registration consent. Latest instruction supersedes the earlier request to
disable human verification. Keep scoring, question content, amounts and
payment-provider behavior unchanged.

Release order on isolated DEV: apply the sitting and OTP migrations, align the
native Auth email OTP lifetime to 900 seconds, deploy the matching Edge
Functions, and publish the guarded frontend Preview. Keep the previous function
versions, frontend deployment and Auth lifetime for rollback.
