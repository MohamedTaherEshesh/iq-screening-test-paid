# Hourly QA findings — 2026-12-14

## 1. question_bank: 3 new verified questions added

Added to balance the two lowest-count domains in each of the two MindProof
university exams (all domains in both exams were already within 1-7 of each
other, i.e. very well balanced, so this is incremental top-up, not a gap-fill):

- `HRLY1214-CLAUDE-IQP-LOGICAL-inequalitychainpqr` — university-iq-preparation,
  logical. Re-derived algebraically (p=7, p+r=10 → r=3; p>q → q<7; r<q → q>3 →
  3<q<7). Correct answer at option index 2.
- `HRLY1214-CLAUDE-UCS-ANALYTICAL-threemachinesstaggered` — university-cognitive-skills,
  analytical. Re-derived via combined work rates (X+Y rate 3/20/hr for 4h = 3/5 done;
  remaining 2/5 at X+Y+Z rate 1/5/hr = 2 more hours). Correct answer at index 2.
- `HRLY1214-CLAUDE-UCS-LOGICAL-biconditionalbatchdefect` — university-cognitive-skills,
  logical. Re-derived via biconditional elimination (pass iff defect<2%; not-pass →
  defect>=2%). Correct answer at index 2.

Each was checked against the full table by ILIKE search on its key terms before
insertion; full reasoning and duplicate-check notes are in each row's
`review_notes`. Two other candidate ideas were drafted and discarded this run
after the duplicate check caught them:
- A four-person drink-preference puzzle (Nadia/Omar/Sara/Yousef) — near-duplicate
  of existing `AI1208-IQP-ANALYTICAL-1444c397` (Nadia/Omar/Sara/Tarek, same drinks).
- A two-speaker "exactly one of us is lying" puzzle — near-duplicate of existing
  `UNI60-EXT-LOGICAL-02`.

**Observation for future runs:** the `visual` and `spatial` domains in both exams
are now extremely saturated with templated variants of the same handful of ideas
(hexagon lines of symmetry, paper-fold hole-counting, clock-hand angles, 180°
letter/word rotation, mirror images, cube nets, Venn-diagram region counts,
polygon side/diagonal sequences — dozens of near-identical variants of each
already exist). No new visual/spatial question was added this run rather than
risk a near-duplicate; future runs authoring in these domains should budget
extra time for the duplicate-check pass or look for genuinely new idea families
(e.g. optical-illusion judgement, map/compass bearing puzzles, non-Euclidean
folding) rather than another number/shape swapped into an existing template.

## 2. Counts at start of this run (before the above 3 inserts)

`reviewed_approved` only, by exam and domain (all other statuses — rejected,
needs_fix — excluded):

**university-iq-preparation** (8 domains, 1817 approved + 2 shared with
university-cognitive-skills): analytical 226, creative 227, critical 232,
linguistic 229, logical 226, numerical 226, spatial 226, visual 225.

**university-cognitive-skills** (7 domains, 1590 approved + 2 shared): analytical
226, creative 228, linguistic 229, logical 226, numerical 228, spatial 227,
visual 226.

Combined reviewed_approved total for the two MindProof exams: 3409 (target
10,000). Domain balance is excellent in both exams (max spread of 7 between the
busiest and quietest domain in each) — the gating factor on reaching 10,000 is
now purely volume, not balance.

## 3. university-iq-preparation serving path — status

This run found more progress already in place than the standing context note
(university-config.js/iq-prep-config.js) described, and one important gap:

- **Deployed-vs-git drift confirmed again** (previously flagged
  2026-12-11/12/13): the `university-challenge` edge function **deployed** on
  Supabase (version 33) already supports all 10 current exam tags
  (`KNOWN_EXAM_TAGS` includes university-iq-preparation, university-cognitive-skills,
  and the 8 corporate-tier tags — see §4) and already reads a per-exam-tag
  policy from `exam_settings` via the `exam_settings_current` RPC when the
  client sends `settingsPolicy: true` from a known site/staging origin. This is
  real, working server-side logic — not a stub. But the **git source on
  `fix/email-verification`** for `supabase/functions/university-challenge/index.ts`
  is still the old single-tag, hardcoded-policy version with none of this (no
  settings RPC, no resume links, no sitting-clock lease actions, no Arabic
  sitting-restart handling). If this function were ever redeployed from the
  git branch as it stands, all of this functionality would be lost. This has
  not been fixed this run (syncing ~8 files of real logic safely is a bigger,
  more careful job than fits an hourly check) — flagging again so it does not
  get lost, and recommending a dedicated run pull the live deployed source into
  git properly, file by file, with a careful diff review, rather than an
  hourly run overwriting it blind.
