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
