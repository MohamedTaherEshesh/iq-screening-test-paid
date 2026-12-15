# university-iq-preparation serving gap — status as of 2026-12-15 (hourly QA)

Re-confirmed fresh this run (not trusting prior notes blindly) by reading the
deployed-matching source directly:

## Content: ready
`public.question_bank` now holds (reviewed_approved, re-verified via live
count this run):
- university-iq-preparation: 1832 across 8 domains (analytical, creative,
  critical, linguistic, logical, numerical, spatial, visual), each domain in
  the 225-232 range — well balanced, more than enough for an 80-question
  (10/domain) exam.
- university-cognitive-skills: 1606 across 7 domains, 227-233 each.

Both exams are comfortably past the content bar needed to serve a real exam;
growing further toward the 10,000 target is ongoing (see hourly question_bank
additions in this run's commit / the staging-owner-totals numbers).

## Code: two concrete gaps remain, confirmed by reading
`supabase/functions/university-challenge/index.ts` (the deployed function,
version matches local source):

1. **Policy is still hardcoded, not exam-tag-aware.** `resolveExamTag()`
   correctly parses `examTag` from the request and filters the DB query by
   `exam_tags`, but `DOMAINS` (7 cognitive-skills domains only, no
   `critical`), `PER_DOMAIN` (10) and `POLICY.questionCount` (70) are module
   -level constants, not keyed by exam tag. A live iq-preparation session
   today would silently drop the `critical` domain and serve the wrong
   question count (70 instead of 80). This matches what prior runs already
   flagged; still unfixed.

2. **New finding this run: a difficulty-encoding mismatch.** `iq-prep-client.js`
   validates each served question with
   `![4,5].includes(q.difficulty)` — it expects a *numeric* difficulty code
   (4 or 5) per question. But `question_bank.difficulty` is a *text* column
   (`'easy' | 'medium' | 'hard' | 'unrated'`). Whatever edge function ends up
   serving `university-iq-preparation` will need to either (a) map the text
   difficulty to the numeric scale the client expects, or (b) the client's
   validation needs revisiting — these two were never reconciled. This
   wasn't in any prior hourly commit message; flagging it now so it isn't
   rediscovered the hard way during a live test.

## Why no code fix was attempted this run
Writing and deploying a new edge function (or a tag-aware policy map inside
the existing, currently-`enabled:true`, actively-serving
`university-challenge` function) is a real behavior change to a function
real candidates may be using right now. Per standing constraints this run
does not rush unverified changes into a live path, and the fix touches both
the serving policy *and* the difficulty-encoding question above, which
should be designed together rather than patched piecemeal. Recommended next
step: design a small `EXAM_POLICIES` map (keyed by exam tag, each with its
own `domains`, `perDomain`, `questionCount`, `durationSeconds`) plus a
documented difficulty-mapping rule, implemented either as a change to
`university-challenge` (if it can stay backward-compatible for
cognitive-skills) or as a new dedicated function — then have Mohamed verify
the round trip live himself before `iq-prep-config.js` is ever flipped to
`enabled: true`, the same discipline already used for `university-challenge`.