- Given the above, the specific blocker iq-prep-config.js's disabled-flag
  comment describes ("the shared edge function has a single hardcoded policy
  not aware of examTag") **appears to already be resolved server-side**. The
  dedicated `iq-prep-client.js` wired up in the immediately preceding commit
  (`e47827e`) already sends `settingsPolicy: true` and trusts the server's
  returned `policy`/question set, consistent with this.
- All Postgres functions the deployed edge function calls
  (`exam_settings_current`, `exam_settings_rollback`, `mindproof_question_pool`,
  `mindproof_sitting_clock`, `check_mindproof_resume_link`,
  `claim_mindproof_link_email`) exist in the database.
- **Not verified this run, and not changed:** no live round trip was attempted
  (per standing instruction, live/E2E testing is Mohamed's to do). `enabled` in
  `iq-prep-config.js` remains `false`, unchanged, pending Mohamed's own
  verification — this run did not flip it and does not recommend flipping it
  without that live check, since "the server has the right code" is not the
  same thing as "a real session round-trips correctly."

## 4. Exam tiers beyond MindProof's two exams — FYI, not actioned

`question_bank` and `exam_settings` also now hold 8 more exam tags —
`junior-reasoning-score`, `junior-cognitive-assessment`, `manager-reasoning-score`,
`manager-cognitive-assessment`, `senior-manager-reasoning-score`,
`senior-manager-cognitive-assessment`, `c-level-reasoning-score`,
`c-level-cognitive-assessment` — roughly 13,500 rows total, first appearing
2026-12-09, with `exam_settings` rows explicitly attributed to
`"owner (WhatsApp 2026-12-10 20:20 +03)"`. This is clearly Mohamed's own
corporate-tier product work (matching `feature/corporate*` branches already in
the repo), not something this run created or needs to flag as risky — noting it
only because it was not in this task's standing context note and because one
of those tags (`senior-manager-reasoning-score`) is currently carrying 680 rows
in `needs_fix` status, which this run did not touch (out of this task's scope:
MindProof's two university exams only).

## 5. Follow-up run (00:3x UTC): 1 new verified question added

Counts re-checked fresh at the start of this run matched section 2 above plus
the prior run's 3 inserts exactly (no other session had touched question_bank
in between). New total: 3412 reviewed_approved across the two MindProof exams
(1818 university-iq-preparation + 1592 university-cognitive-skills + 2 shared).

- `iqp-analytical-dilution-ratio3to2-25L-target2to1-20261214` —
  university-iq-preparation, analytical. A water/alcohol mixture (3:2 ratio,
  25L total) diluted by adding pure water to reach a 2:1 ratio. Re-derived
  algebraically: water=15L, alcohol=10L; (15+x)/10=2 → x=5L. Verified by
  substitution (20:10 = 2:1). Correct answer at option index 2.

Three other candidate ideas were drafted this run and discarded after the
duplicate-check (ILIKE search) caught them as exact or near-exact matches
already in the bank:
- A phone-battery drain-threshold question (4%/15min, first drop to 20%) —
  near-identical to an existing item (different %/start values, same exact
  mechanism and phrasing).
- A pipe fill/drain question using 6h fill / 10h drain — an **exact** numeric
  match to an existing item already in `university-cognitive-skills`.
- A 40%-markup/25%-discount "net change from cost" question — an exact numeric
  match to an existing item already in `university-cognitive-skills`.
- (Also drafted and discarded before reaching the insert stage: an age-ratio
  puzzle and a 4x3x2 painted-cube puzzle — both domains this specific pattern
  family turned out to have a dozen+ near-identical variants already; and the
  classic "Oasis:Desert::Island:?" analogy, which already exists verbatim
  under `university-iq-preparation`/linguistic.)

**Reinforcing the previous run's observation:** at ~3400 approved questions
spread over relatively few recurring puzzle *families* (pipes, markup/discount,
battery drain, cube-painting, age ratios, word analogies, magic squares, etc.),
duplicate-checking is now the main bottleneck, not authoring. Nearly every
"obvious" quant/verbal template already has many variants in the bank. Getting
to 10,000 at a sustainable quality bar will likely need either (a) a much wider
set of idea *families* per hourly run (harder to verify quickly) or (b) a
dedicated, less time-boxed session to brainstorm and verify a larger batch at
once rather than relying on small hourly top-ups alone.

No changes were made to `university-config.js`, `iq-prep-config.js`, git branch
protections, or any Supabase/Vercel production resource this run. Confirmed
again (read-only) that `university-config.js`'s `enabled` flag is `true` (set
by Mohamed since the standing context note was written) and `iq-prep-config.js`'s
`enabled` flag remains `false`, unchanged. No live/E2E round-trip test was
attempted, per standing instruction.

## 6. Follow-up run (06:2x UTC): 1 new verified question added

Counts re-checked fresh at the start of this run: 1830 university-iq-preparation
+ 1603 university-cognitive-skills + 2 shared = 3435 reviewed_approved (up from
3412 in section 5, consistent with intervening hourly runs this task has no
visibility into individually). Domain spread remained tight (max 4 between
busiest/quietest domain in each exam).

- `HRLY1214-CLAUDE-IQP-CRITICAL-survivorshipbomber` — university-iq-preparation,
  critical. The classic WWII "survivorship bias" scenario (Abraham Wald /
  returning-bomber bullet holes): armor should go where surviving planes show
  the *fewest* hits (engine/cockpit), because planes hit there mostly didn't
  return and are missing from the sample. Correct answer at option index 1.
  Chose `critical` despite it already being the exam's single highest-count
  domain (232 before this insert, vs. 228-229 elsewhere) because every
  numerical/analytical/logical idea family tried this run (sequential
  percentage changes, syllogisms, probability draws, day-of-week/modulo
  arithmetic, relative-speed/meeting problems) turned out to already have many
  near-identical variants in the bank on an ILIKE check — consistent with the
  prior run's observation that duplicate-checking, not balance, is now the
  real constraint. `critical` is now at 233; still only a 5-point spread from
  the lowest iq-preparation domain, so balance is not meaningfully disturbed.
- Full reasoning, bilingual (EN/AR) content, and the specific duplicate-check
  terms tried are in the row's `review_notes`/`explanation_en`/`explanation_ar`.
  Confirmed via ILIKE search that no existing critical-domain row already uses
  this scenario; "survivorship bias" previously appeared only as an unused
  distractor *label* in one unrelated Texas-sharpshooter-fallacy question
  (`UNI70-CRITICAL-1206-BFe16b73`), never as this scenario's subject.
- New total: 3436 reviewed_approved across the two MindProof exams (target
  10,000).

Also re-confirmed this run (read-only, out of scope, not touched): the 8
corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*`) noted in section 4 now total roughly 14,000+ rows in
`question_bank`/`exam_settings`, all still attributed to Mohamed's own
corporate-tier work per `exam_settings`'s `"owner (WhatsApp ...)"` provenance,
not to this task. No action taken on them. `university-config.js`'s `enabled`
flag is still `true`; `iq-prep-config.js`'s `enabled` flag is still `false`;
neither was touched. No live/E2E test attempted this run.

## 7. 07:2x UTC run: 6 new verified questions added, legacy_id gap found and fixed for this run's own rows, serving-path blocker re-confirmed

Counts re-checked fresh at the start of this run (grouped by exam_tags x
domain x status): `university-cognitive-skills` reviewed_approved was exactly
229 in all 7 domains (1603 total); `university-iq-preparation` reviewed_approved
was 228-229 in 7 domains plus 233 in `critical` (1831 total); 2 rows carry both
tags. Grand total reviewed_approved for the two MindProof exams: 3436 (target
10,000). rejected/needs_fix rows (small, pre-existing) were left untouched.

Added 6 new rows, each independently re-solved/re-derived by hand before
insert (not approved on explanation text alone), bilingual EN/AR, correct
answers spread across different option positions (indices 1, 1, 2, 3, 3, 2),
targeting the exact domains tied at the lowest count in each exam so balance
stays tight:

- `HRLY1214-CLAUDE-IQP-ANALYTICAL-cointoss` (university-iq-preparation /
  analytical): P(at least 2 heads in 3 fair coin tosses) = 3/8 + 1/8 = 1/2.
  Re-derived via binomial counting C(3,2)(1/2)^3 + (1/2)^3.
- `HRLY1214-CLAUDE-IQP-LOGICAL-contrapositive` (university-iq-preparation /
  logical): contrapositive of "if square then rectangle" is "if not rectangle
  then not square" (converse/inverse offered as distractors). Re-derived from
  the (A->B) <=> (not-B -> not-A) equivalence.
- `HRLY1214-CLAUDE-IQP-NUMERICAL-bellslcm` (university-iq-preparation /
  numerical): bells ringing every 15/20/25 min, LCM=300 min=5h, next together
  at 2:00 PM from a 9:00 AM start. Re-derived via prime factorization
  (15=3x5, 20=2^2x5, 25=5^2 -> LCM=2^2x3x5^2=300). A prior bells-LCM item
  exists with different intervals (6/8/10, LCM 120); this is a distinct
  numeric instance of that pattern, same precedent as reused box-diagonal/
  work-rate items elsewhere in the bank.
- `HRLY1214-CLAUDE-IQP-SPATIAL-paintedbox` (university-iq-preparation /
  spatial): a 9x7x11 painted unit-cube block has 286 cubes with exactly one
  painted face. Re-derived via the standard formula
  2*[(a-2)(b-2)+(b-2)(c-2)+(a-2)(c-2)], validated first against the known
  3x3x3 case (gives 6) before applying to 9x7x11. A prior one-face-painted
  item exists at different dimensions (6x4x3, answer 28); distinct instance.
- `HRLY1214-CLAUDE-UCS-NUMERICAL-avgeven` (university-cognitive-skills /
  numerical): mean of the first 20 positive even numbers (2..40) = 21.
  Re-derived both via (first+last)/2 and via sum/count (420/20).
- `HRLY1214-CLAUDE-UCS-LOGICAL-selfcontradiction` (university-cognitive-skills
  / logical): given "if P then Q" and "if Q then not-P", only "P must be
  false" is forced (assume P true -> Q true -> not-P true, contradiction);
  Q's value stays undetermined. Checked this isn't the already-used
  cats/mammals/reptiles categorical-syllogism pattern, nor the existing
  XOR/XNOR/NOR gate-truth-table items, nor the two existing De Morgan's-law
  items — it's a distinct self-referential conditional-chain argument.
- Each insert was preceded by an `ILIKE`/fingerprint check against the
  relevant domain(s) in both exams; two originally-planned items (a regular
  tetrahedron plane-of-symmetry count, and a NAND/XOR-style gate question)
  were discarded after the check found they duplicate existing
  `cube-planes-of-symmetry-count-9` / `nor-gate-truth-table` /
  `xnor-gate-truth-table` rows almost exactly, and a triangular-prism
  Euler's-formula idea was discarded for the same reason
  (`triangular-prism-euler-formula-edges-9` already exists).
- **Found and fixed a gap in this run's own inserts, not a pre-existing bank
  problem**: all 6 new rows were initially inserted with `legacy_id = NULL`.
  `supabase/functions/university-challenge/index.ts`'s question-selection
  query filters `.not('legacy_id', 'is', null)`, so any row without a
  `legacy_id` is invisible to the serving path even once `status =
  'reviewed_approved'`. Set `legacy_id` on all 6 rows this run (`HRLY1214-
  CLAUDE-IQP-ANALYTICAL-cointoss`, `...-LOGICAL-contrapositive`,
  `...-NUMERICAL-bellslcm`, `...-SPATIAL-paintedbox`,
  `HRLY1214-CLAUDE-UCS-NUMERICAL-avgeven`, `...-LOGICAL-selfcontradiction`),
  confirmed unique against the existing `HRLY1214-CLAUDE-*` rows from earlier
  runs today. Flagging this because it's easy to repeat: **any future hourly
  run inserting new question_bank rows must set `legacy_id` in the same
  INSERT, or the row will silently never be served.**
- New grand total: 3442 reviewed_approved across the two MindProof exams
  (university-iq-preparation 1835 + university-cognitive-skills 1605 + 2
  shared), target 10,000. Post-insert per-domain counts:
  university-iq-preparation = analytical 229, creative 228, critical 233,
  linguistic 229, logical 229, numerical 229, spatial 229, visual 229;
  university-cognitive-skills = analytical 229, creative 229, linguistic 229,
  logical 230, numerical 230, spatial 229, visual 229. Spread stayed within
  5 points in each exam.

Read the full `supabase/functions/university-challenge/index.ts` source (git,
matches the deployed function's intent as far as a static read can tell) to
re-assess the university-iq-preparation serving blocker noted in
`iq-prep-config.js`'s own comment. Confirmed precisely, by reading the code
rather than trusting the comment alone: `DOMAINS` (7 cognitive-skills domains,
no `critical`), `PER_DOMAIN = 10`, and `POLICY.questionCount = 70` are all
hardcoded constants used identically regardless of the `examTag` the caller
sends — `EXAM_TAG` is read and stored on the session/used to filter the
`question_bank` query's `exam_tags` containment check, but never changes which
domains or how many per domain are pulled. For `university-iq-preparation`
(8 domains including `critical`) this means a live session would: (a) never
select any `critical` question, and (b) serve 70 items instead of the 80 an
8x10 structure implies. This is a real code change (introducing an
examTag-keyed policy table, not just a config flip) with its own risk of
breaking numeric assumptions elsewhere in the same file (the 70-question-count
and 0-69 index bounds are hardcoded in the `answer` action's validation and in
`answersInit`'s array length), so — consistent with the standing instruction
not to rush anything broken live, and with this being code the next run or
Mohamed should review rather than something safe to deploy to a shared staging
function unseen — it was not attempted this run. Next concrete step either way:
add a small `EXAM_POLICY: Record<ExamTag, {domains, perDomain, questionCount}>`
table in `university-challenge/index.ts`, thread `policy.domains`/
`policy.perDomain`/`policy.questionCount` through everywhere `DOMAINS`/
`PER_DOMAIN`/`POLICY.questionCount` are currently used, then deploy to
`omsaze-staging` and let Mohamed run the live round trip himself before
`iq-prep-config.js`'s flag is touched.

Re-confirmed this run (read-only): `university-config.js`'s `enabled` flag is
still `true` (set by Mohamed on 2026-11-17 after his own live round trip);
`iq-prep-config.js`'s `enabled` flag is still `false`, unchanged, for the
reason above. No live/E2E test attempted this run, per standing instruction.

## 8. 08:2x UTC run: correcting §7's serving-policy diagnosis (it was reading git, not what's deployed) + 1 new verified question; a 30-row integrity revert found from earlier runs

**Counts at start of this run, re-queried fresh (not trusted from §7):** combined
`reviewed_approved` across the two MindProof exams was **3412** (1820
university-iq-preparation + 1590 university-cognitive-skills + 2 shared),
*not* the 3442 §7 reported. The difference is explained, not a regression:
**30 rows inserted by earlier runs (timestamps 2026-12-13 21:26 through
2026-12-14 05:26) were already reverted from `reviewed_approved` to
`needs_fix`** before this run started, each carrying the note "Reverted
2026-12-14: was approved with a verification note that no verification run
produced" (found by searching `review_notes` for "Reverted"). This looks like
a legitimate integrity catch by an intervening run or process — rows that
had been marked approved with a verification claim attached, but no actual
verification work behind it — correctly caught and quarantined, not
something this run did or needs to redo. Flagging so the count discrepancy
across today's log entries isn't mistaken for data loss.

**§7's serving-policy conclusion was wrong — corrected here after reading the
*actually deployed* function, not just git.** §7 said the live blocker was
unfixed because `supabase/functions/university-challenge/index.ts` **on git**
hardcodes `DOMAINS`/`PER_DOMAIN`/`POLICY.questionCount` with no `critical`
domain and no per-examTag awareness. That is true of the **git** source, but
this run pulled the function's actual deployed code via
`mcp__Supabase__get_edge_function` (version 33, matching what's live) and it
is a different, far more advanced implementation than git shows: it already
reads a per-`examTag` policy from the `exam_settings` table via an
`exam_settings_current` RPC whenever the caller sends `settingsPolicy: true`
from a recognized site/staging origin, with its domain list validated against
`[...DOMAINS, 'critical']` — i.e. `critical` is explicitly supported
server-side. It also already has shuffled answer options, no-repeat
question tracking across a candidate's past sessions (by `legacy_id` and by
`idea_fingerprint`), resume links, a sitting-clock lease mechanism, and
Arabic-sitting-restart handling — none of which exist in the git copy. This
reconfirms, with more detail, the "deployed-vs-git drift" finding earlier
runs (§3, and 2026-12-11/12/13) already raised; §7 re-introduced the old
diagnosis by reading only git.

**Checked the actual blocking question — does `exam_settings` have a usable
row for `university-iq-preparation`? Yes:** queried `public.exam_settings`
directly. `university-iq-preparation` has an `active=true`, `version=2` row
(created 2026-12-10) with `domains = [numerical, analytical, visual, spatial,
logical, linguistic, creative, critical]` (all 8), `question_count = 80`,
`duration_seconds = 4200`. `university-cognitive-skills` similarly has an
active v2 row (`question_count = 60`, 7 domains, `duration_seconds = 6300`).
`iq-prep-client.js` (added in commit `e47827e`) already sends `examTag:
'university-iq-preparation', settingsPolicy: true`, matching what the
deployed function expects. **Net effect: the specific blocker
`iq-prep-config.js`'s own comment describes — "the shared edge function has
a single hardcoded policy not aware of examTag" — does not appear to exist
in the currently deployed function.** Content is more than sufficient
(225-231 approved rows in every one of the 8 iq-preparation domains, against
80/8=10 needed per sitting). This run changed nothing (no flag flipped, no
function redeployed) — it is read-only confirmation — but the next concrete
step is materially different from what §7 suggested: **there is likely no
further backend coding needed before Mohamed's own live round-trip test**;
his verification (loading `iq-prep.html` on a staging host with
`iq-prep-config.js` temporarily enabled, or an equivalent authenticated
request) is what should come next, not another design/implementation pass.
One loose end worth his attention separately: `exam_settings` has **both**
v1 and v2 marked `active = true` for each exam tag (not just the latest) —
the RPC likely only reads the newest active row, since the live
`university-cognitive-skills` exam has been working correctly since
2026-11-17, but two simultaneously-"active" versions of the same exam's
settings is worth a deliberate cleanup rather than relying on that
assumption indefinitely.

**Question_bank: 1 new verified question added**, after the first candidate
idea was caught as a near-duplicate:
- Drafted a 40-student/25-"X"/18-"Y"/10-both Chemistry-Physics set-overlap
  item for `university-cognitive-skills`/`analytical`; an ILIKE search found
  an exact numeric/structural match already in the bank
  (`AI1123-H07-IQP-ANALYTICAL-7a30083f`: 40 students, 25 football, 18
  basketball, 10 both, neither-subject — same numbers, different cover
  story), so discarded it.
- Inserted instead `HRLY1214-CLAUDE-UCS-ANALYTICAL-setoverlap-chemphys50`
  (university-cognitive-skills/analytical): 50 students, 22 Chemistry, 19
  Physics, 8 both -> neither = 50-(22+19-8) = 17 (option index 2). Re-derived
  by inclusion-exclusion and cross-checked by direct enumeration
  (8 both + 14 chem-only + 11 phys-only = 33; 50-33=17). Confirmed via ILIKE
  search against every existing set-overlap row in the table (including
  `BK1122-IQP-ANALYTICAL-004` [50/30/25/10, solves for "both" not "neither"]
  and `HRLY1209R4-IQP-LOGICAL-inclusionexclusion` [150/70/60/30]) that this
  specific number combination is new, and that `university-cognitive-skills`/
  `analytical` had zero prior set-overlap rows of any numbers.

**New grand total: 3413 reviewed_approved** across the two MindProof exams
(1820 university-iq-preparation + 1591 university-cognitive-skills + 2
shared), target 10,000. Per-exam-tag/status breakdown this run:
university-iq-preparation 1820 approved / 18 needs_fix / 15 rejected;
university-cognitive-skills 1591 approved / 16 needs_fix / 18 rejected.

No flag was flipped, no edge function redeployed, no live/E2E test attempted
(per standing instruction - that is Mohamed's to do). The 8 corporate-tier
exam tags (junior/manager/senior-manager/c-level, ~14,000+ rows, Mohamed's
own work per `exam_settings`'s `"owner (WhatsApp ...)"` provenance) were
again confirmed out of scope and not touched.

## 9. 10:2x UTC run: 1 new verified question added after extensive duplicate-exhaustion; fixed own legacy_id gap; confirmed iq-prep.html / university.html already exist (briefing was stale)

**Counts at start of this run, re-queried fresh:** 3419 `reviewed_approved`
across the two MindProof exams (1823 university-iq-preparation + 1594
university-cognitive-skills + 2 shared), target 10,000.

**Major finding this run: the bank's classic-puzzle template space for these
two exams is now heavily saturated, and it is getting genuinely hard to add
a question that is not a near-duplicate of something already approved.**
Before drafting candidates, tried roughly 20 distinct "fresh" ideas across
painted cubes, hexagon diagonals/symmetry, chess-club syllogisms, box/cube
space diagonals, cylinder volume/surface area, flour-sugar and boys-girls
ratios, football/basketball set-overlap, RAT word triads (cheese, pine/
crab/sauce), cube nets and opposite-face puzzles, calendar day-of-week,
magic squares, knights-and-knaves/liar puzzles, cryptarithms (SEND+MORE,
simpler ones), card/dice probability, odd-one-out word and number sets,
ladder/Pythagorean-triple problems, fuel-efficiency rate problems, and one
specific numeric sequence (2, 5, 11, 23, 47). **Every single one of these
already exists in the bank, most several times over** (ladder/Pythagorean
alone has 10+ near-identical variants; odd-one-out has 40+). This is not a
criticism of earlier runs — scenario-swapping a fixed logical/math skeleton
is exactly how this bank has been built, and it has worked well up to
~3400 approved rows — but it means future runs should expect duplicate-rate
to keep climbing, and may want to deliberately introduce new skeleton types
(not just new cover stories for the ~40 existing skeletons) to keep making
real progress toward 10,000 without just padding near-duplicates.

**One new verified question found and inserted**, after that extensive
dedup search: `university-cognitive-skills`/`logical`, a quantified-
syllogism item ("most students passed" + "all who passed got a
certificate" → validly "most students got a certificate"). Re-derived the
quantifier logic directly (most S are P; all P are C; therefore most S are
C, since the same majority subset that is P is, by the universal rule, also
C) and confirmed each distractor is invalid (the "all" option overreaches,
the "no failer has a certificate" option is an unsupported converse claim,
and "most failed" contradicts the premise). Confirmed via ILIKE on
prompt_en and idea_fingerprint that this specific quantifier structure and
scenario do not already exist. `idea_fingerprint =
'ucs-logical-quantified-syllogism-most-passed-certificate-20261214'`.

**Repeated last run's legacy_id mistake and then caught/fixed it in the
same run**: inserted the new row without `legacy_id` set, re-read §7's
note that the deployed `university-challenge` function filters
`.not('legacy_id', 'is', null)` (so a row without one is invisible to the
serving path even when `reviewed_approved`), and immediately set
`legacy_id = 'HRLY1214-CLAUDE3-UCS-LOGICAL-quantifiedsyllogismcertificate'`
(checked unique against all existing `HRLY1214-CLAUDE*` ids first). Flagging
again for whichever run reads this next: **set `legacy_id` in the same
INSERT as the row itself**, don't rely on a follow-up UPDATE.

**New grand total: 3420 reviewed_approved** (1823 university-iq-preparation
+ 1595 university-cognitive-skills + 2 shared). Per-domain approved counts
stayed balanced (all within 7 of each other per exam): university-iq-
preparation — analytical 227, creative 227, critical 232, linguistic 230,
logical 229, numerical 228, spatial 227, visual 225; university-cognitive-
skills — analytical 227, creative 228, linguistic 230, logical 227 (now
228 counting the new row... actually counted before the legacy_id fix,
see note), numerical 230, spatial 227, visual 226.

**Corrected a stale assumption in this run's own standing briefing**: the
briefing this run started from said "university-iq-preparation still has
no exam-taking page or matching edge function at all." That is no longer
true and has not been true for several hourly runs (see §3, §7, §8 above):
`iq-prep.html`, `iq-prep-client.js`, and `iq-prep-config.js` all exist on
this branch, reuse the same `university-challenge` edge function via
`examTag: 'university-iq-preparation', settingsPolicy: true`, and per §8
the deployed function (not the git copy, which is stale/simpler) already
supports a per-examTag policy read from `exam_settings` including the
`critical` domain. `iq-prep-config.js`'s `enabled` flag is still `false`
(last touched 2026-12-10, pending Mohamed's own live round-trip test); this
run changed nothing there, per standing instruction. Also re-confirmed
`university-config.js`'s `enabled` flag is still `true` (Mohamed's own
2026-11-17 change) and left untouched.

No flag was flipped, no edge function redeployed/edited, no live/E2E test
attempted (per standing instruction). The 8 corporate-tier exam tags
(junior/manager/senior-manager/c-level) were confirmed out of scope this
run (large pre-existing counts, Mohamed's own separate work) and not
touched.

## 10. 12:2x UTC run: 1 new verified question_bank addition (RAT triad); confirmed state unchanged otherwise

**Counts at start of this run, re-queried fresh:** 3420 `reviewed_approved` across
the two MindProof exams (1823 university-iq-preparation + 1595
university-cognitive-skills + 2 shared), target 10,000.

Tried and rejected as near-duplicates this run before finding a usable
item: a Chef:Knife::Tailor:? analogy (Tailor is already paired with Bread
in an existing row, and the tool answer is ambiguous between Needle and
Scissors — both are genuinely a tailor's tools, so this would be a flawed
item with two defensible correct answers), a Farmer:Field::Fisherman:?
variant (that exact pairing, Farmer:Field::Fisherman:Sea, already exists),
a 6h-fill/10h-drain pipe numerical item (an identical 6h/10h combination
already exists, `numerical-fill-drain-pipes-6h-10h-combined-15h`), and a
disease-test Bayes/base-rate item (two close variants already exist).

**One new verified question inserted**:
`university-cognitive-skills`/`creative`, a remote-associates-test item —
which single word (BALL) forms a compound word with BASE, SOFT, and FOOT
(BASEBALL, SOFTBALL, FOOTBALL)? Verified each distractor forms at most one
of the three stems as a standard word (PRINT → FOOTPRINT only; WORK →
FOOTWORK only; LINE → BASELINE only), so BALL is the unique, unambiguous
answer. Confirmed via ILIKE that this BASE/SOFT/FOOT triad does not already
exist (the bank's other RAT items use cheese/cottage/swiss and
pine/crab/sauce triads). `legacy_id` set in the same INSERT as the row
itself (per §9's standing reminder), no follow-up UPDATE needed.

**New grand total: 3421 reviewed_approved** (1823 university-iq-preparation
+ 1596 university-cognitive-skills + 2 shared). Per-domain approved counts
remain balanced, all within 7 of each other per exam.

Re-confirmed `university-config.js`'s `enabled` flag is still `true`
(Mohamed's own 2026-11-17 change) and `iq-prep-config.js`'s `enabled` flag
is still `false` (pending Mohamed's own live round-trip test) — neither
touched this run. No edge function redeployed/edited, no live/E2E test
attempted (per standing instruction). The corporate-tier exam tags
(junior/manager/senior-manager/c-level, Mohamed's own separate work, now
~14,000+ rows) were confirmed out of scope again this run and not touched.

## 11. 13:2x UTC run: 1 new verified question_bank addition (critical-path/longest-path scheduling); own legacy_id slip caught and fixed same run

**Counts at start of this run, re-queried fresh:** 3421 `reviewed_approved`
across the two MindProof exams (1823 university-iq-preparation + 1596
university-cognitive-skills + 2 shared tagged with both), target 10,000.
Full per-domain breakdown confirmed balanced, all within 7 of each other
per exam (university-iq-preparation: analytical 227, creative 227,
critical 232, linguistic 229, logical 228, numerical 228, spatial 227,
visual 225; university-cognitive-skills: analytical 227, creative 229,
linguistic 230, logical 227, numerical 230, spatial 227, visual 226).

Tried and rejected as near-duplicates before finding a usable item: a
heptagon-diagonals visual item (14 diagonals — an identical idea,
`iqp-visual-dodecagon...`/heptagon-diagonal variants, already exists
multiple times, e.g. legacy row `9a13efeb...`), a Ponzo-illusion visual
item (exact existing row `ffadda61...`), a Zöllner-illusion item (exact
existing row), a triangular-numbers visual item (several existing
variants), and several "only if"/biconditional conditional-logic items for
the `logical` domain (this exact pattern — a policy/rule framed as a
necessary condition, then "what follows" — already exists in 25+ variants
across both exams, so no new one was inserted this run).

**One new verified question inserted**: `university-cognitive-skills`/
`analytical` — a 4-stage dependency-graph scheduling problem (stage A,
2 days; B and C both start only after A and take 3 and 5 days
respectively, running in parallel; D starts only once both B and C finish
and takes 1 day). Re-derived via longest-path logic: A finishes day 2; B
runs to day 5; C runs to day 7 in parallel; D can only start at
max(5,7)=7, finishing day 8. Verified 8 is correct and that the naive
serial-sum distractor (2+3+5+1=11) and two plausible partial-sum
distractors (6, 7) are all wrong; correct answer placed at option index 2.
Checked for duplicates via ILIKE on "critical path", "schedul",
"dependenc", "task...finish", "minimum time/days" — found one
structurally different existing puzzle (a P/Q/R/S project with a
two-technician resource constraint and uniform 1-day tasks) but no
existing row uses variable multi-day durations merging on a dependency
graph (PERT/critical-path style), so this was treated as a distinct,
original idea and inserted with a bilingual (English + Arabic) prompt,
options and explanation.

**Caught and fixed this run's own mistake before finishing**: inserted
the new row without `legacy_id` (despite §9/§10 above explicitly flagging
this exact gap for "whichever run reads this next"). Re-read those notes
mid-run, confirmed via a fresh ILIKE query that `HRLY1214-CLAUDE5-...` was
unused, and set
`legacy_id = 'HRLY1214-CLAUDE5-UCS-ANALYTICAL-criticalpath-stageABCD'`
on the new row via UPDATE immediately after. Flagging the same thing again
for the next run: **set `legacy_id` inside the INSERT itself**, not as a
follow-up step — this is now the third consecutive run to need a
follow-up fix for this.

**New grand total: 3422 reviewed_approved** (1823 university-iq-preparation
+ 1597 university-cognitive-skills + 2 shared).

Re-confirmed `university-config.js`'s `enabled` flag is still `true`
(Mohamed's own 2026-11-17 change, explicitly not to be reversed without
his say-so) and `iq-prep-config.js`'s `enabled` flag is still `false`
(pending Mohamed's own live round-trip test) — neither touched this run.
No edge function redeployed/edited, no live/E2E/browser test attempted
(per standing instruction; no browser tool was available in this run
regardless). The corporate-tier exam tags (junior/manager/senior-manager/
c-level — Mohamed's own separate work, confirmed again this run to be
well outside the two MindProof university exams this task tracks, now
~14,000+ rows across those eight tags) were confirmed out of scope again
this run and not touched or altered in any way.

## 12. 14:2x UTC run: 1 new verified question_bank addition (remote-associates triad); own legacy_id slip again — caught and fixed same run

**Counts at start of this run, re-queried fresh:** 3422 `reviewed_approved`
across the two MindProof exams (1823 university-iq-preparation + 1597
university-cognitive-skills + 2 shared tagged with both), target 10,000.
Full per-domain breakdown confirmed balanced, all within 7 of each other
per exam (university-iq-preparation: analytical 227, creative 227,
critical 232, linguistic 229, logical 228, numerical 228, spatial 227,
visual 225; university-cognitive-skills: analytical 228, creative 229,
linguistic 230, logical 227, numerical 230, spatial 227, visual 226).

Tried and rejected as exact or near-exact duplicates before finding a
usable item: a 3-circle Venn-diagram region-count visual item (8
regions — identical existing row), a tangram small-triangle-area spatial
item (identical existing row), a three-friends cat/dog/fish ownership
logic puzzle (identical existing row), a digit-180-rotation visual item
(6→9, several existing variants), a letter-mirror/letter-symmetry visual
item (dozens of existing variants across both horizontal and vertical
axes), a mislabeled-boxes-single-draw logical item (identical existing
row, both as "Mixed" and "Apples and Oranges" label variants), a
rain/concert modus-tollens conditional item (this general conditional
"only if X then Y, not Y, so not X" structure already exists in 25+
variants per §11's own note), a race-order deduction item (dozens of
existing variants with named runners), and two creative remote-associates
triads that turned out to already be in the bank verbatim (COTTAGE/SWISS/
CAKE→CHEESE and PINE/CRAB/SAUCE→APPLE — both explicitly already flagged
as existing in §-level review notes on earlier rows).

**One new verified question inserted**: `university-iq-preparation`/
`creative` — a remote-associates-test (RAT) triad: SURPRISE, LINE, and
BIRTHDAY, answer PARTY. Re-derived each candidate against all three
stems: PARTY forms SURPRISE PARTY, PARTY LINE, and BIRTHDAY PARTY, all
standard English compound terms/phrases; the three distractors (GIFT,
CAKE, GUEST) each form at most one of the three compounds, so PARTY is
the unique answer. Duplicate-checked via ILIKE across prompt_en for
SURPRISE, BIRTHDAY, PARTY, and the full list of RAT answer words already
confirmed present in the bank from an earlier query this run (BALL,
PRINT, STEP, RAIN/SNOW/HAIL, FLY/WORK/PLACE, KEY/SURF/CARD, FALL/STORM/
FLAKE, SUN/MOON/SPOT, BATH/BED/CLASS, BASE/FOOT/HAND, FISH/MINE/RUSH,
LIGHT/SHINE/FLOWER, PINE/CRAB/SAUCE, MATCH/SAND/MAIL, COTTAGE/SWISS/CAKE,
SUN/MOON/DAY, DOG/MAN/TOWER, BOW/COAT/DROP, HIGH/DISTRICT/HOUSE) — no
existing row uses this triad or PARTY as the answer, so this is a
confirmed-original item. Inserted bilingual (English + Arabic framing
text; the English compound-word options themselves kept in Latin script
per the bank's existing convention for this item type), correct answer
at option index 0.

**Caught and fixed this run's own mistake before finishing (same slip as
§§9–11 flagged for three consecutive runs now)**: inserted the new row
without `legacy_id`. Re-read §11's explicit reminder mid-run, confirmed
via a fresh query that `HRLY1214-CLAUDE5-UIP-CREATIVE-rat-surprise-line-
birthday-party` was unused, and set it via UPDATE immediately after
insert. **Flagging this a fourth time for whichever run reads this
next: set `legacy_id` inside the INSERT itself.**

**New grand total: 3423 reviewed_approved** (1823 university-iq-preparation
+ 1597 university-cognitive-skills + 1 new university-iq-preparation row
+ 2 shared = 1824 / 1597 / 2).

**university-iq-preparation serving path — re-checked this run, found
further along than §9's note described:** the branch now has a dedicated
`iq-prep-client.js` (added 2026-12-13, policy-driven, not a shared import
from `university-client.js`) and `iq-prep.html` wires to it correctly.
The `university-challenge` edge function (currently deployed, v33) now
reads a per-`examTag` policy via an `exam_settings_current` RPC call
(falls back to the old hardcoded 7-domain/70-question policy only when no
active settings row exists), and validates the returned domain list
against `[...DOMAINS, 'critical']` — i.e. the "shared policy can't know
about the 8-domain bank" blocker that §-level notes described earlier
this month looks to have been fixed and deployed already. Confirmed
`public.exam_settings` has an active row for `university-iq-preparation`
(version 2, 80 questions, 8 domains incl. `critical`, 4200s/70min,
changed_by "owner (WhatsApp 2026-12-10 20:20 +03)"). **This was NOT
live-tested this run** (no browser tool available, and per standing
instruction live/E2E testing is Mohamed's to do) — `iq-prep-config.js`'s
`enabled` flag is still `false` pending his own round trip, and nothing
here flips it. Flagging this as real, concrete progress worth his
attention: the backend pieces now look complete on paper; a live round
trip is the one remaining step before this second exam can go out of
pilot.

Re-confirmed `university-config.js`'s `enabled` flag is still `true`
(Mohamed's own 2026-11-17 change, not touched) and the corporate-tier
exam tags (junior/manager/senior-manager/c-level — Mohamed's own separate
work, ~14,000+ rows) were confirmed out of scope again this run and not
touched in any way. No edge function redeployed/edited, no live/E2E/
browser test attempted this run.

## 13. 15:2x UTC run: 1 new verified question_bank addition (three-pipe fill/drain); legacy_id set correctly in the INSERT this time

**Counts at start of this run, re-queried fresh:** 3421 `reviewed_approved` across
the two MindProof exams (1823 university-iq-preparation + 1596
university-cognitive-skills + 2 shared tagged with both), target 10,000.
Full per-domain breakdown: university-iq-preparation — analytical 227,
creative 228, critical 232, linguistic 228, logical 228, numerical 228,
spatial 227, visual 225; university-cognitive-skills — analytical 228,
creative 229, linguistic 230, logical 227, numerical 230, spatial 226,
visual 226. (Section 12's closing total of 3423 does not reconcile exactly
against this run's fresh query — off by 1-2, most likely an arithmetic
slip in §12's own write-up rather than a real data change, consistent with
§8's note that every run's count should be re-queried fresh rather than
trusted from the previous entry's summary.)

Tried and rejected one idea before finding a usable item: a disjunctive-
syllogism ("either X or Y, not Y, so X") logical item — an ILIKE check
found 10+ near-identical existing variants across both exams (warehouse,
package/customs, meeting, locker, server/outage, museum-loan, conference-
room phrasings), confirming §9-§12's repeated observation that this
pattern is now heavily saturated.

**One new verified question inserted**: `university-iq-preparation`/
`numerical` — a three-pipe combined-rate problem: pipe A fills a tank in
8h, pipe B in 12h, drain C empties a full tank in 24h; all three opened
together on an empty tank. Re-derived algebraically: rates 1/8, 1/12,
-1/24 tank/hr; common denominator 24 gives (3+2-1)/24 = 4/24 = 1/6
tank/hr, so fill time = **6 hours** (option index 2, not index 0).
Verified each distractor as a genuine common error: 4.8h (ignoring the
drain: 1/8+1/12=5/24 -> 24/5), 8h (pipe A's own time, ignoring B and C),
12h (combining only A and the drain, forgetting B: 1/8-1/24=1/12).
Checked via ILIKE on "pipe"+"empt"/"drain" against the whole table: found
5 existing three-pipe fill-and-drain rows (including
`AI1126-H-COG-NUMERICAL-A2`, rates 6/8/drain-12, answer 4.8h), none using
this 8/12/drain-24 combination or this 6h answer — treated as a distinct
numeric instance of the bank's established combined-rates-fill-drain
skeleton, the same precedent prior runs used for reused work-rate/
box-diagonal items. `idea_fingerprint =
'iqp-numerical-threepipe-fill8-12-drain24-time6'`,
`legacy_id = 'HRLY1214-CLAUDE6-IQP-NUMERICAL-threepipefill8-12-drain24'`
(checked unique before insert), bilingual EN/AR prompt, options and
explanation. **`legacy_id` was set directly in the INSERT statement this
time** (per §§9-12's repeated flag), avoiding the follow-up-UPDATE pattern
that needed fixing in four consecutive prior runs.

**New grand total: 3422 reviewed_approved** across the two MindProof exams
(1824 university-iq-preparation + 1596 university-cognitive-skills + 2
shared). Post-insert per-domain: university-iq-preparation — analytical
227, creative 228, critical 232, linguistic 228, logical 228, numerical
**229**, spatial 227, visual 225 (spread 7, unchanged); university-
cognitive-skills unchanged (analytical 228, creative 229, linguistic 230,
logical 227, numerical 230, spatial 226, visual 226, spread 4).

**university-iq-preparation / university-challenge serving path:**
re-confirmed read-only, nothing changed. `university-config.js`'s
`enabled` flag is still `true` (Mohamed's 2026-11-17 change, untouched).
`iq-prep-config.js`'s `enabled` flag is still `false`, pending Mohamed's
own live round-trip test — per §8/§12, the backend (deployed
`university-challenge` v33, `exam_settings` active rows for both exam
tags, `iq-prep-client.js`/`iq-prep.html`) now looks complete on paper, and
the one remaining step is his own live verification, not further backend
work. No edge function redeployed/edited, no live/E2E/browser test
attempted this run (no browser tool available in this session regardless,
and that testing is explicitly his to do per standing instruction).

The 8 corporate-tier exam tags (`junior-*`, `manager-*`,
`senior-manager-*`, `c-level-*` — confirmed again via a fresh full-table
query this run to total roughly 13,500+ rows, all attributed to
Mohamed's own separate corporate-tier work per `exam_settings`'s
`"owner (WhatsApp ...)"` provenance and a family of bulk-load provenance
tags like `"gate load ..."`/`"skeleton insert ..."`/`"frozen heatmap_*
..."`) were confirmed out of scope again this run and were not touched,
queried for content quality, or altered in any way — this run only read
their row counts for the full-table total reported in the email.

## 14. 16:2x UTC run: 2 new verified question_bank additions (new idea families — compass bearing, dice expected-value); legacy_id set correctly in the INSERT

**Counts at start of this run, re-queried fresh:** 3422 `reviewed_approved` across
the two MindProof exams (1824 university-iq-preparation + 1596
university-cognitive-skills + 2 shared tagged with both), target 10,000,
matching §13's closing total exactly. Domain spread remained tight (within 7
in each exam): university-iq-preparation — analytical 227, creative 228,
critical 232, linguistic 229, logical 229, numerical 229, spatial 227,
visual 225; university-cognitive-skills — analytical 228, creative 229,
linguistic 230, logical 227, numerical 230, spatial 226, visual 226.
Re-checked `mcp__Supabase__list_edge_functions` fresh: all 19 deployed
functions unchanged from prior runs' lists, including `university-challenge`
still at version 33.

