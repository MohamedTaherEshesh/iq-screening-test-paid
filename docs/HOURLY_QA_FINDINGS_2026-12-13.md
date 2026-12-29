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

## 8. Hourly run, 2026-12-13 ~21:23 UTC — 2 net-new verified questions (analytical + logical); first concrete design for the iq-prep serving-policy fix

Re-queried fresh counts and re-listed deployed edge functions before changing anything (do
not trust earlier numbers in this doc as current). Confirmed via `university-config.js` /
`iq-prep-config.js` on `origin/fix/email-verification`: `university-challenge` still
`enabled:true` (set by Mohamed 2026-11-17, untouched again this run); `iq-prep-config.js`
still `enabled:false`, untouched. Both left exactly as-is — no flag was flipped this run.

**Question_bank additions.** Before drafting, sampled `pattern`/`prompt_en` distribution for
`analytical` and `logical` under `university-cognitive-skills` (the exam's two
jointly-lowest domains, 225 approved each) and ran targeted full-table text searches
("expected value", "pigeonhole", "clock"/"rotation" family, "geometric mean", "Fermi",
"sorites") to find genuinely unduplicated ideas rather than near-variants. The
clock-angle/compass-rotation idea space is now extremely saturated (~90+ existing rows
across all exam tags) and "geometric mean of 4 and 25" already exists verbatim, so both
were discarded as candidates. Found two clean gaps and inserted them after hand-verifying
each from first principles (not from generated explanation text):

- **Expected-value decision (two payment plans).** `domain=analytical`,
  `university-cognitive-skills`. EV(A)=45 (guaranteed); EV(B)=0.6×90+0.4×0=54; B exceeds A
  by 9 → correct option index 3 ("Plan B, by $9"). Checked the full table for "expected
  value": similar items exist under `senior-manager-reasoning-score` and
  `university-iq-preparation`/analytical, but none tagged `university-cognitive-skills`, so
  this is a genuinely new row for that tag. `legacy_id`
  `HRLY1213-CLAUDE4-ANALYTICAL-expectedvalue-plans`.
- **Pigeonhole principle (3-color pen draw).** `domain=logical`,
  `university-cognitive-skills`. Worst case draws 2 of each of 3 colors (6 pens) without 3
  of any color; the 7th pen forces a 3rd of some color → answer 7, option index 2. One prior
  pigeonhole item exists, but only under `university-iq-preparation` with different numbers
  (3 colors, ≥20 each, target 5-of-a-kind) — confirmed no collision for this tag/number
  combination. `legacy_id` `HRLY1213-CLAUDE4-LOGICAL-pigeonhole-pens`.

Both `english_only=true` (no Arabic authored this run, same reasoning as prior runs),
`provenance='ai_generated_candidate'`, `review_notes` on each row states the exact
verification method and the duplicate-search terms used, correct-answer positions varied
(index 3 and index 2, not 0). Net result: **2 new verified questions added this run**.
`analytical` (cognitive-skills) approved: 225 → 226. `logical` (cognitive-skills) approved:
225 → 226. Grand total approved across the two university exam tags (incl. 2 pre-existing
dual-tagged rows): **3,407** of the 10,000 target.

**Serving-policy fix — first concrete design (not applied, not deployed).** Prior runs (see
§2, §5–§7) repeatedly diagnosed but declined to touch the real iq-prep blocker: a single
hardcoded serving policy shared by the *live, Mohamed-verified* `university-cognitive-skills`
exam. This run read both files in full end-to-end (not just the previously-cited line
numbers) to turn the diagnosis into an actual design, still without touching either file,
because correctness here cannot be confirmed without a live round trip that is explicitly
Mohamed's call, not an unattended run's:

1. `supabase/functions/university-challenge/index.ts` — `POLICY`, `DOMAINS` (7 entries, no
   `critical`), and `PER_DOMAIN=10` (lines 11-13) would become a lookup keyed by the already-
   resolved `EXAM_TAG` (the function already resolves and validates `examTag` at line 94, so
   no new input-validation surface is needed), e.g. an `EXAM_POLICIES` map with one entry
   exactly matching today's live behavior for `university-cognitive-skills`
   (id `university-advanced-70-v1`, 7 domains, 10/domain, 70 questions, 6300s) and a new
   entry for `university-iq-preparation` (8 domains incl. `critical`, 10/domain, 80
   questions, proportionally ~7200s). Every read site that currently references the bare
   constants (`buildQuestionsFor`'s domain loop at line 187, the per-domain pool query at
   line 192-203, the answer-count math in `lockedResult` at line 48, the `index`-bounds check
   at line 257 which is hardcoded to `69`, and `finish`'s per-domain scoring loop at line
   299) would need to read the *session's own stored* `exam_tag` (already persisted per
   session) rather than the request's `examTag`, so that `answer`/`result`/`finish` calls -
   which do not necessarily repeat `examTag` - score correctly even for an iq-prep session.
   This last point is the main subtlety a quick patch would miss and the main reason this
   still isn't a same-run change: getting the `answer` action's bounds check wrong could
   silently corrupt a live cognitive-skills candidate's in-progress `answers` array.
2. `university-client.js` — confirmed by direct count this run: at least 11 separate
   hardcoded "70" / "69" / "7" / "10" literals across `home()` (metrics tiles, domain count),
   `validateSession()` (the function's entire safety contract: question count, per-domain
   count via `Object.keys(DOMAINS)`, answers length, index range), `renderQuestion()` (header
   text, progress bar percentage, `index===69` nav-disable, "70 answered" caption),
   `review()`, and `lockedResultView()`/`resultView()` (answered-count fallback, "/ 70"
   displays, the `DOMAINS` object literal itself which omits `critical`). All of these would
   need to read from the session's returned `policy`/`questions` rather than literals, and
   `DOMAINS` would need an 8th `critical` label. `tests/university-client.test.mjs`
   (currently hardcoded to the 70-question shape too) would need an equivalent
   iq-prep-shaped fixture added alongside, not instead of, the existing one, so the existing
   cognitive-skills regression coverage is preserved exactly.

Neither file was edited this run. This design is offered as the next concrete step for
Mohamed or a future run with his sign-off to implement against, rather than another repeat
of the same diagnosis. The content-readiness side is unaffected either way: the
iq-preparation bank already has 1,817 verified rows across all 8 domains (≥225 per domain),
comfortably above the 80-per-session draw this policy would need.

Reconfirms finding #7's flag: the ~11,600 `reviewed_approved` rows under the eight
non-university `exam_tags` (corporate assessment tiers) remain out of scope for the 10,000
target and were neither touched nor counted here.

## 9. Hourly run, 2026-12-13 ~22:23 UTC — 2 net-new verified `critical`-domain questions (slippery slope, straw man)

Re-queried fresh counts and re-listed deployed edge functions before changing anything
(do not trust any earlier numbers in this doc as current). Confirmed via
`university-config.js` / `iq-prep-config.js` on `origin/fix/email-verification`:
`university-challenge` still `enabled:true` (set by Mohamed 2026-11-17, untouched again
this run); `iq-prep-config.js` still `enabled:false`, untouched. Neither flag was touched
this run.

Also pulled the **live deployed** `university-challenge` source directly (not the committed
copy) and confirmed it has drifted well ahead of git: the deployed function already computes
`sessionPolicy()` dynamically from the session's own stored `item_codes`/`settings_version`/
`expires_at`-`started_at` rather than always returning the hardcoded `POLICY` constant, and
`KNOWN_EXAM_TAGS` there already covers all ten exam tags (not just the two university ones) —
confirming finding #1's description of the server-side settings-driven policy gate is
accurate and, if anything, understates how far server-side has already moved past the
`docs/HOURLY_QA_FINDINGS...` §8 line-number references, which describe the **git-committed**
copy, not the live one. This reinforces, rather than changes, §2's conclusion: the real
remaining blocker for iq-prep is specifically `university-client.js`'s hardcoded
`DOMAINS`/`POLICY`/`"70"` literals (re-confirmed by direct count this run: at least 20
occurrences across `home()`, `renderQuestion()`, `review()`, `resultView()`/
`lockedResultView()`, `validateSession()` — more than the ~11 previously cited, since this
pass counted every literal "70"/"/ 70"/"of 70" display string too, not just the validation
logic). This file is shared verbatim by the already-live, Mohamed-verified
`university-cognitive-skills` exam, so — consistent with every prior run's judgment — it was
deliberately left untouched again this run: a mistake here risks the live exam, and
correctness cannot be confirmed without a live round trip, which stays Mohamed's call.

