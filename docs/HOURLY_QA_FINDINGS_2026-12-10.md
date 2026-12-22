# Hourly QA run — findings, 2026-12-10 (staging only)

Written by the automated hourly Claude QA run. Re-verify before acting; this is a
snapshot, not a live view.

## 1. The committed `supabase/functions/university-challenge/index.ts` is stale vs. what is deployed

The version of `university-challenge` actually ACTIVE on `omsaze-staging` (ref
`cbklbucvidcutshhmwjy`, function id `1795fd4f-...`, version 25) is meaningfully
ahead of what's committed on this branch. The deployed function already:

- Reads `supabase/functions/_shared/*` from files bundled directly under
  `university-challenge/_shared/` (different relative layout than this repo's
  `supabase/functions/_shared/`), and references `email-verification.ts`,
  `option-order.ts`, and other shared modules that are **not present at all** in
  this repo's `supabase/functions/_shared/` directory.
- Supports **10 exam tags**, not 2 (`KNOWN_EXAM_TAGS` includes all the junior/
  manager/senior-manager/c-level reasoning-score and cognitive-assessment tags
  in addition to `university-cognitive-skills` and `university-iq-preparation`).
- Has a **settings-driven, per-exam-tag policy mechanism** already built: when
  the request `origin === 'https://dev.omsaze.com'` AND the request body sets
  `settingsPolicy: true`, the function calls the `exam_settings_current(p_exam_tag)`
  Postgres RPC and builds `policy` (id/questionCount/durationSeconds) and
  `sections` (the domain list, which explicitly allows `'critical'`) from the
  `public.exam_settings` table instead of the hardcoded `POLICY`/`DOMAINS`
  constants. It also now does per-candidate no-repeat question selection
  (`university_challenge_sessions.item_codes` across all of a candidate's past
  sessions, any exam) and per-session answer-option shuffling
  (`_shared/option-order.ts`).
- `public.exam_settings` already has an **active row for `university-iq-preparation`**
  (id 1: 80 questions, 2400s/40min, domains include `critical`) and for
  `university-cognitive-skills` (id 2: 70 questions, 6300s/105min, 7 domains),
  plus rows for all 8 other exam tags (added 2026-12-09).

**Conclusion: a real per-exam-tag serving policy already exists and is deployed.**
It is not a fiction, and it is not something this run needed to invent.

## 2. Why `university-iq-preparation` is still correctly disabled

The settings-driven path above only engages when **both**:
(a) the request's `Origin` header is exactly `https://dev.omsaze.com`, and
(b) the request body sets `settingsPolicy: true`.

`university-client.js` (`start()`, the only caller in this repo) never sends
`settingsPolicy` at all, and this site is served from `staging.omsaze.com` /
`test.omsaze.com`, never `dev.omsaze.com`. So in practice, **every** call from
this repo's frontend — for either exam tag — falls through to the hardcoded
`POLICY`/`DOMAINS` (the 70-question, 7-domain `university-cognitive-skills`
shape). For `university-iq-preparation` that would silently drop the `critical`
domain and serve the wrong question count, exactly as the prior run's disable
commit (`0389aa1`) described. **Leaving `iq-prep-config.js` `enabled: false` is
still the right call** — this run did not change it.

## 3. What would actually close this gap (not done this run — needs live verification)

This run deliberately did **not** touch `supabase/functions/university-challenge`
or redeploy it: that function currently serves the **live, Mohamed-verified**
`university-cognitive-skills` path (enabled in `university-config.js` since
2026-11-17), and a mistake in a redeploy would risk breaking something that
already works and was already personally verified. That risk/benefit call
belongs to Mohamed, not to an unattended hourly run.

The remaining code work, for a future session (ideally with Mohamed present
to verify live) is narrow:
- Either (a) have `university-client.js` send `settingsPolicy: true` and serve
  `iq-prep.html` from `dev.omsaze.com` instead of `staging.omsaze.com`, or
  (b) extend the edge function's origin/flag gate to also allow
  `settingsPolicy: true` from the known staging origins (`staging.omsaze.com`,
  `test.omsaze.com`), which is a one-line condition change.
- Either way, a real live round trip (start → answer → finish) against
  `university-iq-preparation` must be run and checked before
  `iq-prep-config.js` is flipped back to `enabled: true` — per standing
  instructions, that verification is Mohamed's to do, not an automated run's.

## 4. Minor repo hygiene note

Because the deployed function's shared modules aren't mirrored in this repo,
anyone reading `supabase/functions/university-challenge/index.ts` + local
`_shared/*` here and concluding "this is what's live" will be wrong (as this
run almost was, before pulling the deployed source via
`mcp__Supabase__get_edge_function`). Worth a `supabase functions download` /
manual sync into this branch next time someone has bandwidth, so git stops
lying about the deployed state.