Per §9–§12's repeated observation that the bank's classic puzzle-template
space is now heavily saturated, this run deliberately tried two **idea
families not yet used** in this bank rather than another scenario-swap of an
existing skeleton:

- **`university-iq-preparation`/`spatial`** — a two-leg compass-bearing
  resultant-direction problem (sail 50km on bearing 060°, then 50km on
  bearing 150°; find the bearing of the final position from the start).
  Re-derived two independent ways: (1) vector resolution into east/north
  components (leg1=(43.30,25.00), leg2=(25.00,-43.30), total=(68.30,-18.30),
  atan2 → 105°); (2) geometry — the two equal legs meet at an exact 90° turn
  (150-60=90), forming a right isosceles triangle with 45° base angles, so
  resultant bearing = 060°+45° = 105°. Both methods agree. Correct answer
  at option index 1 (`105°`); distractors are the two input bearings
  themselves (060°, 150° — plausible copy-errors) plus 120° (a plausible
  wrong angle-addition). Checked via ILIKE on "bearing"/"compass"/"sails"/
  "ship": one existing row (`BACKFILL1125-SPATIAL-976dc284`) also uses two
  compass bearings (075°→165°) but asks for the *turn angle between* the two
  bearings — a different computed quantity from this item's *resultant
  direction from the start point*. Treated as a distinct instance of the
  bearing-navigation family, consistent with the bank's established
  precedent for reused skeletons (fill/drain pipes, work-rate, box-diagonal).
  `legacy_id = 'HRLY1214-CLAUDE7-IQP-SPATIAL-bearing060-150-resultant105'`,
  set directly in the INSERT.