**Question_bank additions.** Targeted the `critical` domain specifically (only exists under
`university-iq-preparation`; lowest-ish distinct-pattern density per earlier findings).
Checked for five classic fallacy/bias names not yet confirmed present: searched the *entire*
table (all exam tags) for "slippery slope"/"slope", "straw man"/"misrepresent"/"exaggerat",
"false dilemma"/"ad hominem"/"appeal to authority"/"post hoc"/"correlation...causation". Only
one unrelated hit came back (a ramp-geometry *spatial* item using the word "slope" in its
everyday sense, `HRLY1124-H20-IQP-SPATIAL-01` — not a critical-thinking item and not a
collision). Found two genuinely unrepresented fallacies and inserted both after hand-verifying
each against its textbook definition (not against generated explanation text):

- **Slippery slope** — school-board quiz-redo scenario. `legacy_id`
  `HRLY1213-CLAUDE5-CRITICAL-slippery-slope`, domain `critical`,
  `university-iq-preparation` only (the `critical` domain doesn't exist under
  `university-cognitive-skills`'s 7-domain set), correct option index 2 (not 0).
- **Straw man** — bike-lane proposal misrepresented as "ban all cars downtown". `legacy_id`
  `HRLY1213-CLAUDE5-CRITICAL-straw-man`, domain `critical`, `university-iq-preparation` only,
  correct option index 1 (not 0).

Both `english_only=true` (no Arabic authored this run, same reasoning as prior runs: avoid
claiming verified bilingual quality that wasn't actually checked — `prompt_ar`/`options_ar`
left null), `provenance='ai_generated_candidate'`, `review_notes` on each row states the
exact fallacy definition used, the specific reason each distractor fails, and the duplicate
search terms run before insertion.

Net result: **2 new verified questions added this run**, both `critical`/
`university-iq-preparation`. `critical` approved: 230 → 232. Grand total approved across
the two university exam tags (incl. 2 pre-existing dual-tagged rows): **3,409** of the
10,000 target.

Reconfirms finding #7's/#8's flag, re-checked fresh this run: the ~11,600+ `reviewed_approved`
rows under the eight non-university `exam_tags` (corporate assessment tiers: junior/manager/
senior-manager/c-level × cognitive-assessment/reasoning-score) remain out of scope for the
10,000 target and were neither touched, counted, nor modified here — this run re-confirms
that reading rather than assuming it silently again.

## 10. Hourly run, 2026-12-13 ~23:23 UTC — new dedicated `iq-prep-client.js`; no content added this run (saturated idea-space search)

Re-queried fresh counts, re-listed deployed edge functions, and re-fetched the **live deployed**
`university-challenge` source directly (not the committed copy) before changing anything.
Confirmed via `university-config.js`/`iq-prep-config.js`: `university-challenge` still
`enabled:true` (Mohamed, 2026-11-17, untouched); `iq-prep-config.js` still `enabled:false`,
untouched this run either. Total `question_bank` across all ten `exam_tags`: 16,908 rows /
15,049 `reviewed_approved` (1,168 rejected, 691 needs_fix) — the table-level 10,000 target
named in its own comment was passed some time ago by the eight non-university corporate tiers
(~11,600 approved, out of this task's scope per findings #7-#9). The two exams this task
tracks: `university-cognitive-skills` 1,590 approved (7 domains, 226-229 each) +
`university-iq-preparation` 1,817 approved (8 domains, 225-232 each) + 2 dual-tagged = **3,409
of the informal 10,000 target for these two exams**, unchanged from run #9 (no insertions
between then and now).

**Serving-policy blocker — root-caused by reading the live code end-to-end, not the docs.**
Pulled the deployed `university-challenge/index.ts` directly: it is already fully
settings-driven — `exam_settings_current(p_exam_tag)` returns a per-tag `{domains,
question_count, duration_seconds, version}`, validated against `[...DOMAINS,'critical']`,
and the backend accepts arbitrary domain sets/counts via `b.settingsPolicy===true`
(gated to known staging origins). `public.exam_settings` already holds an **active**
row for `university-iq-preparation` (version 2: 8 domains incl. `critical`, question_count
80, duration_seconds 4200/70min). `university-client.js`'s own `start()` (line 35) already
sends `settingsPolicy:true` whenever `cfg.examTag==='university-iq-preparation'` — so the
*only* remaining blocker, confirmed by reading the code rather than trusting the prior
diagnosis, is client-side: `validateSession()` hardcodes `policy.id!==POLICY.id`,
`questionCount!==70`, and a `DOMAINS` object with 7 keys (no `critical`) requiring exactly
10 each — so an 80-question/8-domain response is rejected outright with "This is not the
revised 70-question test", before anything is ever rendered.

**What changed this run (new files only — the live, Mohamed-verified `university-client.js`
and `university-challenge` function were not touched):**
- Added `iq-prep-client.js`: a dedicated copy of `university-client.js` for
  `university-iq-preparation` only. Key differences: `DOMAINS` includes `critical`;
  `validateSession()` is policy-driven (trusts `s.policy.questionCount`/`s.examTag` from the
  server, checks per-domain split against the server's own documented +/-1 remainder rule
  instead of a fixed "10 each", rejects wrong `examTag`); every hardcoded `70`/`/ 70`/
  `index===69` display is now derived from `session.questions.length` /
  `session.policy.questionCount`; `resultView`'s per-domain "X / 10" is now a real per-domain
  count (`domainTotal()`, with a safe fallback when no in-memory session exists, e.g. after a
  bare `finish` on reload); `sessionStorage` keys use a distinct `omsazeiqprep-` prefix
  (not `omsaze70-`) so a same-tab visit to both exam pages can never cross-wire sessions.
- Updated `iq-prep.html` to load `iq-prep-client.js` instead of `university-client.js`.
- Added `tests/iq-prep-client.test.mjs` (alongside, not instead of, the existing
  `tests/university-client.test.mjs`, which is untouched) covering: accepts the real
  80-question/8-domain/critical-included shape; rejects wrong `examTag`; rejects a
  length mismatch against the declared policy; rejects an unknown domain and a lopsided
  domain split; accepts the server's own +1-remainder split; confirms no hardcoded "70"
  literal remains; confirms `sessionStorage` key isolation from `omsaze70-*`.
- Verified `validateSession()`'s logic by hand outside the repo's own test harness too
  (a small inline Node script, stripping the ES `import` line and running the rest via
  `vm`), since this sandbox's `node --test` cannot execute either `.test.mjs` file as-is
  (`Cannot use import statement outside a module` — confirmed this is a pre-existing
  limitation of the vm-based harness itself, reproduced identically on the untouched
  `tests/university-client.test.mjs`, not something this run introduced or can safely fix
  without touching the shared test harness). All six manually-run scenarios (valid session,
  wrong exam tag, length mismatch, unknown domain, lopsided split, +1 remainder) passed as
  expected.
- Verified the new file parses as a valid ES module (`vm.SourceTextModule`).

**Still not done, deliberately, this run:** `iq-prep-config.js`'s `enabled` flag stays
`false` — flipping it is explicitly Mohamed's call after his own live round trip, the same
discipline used for `university-challenge` itself. Nothing in the shared, live exam's files
(`university-client.js`, `university-challenge/index.ts`, `university-config.js`) was edited.
The next concrete step is for Mohamed (or a future run with his sign-off) to point a staging
preview at `iq-prep.html` and do that live round trip; if it passes, flip
`iq-prep-config.js`'s `enabled:true` with the same dated-comment discipline already used for
`university-config.js`.

**Question_bank additions this run: none.** Targeted `analytical` (university-cognitive-skills,
226, tied-lowest) and `visual` (university-iq-preparation, 225, lowest). Drafted a knights-
and-knaves ("at least one of us is a liar") analytical item, then searched the full table for
"always tells the truth"/"always lies"/"knight"/"knave" before inserting — found 14 existing
rows using that exact premise (including `HRLY1126-RUN2-IQP-ANALYTICAL-01` under this task's
own `university-iq-preparation`/analytical), so discarded it as a duplicate idea. Checked three
further candidate idea-spaces before drafting any option text: polygon symmetry/rotational-
symmetry (15 existing hits, visual domain — idea space saturated), transitive ordering
("taller than"/"older than"/"heavier than", 36 hits), and balance-scale/counterfeit-coin
weighing puzzles (31 hits) — all saturated enough that a genuinely fresh, hand-verifiable
variant could not be produced with confidence in the time available this run. Per the standing
rule that fewer verified questions beats more, and given both domains are already close to the
exam's best-balanced range (225-232 across all 15 domain/exam combinations), no row was
inserted this run rather than risk a near-duplicate entering `reviewed_approved`. A future run
should try numerically-distinct Venn-diagram/set-overlap counting problems (only 9 existing
hits, the least-saturated idea space found this run) before anything listed above.
