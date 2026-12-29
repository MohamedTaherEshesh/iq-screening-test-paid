# university-iq-preparation serving gap — status as of 2026-12-15 ~22:2x UTC (hourly QA)

Re-confirmed fresh this run (not trusting prior notes blindly) by reading the
**live deployed** `university-challenge` function source directly via the
Supabase MCP tool (version 33) — the local git checkout of
`supabase/functions/university-challenge/index.ts` is confirmed stale for this
file (it still shows only the old hardcoded constants with no `settingsPolicy`
branch at all), so do not trust that file; read the deployed source instead.

## Content: ready
`public.question_bank` (`reviewed_approved` only, re-verified via live count
this run, before this run's 2 additions):
- university-iq-preparation: 1,863 across 8 domains (analytical, creative,
  critical, linguistic, logical, numerical, spatial, visual), each domain in
  the 230-234 range — well balanced, more than enough for an 80-question
  (10/domain) exam.
- university-cognitive-skills: 1,635 across 7 domains, 230-238 each.

Both exams are comfortably past the content bar needed to serve a real exam;
growing further toward the 10,000 target is ongoing (see hourly
`question_bank` additions in each run's commit).

## Code: both previously-flagged gaps now appear closed (as of version 33)

1. **Exam-tag-aware policy — resolved.** The deployed function's
   `settingsPolicy` branch (fires when the request origin is a known site
   origin — `staging.omsaze.com` qualifies via `isKnownStagingOrigin` — and
   the request sends `settingsPolicy: true`, which `iq-prep-client.js`
   already does) calls the `exam_settings_current` RPC and validates
   `cfg.domains` against `[...DOMAINS, 'critical']` (so `critical` is
   accepted, not dropped), and takes `questionCount`/`durationSeconds` from
   the active `exam_settings` row for `university-iq-preparation` (version 2:
   question_count=80, duration_seconds=4200) instead of the hardcoded
   70-question/6300s constants. CORS also already allows
   `staging.omsaze.com`.

2. **Difficulty-encoding mismatch — corrected this run, turns out not to be a
   problem.** A prior run flagged that `iq-prep-client.js` validates
   `![4,5].includes(q.difficulty)` (expects numeric 4/5) while
   `question_bank.difficulty` is text (`'easy'|'medium'|'hard'|'unrated'`).
   Reading the deployed function's actual response-building code (both the
   fresh-session path and the resume/sitting-view path) shows it **hardcodes
   `difficulty: 4`** in every served question object — it never reads
   `question_bank.difficulty` for this purpose at all. So the client's check
   always passes against the real server response today. Nothing to
   reconcile; this is a closed finding, not an open one.

## Why no code change and no flag flip this run
Both gaps above are a reading of **existing, already-deployed** behavior —
nothing was changed this run, and no live network request was made (same
standing constraint: live/E2E verification is reserved for Mohamed). Static
source reading cannot rule out every runtime surprise (an auth/email
verification gate behaving differently in practice, a response-shape edge
case, etc.), so `iq-prep-config.js`'s `enabled` flag stays `false` and is not
being flipped based on this note alone.

## Recommendation
1. Mohamed: when back at a computer, run one live round trip through
   `iq-prep.html` (`examTag=university-iq-preparation`, `settingsPolicy:true`)
   from `staging.omsaze.com`. Based on this run's source reading it should
   work end-to-end, but treat that as unverified until you see it actually
   work. If it does, flip `iq-prep-config.js`'s `enabled` to `true` yourself
   (or ask Claude to, once you've confirmed it worked) — the same discipline
   already used for `university-challenge`'s own flag on 2026-11-17.
2. No further code work is planned against this serving path unless the live
   test turns up a real failure; future hourly runs should keep re-confirming
   this status against the *live* deployed source (not local git, which is
   stale for this function) rather than assuming it's unchanged.