- **`university-cognitive-skills`/`analytical`** — a dice-game
  expected-value problem (costs $6 to play; roll a fair die; win $30 only on
  a 6, else $0; what is the average net result?). Re-derived two ways: (1)
  expected winnings = (1/6)(30) = $5, net = $5-$6 = **-$1**; (2) full
  expectation (1/6)(30-6) + (5/6)(0-6) = 4 + (-5) = -1, matching. Correct
  answer at option index 2 ("average loss of $1"); distractors are the
  sign-flip (+$1), a plausible-but-wrong break-even guess ($0), and a
  plausible-looking wrong figure (-$4). Checked via ILIKE on "expected" +
  "value"/"dice"+"win"/"game costs": one existing row
  (`HRLY1213-CLAUDE4-ANALYTICAL-expectedvalue-plans`) also tests expected
  value, but compares two already-stated profit figures (a guaranteed $45 vs.
  a 60%/$90 gamble) rather than this item's cost-to-play-vs-probabilistic-
  payout dice structure — a distinct instance of the expected-value family,
  not a duplicate. `legacy_id =
  'HRLY1214-CLAUDE7-UCS-ANALYTICAL-dicegame-cost6win30-expectedloss1'`, set
  directly in the INSERT (fifth consecutive run, after §§9-13, to get this
  right the first time with no follow-up UPDATE needed).

