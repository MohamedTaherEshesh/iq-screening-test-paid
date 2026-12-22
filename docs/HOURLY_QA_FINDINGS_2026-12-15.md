# Hourly QA / question_bank growth findings — 2026-12-15

## 1. 00:2x UTC run: 2 new verified question_bank additions (new idea families: stars-and-bars weak-composition pastry-box distribution; anagram fruit-vs-vegetable classification)

**Counts at start of this run, re-queried fresh:** university-iq-preparation
1829 (incl. 2 dual-tagged with university-cognitive-skills) + university-cognitive-skills
1601 (incl. same 2 dual-tagged), union = **3432 reviewed_approved** across the
two MindProof exams, target 10,000 (34.3%). `mcp__Supabase__list_edge_functions`
re-checked fresh: same 19 functions as every prior run, `university-challenge`
still version 33 (now observed at version 33, unchanged). `university-config.js`
`enabled` confirmed still `true` (Mohamed's 2026-11-17 decision, documented in
the file's own header comment, untouched this run). `iq-prep-config.js` was not
found to exist as a separate file this run (only `university-config.js`,
`university-client.js`, `university.html` exist) -- university-iq-preparation
still has no dedicated config/exam page/edge function of its own, consistent
with every prior run's findings.

`public.exam_settings` re-read directly this run, standing conflict confirmed
unchanged: university-cognitive-skills has TWO active=true rows -- version 1
(70Q, migration-loaded) and version 2 (60Q, `changed_by='owner (WhatsApp
2026-12-10 20:20 +03)'`) -- while the deployed, Mohamed-verified
`university-challenge` function is understood from prior runs' notes to serve
a hardcoded 70-question policy. This mismatch is NOT something this run
attempted to resolve or guess at: it requires Mohamed's explicit decision
(does the live, already-verified 70-question exam change to 60, or does
`exam_settings` need correcting back to a single active 70 row?), consistent
with every prior run since it was first flagged.

Picked two of the globally thinnest `hard`-difficulty cells this run
(before this run: university-cognitive-skills/numerical=4,
university-iq-preparation/linguistic=4 -- both well below the 85-230 typical
at `medium`/`unrated`), and -- after extensive duplicate-exhaustion on several
discarded candidate ideas (a 3-leg average-speed/harmonic-mean variant, a
compound-interest-rate-from-two-amounts variant, a remainder-of-7^100-mod-5
variant, a FRUGAL-degree-analogy variant, a bibliophile/oenophile word-root
variant, and a single-word anagram-recognition variant -- all found to be
near-duplicates of existing rows via ILIKE checks and discarded before
insert) -- landed on two genuinely distinct mechanics.

**Addition 1 — university-cognitive-skills/numerical/hard:** "A vendor has 3
identical boxes of pastries to distribute among 4 different food trucks. Any
food truck may receive zero, one, two, or all three boxes. In how many
different ways can the 3 identical boxes be distributed among the 4 food
trucks?" Re-derived via stars-and-bars for weak compositions (no per-bin
lower bound): distributing n identical items into k distinct bins has
C(n+k-1,k-1) solutions. Hand-verified the formula on a small case first
(n=2,k=2 -> C(3,1)=3: the three outcomes (0,2),(1,1),(2,0) enumerated by
hand) before trusting it for n=3,k=4: C(6,3)=**20** (option index 1).
Duplicate-checked via ILIKE on "identical balls/boxes", "distinct boxes",
"ways can...distributed", and "stars and bars": found only
`HRLY1209R2-IQP-ANALYTICAL-starsandbars`, which is the "every student gets
at least 1" strong-composition case (a different binomial, C(n-1,k-1)) --
confirmed the zero-allowed weak-composition case does not already exist.
Distractors are genuine derivation errors: 15=C(6,2) (k and k-1 swapped);
24=4x3x2 (wrongly treats the 3 boxes as distinguishable and ordered);
35=C(7,3) (off-by-one in the n+k-1 term). `legacy_id =
'HRLY1215-CLAUDE1-UCS-NUMERICAL-starsbars-3boxes4trucks-weakcomposition'`,
bilingual EN/AR.

