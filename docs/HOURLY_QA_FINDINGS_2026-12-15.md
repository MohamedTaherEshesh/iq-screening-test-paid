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