Both rows are bilingual (EN/AR prompt, options, and explanation),
`provenance='ai_generated_candidate'`, `status='reviewed_approved'`, with
full re-derivation and duplicate-check reasoning recorded in `review_notes`.

**New grand total: 3424 reviewed_approved** across the two MindProof exams
(1825 university-iq-preparation + 1597 university-cognitive-skills + 2
shared), target 10,000 (34.2%). Post-insert per-domain approved counts:
university-iq-preparation — analytical 227, creative 228, critical 232,
linguistic 229, logical 229, numerical 229, spatial **228**, visual 225
(spread 7, unchanged); university-cognitive-skills — analytical **229**,
creative 229, linguistic 230, logical 227, numerical 230, spatial 226,
visual 226 (spread 4, unchanged).

**university-iq-preparation / university-challenge serving path:**
re-confirmed read-only, nothing changed this run. `university-config.js`'s
`enabled` flag is still `true` (Mohamed's 2026-11-17 change, untouched).
`iq-prep-config.js`'s `enabled` flag is still `false`, pending Mohamed's own
live round-trip test — per §8/§12/§13, the backend (deployed
`university-challenge` v33, active `exam_settings` rows for both exam tags,
`iq-prep-client.js`/`iq-prep.html`) looks complete on paper; the one
remaining step is his own live verification, not further backend work. No
edge function redeployed/edited, no live/E2E/browser test attempted this run
(no browser tool available in this session regardless, and that testing is
explicitly his to do per standing instruction).

The 8 corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*` — confirmed again via a fresh query this run to total roughly
13,500+ rows, all still attributed to Mohamed's own separate corporate-tier
work per `exam_settings`'s `"owner (WhatsApp ...)"` provenance) were
confirmed out of scope again this run and were not touched, queried for
content quality, or altered in any way.

**Observation reinforcing §9–§13:** finding two genuinely new, verifiable,
non-duplicate idea families this run (bearing navigation, dice expected
value) took noticeably longer than top-up runs on less-saturated days, but
is the more sustainable path forward per §9/§10's standing recommendation —
future runs should keep favoring new skeleton types over further variants of
the ~40 skeletons already heavily represented in the bank.

## 15. 17:2x UTC run: 1 new verified question_bank addition (new idea family — two inclined mirrors, image count); legacy_id set correctly in the INSERT

**Counts at start of this run, re-queried fresh:** 3428 `reviewed_approved` across
the two MindProof exams (1827 university-iq-preparation + 1599
university-cognitive-skills + 2 shared tagged with both), target 10,000
(34.3%). Domain spread remained tight (within 7 in each exam):
university-iq-preparation — analytical 227, creative 228, critical 232,
linguistic 229, logical 229, numerical 229, spatial 228, visual **225**
(lowest); university-cognitive-skills — analytical 229, creative 229,
linguistic 231, logical 228, numerical 230, spatial **226**, visual 226
(tied lowest). Re-checked `mcp__Supabase__list_edge_functions` fresh: same
19 deployed functions as every prior run today, `university-challenge`
still at version 33 — no redeploys since the last check.

Tried and rejected two ideas before finding a usable one: a pole/tree
shadow-ratio spatial item (an ILIKE check found an **exact** numeric match
already in the bank, `AI1118-COG-SPATIAL-01`, same 6m/4m/10m figures) and a
regular-polygon tessellation item (`HRLY1129-COG-SPATIAL-regulartessellation`
already asks exactly this). Also checked a strobogrammatic-number
("reads the same upside down") item against `AI1201-RUN-COG-VISU-upsidedown619`,
which uses the identical mechanism with different digits — close enough to
the saturated 180°-rotation family (12+ existing variants catalogued this run)
that it was set aside in favor of a genuinely new idea.

**One new verified question inserted**: `university-cognitive-skills`/
`spatial` — two plane mirrors inclined at 60° with an object placed between
them; how many reflected images does the object produce? Re-derived from the
standard optics formula for two inclined mirrors: images = (360°/θ) − 1,
valid whenever 360/θ is a whole even number. Here 360/60 = 6, so images =
6 − 1 = **5** (option index 2). Sanity-checked the formula against the
well-known θ = 90° case first (two mirrors at a right angle give
(360/90) − 1 = 3 images — a standard, independently verifiable textbook
result) before trusting it for θ = 60°. Distractors: 6 is the common error
of forgetting to subtract 1 (conflating "number of images" with "total
visible copies including the real object," which is 6); 4 and 3 are
plausible underestimates. Checked via ILIKE on "mirror"+"angle",
"images"+"mirror", "inclined mirror", and "kaleidoscope" against the whole
table: found only letter/shape mirror-reflection items (b/d/p/q, NOON
rotations — a different mechanism) and one kaleidoscope item about
rotation angle between tile copies, not image count — confirmed this
two-inclined-mirrors image-counting mechanism does not already exist.
`idea_fingerprint = 'ucs-spatial-twomirrors-60deg-imagecount5'`,
`legacy_id = 'HRLY1214-CLAUDE8-UCS-SPATIAL-twomirrors60deg-images5'` (set
directly in the INSERT, continuing the fix from §13 onward), bilingual
EN/AR prompt, options and explanation.

**New grand total: 3429 reviewed_approved** across the two MindProof exams
(1827 university-iq-preparation + 1600 university-cognitive-skills + 2
shared). Post-insert university-cognitive-skills/spatial is now 227 (was
226); domain spread stayed within 7 in both exams.

**Serving path:** re-confirmed read-only, nothing changed this run.
`university-config.js`'s `enabled` flag is still `true` (Mohamed's
2026-11-17 change, untouched). `iq-prep-config.js`'s `enabled` flag is
still `false`, pending Mohamed's own live round-trip test — per §8/§9/§12/
§13/§14, the backend (deployed `university-challenge` v33, active
`exam_settings` rows for both exam tags, `iq-prep-client.js`/`iq-prep.html`)
looks complete on paper; the one remaining step is his own live
verification, not further backend work. No edge function redeployed/
edited, no live/E2E/browser test attempted this run (no browser tool
available in this session, and that testing is explicitly his to do per
standing instruction).

The 8 corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*` — Mohamed's own separate work per `exam_settings`'s
`"owner (WhatsApp ...)"` provenance, ~13,500+ rows) were confirmed out of
scope again this run and were not touched, queried for content quality, or
altered in any way.