**Addition 2 — university-iq-preparation/linguistic/hard:** anagram +
category-classification task: four scrambled strings (YRRCHE, RAEP, RACTRO,
NELOM), three of which unscramble to a fruit and one to a vegetable; asks
which is the vegetable. Re-derived letter-by-letter: YRRCHE = exact letter
multiset of CHERRY (fruit); RAEP = exact letter multiset of PEAR (fruit);
NELOM = exact letter multiset of MELON (fruit); RACTRO = exact letter
multiset of CARROT (vegetable) -- confirmed as the odd one out, answer
index 2. Duplicate-checked via ILIKE on "anagram", "scrambled", "unscramble"
and the literal strings: found two existing anagram items
(`HRLY1213-CLAUDE2-LINGUISTIC-anagram-master-stream` and
`HRLY1208-COG-LINGUISTIC-anag1`), but both are single-word
anagram-*recognition* tasks ("which word is an anagram of X"), a different
task structure from this multi-anagram category-*classification* task --
confirmed this is a distinct idea, not a near-duplicate. `legacy_id =
'HRLY1215-CLAUDE2-IQP-LINGUISTIC-anagramcategory-fruitvsvegetable'`,
bilingual EN/AR (scrambled strings kept in Latin letters in both language
versions, since they are literal letter puzzles).

**New grand total: 3434 reviewed_approved** across the two MindProof exams
(1830 university-iq-preparation-only + 1602 university-cognitive-skills-only
+ 2 dual-tagged), 34.3% of the 10,000 target. Domain spread stayed tight in
both exams.

