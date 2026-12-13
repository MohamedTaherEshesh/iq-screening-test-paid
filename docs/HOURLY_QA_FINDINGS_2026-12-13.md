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

## 5. Next hourly run (second run this day) — 2 net-new verified questions added; 4 more candidates rejected as duplicates on sight

Picked up where run #4 above left off. Re-ran fresh counts first (do not trust
the numbers above as current — see the hourly email for the live totals,
~3,403 approved across the two university tags after this run's inserts).

Drafted 6 candidate ideas before writing anything, explicitly targeting
patterns that show up only once or not at all in the existing bank (queried
`domain`/`pattern` distribution first), then ran a targeted `ILIKE` search
against the *entire* `question_bank` table (all exam tags, not just the two
university ones) for each candidate's key terms before inserting anything.
Results:

- **Rejected — pigeonhole principle, any cover story**: the university tags
  already carry at least 5 near-identical pigeonhole variants (socks, pens,
  marbles, gloves, visual-domain socks) plus one in `c-level-cognitive-assessment`
  phrased almost exactly like my planned "guarantee two people share a birth
  month" draft. Dropped the idea entirely rather than write a 6th cover story
  for the same underlying identity.
- **Rejected — gambler's fallacy (roulette "due" framing)**: an almost word-for-word
  match already exists (`BF1130-IQP-CRITICAL-37e73b86f6`, coin-flip version,
  same "is now due" phrasing). Dropped.
- **Rejected — sunk cost fallacy, "$2 million product" framing**: found *two*
  existing items with the literal same "$2 million" figure and near-identical
  wording (`HRLY1208-BF-CRIT-16b288ce27`, `AI1208-IQP-CRITICAL-eb49bcf6`).
  Dropped.
- **Rejected — cube-net folding, any layout**: at least 5 existing variants
  already in the bank. Dropped without drafting a full item.
- **Accepted — graph theory: tree edge count.** "A connected, acyclic graph
  (tree) on 9 vertices — how many edges?" Verified by hand via the standard
  n-1 identity (provable by induction: every tree has a leaf; remove it, repeat).
  The bank's only existing graph-theory item (K6 complete-graph edge count,
  `C(n,2)`) tests a different identity, so this is genuinely new. Inserted as
  `logical`, tagged both university exam tags, bilingual (EN/AR), legacy_id
  `HRLY1213-CLAUDE2-LOGICAL-treegraph9v8e`.
- **Accepted — anagram: MASTER / STREAM.** Verified the letter multiset by hand
  (`{M,A,S,T,E,R}` matches exactly) and checked all three distractors fail for
  a stated, specific reason (wrong letter present, wrong letter counts, etc).
  Only one prior anagram item exists in the two university tags (LISTEN), and
  a table-wide search for "MASTER"/"STREAM" found no collision. Inserted as
  `linguistic`, tagged both university exam tags, English-only (anagram puzzles
  do not translate), legacy_id `HRLY1213-CLAUDE2-LINGUISTIC-anagram-master-stream`.

Net result: **2 new verified questions added this run** (not 6) — most drafted
ideas failed the duplicate check and were discarded before insertion, exactly
as finding #4 above recommended. This reinforces that recommendation: raw idea
space for common puzzle templates (pigeonhole, classic fallacies, cube nets)
is close to exhausted for this bank, and a dedicated dedup/consolidation pass
(e.g. clustering by `idea_fingerprint`/`pattern` and retiring or merging exact
near-duplicates) would likely be more valuable than continued one-at-a-time
drafting against the same crowded template space.