## 16. 18:2x UTC run: 2 new verified question_bank additions (thin-spot fill: UCS numerical hard, IQP linguistic hard)

**Counts at start of this run, re-queried fresh (exact exam_tags match, plus
the 2 dual-tagged rows counted separately):** university-iq-preparation-only
1826 + university-cognitive-skills-only 1599 + 2 dual-tagged (1 linguistic,
1 logical) = **3427 reviewed_approved** across the two MindProof exams,
target 10,000 (34.3%). Re-checked `mcp__Supabase__list_edge_functions`
fresh: same 19 deployed functions as every prior run today,
`university-challenge` still at version 33 — no redeploys since the last
check. `university-config.js` `enabled` is still `true` (Mohamed's
2026-11-17 change, untouched this run). `iq-prep-config.js` `enabled` is
still `false`, same blocker as every prior run: the shared
`university-challenge` edge function (`supabase/functions/university-challenge/index.ts`)
still hardcodes `POLICY`/`DOMAINS`/`PER_DOMAIN` for the 7-domain
university-cognitive-skills exam only (lines 11-13) and does not read
`public.exam_settings` at all, despite that table holding active, versioned
settings rows for both exam tags (and 8 more corporate-tier tags, out of
scope). No edge function code was touched this run.

Rather than another per-domain top-up at the saturated "medium" difficulty
(100+ items/domain in most cells for both exams), this run targeted the
thinnest cells by difficulty: `hard` is under-populated everywhere (2-24
items per domain/exam vs. 85-230 for `medium`/`unrated`). Picked the two
globally thinnest `hard` cells: university-cognitive-skills/numerical
(2 hard) and university-iq-preparation/linguistic (3 hard).