**Serving path:** read-only recheck only this run; no edge function code
touched or redeployed. Same standing blockers as all prior runs: (1) the
shared `university-challenge` function is not `exam_tag`-aware, so
university-iq-preparation still has no working exam-taking path of its own;
(2) the `exam_settings` 70-vs-60 active-row conflict for
university-cognitive-skills is unresolved and needs Mohamed's explicit call,
not an automated guess. No live/E2E/browser test attempted (no browser tool
in this session; that step is explicitly Mohamed's per standing instruction).

The corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*` -- confirmed again this run, via `exam_tags`/`domain`/`status`
breakdown, to be a separate, much larger body of pre-existing content loaded
under different provenance tags, not `ai_generated_candidate`) were confirmed
out of scope again this run and were not touched, queried for content
quality, or altered in any way.

## 2. 01:2x UTC run: 2 new verified question_bank additions (new idea families: hidden-fruit-word-at-word-boundary; DOG/GREEN/WARE->HOUSE compound remote associate)

**Counts at start of this run, re-queried fresh:** university-iq-preparation 1830
+ university-cognitive-skills 1602 (+2 dual-tagged) = **3434 reviewed_approved**
across the two MindProof exams (34.3% of 10,000), matching the prior run's
closing total exactly. `mcp__Supabase__list_edge_functions` re-checked fresh:
same 19 functions, `university-challenge` still version 33 (unchanged).
`university-config.js` `enabled` reconfirmed `true` (Mohamed's 2026-11-17
decision, untouched).

First candidate this run was rejected before insert: a Caesar-shift (+3)
letter-cipher decode ("FRGH" -> "CODE") was duplicate-checked via ILIKE and
found to be a near-duplicate of an *entire existing idea family* already in
the bank under this exact mechanic (e.g. `UNI70-ANALYTICAL-1130-1` "FOG",
`BACKFILL1209-LOGICAL-d703e986` "CAT", `AI1126B-COG-LINGUISTIC-001` "FURZQ",
`AI1123-H01-IQP-LOGICAL-a70200ba` "SIGN"/"VLJQ") -- discarded without insert.
Replaced with a genuinely new linguistic mechanic instead (below).

**Addition 1 — university-cognitive-skills/linguistic/hard:** a hidden-word
puzzle: "I will help lumber yard workers tomorrow." contains the fruit PLUM
spanning the boundary of "help" and "lumber" (the last letter of "help", P,
plus the first three letters of "lumber", L-U-M). Verified by hand-indexing
the concatenated string "...helplumberyard..." letter by letter (h-e-l-p-l-u-m-b-e-r,
positions 4-7 = P,L,U,M). Checked the other three options (MELON, GRAPE,
APPLE) do not appear as consecutive substrings anywhere in the sentence.
Duplicate-checked via ILIKE for "hidden"+"fruit"/"vegetable" and for "hidden
word"/"spanning"/"across two...words" against the whole table (all exam
tags, not just the two MindProof ones) -- no existing hidden-word item found
at all, so this is a new idea family for the bank. `legacy_id =
'HRLY1215-CLAUDE5-UCS-LINGUISTIC-hiddenfruit-plum-helplumber'`, bilingual
EN/AR (Arabic translates the instruction; the English sentence and fruit
names stay in Latin letters since the puzzle depends on English spelling,
same treatment as the existing anagram items).

**Addition 2 — university-cognitive-skills/creative/hard:** compound
remote-associate: DOG, GREEN, WARE all combine with HOUSE (doghouse,
greenhouse, warehouse). Checked each distractor (YARD, KEEPER, ROOM) against
all three cue words by hand and confirmed none forms a valid common compound
with all three. The bank already holds many compound-remote-associate items
with other cue sets (BALL/PRINT/STEP, RAIN/SNOW/HAIL, BATH/BED/CLASS->ROOM,
SURPRISE/LINE/BIRTHDAY->PARTY, HIGH/DISTRICT/HOUSE, FLY/WORK/PLACE, etc.) --
duplicate-checked via ILIKE on the literal words DOG, GREEN, WARE, HOUSE,
WAREHOUSE, GREENHOUSE, DOGHOUSE: this specific cue set/answer does not
already exist, so it's a new instance, not a near-duplicate. `legacy_id =
'HRLY1215-CLAUDE6-UCS-CREATIVE-cra-dog-green-ware-house'`, bilingual EN/AR
(same Latin-letters-for-the-puzzle-content treatment as other English
word-based creative items).

**New grand total: 3436 reviewed_approved** across the two MindProof exams
(1830 university-iq-preparation-only + 1604 university-cognitive-skills-only
+ 2 dual-tagged), 34.4% of the 10,000 target.

**Serving path, read-only recheck this run (source read, not live-tested):**
pulled `supabase/functions/university-challenge/index.ts` from this branch
and actually read it (not just trusted prior runs' notes). Refinement of the
standing finding: the function *does* contain a `KNOWN_EXAM_TAGS =
['university-cognitive-skills','university-iq-preparation']` list and a
`resolveExamTag()` helper, so it is not entirely unaware of
university-iq-preparation at the type level -- but (a) its `DOMAINS` array
and `PER_DOMAIN` policy are hardcoded to the 7-domain
university-cognitive-skills structure (no 'critical' domain, which
university-iq-preparation's 8-domain set requires), and (b) `university.html`
/ `university-client.js` never send an `exam_tag` of
`university-iq-preparation` -- there is no frontend entry point that would
ever invoke that branch. Net effect is unchanged from prior runs:
university-iq-preparation still has no working exam-taking path a real user
could reach. No edge function code was changed or redeployed this run; no
live/E2E/browser test was attempted (no browser tool in this session, and
that step is explicitly Mohamed's per standing instruction). The
`exam_settings` 70-vs-60 active-row conflict for university-cognitive-skills
was not re-queried this run (time budget went to the source read above);
treat its status as last confirmed in the prior run's entry, not re-verified
here.

The corporate-tier exam tags (`junior-*`, `manager-*`, `senior-manager-*`,
`c-level-*`) were queried again only for the purpose of confirming the
grand-total breakdown requested for the hourly email (counts by exam_tags/
domain/status) and were not touched, graded for quality, or altered.

---

## Run at 2026-12-15 02:26 UTC

**No new question_bank additions this run.** Spent the run's authoring
budget on duplicate-checking candidate ideas for the two lowest-count
domains in each exam (logical/spatial/visual for university-cognitive-skills,
tied at 227 approved; visual lowest at 225, then
analytical/creative/logical/spatial tied at 228, for university-iq-preparation)
and every candidate idea tried turned out to already exist in the bank in
multiple variants:

- Race/finishing-order logic puzzles ("X finishes immediately before/after
  Y") -- 15+ existing variants found via ILIKE.
- Biconditional ("if and only if") conditional-reasoning puzzles -- 20+
  existing variants (thermostat, club bylaws, smoke detector, alarm, door
  lock, etc.).
- Round-robin tournament counting/ranking puzzles -- 8+ existing variants.
- Rain/match-postponed modus-tollens puzzles -- 15+ existing variants.
- Painted-cube / shadow-and-similar-triangles spatial word problems -- both
  families already have many dimension-varied instances (painted cube: 5cm,
  4x3x2, 9x7x11; shadow/similar-triangles: 2m/3m/18m, 2m/3m/10.5m,
  6m/4m/10m), so a new instance would only vary the numbers, not the idea,
  which does not meet this bank's "new idea family" bar.
- Counterfeit-coin / balance-scale weighing puzzles (8, 9, 12 coins, boxes,
  packages) -- very heavily saturated, 25+ existing variants including
  several JCA-PSV-prefixed ones outside the two MindProof exam tags too.
- Pigeonhole-principle "drawer of socks" / "same month" puzzles -- also
  already present in multiple variants.

Per the standing instruction that fewer verified questions beats more
unverified or near-duplicate ones, nothing was inserted this run rather than
force a weak or duplicate item. Flagging for whoever picks this up next:
with ~3,436 of the planned 10,000 questions already in and these classic
puzzle idea families now heavily mined out, future runs (or Mohamed
directly) may want to deliberately source less-common idea families (e.g.
cryptarithmetic letter-digit puzzles, calendar/day-of-week arithmetic,
graph-coloring/scheduling-conflict puzzles, probability with cards/dice,
angle-chasing in non-isosceles triangles, matrix/sequence pattern induction)
rather than relying on hourly ad-hoc brainstorming, since the easily-found
classic families are now largely exhausted for this bank.

**Grand total unchanged this run: 3,436 reviewed_approved** across the two
MindProof exams (1,830 university-iq-preparation + 1,604
university-cognitive-skills + 2 dual-tagged), 34.4% of the 10,000 target.

**Serving path: no code changes this run.** Re-confirms prior run's finding
without re-reading the source again: `university-challenge`'s `DOMAINS`
array is still hardcoded to the 7-domain university-cognitive-skills
structure (no 'critical' domain), and no frontend page sends an
`exam_tag` of `university-iq-preparation`, so university-iq-preparation
still has no reachable exam-taking path for a real user. No browser/E2E
test was attempted (per standing instruction, left to Mohamed).

## 04:2x UTC run: 5 new verified question_bank additions (new idea families: 4-person/5-day scheduling CSP; affirming-the-consequent fallacy identification; 3-circle Venn region count; mirror-reflection clock time; STOP/WRIST/OVER->WATCH compound remote-associate)

**Counts at start of this run, re-queried fresh:** university-iq-preparation
1834 (incl. 2 dual-tagged) + university-cognitive-skills 1608 (incl. same 2
dual-tagged) = **3,442 reviewed_approved** before this run's additions (grand
database total across ALL exam tags, not just the two MindProof ones, is
16,975 rows / 15,084 reviewed_approved -- the other ~13,500 approved rows
belong to 8 other exam tags (c-level/junior/manager/senior-manager x
cognitive-assessment/reasoning-score) that are out of scope for this task
and were not touched; several of those tags show heavy domain imbalance
(e.g. "visual" in the thousands vs. 10-200 in other domains for the same
tag) and large needs_fix backlogs (680 for senior-manager-reasoning-score
visual alone) -- flagging in case that's a different pipeline's problem
Mohamed wants looked at separately, but it is not this task's two exams and
was left alone.

Re-checked `mcp__Supabase__list_edge_functions` fresh: 19 functions,
`university-challenge` still version 33. `university-config.js`'s
`enabled: true` re-confirmed legitimate (Mohamed's own 2026-11-17 in-person
request, per the file's own header and git history) -- not touched.
`iq-prep-config.js` exists (contrary to the 00:2x run's note above, which
looked right after a mid-session file change) with `enabled: false`, last
disabled 2026-12-10 pending the domain/policy fix below.

**5 new items added this run** (each solved/re-derived independently before
marking `reviewed_approved`, correct answers scattered across index
0-3, not clustered at index 0): university-iq-preparation x3 (logical:
scheduling constraint puzzle, 4 people / 5 days; visual: 3-overlapping-circle
Venn-diagram region count = 8; creative: STOP/WRIST/OVER -> WATCH compound
remote-associate), university-cognitive-skills x2 (logical: identify which
of 4 candidate arguments commits "affirming the consequent"; visual: mirror
-reflected analog clock, 3:40 -> 8:20). Each was duplicate-checked via ILIKE
against existing prompt_en/idea_fingerprint text for its key terms
(scheduling/must-meet/available-on, fallacy/affirming-the-consequent,
Venn/overlapping-circles/mirror-image/reflection, STOP/WRIST/OVERWATCH) --
none of these idea families or search terms returned any existing match in
either university exam, so each is confirmed original to this bank. Targeted
the lowest-count domains in each exam (iqp: visual 227->228, logical
229->... wait see below; ucs: logical/visual both 228->229) to keep both
exams balanced.

**Correction to the 03:2x run's "difficulty-encoding" finding
(`docs/IQ_PREP_SERVING_GAP_20261215.md`):** re-read
`supabase/functions/university-challenge/index.ts` line-by-line this run.
The deployed function does NOT actually read `question_bank.difficulty` at
all when building the questions it serves -- both `buildQuestionsFor()` and
the inline question-shaping code in the `start` action hardcode
`difficulty: 4` for every question regardless of the database value. So the
`iq-prep-client.js` check `![4,5].includes(q.difficulty)` is trivially
satisfied by any server that does the same (or maps `difficulty==='hard' ?
5 : 4`) -- this is a one-line fix, not a design problem needing a
negotiated `EXAM_POLICIES` map. The real remaining gap is narrower than
previously stated: `DOMAINS`/`PER_DOMAIN`/`POLICY.questionCount` are
module-level constants with no `critical` domain and the wrong count (70
vs. 80) for university-iq-preparation.

**Why still no code deployed this run:** investigated building a dedicated
`university-iq-prep` function + table to avoid touching the live, actively
-serving `university-challenge` function/table at all. Found
`university_challenge_sessions` has several columns
(`candidate_no`, `resume_token_hash`/`_expires_at`/`_revoked_at`,
`clock_lease`, `clock_checkpoint_at`, `question_index`, `remaining_ms`,
`recovery_request_id`, `settings_version`, `candidate_name_ar`) that
`index.ts` in this repo never reads or writes, plus two DB triggers on that
table (`trg_mindproof_sitting_notice`, `trg_record_exam_result`) whose
definitions live outside this repo's visible source. A new, separate
sessions table for iq-preparation would not get whatever those
triggers/columns do (anti-resume-abuse clock leasing, sitting notices,
exam-result recording into some other system) unless that integration is
understood and replicated first -- an unknown-scope task, not a quick mirror
of `index.ts`. Rather than guess and risk a silently-broken or
silently-incomplete serving path, this run leaves the code gap as-is and
flags it concretely: next step is for a session with Mohamed (or a run with
more budget) to read those two trigger definitions and decide whether the
new iq-preparation path needs them, before writing `university-iq-prep`.

**Grand total this run: 3,447 reviewed_approved** across the two MindProof
exams (34.5% of the 10,000 target), up from 3,442.

## 18:2x UTC run: 2 new verified question_bank additions (1 UCS numerical hard, 1 IQP linguistic hard); flagged an undocumented 15-row batch

**Counts at start of this run, re-queried fresh:** union of the two MindProof
exams = **3,487 reviewed_approved** (university-iq-preparation 1,858 incl. 1
dual-tagged + university-cognitive-skills 1,629 incl. 1 dual-tagged), 34.9%
of the 10,000 target. `mcp__Supabase__list_edge_functions` re-checked: same
19 functions, `university-challenge` still version 33. `university-config.js`
`enabled` confirmed still `true` (Mohamed's 2026-11-17 decision, untouched).
`iq-prep-config.js` confirmed still `enabled: false` per its own header
history (correctly still gated on Mohamed's own live round-trip test; no
live network request made this run, per standing instruction).

**Process note (not a code/data problem, a documentation gap):** this run
found 15 `reviewed_approved` rows created at `2026-12-15 17:30:00 UTC` (one
per domain per exam: 7 university-iq-preparation domains + 8
university-cognitive-skills domains = 15) with legitimate-looking,
individually-worked `review_notes` ("Claude verified 2026-12-15: ...",
each showing the actual arithmetic/logic), but all 15 have `legacy_id =
NULL` and none of them is documented in any git commit or findings file --
the most recent prior commit (`46b29e5`, 16:29 UTC) only documents 2
additions, and no commit since covers this 17:30 batch. The content itself
looks sound on inspection (balanced one-per-domain spread, real worked
math/logic in each note), but it breaks this run's own convention
(`legacy_id` present, one dated findings-file paragraph per batch) and
could not be independently re-verified against a corresponding commit
message this run. Flagging for Mohamed rather than guessing further: was
this an out-of-band batch run? If so it's otherwise fine, but it should get
a `legacy_id` backfill and a findings-file entry so the audit trail stays
complete.

Picked two of the thinnest `hard`-difficulty cells for this run's own
additions (university-cognitive-skills/numerical=5,
university-iq-preparation/linguistic=5, before this run's inserts).

**Addition 1 -- university-cognitive-skills/numerical/hard:** two-container
mixture-combination problem (Container A: 10 L at milk:water 7:3; Container
B: 10 L at milk:water 1:4; both poured together; find the resulting
milk:water ratio). Re-derived directly: A gives milk=7L/water=3L; B gives
milk=10*(1/5)=2L/water=10*(4/5)=8L; combined = 9L milk : 11L water.
Cross-checked with the weighted-average method (milk fractions 0.7 and 0.2,
equal volumes -> average 0.45 = 9/20, i.e. 9:11) -- matches. Distractor 8:7
is the classic error of adding the two ratios' raw numerators/denominators
without normalizing to a common volume; 11:9 is the reversed ratio; 7:9 is
a plausible mis-split of Container B's volume. Duplicate-checked via ILIKE
on "milk and water" / "milk to water": found only one unrelated existing
item (single container + added pure water, not a two-container combine).
`legacy_id =
'HRLY1215-CLAUDE3-UCS-NUMERICAL-twomixtures-7to3-1to4-equalvolumes-ratio9to11'`,
bilingual EN/AR, `correct_index=3` (this exam's most under-represented
index slot going in: 347 vs 411-451).

**Addition 2 -- university-iq-preparation/linguistic/hard:** irregular-verb
morphological odd-one-out (SING->SANG, RING->RANG, DRINK->DRANK all change
only the internal vowel with no letters added/removed; THINK->THOUGHT does
not follow that pattern -- asks which verb is the odd one out). Re-derived
letter-by-letter: SING(4 letters)->SANG(4 letters), RING->RANG, DRINK(5)->
DRANK(5) are all pure single-vowel swaps (I->A) with every other letter and
position unchanged; THINK(5 letters)->THOUGHT(7 letters) replaces the
entire "INK" ending with "OUGHT" (letters added, final-consonant sound
changes from /nk/ to /t/), confirmed as the genuine outlier. Duplicate-
checked via ILIKE on "irregular%verb", "past tense", "SANG", "RANG": found
no existing item on this specific mechanic (only unrelated
reversed/read-backwards sequence items turned up). `legacy_id =
'HRLY1215-CLAUDE4-IQP-LINGUISTIC-irregularverb-ablaut-oddoneout-think-thought'`,
bilingual EN/AR (English verb forms kept in Latin letters in both language
versions, same convention as prior anagram/cipher items), `correct_index=3`
(this exam's most under-represented index slot going in: 413 vs 459-514).

**New grand total this run: 3,489 reviewed_approved** across the two
MindProof exams (34.9% of the 10,000 target), up from 3,487 at this run's
start (+2 from this run's own verified additions; the 3,432->3,487 jump
since the prior documented total of 3,434 includes the undocumented
15-row batch flagged above, not additions from this run). Domain spread
stayed tight: every domain in both exams is now at 230-237
`reviewed_approved` (was 230-236 before this run), still well short of a
10,000-question target that would need roughly 625-715 per domain cell --
growth at the current per-run rate remains slow relative to that gap, a
fact this run is not softening.

No live network request was made this run (no browser available; live
E2E remains reserved for Mohamed per standing instruction). No change was
made to `iq-prep-config.js`'s `enabled` flag, `university-config.js`'s
`enabled` flag, or any edge function/migration. No progress was made on
the still-missing university-iq-preparation dedicated serving page/edge
function this run (time went to question verification and the batch
discrepancy above); see prior entries and `docs/IQ_PREP_SERVING_GAP_20261215.md`
for that gap's current state.

## 19:2x UTC run: 2 new verified question_bank additions (1 IQP creative RAT-triple, 1 UCS analytical sample-generalization); logical domain flagged as heavily templated

**Counts at start of this run, re-queried fresh:** union of the two MindProof
exams = 3,489 reviewed_approved (unchanged from the prior run's documented
end-state; no further undocumented batch appeared since 18:29 UTC).
`mcp__Supabase__list_edge_functions` re-checked: still 19 functions,
`university-challenge` still version 33. Repo working copy was found
checked out with HEAD detached at `main` (read-only state, no commits made
there) -- switched to a local branch tracking `origin/fix/email-verification`
before doing anything else this run, per the standing "never touch main"
constraint. Confirmed `eb165cc` (prior run's commit) exists only on
`fix/email-verification`, not on `main` (120 commits ahead, 0 behind) --
no violation occurred.

**Finding this run: both `logical` and `critical` domains are heavily
templated.** Before adding anything, this run duplicate-checked several
candidate logic items and found extensive near-identical repetition already
in the bank:
- The "If it rains, the match is postponed/cancelled... [not postponed /
  it did not rain] ... what follows?" template has at least 17 near-identical
  rows (modus tollens / denying-the-antecedent variants, differing only in
  cosmetic wording).
- The "No reptiles/mammals are X. All snakes/cats are reptiles. What
  follows?" syllogism template has at least 10 near-identical rows.
- The "[vitamin/supplement/ad campaign] caused [sales/energy/health]
  increase -- what weakens this claim?" causal-fallacy template in
  `critical` has at least 10 near-identical rows.
This isn't a new problem this run created, but it meant every `logical` and
`critical` idea drafted this run (affirming-the-consequent via
studied/passed-exam, knights-and-knaves chain, box-weighing order,
mammal/reptile syllogism) turned out to already exist in substance, so this
run moved its two additions to less-saturated domains (`creative` and
`analytical`) rather than force a 17th near-duplicate into `logical`.
Flagging for Mohamed: if the 10,000-question target is pursued much further,
`logical`/`critical` will need either a wider variety of underlying
templates authored, or an explicit dedup/consolidation pass on the
rain-match and reptile-mammal families specifically.

**Addition 1 -- university-iq-preparation/creative/medium:** word-association
(Remote Associates Test) triple -- BOOK, STAIR, SUIT all compound with CASE
(bookcase, staircase, suitcase). Verified each distractor (LOAD, MATE, LOCK)
does not form a real compound with all three stems. Duplicate-checked via
ILIKE on "BOOKCASE"/"STAIRCASE"/"SUITCASE": no existing item. `legacy_id =
'HRLY1215-CLAUDE7-IQP-CREATIVE-rat-triple-book-stair-suit-case'`, kept
English-letter options in both language versions per this domain's existing
convention (e.g. the HIGH/DISTRICT/HOUSE->SCHOOL item), `correct_index=3`
(this exam/domain's most under-represented slot going in: 52 vs 58-65).

**Addition 2 -- university-cognitive-skills/analytical/hard:** critical-
reasoning item -- a 500-employee single-company survey (60% prefer remote
work) is used to conclude something about "the entire industry"; asks for
the primary flaw. Correct answer: unwarranted generalization from one
company's sample to the whole industry. Verified each distractor fails on
its own terms (500 is not inherently too small for a within-company claim;
there is no internal contradiction in "60% prefer X"; biased wording is
speculative, not evidenced in the prompt). Duplicate-checked via ILIKE on
"remote work"+"survey"/"employee" and "across the industry"/"entire
industry": existing `analytical` hits on those terms were unrelated
both/neither set-overlap arithmetic items, not this generalization-fallacy
mechanic. `legacy_id =
'HRLY1215-CLAUDE8-UCS-ANALYTICAL-samplegeneralization-500employees-industrywide'`,
bilingual EN/AR, `correct_index=3` (most under-represented slot going in:
52 vs 58-65).

**New grand total this run: 3,491 reviewed_approved** across the two
MindProof exams (34.9% of the 10,000 target), up from 3,489 at this run's
start (+2 from this run's own verified additions). No live network request
was made this run. No change was made to `iq-prep-config.js`'s or
`university-config.js`'s `enabled` flags, or any edge function/migration.
No further progress was made this run on the still-missing
university-iq-preparation dedicated serving page/edge function (time went
to question verification and the logical/critical-domain saturation
finding above); see `docs/IQ_PREP_SERVING_GAP_20261215.md` for that gap's
current state, which is unchanged since the last run that touched it.