Did not touch `university-client.js`'s `validateSession`/`DOMAINS` hardcoding
(the real blocker for iq-prep described in finding #2) this run either. That
fix requires generalizing roughly a dozen hardcoded "70"/"7-domain" literals
spread across rendering, timer and validation code in a single dense,
minified-style file that is shared by the *already-live* `university.html`
(Mohamed-verified `university-cognitive-skills` exam) and the still-disabled
`iq-prep.html`. A mistake in that generalization risks breaking the live exam
for real users, and correctness here cannot be confirmed without a live round
trip — which is explicitly Mohamed's call to make, not an unattended run's.
Left it as the next concrete step, same as before.

## 6. Hourly run, 2026-12-13 ~19:23 UTC — 2 net-new verified `critical`-domain questions

Re-ran fresh counts first (do not trust earlier numbers above as current). Confirmed
`university-config.js` (`university-challenge`/cognitive-skills) is still `enabled:true`,
untouched, exactly as Mohamed set it on 2026-11-17 — this run did not touch it.
`iq-prep-config.js` is still `enabled:false`, also untouched. Re-read `university-client.js`
in full and confirms finding #2's diagnosis still stands unchanged: `POLICY`, `DOMAINS`,
and the hardcoded `70`/`10`/`6300` literals run through `home()`, `renderQuestion()`,
`validateSession()` and `resultView()` — this is a genuine shared-file refactor, not a
quick patch, and was deliberately left untouched again this run for the same reason as
before (risk to the live, Mohamed-verified exam; correctness needs a live round trip that
isn't this run's call to make).

Before drafting new question_bank content, checked whether the heavy-duplication finding (#4)
still applies: re-ran `pattern`-distribution queries for several domains (analytical, critical,
numerical) and confirmed common templates (round-table seating, 2-set and 3-set Venn/inclusion-
exclusion, binary/base conversion, digital root, modular arithmetic, all four logic-gate
truth tables, harmonic mean) are each already represented multiple times. In the `critical`
domain specifically (lowest distinct-pattern-to-total ratio of the domains checked: 78
distinct patterns across 228 approved rows), searched for several classic fallacy/bias names
that the existing pattern list did not contain — "No True Scotsman", "red herring", "gambler's
fallacy", "appeal to ignorance", "appeal to nature", "genetic fallacy", "tu quoque", "moving
the goalposts", "false equivalence/middle ground" — across the *entire* `question_bank` table
(all exam tags, not just the two university ones). Only the first two came back with zero
existing rows; inserted those two, each hand-verified (correct answer re-derived from the
stated definition of the fallacy, every distractor checked to fail for a specific, named
reason, not just "sounds wrong"):

- **No True Scotsman** — a nutrition-blogger "no true clean eater" scenario. `legacy_id`
  `HRLY1213-CLAUDE3-CRITICAL-no-true-scotsman`, correct answer at option index 2 (not 0).
- **Red herring** — a CFO deflecting a profit question onto an unrelated warehouse-team-
  recognition point. `legacy_id` `HRLY1213-CLAUDE3-CRITICAL-red-herring`, correct answer at
  option index 0.

Both tagged `exam_tags=['university-iq-preparation']` only (the `critical` domain does not
exist under `university-cognitive-skills`'s 7-domain set), `english_only=true` — deliberately
did not author Arabic translations this run, to avoid claiming verified bilingual quality that
could not be fully checked; `prompt_ar`/`options_ar` left null for a future run or Mohamed to
add if wanted. `review_notes` on each row documents the exact duplicate-search terms and the
per-distractor verification reasoning.

Net result: **2 new verified questions added this run**, both in the `critical` domain
(the only domain where a clearly novel, unduplicated idea was found this run). `critical`
approved count: 228 → 230. Grand total approved across the two university exam tags (incl.
2 pre-existing dual-tagged rows): **3,401** of the 10,000 target.

Reinforces finding #4/#5's recommendation: broad one-at-a-time drafting against common
templates is reaching steeply diminishing returns; a dedicated dedup/consolidation pass
(e.g. clustering by `idea_fingerprint` and retiring true near-duplicates, or a systematic
sweep of named-fallacy/bias lists not yet represented in `critical`) would likely find more
genuine net-new ground, domain by domain, than continued ad hoc idea generation.

## 7. Hourly run, 2026-12-13 ~20:23 UTC — 4 net-new verified questions (logical + spatial)

Re-queried fresh counts and re-checked deployed edge functions before changing anything
(do not trust any earlier numbers in this doc as current). Confirmed `university-config.js`
is still `enabled:true`, exactly as Mohamed set it on 2026-11-17 — untouched this run.
Confirmed `iq-prep-config.js` is still `enabled:false`. Re-read
`supabase/functions/university-challenge/index.ts` directly (not the deployed bundle) and
confirmed the diagnosis from earlier runs still stands unchanged: `POLICY` (questionCount:70,
durationSeconds:6300), `DOMAINS` (the 7 cognitive-skills domains, no `critical`) and
`PER_DOMAIN` (10) at lines 11-13 are still hardcoded constants, not keyed off the resolved
`examTag` — so a live `university-iq-preparation` session through this function would still
silently drop the `critical` domain and serve the wrong question count/timer. This is a
genuine serving-policy refactor (touching the one function the live, Mohamed-verified
cognitive-skills exam depends on), so it was deliberately left untouched again this run
rather than risk the live path without the ability to do a real round-trip test myself.

Before drafting new content, sampled recent `logical` items (university-iq-preparation) and
`spatial` items (university-cognitive-skills) — the two lowest-count domains in their
respective exams this run (224 and 225 approved respectively, vs. 225-230 elsewhere) — to
check for duplicate ideas. Existing `logical` items cluster heavily around modus
tollens/ponens, syllogisms (including undistributed-middle fallacies), knights-and-knaves,
and constructive dilemma; existing `spatial` items cluster around cube-painting counts,
3D Pythagorean diagonals, and paper-folding. Authored 4 new items using different base ideas
(disjunctive syllogism, biconditional elimination, compass-bearing rotation, and a
circumference/volume comparison from rolling the same sheet of paper two ways), each
hand-verified by re-deriving the correct answer from the stated logical form or formula
(not from any provided explanation text), with correct-answer positions varied across
options (not only index 0):

- **Disjunctive syllogism** — warehouse shipment auto-approve/flag scenario. `legacy_id`
  `HRLY1213-IQP-LOGICAL-disjsyll-warehouse`, domain `logical`, `university-iq-preparation`,
  correct index 2.
- **Biconditional elimination** — smart-thermostat "Eco Mode" scenario. `legacy_id`
  `HRLY1213-IQP-LOGICAL-biconditional-thermostat`, domain `logical`,
  `university-iq-preparation`, correct index 1.
- **Compass-bearing rotation** — 90° CW, 180°, 90° CCW from North; re-derived on a 0-360°
  clockwise bearing scale: 0→90→270→180 (South). `legacy_id`
  `HRLY1213-UCS-SPATIAL-bearing-rotation`, domain `spatial`, `university-cognitive-skills`,
  correct index 2.
- **Cylinder volume from rolling paper** — a 12cm x 4cm sheet rolled two ways; re-derived
  via V = C²h/(4π): Cylinder A (C=12,h=4) ≈ 45.8 vs Cylinder B (C=4,h=12) ≈ 15.3, so A is
  greater. `legacy_id` `HRLY1213-UCS-SPATIAL-cylinder-roll-volume`, domain `spatial`,
  `university-cognitive-skills`, correct index 0.

All four `english_only=true` (no Arabic authored this run, same reasoning as prior runs:
avoid claiming verified bilingual quality that wasn't actually checked); `review_notes` on
each row states the exact verification method. Checked `idea_fingerprint` uniqueness against
the table before inserting; no collisions.

Net result: **4 new verified questions added this run** — 2 `logical`/university-iq-preparation,
2 `spatial`/university-cognitive-skills. `logical` (iq-preparation) approved: 224 → 226.
`spatial` (cognitive-skills) approved: 225 → 227. Grand total approved across the two
university exam tags (incl. 2 pre-existing dual-tagged rows): **3,405** of the 10,000 target.

Also re-confirms a finding worth flagging clearly for Mohamed: the live `question_bank`
table holds far more than the two university exam tags — eight other `exam_tags` values
(`c-level-cognitive-assessment`, `c-level-reasoning-score`, `junior-cognitive-assessment`,
`junior-reasoning-score`, `manager-cognitive-assessment`, `manager-reasoning-score`,
`senior-manager-cognitive-assessment`, `senior-manager-reasoning-score`) carry roughly
11,600 more `reviewed_approved` rows between them, apparently for a different,
already-much-larger corporate assessment product sharing this same table. This run treated
those as out of scope (the 10,000 target and all growth work here is read as applying only
to the two university exam tags named in this task's brief) and did not touch, count toward
the target, or modify any of those rows — flagging only so this can be confirmed explicitly
rather than assumed silently run after run.