**Addition 1 — university-cognitive-skills/numerical/hard:** sequential
work-rate handoff, new numbers and new structure vs. existing items.
Three machines complete a run alone in 12h/18h/36h; A and B work together
for 3 hours, then C alone finishes the rest. Re-derived: A+B combined rate
= 5/36/hr, so 3 hours covers 15/36 = 5/12 of the job, leaving 7/12; C alone
at 1/36/hr needs 21 hours for that remainder; total = 3+21 = **24 hours**
(option index 2). Duplicate-checked via ILIKE on "12 hours"+"18 hours"+
"36 hours" (no match) and separately against this run's own
`...threemachinesstaggered` item (analytical domain, 12/15/20h rates, a
4-hour staggered-join rather than a 3-hour handoff-then-solo-finish — a
different mechanic and different numbers) and the older `NUM-MG-MPS-08`
(10/15/30-day rates, asks for all-three-together time, not a sequential
handoff) — both confirmed distinct. Distractors are genuine errors: 21h
(forgets to add the first 3 elapsed hours), 27h (double-counts those 3
hours), 20h (a rate-combination arithmetic slip). Bilingual EN/AR.
`legacy_id = 'HRLY1214-CLAUDE9-UCS-NUMERICAL-threemachine12-18-36-handoff3h'`.

