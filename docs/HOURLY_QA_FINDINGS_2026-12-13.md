# Hourly QA run — findings, 2026-12-13 (staging only)

Written by the automated hourly Claude QA run. Re-verify before acting; this is a
snapshot, not a live view.

## 1. The settings-driven policy gate in `university-challenge` has already been widened server-side

Re-pulled the live deployed source (`university-challenge`, version 33) via
`mcp__Supabase__get_edge_function` rather than trusting the committed copy. The
gate the 2026-12-10 note worried about is no longer `origin === 'https://dev.omsaze.com'`
only. It is now:

```
const settingsOrigin = isSiteOrigin(origin); // SITE_ORIGINS (omsaze.com/www/dev) OR *.vercel.app preview OR isKnownStagingOrigin(origin)
...
if ((settingsOrigin || (origin === 'https://staging.omsaze.com' && b.recovery === true)) && b.settingsPolicy === true) { ... }
```

`isKnownStagingOrigin` (from `_shared/staging-origins.ts`) matches
`https://staging.omsaze.com` and `https://test.omsaze.com`. So a request from
this site's own staging origin, with `settingsPolicy: true` in the body, now
reaches the real per-exam-tag policy (reading `public.exam_settings` via the
`exam_settings_current` RPC) instead of the hardcoded 70-question/7-domain
fallback. This part of the gap is already closed — not something this run did.

## 2. The remaining gap was purely client-side, and this run closed it

`university-client.js`'s `start()` built its request body with `examTag` but
never set `settingsPolicy: true`, so even though the server could serve the
real `university-iq-preparation` policy, nothing ever asked it to — every
request silently fell through to the hardcoded 70/7-domain shape, which drops
the `critical` domain for the 8-domain iq-prep bank exactly as the prior note
described.

This run added one conditional field, scoped only to the iq-prep config so the
already-live, Mohamed-verified `university-cognitive-skills` path is completely
untouched:

```js
examTag:cfg.examTag||'university-cognitive-skills',
...(cfg.examTag==='university-iq-preparation'?{settingsPolicy:true}:{}),
...(forceNew?{forceNew:true}:{})
```

Nothing user-facing changes from this: `iq-prep-config.js` is still
`enabled:false`, so `iq-prep.html` is not reachable, and the deployed edge
function was not touched.

**This fix is necessary but not sufficient — do not read it as "iq-prep now
works".** Re-reading the rest of `university-client.js` this run turned up a
second, separate hardcoded assumption:

- `validateSession(s)` rejects any session whose `policy.id` isn't exactly
  `'university-advanced-70-v1'`, whose `policy.questionCount`/`durationSeconds`
  aren't exactly 70/6300, whose `questions.length` isn't exactly 70, or where
  any of the (7, hardcoded) `DOMAINS` doesn't have exactly 10 questions. The
  settings-driven policy for `university-iq-preparation` returns an **80**-item,
  **8**-domain (including `critical`, which isn't even in the client's
  `DOMAINS` map) session — `validateSession` would throw ("This is not the
  revised 70-question test...") on every single iq-prep session, settings
  flag or not.
- The `DOMAINS` map used for rendering/labels also has no `critical` entry.

So the real next step (not done this run, deliberately — it touches session
validation logic and can't be checked without a live round trip, which is
Mohamed's to run) is to make `validateSession` and `DOMAINS` branch on
`cfg.examTag`, expecting the policy/question-count/domain-set that
`exam_settings` actually returns for that tag, instead of the one hardcoded
shape. Only after that change, plus a real Mohamed-present live round trip,
should `iq-prep-config.js` go to `enabled:true`.

## 3. New finding: `exam_settings` has two active rows per exam tag — needs cleanup, but is not breaking

```
university-cognitive-skills: (questionCount 70, 6300s) active=true   <- matches the hardcoded fallback already live
university-cognitive-skills: (questionCount 60, 6300s) active=true
university-iq-preparation:   (questionCount 80, 2400s, incl. 'critical') active=true
university-iq-preparation:   (questionCount 80, 4200s, incl. 'critical') active=true
```

For `university-iq-preparation` both active rows agree on question count (80)
and domains (all 8, including `critical`), so whichever one `exam_settings_current`
returns, the previously-identified bug (dropped `critical` domain / wrong count)
would be fixed either way — they only disagree on duration (40 vs 70 minutes).
For `university-cognitive-skills` the two rows disagree on question count (70
vs 60); this is currently irrelevant in practice because that path still never
sends `settingsPolicy: true` (left alone, see above), so it keeps using the
hardcoded 70-question fallback regardless. Recommend Mohamed (or a future run,
with him) resolve the duplicate `active=true` rows per tag so the RPC's choice
isn't ambiguous, before the cognitive-skills path is ever switched onto the
settings-driven policy too.

## 4. question_bank duplication — see the hourly email for the full writeup

This run also found that the two university exam tags' ~3,399 approved
questions already contain heavy idea-level duplication across common template
types (logic badges/biconditionals, markup-discount, liar/truth-teller,
paper-folding, ball-probability, pronic number sequences, painted cubes, clock
angles, classic visual illusions, age-ratio word problems, vocabulary
antonyms). Every fresh question idea drafted this run (13 candidates checked)
already existed, several many times over. No new questions were inserted this
run as a result — inserting a 14th variant of an already-dozen-times-duplicated
idea would not be a genuine net addition. Recommend a dedicated dedup/audit
pass before continuing raw volume growth toward 10,000.