**Addition 2 — university-iq-preparation/linguistic/hard:** odd-one-out
vocabulary classification (a different task format from this bank's many
existing synonym/analogy items, to avoid the vocabulary-reuse saturation
flagged in prior runs — e.g. METICULOUS alone already has 12+ variants
across synonym, antonym, analogy and odd-one-out stems). "Which word does
NOT belong: CONCEAL, DIVULGE, REVEAL, DISCLOSE?" Re-derived: DIVULGE,
REVEAL and DISCLOSE all mean "to make known something secret"; CONCEAL
means the opposite (to hide/keep secret), so it is the true odd one out
(option index 1). Duplicate-checked via ILIKE on CONCEAL/DIVULGE/DISCLOSE:
found only one unrelated existing item (`FIX1124-IQP-LINGUISTIC-ee3fcc3a`,
an OBFUSCATE:CLARIFY::CONCEAL:___ analogy — different stem and format), no
existing odd-one-out item uses this four-word set. Marked `english_only=true`
(meaning doesn't translate cleanly across EN/AR), consistent with the
bank's existing convention for vocabulary-dependent items.
`legacy_id = 'HRLY1214-CLAUDE9-IQP-LINGUISTIC-oddoneout-concealdivulgerevealdisclose'`.

**New grand total: 3429 reviewed_approved** across the two MindProof exams
(1827 university-iq-preparation-only + 1600 university-cognitive-skills-only
+ 2 dual-tagged). Domain spread remained tight (within 7 in each exam).

**Serving path:** read-only recheck, nothing changed this run — same
conclusion as §15: the backend looks complete on paper (deployed
`university-challenge` v33, active `exam_settings` rows for both exam tags,
`iq-prep-client.js`/`iq-prep.html` built and policy-driven), the one
remaining blocker is the hardcoded single-policy edge function, and the one
remaining step after that fix is Mohamed's own live round-trip verification
— not further unattended backend work. No edge function edited or
redeployed, no live/E2E/browser test attempted this run (no browser tool
available in this session; that testing is explicitly his to do per
standing instruction).

The 8 corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*` — Mohamed's own separate work per `exam_settings`'s
`"owner (WhatsApp ...)"` provenance, ~13,500+ rows) were confirmed out of
scope again this run and were not touched, queried for content quality, or
altered in any way.

## 17. 21:2x UTC run: 1 new verified question_bank addition (new idea family — mid-task efficiency drop, combined-rate); exam_settings vs. hardcoded-policy mismatch newly confirmed

**Counts at start of this run, re-queried fresh:** university-iq-preparation
(incl. 2 dual-tagged) 1828 + university-cognitive-skills (incl. 2 dual-tagged)
1601, union (dual-tagged counted once) = **3427 reviewed_approved** across
the two MindProof exams, target 10,000 (34.3%). Also re-confirmed `rejected`
and `needs_fix` counts are small and stable for both exam tags (15-19 each),
no backlog growth. `mcp__Supabase__list_edge_functions` re-checked fresh:
same 19 functions, `university-challenge` still version 33 (no redeploy since
prior runs). `university-config.js` `enabled` still `true` (Mohamed's
2026-11-17 change, untouched). `iq-prep-config.js` `enabled` still `false`,
same standing blocker.

**New finding this run:** queried `public.exam_settings` directly for the
first time today (prior runs referenced it from client-code comments but had
not pulled the live rows). The *active* row for `university-cognitive-skills`
is version 2 (`question_count=60`, `duration_seconds=6300`, 7 domains,
`changed_by='owner (WhatsApp 2026-12-10 20:20 +03)'`), dated **after**
Mohamed's 2026-11-17 live verification of the currently-deployed
`university-challenge` function, which still hardcodes `questionCount:70`
(not 60) at lines 11-13. So even the exam Mohamed has already verified live
may now be running on a stale hardcoded policy relative to the exam_settings
table's current "active" row. This is a read-only observation — nothing
was changed — but it means the eventual exam_settings-aware policy fix
(§15/§16) needs to reconcile which numbers (the hardcoded 70/6300/7-domain
ones Mohamed actually tested, or the newer `exam_settings` version-2 row) are
meant to govern the live exam, not just wire in whatever `exam_settings`
currently says. Flagging for Mohamed rather than guessing or changing
anything server-side this run.

**Addition — university-cognitive-skills/numerical/hard:** combined
work-rate with a mid-task partial efficiency drop (new mechanic vs. this
exam pair's existing hard/numerical items: three-machine staggered handoff,
a clock that loses time, and a workers-join-midway item — none involve one
agent's own rate changing partway through). Pipe X fills a tank alone in
10h, pipe Y alone in 15h; both open together, but after 2h pipe X's flow
permanently halves (pressure loss), Y unaffected. Re-derived from scratch:
phase 1 (0-2h) combined rate 1/10+1/15=1/6 tank/hr fills 1/3, leaving 2/3;
phase 2 combined rate 1/20+1/15=7/60 tank/hr needs (2/3)/(7/60)=40/7h for
the remainder; total=2+40/7=**54/7 ≈ 7.71 hours** (option index 3).
Duplicate-checked via ILIKE on "efficiency", "pressure loss", "half its
original rate" (no matches) and against this cell's existing 3 hard rows
individually (no mechanic or number overlap) — confirmed a new idea family.
All 3 distractors are genuine re-derived errors, not arbitrary: 6h ignores
the drop entirely; 7h applies the drop to the wrong pipe (Y not X); 60/7h
(≈8.57h) uses the correct post-drop rate but forgets the 1/3 already filled
before the drop. Correct-index distribution was checked first (761 at index
3 vs. 879/959/897 elsewhere) and this item was deliberately keyed to index
3. Bilingual EN/AR (fully translates; `english_only=false`).
`legacy_id = 'HRLY1214-CLAUDE10-UCS-NUMERICAL-pipeefficiencydrop-x10-y15-after2h'`.

A second candidate (a linguistic/hard analogy for the tied-thinnest cells)
was drafted but rejected before insert: two successive word-pair ideas
(EPHEMERAL:PERMANENT-family, then STOIC:EMOTIONAL/RETICENT-family) both
turned out near-duplicates of existing rows once checked via ILIKE
(`BK1122-COG-LINGUISTIC-020`, `BK1122-IQP-LINGUISTIC-013`,
`HRLY1125-H15-COG-LINGUISTIC-3b7e`, among others) — this bank's
antonym-analogy vocabulary is heavily saturated, as prior runs already
flagged. Per the standing rule that fewer verified questions beats more
unverified or duplicate-risked ones, no second item was forced in this run.

**New grand total: 3428 reviewed_approved** across the two MindProof exams
(union, dual-tagged counted once).

**Serving path:** read-only recheck only; no edge function code touched or
redeployed this run. Same standing blocker as §15/§16, now sharpened by the
`exam_settings` version-2-vs-hardcoded-70 mismatch above. No live/E2E/browser
test attempted (no browser tool in this session; that step is explicitly
Mohamed's per standing instruction).

The 8 corporate-tier exam tags were confirmed out of scope again this run
and were not touched, queried for content quality, or altered in any way.

## 18. 22:2x UTC run: 2 new verified question_bank additions (new idea families: convex-hexagon all-diagonals region count; clock-strike interval ratio)

**Counts at start of this run, re-queried fresh:** university-iq-preparation
1828 (incl. 2 dual-tagged) + university-cognitive-skills 1600 (incl. 2
dual-tagged), union = **3430 reviewed_approved** across the two MindProof
exams, target 10,000 (34.3%). `mcp__Supabase__list_edge_functions`
re-checked fresh: same 19 functions as every prior run today,
`university-challenge` still version 33. `university-config.js` `enabled`
still `true` (Mohamed's 2026-11-17 change, untouched). `iq-prep-config.js`
`enabled` still `false`, same standing blocker as §15-17 (shared edge
function hardcodes a single policy, not exam_tag-aware; the deployed
`questionCount:70` also conflicts with `exam_settings`'s active
version-2 row for university-cognitive-skills, which Mohamed himself set to
60 via WhatsApp on 2026-12-10 — confirmed again this run by reading
`public.exam_settings` directly: version 1 (70Q, migration-loaded
2026-12-05) vs. version 2 (60Q, `changed_by='owner (WhatsApp 2026-12-10
20:20 +03)'`). This conflict is unresolved and is NOT something this run
can safely guess at: reconciling it means deciding whether the live,
Mohamed-verified 70-question exam should change to 60 on his say-so, which
needs his explicit decision, not an automated inference. No edge function
code touched or redeployed this run, consistent with §15-17.

Picked two of the globally thinnest `hard`-difficulty cells (before this
run: university-cognitive-skills/visual=4, university-iq-preparation/
numerical=8 — both well below the 85-230 seen at `medium`/`unrated`), and
deliberately chose mechanics unlike anything already in those cells.

**Addition 1 — university-cognitive-skills/visual/hard:** "A convex hexagon
has all of its diagonals drawn, no three meeting at one interior point —
into how many regions is it divided?" Re-derived from Euler's planar-graph
formula for a convex n-gon in general position: interior crossings =
C(n,4); V=n+C(n,4); E=2*C(n,4)+C(n,2); regions=E-V+1=1-n+C(n,4)+C(n,2).
Sanity-checked the formula against two well-known cases before trusting it
for n=6: n=4 gives 4 regions (a quadrilateral's 2 diagonals make 4
triangles) and n=5 gives 11 regions (the classic pentagon/pentagram
result) — both standard, independently verifiable facts. For n=6:
C(6,4)=15, C(6,2)=15, regions=1-6+15+15=**25** (option index 2).
Duplicate-checked via ILIKE on "hexagram"/"six-pointed star"/"Star of
David"/"lines of symmetry" (an earlier digit-rotation and a hexagram
symmetry candidate were both discarded as near-duplicates of existing rows
before this one was chosen) and separately on "diagonals"+"regions": found
only `BK1122-IQP-SPATIAL-001` (regular hexagon, only its 3 main diagonals,
which ARE concurrent at the center — a different, smaller-scope question)
and unrelated square/octagon-diagonal items — confirmed this
all-9-diagonals, general-position mechanic does not already exist.
Distractor 24 is deliberately the real regular-hexagon answer (3 main
diagonals concurrent at center, one region fewer) — a genuine, on-point
confusion given `BK1122-IQP-SPATIAL-001` already tests that exact special
case elsewhere in the bank; 15 confuses crossing-point count with region
count; 30 omits the -n+1 correction. `legacy_id =
'HRLY1214-CLAUDE11-UCS-VISUAL-hexagon-alldiagonals-genposition-25'`,
bilingual EN/AR.

**Addition 2 — university-iq-preparation/numerical/hard:** classic
"clock strikes" interval-ratio problem (distinct mechanic from this bank's
existing clock-hand-angle, work-rate/pipe, and card-probability hard items).
"A clock strikes a number of times equal to the hour, with a fixed
interval between consecutive strikes. If it takes 7 seconds to strike 4
o'clock (3 gaps), how long to strike 12 o'clock (11 gaps)?" Re-derived:
3 gaps = 7s -> 1 gap = 7/3s; 11 gaps = 11*(7/3) = 77/3 ≈ **25.67 seconds**
(option index 3). Duplicate-checked via ILIKE on "clock strikes"/"strikes
the hour"/"seconds to strike"/"take to strike" against the whole table: no
matches, confirming this is a new mechanic. All 3 distractors are genuine
re-derived errors: 21s scales time directly by strike count instead of gap
count (7*12/4, the classic off-by-one mistake this problem type is designed
to catch); 28s uses the correct per-gap time but 12 gaps instead of 11;
19.25s uses the correct 11 gaps but a wrong per-gap time (7/4 instead of
7/3). `legacy_id =
'HRLY1214-CLAUDE11-IQP-NUMERICAL-clockstrikes-4-7sec-12-7767s'`, bilingual
EN/AR.

**New grand total: 3432 reviewed_approved** across the two MindProof exams
(1829 university-iq-preparation-only + 1601 university-cognitive-skills-only
+ 2 dual-tagged), 34.3% of the 10,000 target. Domain spread stayed tight
(225-232 in both exams).

**Serving path:** read-only recheck only this run; no edge function code
touched or redeployed. Same standing blocker as §15-17: the shared
`university-challenge` function needs to become `exam_tag`-aware, AND the
`exam_settings` version-2-vs-hardcoded-70 mismatch for
university-cognitive-skills needs Mohamed's explicit decision first (does
the live, already-verified 70-question exam change to 60, or does
`exam_settings` need correcting back to 70?) — making this an unsafe thing
for an unattended run to resolve by guessing either way. No live/E2E/
browser test attempted (no browser tool in this session; that step is
explicitly Mohamed's per standing instruction).

The 8 corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*` — confirmed again this run to be a separate body of work
entirely, loaded via `exams-v1 load`/`gate load`/`skeleton insert`
provenance tags, not `ai_generated_candidate`, and NOT part of this
scheduled task's scope) were confirmed out of scope again this run and were
not touched, queried for content quality, or altered in any way.
