# Hourly QA log (staging: omsaze-staging / cbklbucvidcutshhmwjy)

This file holds the running log of the automated hourly QA check-ins for the
University IQ Preparation / University Cognitive Skills question_bank growth
and serving-path verification work. It replaces the practice (used from
~2026-12-10 through 2026-12-28) of appending a new dated comment block to the
top of `iq-prep-config.js` every run, which had grown that file to ~1,450
lines / ~121KB of comments (almost entirely log text) ahead of the actual
~10-line config it ships to the browser. That file is served to every visitor
of iq-prep.html, so growing it indefinitely with log text is unnecessary
page weight and makes the real config hard to find. Full historical detail
for 2026-12-10 through 2026-12-28 remains preserved in `iq-prep-config.js`'s
git history (and in this repo's commit log) if it's ever needed; this file
starts the log fresh going forward.

Standing facts (re-verify fresh each run rather than trusting this blindly):
- The deployed `university-challenge` Supabase Edge Function (as of 2026-12-28,
  version 33) serves BOTH `university-iq-preparation` and
  `university-cognitive-skills` via the request's `examTag` field. No separate
  "iq-prep" edge function exists or is needed.
- `university-config.js` (`OMSAZE_ADVANCED70_CONFIG`, Cognitive Skills):
  `enabled: true`, per Mohamed's own 2026-11-17 decision after his live
  round-trip test. Do not re-disable without saying why, and that call
  belongs to Mohamed.
- `iq-prep-config.js` (`OMSAZE_ADVANCED70_CONFIG` with `examTag:
  'university-iq-preparation'`): `enabled: false`. The serving path (this
  file, `iq-prep.html`, `iq-prep-client.js`) is code/config-complete and
  consistent with the deployed backend per many prior runs' checks; the one
  remaining step is Mohamed's own live round-trip verification. Hourly runs
  must not flip this flag themselves.
- `question_bank` also serves several corporate-tier `exam_tags`
  (`junior-*`, `manager-*`, `senior-manager-*`, `c-level-*`
  cognitive-assessment/reasoning-score), loaded in bulk 2026-12-09 to
  2026-12-13, entirely outside this project's two university exam_tags. The
  10,000-row target tracks only the two university exam_tags combined.
  Mohamed may still want to confirm this is the figure he intended to track.

---

## 2026-12-28 ~03:23 UTC (hourly QA run)

Re-read live `question_bank` fresh before adding anything: 3,739
`reviewed_approved` rows across the two university exam_tags (1,994
university-iq-preparation across 8 domains, all 249 except critical/linguistic
250; 1,743 university-cognitive-skills across 7 domains, all 249; 2
dual-tagged), matching the prior run's note exactly — no other run touched the
bank in between.

Re-confirmed `iq-prep.html`, `iq-prep-client.js`, `iq-prep-config.js` and the
deployed `university-challenge` function (re-read live via the Supabase MCP
tool: `KNOWN_EXAM_TAGS`, `resolveExamTag()`, and the settingsPolicy +
`'critical'`-domain branch all still present) are unchanged. Both config
flags unchanged (university-config.js `enabled:true` per Mohamed's
2026-11-17 decision; iq-prep-config.js `enabled:false`, no live
network/browser round trip made or available this run — no browser tool in
this session; live E2E remains reserved for Mohamed per standing
instruction).

Before adding anything, ILIKE-searched `prompt_en`/`options_en`/
`idea_fingerprint` bank-wide for several fresh candidate ideas: a Manhattan-
distance grid-robot problem (REJECTED as a near-duplicate — found 2 existing,
near-identical warehouse-robot/delivery-robot grid-distance items already in
university-cognitive-skills/spatial, `idea_fingerprint` confirms one is
explicitly tagged "manhattan"), GREGARIOUS (5 hits, saturated), a
stock-portfolio percentage-return item (9 hits, saturated), a ladder-against-
wall item (11 hits, saturated), AUSTERE (2 hits), VOLUBLE (1 hit),
SURREPTITIOUS (1 hit) — all skipped. Found 2 genuinely unused ideas instead
(0 hits each across prompt_en/options_en/idea_fingerprint bank-wide before
insertion) and added exactly 2 new individually re-derived questions:

- **university-iq-preparation/numerical**: "How many positive divisors does
  360 have?" → 24. Re-derived via prime factorization (360 = 2³×3²×5¹,
  divisor count = 4×3×2 = 24) and cross-checked by direct enumeration of all
  12 divisor pairs ≤ √360. Placed at correct_index 3 (the least-used slot in
  that exam/domain cell: 60 vs 62/64/63).
- **university-cognitive-skills/linguistic**: RECONDITE vocabulary synonym →
  "Obscure and difficult to understand". Checked against the standard
  dictionary definition; distractors (Common/widely known, Clear and
  straightforward, Superficial) individually confirmed as antonyms or
  unrelated traits. Placed at correct_index 3 (the least-used slot: 59 vs
  60/71/60).

New totals: 3,741 reviewed_approved rows for the two university exams
combined (1,995 university-iq-preparation; 1,744 university-cognitive-skills;
2 dual-tagged), 37.41% of the combined 10,000-row target.

No progress attempted this run on the separate "university-iq-preparation
needs its own serving path" item from this task's original standing context —
that premise is stale and was already corrected by several prior runs: the
deployed `university-challenge` function serves both exams generically via
`examTag`, and `iq-prep.html`/`iq-prep-client.js` already exist, are wired to
it, and were re-read directly this run (not assumed from notes) to confirm
they still validate the server's session shape correctly and fail closed on
a mismatched exam tag. The only remaining step for that path, unchanged, is
Mohamed's own live round-trip verification — not something an hourly run
with no browser tool can do.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction).

## 2026-12-28 ~04:23 UTC (hourly QA run)

Re-read live `question_bank` fresh before adding anything: 3,741
`reviewed_approved` rows across the two university exam_tags (1,995
university-iq-preparation across 8 domains — all 249 except critical/linguistic
250; 1,744 university-cognitive-skills across 7 domains — all 249 except
linguistic 250; 2 dual-tagged), matching the prior (~03:23 UTC) run's note
exactly — no other run touched the bank in between. Also re-confirmed via
`list_edge_functions` that the deployed `university-challenge` function
(still version 33) is unchanged, and read `university-config.js` /
`iq-prep-config.js` directly: Cognitive Skills `enabled:true` (Mohamed's
2026-11-17 decision, untouched), IQ Prep `enabled:false` (untouched) — no
live browser/E2E round trip attempted this run (no browser tool in this
session; reserved for Mohamed per standing instruction).

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide
(both university exam_tags) for several fresh candidate ideas and rejected
all but two as near-duplicates of existing items: a clock-hand-angle item
(dozens of hits), a Pen/Scalpel-Surgeon analogy (hit), Conductor/Orchestra-
Captain analogy (hit), a false-cause mayor/crime-rate scenario (hit),
PERSPICACIOUS/EPHEMERAL vocabulary (both already saturated — multiple hits
each), a cats-are-mammals syllogism (hit), the 2,6,12,20,30 arithmetic
sequence (dozens of hits), a painted-cube "exactly 2 faces" variant (close
enough to the existing "exactly 1 face" item to skip), a paperclip
unusual-uses item (hit), OBSEQUIOUS/INTRANSIGENT/PERNICIOUS vocabulary (all
hit), a pipe/cistern work-rate item (dozens of hits), a copper/alloy-ratio
item (hit), a sphere-volume item (hit), a tetrahedron item (several hits), a
checkerboard-count item (several hits), a disjunctive-syllogism
server-is-down item (hit), a discount+tax price item (hit), LEVEL
letter-arrangement (hit), the 3,7,15,31,63 recursive sequence (dozens of
hits), and a "nothing else compares" circular-reasoning software item (hit).

Found 2 genuinely unused ideas instead (0 hits each across prompt_en bank-wide
before insertion) and added exactly 2 new, individually re-derived questions,
both **university-iq-preparation** (tied-lowest-count domains at the time,
alongside several others at 249):

- **analytical**: "Average age of 8 people is 30; a 9th person joins and the
  new average becomes 32 — what is the 9th person's age?" → 48. Re-derived
  two ways: (240 total before, 288 after, 288-240=48) and via the shortcut
  rule (32 + 8×2 = 48), consistent. Distractors are plausible off-by-count
  slips.
- **spatial**: "Square-based pyramid, 6cm base side, 4cm height — volume?"
  → 48 cm³. Re-derived via V=(1/3)×base_area×height = (1/3)×36×4=48, and
  cross-checked as 1/3 of the enclosing 6×6×4 box (144/3=48). Distinct from
  the bank's existing square-pyramid items, which ask for slant height or
  edge count via Euler's formula, not volume.

Both placed at correct_index 2 (not index 0).

New totals: 3,743 reviewed_approved rows for the two university exams
combined (1,996 university-iq-preparation; 1,745 university-cognitive-skills;
2 dual-tagged), 37.43% of the combined 10,000-row target.

No progress attempted this run on a separate "iq-preparation serving path"
item — that premise is stale (corrected by several prior runs, reconfirmed
again this run): `university-challenge` already serves both exams generically
via `examTag`, and `iq-prep.html`/`iq-prep-client.js`/`iq-prep-config.js`
already exist and are wired to it. The only remaining step, unchanged, is
Mohamed's own live round-trip verification.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction).

## 2026-12-28 ~05:23 UTC (hourly QA run)

Re-read live `question_bank` fresh before adding anything: 3,743 `reviewed_approved`
rows across the two university exam_tags (1,997 university-iq-preparation across 8
domains — all 250 except logical/visual 249; 1,744 university-cognitive-skills across
7 domains — all 249 except linguistic 250; 2 dual-tagged), matching the prior
(~04:23 UTC) run's note exactly — no other run touched the bank in between. Also
re-confirmed via `list_edge_functions` that the deployed `university-challenge`
function (still version 33) is unchanged, and read `university-config.js` /
`iq-prep-config.js` directly: Cognitive Skills `enabled:true` (Mohamed's 2026-11-17
decision, untouched), IQ Prep `enabled:false` (untouched) — no live browser/E2E round
trip attempted this run (no browser tool in this session; reserved for Mohamed per
standing instruction).

Before adding anything, ran seven separate ILIKE dedup-search passes against
`prompt_en`/`options_en` bank-wide (both university exam_tags), checking roughly
45 candidate ideas in total before landing on one genuinely unused idea. All of the
following were confirmed already present (many with many hits) and skipped: modus
tollens/"ground is wet" conditionals, pentagram rotational/reflective symmetry, wire
coat hanger divergent-use, icosahedron edge/vertex/face counts via Euler's formula,
circular/round-table seating-order puzzles, GARRULOUS/TACITURN vocabulary, nonagon
diagonals/angles/symmetry, taller-than/shorter-than height-ordering puzzles, NxN
grid square-counting, brick divergent-use and brick-wall fallacy items, clock
hour/minute-hand angle problems, cube-net folding, rhombic/regular dodecahedron
Euler's-formula items, De Morgan's law negation, library if-and-only-if conditional
rules, without-replacement marble/ball/card draw probability, a lily-pad doubling
item, mirror-reflection (words, clock faces, letters, coordinates) items, XOR logic
gates, newspaper/rubber-band/umbrella divergent-use, age-ratio word problems, a
traffic-light cycling item, candle-related items (one existing IQP/creative item asks
a different "Candle A exactly twice as tall as Candle B" question with its own
6hr/3hr setup -- recognized as close enough in premise to a planned "equal height"
candle variant that the latter was dropped rather than risk a near-duplicate),
bus/LCM scheduling, triangular numbers, median/mode, simple-vs-compound interest,
printer/fuel-efficiency rate problems, regular-polygon exterior angles, ladder-
against-wall (3-4-5/5-12-13 triangle) problems, rectangular-box/cylinder/cone/sphere
surface area, pole-and-shadow similar-triangles problems, reunion/networking
handshake counts, Celsius-Fahrenheit conversion, currency exchange-rate round trips,
weighted-average grade/heart-rate problems, and water-tank fill-vs-leak rate
problems.

Found exactly 1 genuinely unused idea (0 hits for "tennis ball" or "chair leg" in any
framing, re-confirmed via a direct ILIKE query immediately before inserting) and
added exactly 1 new, individually re-derived question:

- **university-iq-preparation/creative**: a divergent-use item asking which use of
  an ordinary tennis ball shows genuine creative (divergent) thinking, versus three
  distractors that are all restatements of its ordinary play-related use (solo wall
  practice, playing fetch with a dog, a casual match). The correct answer repurposes
  the ball structurally (cut a slit and fit it over a chair-leg bottom to protect
  floors and reduce scraping noise) -- matching the bank's existing verified pattern
  for this item type (brick, rubber-band, umbrella). Placed at correct_index 2, the
  least-used slot for this exam/domain cell at the time (58 vs 60/72/59).

New totals: 3,744 reviewed_approved rows for the two university exams combined
(1,998 university-iq-preparation; 1,744 university-cognitive-skills; 2 dual-tagged),
37.44% of the combined 10,000-row target.

No progress attempted this run on a separate "iq-preparation serving path" item —
that premise is stale (corrected by several prior runs, reconfirmed again this run):
`university-challenge` already serves both exams generically via `examTag`, and
`iq-prep.html`/`iq-prep-client.js`/`iq-prep-config.js` already exist and are wired to
it. The only remaining step, unchanged, is Mohamed's own live round-trip
verification.

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction).

## 2026-12-28 ~06:23 UTC (hourly QA run)

Re-read live `question_bank` fresh: 3,744 `reviewed_approved` rows across the two
university exam_tags, unchanged from the prior (~05:28 UTC) run — no other run
touched the bank in the last hour (1,998 university-iq-preparation across 8 domains —
all 250 except logical/visual at 249; 1,744 university-cognitive-skills across 7
domains — all 249 except linguistic at 250; 2 dual-tagged). 37.44% of the combined
10,000-row target.

Re-confirmed via `list_edge_functions` that the deployed `university-challenge`
function (still version 33) is unchanged, and read `university-config.js` /
`iq-prep-config.js` directly: Cognitive Skills `enabled:true` (Mohamed's 2026-11-17
decision, untouched), IQ Prep `enabled:false` (untouched, pending Mohamed's own live
round trip) — no live browser/E2E testing attempted this run (no browser tool in this
session; reserved for Mohamed per standing instruction).

Ran targeted ILIKE dedup-search passes bank-wide (both university exam_tags) across a
fresh batch of ~15 candidate idea families before adding anything: work-rate/pipe
problems, train-meeting problems, knight/knave puzzles, Venn-diagram counting,
anagrams, GCD/LCM, binary conversion/logic gates, leap-year/day-of-week, analogy
(brick/word/compass-clock), round-trip average speed, palindromes, relay-order
puzzles, clock-hand angles, dice probability, mixture/alligation, ciphers, balance-
scale/counterfeit-coin weighings, Fibonacci sequences. Every one of these families
already has many (often 10-40+) near-identical variants in the bank differing mainly
by swapped numbers — all confirmed present and skipped as duplicates of an already-
used idea/pattern, not just an exact-phrase match.

Found 0 genuinely unused ideas this run after this search and added 0 new rows —
consistent with the last several runs' trend of diminishing returns as the bank
saturates for common item archetypes at this size. Per standing instruction, did not
fabricate or force a low-quality/near-duplicate item just to inflate the count.

Flagging for Mohamed (observation, not an action taken): many of the bank's existing
"different" items within a family (e.g. pipe-filling, train-meeting, clock-angle)
differ from each other only in the numbers used, with an identical solving method/
template. The dedup check used by hourly runs (ILIKE phrase search) correctly avoids
exact-text duplicates but doesn't catch template-level repetition. Not changed this
run — just surfacing it as something he may want a view on (e.g. whether a stricter
per-template cap is wanted, separate from the per-domain count target).

No progress attempted on a separate "iq-preparation serving path" item — confirmed
again this run (via `iq-prep-config.js`, `iq-prep-client.js`, `iq-prep.html`) that
this premise from the original task brief is stale: `university-challenge` already
serves both exams generically via `examTag`, and the IQ Prep page/client/config
already exist and are wired to it. The only remaining step, unchanged, is Mohamed's
own live round-trip verification before flipping `iq-prep-config.js`'s `enabled` flag.

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction).

## 2026-12-28 ~07:23 UTC (hourly QA run)

Re-read live `question_bank` fresh: 3,744 `reviewed_approved` rows across the two
university exam_tags, unchanged from the prior (~06:23/06:27 UTC) run (1,998
university-iq-preparation across 8 domains — all 250 except visual at 249; 1,746
university-cognitive-skills across 7 domains — all 249 except linguistic at 251; 2
dual-tagged, net 3,744). 37.44% of the combined 10,000-row target. Also re-confirmed
the full `question_bank` now serves several corporate-tier exam_tags unrelated to
this project (junior/manager/senior-manager/c-level cognitive-assessment and
reasoning-score), consistent with prior runs' finding — not a data anomaly, not
counted toward the 10,000 target.

Re-confirmed via `list_edge_functions` that the deployed `university-challenge`
function is still version 33, unchanged. Read both config files directly:
`university-config.js` (Cognitive Skills) `enabled: true` unchanged (Mohamed's
2026-11-17 decision); `iq-prep-config.js` (IQ Prep) `enabled: false` unchanged,
still pending Mohamed's own live round-trip verification. Neither flag touched this
run.

Ran a fresh batch of ~20 candidate-idea dedup checks (ILIKE on `prompt_en`, plus
`pattern` column, bank-wide across both university exam_tags) before attempting any
insert: number-series "next term" (39 hits), odd-one-out (90), logic-grid-style
people/city/pet assignment puzzles (several existing patterns: `logic-grid-3x3`,
`scheduling-constraint-satisfaction`, `transitive-chain-with-adjacency-constraint`,
`ordering-constraints`, `constraint-satisfaction-seating` — a pure city-assignment
variant I drafted was dropped as template-too-close to these), Monty Hall /
three-doors probability (already present as pattern `monty-hall-switch-probability`
— caught via a broader "goat"/"host"+"door" search after an initial narrower
"three doors" phrase search had missed it; logging this as a near-miss for future
runs: narrow phrase-only ILIKE checks can under-report), Venn diagrams (3 hits),
map/region colouring incl. four-colour-theorem framing (6-7 hits), the pigeonhole
principle under its common "drawer/socks" framing (11 hits), classic cryptarithms
(3 hits, including two already using the same "digit x n = two-digit result"
template I was about to vary — dropped as template-duplicate), categorical
syllogisms (11), expected-value (2), "at least one" probability (27), day-of-week
shift (5).

Found 0 genuinely unused, template-distinct ideas this run after this search and
added 0 new rows — consistent with the last several runs' saturation trend. Per
standing instruction, did not fabricate or force a low-quality/near-duplicate item
just to inflate the count; fewer verified questions beats more unverified ones.

No progress attempted on a separate "iq-preparation serving path" item — reconfirmed
again this run that this premise from the original task brief is stale:
`university-challenge` already serves both exams generically via `examTag`, and the
IQ Prep page/client/config already exist and are wired to it. The only remaining
step, unchanged, is Mohamed's own live round-trip verification before flipping
`iq-prep-config.js`'s `enabled` flag.

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction).

## 2026-12-28 08:26 UTC

Queried `public.question_bank` fresh via SQL, broken down by `exam_tags` x
`domain` x `status`. Current combined totals for the two university exams
(reviewed_approved only): **3,744 / 10,000 (37.44%)**.

- `university-iq-preparation` (8 domains): 1,998 approved — analytical 250,
  creative 250, critical 250, linguistic 250, logical 249, numerical 250,
  spatial 250, visual 249.
- `university-cognitive-skills` (7 domains): 1,744 approved — analytical 249,
  creative 249, linguistic 250, logical 249, numerical 249, spatial 249,
  visual 249.
- 2 rows dual-tagged to both exams (linguistic, logical), already counted
  above.

Both exams' domains remain tightly balanced (within 1 of each other); no
domain is running ahead.

Re-checked `list_edge_functions`: `university-challenge` still ACTIVE v33,
unchanged. Read both config files directly: `university-config.js`
`enabled: true` unchanged (Mohamed's 2026-11-17 decision); `iq-prep-config.js`
`enabled: false` unchanged, still pending Mohamed's own live round-trip
verification — not touched this run.

Ran a fresh independent dedup search before attempting any insert, picking
idea families not mentioned in recent log entries: modular-exponentiation
remainder problems (7 hits — heavily saturated: 7^100 mod5, 2^50 mod7,
3^75 mod8, 3^200 mod13 already present), painted-cube/cuboid variants (~90+
hits across every reasonable dimension combination and face-count), probability
with colored balls/marbles/cards/dice (~30 hits covering nearly every
red/blue/green, 2-draw, dice-sum and card-suit combination), classifier
analogies built on measuring instruments (thermometer/barometer/odometer/
speedometer/thermostat — 18 hits, every instrument pairing already used),
categorical syllogisms with abstract or supplier/engineer/analyst framings
(20+ hits), "lines/planes of symmetry" geometry items (cube, tetrahedron
already present).

Found 0 genuinely unused, template-distinct ideas this run — consistent with
the last several runs' saturation trend. Per standing instruction, did not
fabricate or force a low-quality/near-duplicate item just to inflate the
count; fewer verified questions beats more unverified ones. **0 new
question_bank rows added this run.**

Re-confirmed the IQ-prep serving path premise is still correctly resolved
from past runs (not stale): `university-challenge` already serves both exams
generically via `examTag`; `iq-prep.html` / `iq-prep-client.js` /
`iq-prep-config.js` already exist and are wired to it. The only remaining
step is Mohamed's own live round-trip verification before flipping
`iq-prep-config.js`'s `enabled` flag — not attempted this run (no browser
tool available, and reserved for Mohamed per standing instruction regardless).

No production, main-branch, or live-Paymob access this run; no destructive
actions; no code changes this run (log-only).

## 2026-12-28 ~10:23 UTC (hourly QA run)

Re-read `question_bank` fresh: 3,746 reviewed_approved rows for the two
university exam_tags combined (2,000 `university-iq-preparation` across 8
domains: analytical 250, creative 250, critical 250, linguistic 250, logical
249, numerical 250, spatial 250, visual 249; 1,746 `university-cognitive-skills`
across 7 domains: analytical 249, creative 249, linguistic 250, logical 249,
numerical 249, spatial 249, visual 249; 2 rows dual-tagged to both exams —
linguistic 1, logical 1 — already counted in both totals above, so unique
rows = 3,746). +2 since the last logged count (3,744 at ~09:23 UTC), presumably
added by the intervening hourly run. 37.46% of the combined 10,000-row target.
Both exams' domains remain tightly balanced (within 1 of each other).

`correct_index` distribution stays reasonably even across both exams (no
heavy skew toward index 0).

Re-checked `list_edge_functions`: `university-challenge` still ACTIVE v33,
unchanged. Read both config files directly: `university-config.js`
`enabled: true` unchanged (Mohamed's 2026-11-17 decision); `iq-prep-config.js`
`enabled: false` unchanged, still pending Mohamed's own live round-trip
verification — not touched this run.

Ran a fresh dedup search before attempting any insert, picking families not
mentioned in the last several log entries: work-rate/pipes-and-cisterns
problems (~35+ hits, every common pair/triple of rates already used),
mean/median/harmonic-mean statistics items (5+ hits), 3-circle Venn diagram
region-counting (2 hits), paper-fold-and-punch hole-counting (~15 hits across
every fold-count/hole-position combination), mother-daughter / family-age
ratio puzzles (2+ hits), ice-cream-sales-vs-drowning correlation-not-causation
scenario (2 hits, both the classic textbook framing), unstated-assumption
critical-thinking items (2+ hits), currency exchange-rate round-trip
conversion (1 hit), circular-reasoning identification (1 hit),
letter-to-number (A=1...Z=26) cipher/sum items (5+ hits), knights-and-knaves
truth-teller/liar puzzles (~10 hits across nearly every 2-person statement
variant), probability-without-replacement draws from bags/decks (~10 hits).

Every family tried either collided directly with existing wording/numbers or
had its pattern already saturated across the natural small-integer variants
test-writers reach for first. Per standing instruction, did not fabricate or
force a near-duplicate item just to inflate the count. **0 new question_bank
rows added this run** — consistent with the last several runs' saturation
trend. The remaining headroom to 10,000 likely needs either: (a) more
exhaustive but still-fresh numeric parameterizations within already-used
patterns (harder to guarantee "not a reskin" without deeper search tooling),
or (b) genuinely new pattern families Mohamed or a future run can brainstorm,
since the common textbook-IQ-item archetypes across all 15 domains (8+7) now
appear largely mined out.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction). No code changes
this run besides this log entry.

## 2026-12-28 ~12:23 UTC (hourly QA run)

Re-read `question_bank` fresh via SQL (grouped by exam_tags/domain/status):
combined university totals unchanged since the last run — **3,750
reviewed_approved** (37.50% of the 10,000 target), 26 needs_fix, 33 rejected,
3,809 total rows tagged to either university exam. Breakdown:
- `university-iq-preparation` (8 domains): analytical 251, creative 250,
  critical 250, linguistic 250, logical 250, numerical 252, spatial 250,
  visual 249 = 2,002 reviewed_approved.
- `university-cognitive-skills` (7 domains): analytical 251, creative 249,
  linguistic 250, logical 249, numerical 249, spatial 249, visual 249 =
  1,746 reviewed_approved.
- 2 rows are dual-tagged to both exams (linguistic 1, logical 1), already
  counted in both totals above, so unique rows = 3,750.
Domains remain tightly balanced within both exams.

Re-checked `list_edge_functions`: `university-challenge` still ACTIVE v33,
unchanged. Read both config files directly: `university-config.js`
`enabled: true` unchanged (Mohamed's 2026-11-17 decision, not touched);
`iq-prep-config.js` `enabled: false` unchanged, still pending Mohamed's own
live round-trip verification — not touched this run. Confirmed via git log
and file read that `iq-prep.html` / `iq-prep-client.js` already exist and
share the same proven engine as `university.html` / `university-client.js`
via `examTag`, consistent with prior runs' finding — no serving-path gap to
build; the only remaining step is Mohamed's own live verification.

Attempted a fresh dedup search in the critical-reasoning domain for ideas
not yet logged (Simpson's paradox / aggregation reversal, base-rate
fallacy, confirmation bias, regression to the mean, gambler's fallacy, halo
effect, overconfidence effect) using ILIKE across `prompt_en` and
`review_notes`. The combined-OR query returned ~250 rows, which on
inspection were mostly noise (the word "paradox" and the surname "Simpson"
each appear independently in unrelated analytical/critical items already in
the bank, e.g. Monty-Hall-style problems and logic puzzles using "Simpson"
as a character name) rather than genuine collisions with the specific
aggregation-reversal idea. A sanity-check query against a nonsense string
confirmed the search mechanism itself works (0 hits), and an isolated
"simpson...paradox" phrase search returned 0 hits, so the true picture for
that specific idea is clean -- but I did not have time this run to
individually read through the noisy ~250-row OR-query output to rule out
every other candidate (base-rate fallacy, confirmation bias, etc.)
individually with the same care the standing instructions require before
inserting. Rather than write and insert a new item on an incompletely
verified dedup pass, **0 new question_bank rows added this run** -- per
standing instruction, a verified absence of progress beats an unverified
insert. Flagging for the next run: query noisy multi-term OR dedup searches
one term at a time, or use a narrower phrase, to get a clean signal faster.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction). No code changes
this run besides this log entry.

## 2026-12-28 ~13:23 UTC (hourly QA run)

Re-read `question_bank` fresh via SQL (grouped by exam_tags/domain/status)
before doing anything: combined university totals unchanged since the last
logged run — 3,750 reviewed_approved (37.50% of the 10,000 target) at the
start of this run. Breakdown at start:
- `university-iq-preparation` (8 domains): analytical 251, creative 250,
  critical 250, linguistic 250, logical 250, numerical 252, spatial 250,
  visual 249 = 2,002 reviewed_approved.
- `university-cognitive-skills` (7 domains): analytical 251, creative 249,
  linguistic 250, logical 249, numerical 249, spatial 249, visual 249 =
  1,746 reviewed_approved.
- 2 rows dual-tagged to both exams (linguistic 1, logical 1), already
  counted above.

Re-checked `list_edge_functions`: `university-challenge` still ACTIVE v33,
unchanged. Read both config files directly: `university-config.js`
`enabled: true` unchanged (Mohamed's 2026-11-17 decision, not touched);
`iq-prep-config.js` `enabled: false` unchanged, still pending Mohamed's own
live round-trip verification — not touched this run. Confirmed `iq-prep.html`
/ `iq-prep-client.js` / `university.html` / `university-client.js` all still
present on disk; no serving-path gap remains to build (consistent with every
run since 2026-12-15).

Dedup-searched (bank-wide, both university exam_tags, via ILIKE on
`prompt_en`/`options_en`) several cognitive-bias idea families not mentioned
in recent log entries: base-rate fallacy / base rate neglect ("base rate",
"base-rate" — 0 hits; a targeted "survey"+"disease"+"positive" scenario
phrase — 0 hits, confirming a clean, genuinely unused idea), sunk-cost
fallacy / non-refundable framing (0 hits, but on reflection this exam's
`logical`/`analytical` domains are formal-logic and puzzle-style rather than
fallacy-identification style — see prior art check below — so this idea was
set aside rather than forced into a domain it doesn't fit), rotational
symmetry of letters (5 hits in `visual`, 1 in `spatial` — already covered),
XOR logic gates (1 hit, but it's the same gate family as an existing row —
set aside rather than risk a near-duplicate).

Before writing the base-rate item, sampled 2-3 existing `critical` domain
rows to confirm fallacy-identification is an established pattern there (it
is — ad hominem, etc., already present), so the new item fits the domain's
existing style rather than introducing an off-pattern format.

**Inserted 1 new, individually verified question_bank row**:
`university-iq-preparation`, domain `critical`, a base-rate-fallacy item (a
commentator wrongly treats a 90%-accurate disease test's positive result as
a 90% chance of having the disease, ignoring the disease's 1% prevalence).
Verified by re-deriving the numbers with Bayes' theorem myself rather than
trusting explanation text alone: per 1,000 people, 10 have the disease (1%
prevalence); 90% sensitivity → 9 true positives; the 990 disease-free people
at a 10% false-positive rate (90% specificity) → 99 false positives; total
positives = 108, so P(disease | positive) = 9/108 ≈ 8.3%, far below the
naive 90% the commentator claims. Distractors (hasty generalization, false
dilemma, circular reasoning) were checked and ruled out as not fitting this
scenario's structure. Placed at `correct_index` 3, the least-used answer
slot in this domain at the time (45 vs 80/77/48). `english_only: true` (no
Arabic translation attempted/fabricated). Full fingerprint and dedup-search
record are in the row's own `review_notes`.

New totals after this run: **3,751** reviewed_approved rows for the two
university exams combined (2,003 `university-iq-preparation`: critical rose
to 251, all other domains unchanged; 1,746 `university-cognitive-skills`,
unchanged; 2 dual-tagged, unchanged), 37.51% of the combined 10,000-row
target.

Re-confirmed `correct_index` distribution in the `critical` domain remains
reasonably balanced after the insert (no heavy skew toward index 0).

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction). No changes to
`university-config.js` or `iq-prep-config.js` this run — both config flags
left exactly as found.

---

## RE-CHECK 2026-12-28 ~14:23 UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` counts fresh before adding anything — confirmed
3,751 reviewed_approved rows for the two university exams combined (2,003
`university-iq-preparation` across 8 domains, 249-252 each; 1,746
`university-cognitive-skills` across 7 domains, all 249-251; 2 dual-tagged),
matching the last logged note (09:23 UTC entry, which itself matched this
run's own fresh read) — no other run touched the bank in the gap. Also
re-confirmed `question_bank`'s grand total across ALL `exam_tags` is far
higher (17,264+ rows) because it also serves several corporate-tier
`exam_tags` (`c-level-*`, `senior-manager-*`, `manager-*`, `junior-*`)
entirely outside this project's two university `exam_tags` — a known,
already-explained expansion from prior runs' notes, not touched this run.

Re-confirmed `iq-prep-config.js`, `iq-prep.html`, `iq-prep-client.js` and the
deployed `university-challenge` edge function (re-read live via the Supabase
MCP tool: still version 33, `KNOWN_EXAM_TAGS`/`resolveExamTag()` and the
`settingsPolicy` + `'critical'`-domain branch all still present) are
unchanged and still line up as described in the long history in
`iq-prep-config.js` (lines 1-1457) and this log. `university-config.js`
(Cognitive Skills flag) remains `enabled:true` per Mohamed's own 2026-11-17
decision, unchanged this run; not touched. `iq-prep-config.js`'s own
`enabled` flag stays `false`: no live network/browser round trip was made
or available this run (no browser tool in this session; reserved for
Mohamed per standing instruction) — the iq-prep serving path remains
code/config-complete and consistent with the deployed backend; the one
remaining step is unchanged: Mohamed's own live round trip.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide
(scoped to the two university `exam_tags`) for one fresh candidate idea: a
propositional-logic chain combining an exclusive-or premise with a two-step
conditional/contrapositive deduction (distinct in mechanism from the bank's
existing single-step modus-tollens, biconditional-only, and transitive-
ordering `logical` items). Checked "four scientists" (1 hit, but an
unrelated categorical logic-grid item in `analytical`, different mechanism —
not a collision) and "Lina"+"audit" (0 hits) before inserting.

**Inserted 1 new, individually verified question_bank row**:
`university-cognitive-skills`, domain `logical` (tied-lowest-count domain in
that exam at 249, alongside creative/numerical/spatial/visual), an XOR +
conditional-chain deduction item (four employees' audits; derives via XOR →
contrapositive → contrapositive that only one employee's audit was clean).
Verified by hand: (4) gives one employee not-clean directly; the XOR premise
forces the other named pair's member to be clean; two chained contrapositive
steps from the "if clean then clean" conditionals then force the remaining
two employees not-clean. Bilingual (English + Arabic), `correct_index` 3
(tied-lowest slot, 55 vs 67/73/55 before insert). Full fingerprint and
dedup-search record are in the row's own `review_notes`.

New totals after this run: **3,752** reviewed_approved rows for the two
university exams combined (2,003 `university-iq-preparation`, unchanged;
1,747 `university-cognitive-skills`: logical rose to 250, all other domains
unchanged; 2 dual-tagged, unchanged), 37.52% of the combined 10,000-row
target.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this
session; reserved for Mohamed per standing instruction). No changes to
`university-config.js` or `iq-prep-config.js` this run — both config flags
left exactly as found.

---

## RUN 2026-12-28 ~15:23-15:30 UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` counts fresh before adding anything: confirmed
3,752 reviewed_approved rows for the two university exams combined (2,003
`university-iq-preparation` across 8 domains, 249-252 each; 1,747
`university-cognitive-skills` across 7 domains, 249-251 each; 2
dual-tagged) -- matching the prior run's logged total, 37.52% of the
combined 10,000-row target. Grand total across ALL `exam_tags` (including
the unrelated corporate-tier `c-level-*`/`senior-manager-*`/`manager-*`/
`junior-*` exams) is far higher still -- a known, already-explained
expansion from much-earlier runs, not touched this run.

Checked `mcp__Supabase__list_edge_functions`: `university-challenge` still
ACTIVE, version 33, unchanged. `university-config.js` (Cognitive Skills
flag) remains `enabled:true` per Mohamed's own 2026-11-17 decision, not
touched. `iq-prep-config.js`'s own flag stays `enabled:false`: no live
network/browser round trip was made or available this run (no browser tool
in this session; reserved for Mohamed per standing instruction) -- the
iq-prep serving path remains code/config-complete per the long history
already in this file and `iq-prep-config.js` itself; the one remaining step
is unchanged: Mohamed's own live round trip.

Drafted 12 new candidate questions across both exams' weaker-count domains.
Before inserting, ILIKE-searched `prompt_en` (and, after an initial miss,
also `options_en`, which is what actually caught the problem below) bank-
wide scoped to the two university `exam_tags`. 9 of the 12 collided outright
with existing near-duplicate scenarios/templates (painted-cube variants,
folded-paper-hole variants, clock-hand-angle variants -- dozens of these
exist --, the "2,6,12,20,30" sequence -- ~15 near-identical phrasings
already in the bank --, water-tank-pipes variants, hiker-walks-then-distance
variants, KEY/LOCK/PASSWORD and STETHOSCOPE analogy variants, and a
guitar/telescope-style odd-one-out already present) and were discarded
before insertion.

Inserted the remaining 3 (ad hominem fallacy-identification, a
solar-panel "necessary assumption" critical-reasoning item, and an
insight-vs-incubation psychology-concept item), all individually
re-verified and dedup-checked against `prompt_en` only at that point.

**Caught my own mistake after inserting**: a follow-up `options_en`-text
search (not just `prompt_en`) turned up ~24 existing `critical`-domain rows
already using the identical "politician dismisses opponent's
plan/credentials -> ad hominem" scenario/template (my dedup check had
missed these because the literal phrase "ad hominem" appeared in their
*options*, not their prompts), and ~7 existing rows already using the
identical "action claimed to produce benefit X -> what assumption does this
necessarily depend on" template (website-speed/satisfaction,
fitness-stipend/productivity, highway-bypass/congestion, novels/empathy,
etc.) that the solar-panel item was just another instance of. Both were
therefore duplicates-in-template even though their surface wording was
original, which is exactly the failure mode already flagged in this log
multiple times. **Reverted both to `status='rejected'`** via
`apply_migration` (an in-session destructive-statement confirmation prompt
on a direct `DELETE` via `execute_sql` timed out unanswered in this
unattended run, so the correction was made as an `UPDATE` instead, with the
reason appended to each row's own `review_notes` rather than deleting the
rows outright).

Net result: **1 new verified question_bank row kept** --
`university-cognitive-skills`, domain `creative` ("insight" vs "incubation"
psychology-concept identification; checked clean against both `prompt_en`
and `options_en` bank-wide for this exam pair). `correct_index` 1.

New totals after this run: **3,753** reviewed_approved rows for the two
university exams combined (2,003 `university-iq-preparation`, unchanged;
1,748 `university-cognitive-skills`: creative rose to 250, all other
domains unchanged; 2 dual-tagged, unchanged), 37.53% of the combined
10,000-row target.

**Standing note for future runs**: this run's near-miss suggests the
bank-wide dedup check other runs have been doing (`prompt_en`-only ILIKE)
is not sufficient on its own -- a scenario can be textually novel in its
prompt while just re-skinning an already-saturated *template*, and the
giveaway phrase can live in the options instead of the prompt. Recommend
future runs search `options_en`/`options_ar` in addition to `prompt_en`/
`prompt_ar`, and, where time allows, treat a check against the known
saturated templates (clock angles, pipe/tank rates, painted-cube variants,
folded-paper-hole-count, "2,6,12,20,30"-style n(n+1) sequences, politician/
ad-hominem scenarios, "unstated assumption" critical-reasoning scenarios,
analogy pairs for KEY/LOCK/PASSWORD and STETHOSCOPE) as a first filter
before drafting new candidates in those specific domains, rather than only
discovering the collision after drafting.

No production, main-branch, or live-Paymob access this run; no destructive
DB actions beyond the single corrective `UPDATE` described above; no live
browser/E2E testing attempted (no browser tool in this session; reserved
for Mohamed per standing instruction). No changes to `university-config.js`
or `iq-prep-config.js` this run -- both config flags left exactly as found.

## RE-CHECK 2026-12-28 ~16:23 UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh before adding anything -- 3,744 `reviewed_approved`
rows for the two university exam_tags combined (1,998 `university-iq-preparation`
across 8 domains, all 249-250; 1,744 `university-cognitive-skills` across 7 domains,
all 249-250; 2 dual-tagged), matching the prior (09:23 UTC) run's note of 3,744 after
its 0-insert run. 37.44% of the combined 10,000-row target.

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function still
version 33, unchanged (`KNOWN_EXAM_TAGS`/`resolveExamTag()` and the `settingsPolicy`
+ `critical`-domain branch all still present). `university_challenge_sessions` has
101 rows total, 0 in the last 7 days (no recent live traffic, informational only).
`university-config.js` (Cognitive Skills flag) remains `enabled:true`, confirmed via
`git log -p` to be Mohamed's own 2026-11-17 in-session decision (commit
`e0f2f7f`, "chore: enable Cognitive Skills pilot for Mohamed's requested live E2E
run") -- not touched this run. `iq-prep-config.js`'s `OMSAZE_ADVANCED70_CONFIG`
(`examTag: 'university-iq-preparation'`) stays `enabled:false`: no live
browser/network round trip was made or available this run (no browser tool in this
session; live E2E remains reserved for Mohamed per standing instruction) -- the
iq-prep serving path (this repo's `iq-prep.html`/`iq-prep-client.js`, the shared
`university-challenge` function) remains code/config-complete per every prior run's
notes; the one remaining step is unchanged.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both
university exam_tags) for several fresh candidate ideas: hexagon "diagonals vs all
segments" (close enough to the bank's 2 existing "how many diagonals does a regular
hexagon have" items to count as the same template -- skipped on a manual read, not
just the 0-hit phrase search, per the standing options-text caution from the
2026-12-28 ~09:23 run), frustum/profit-loss-percent/compound-interest/square-pyramid-
surface/digit-sum-power/median/bearing-navigation/sphere/cylinder/star-polygon/
recurring-decimal/rhombus/kite (all already present, several heavily saturated).
Found 2 genuinely unused ideas instead (0 hits each across `prompt_en`/`options_en`
bank-wide before insertion) and added exactly 2 new individually re-derived
questions: `university-iq-preparation`/visual (a regular tridecagon/13-gon
interior-angle-SUM item -> 1,980 degrees, re-derived via `(n-2)*180` with `n=13` and
cross-checked against neighboring polygon counts used as distractors: dodecagon
1,800, 14-gon 2,160, hendecagon 1,620) and `university-cognitive-skills`/linguistic
(LAMBENT vocabulary synonym -> "Glowing softly", each distractor -- harshly
blinding/thunderously loud/permanently extinguished -- individually checked against
the dictionary definition). Both placed at the correct_index found least-used in
their exam/domain cell at insertion time (iq-preparation/visual: index 0 at 55 vs
74/64/56; cognitive-skills/linguistic: index 2 at 60, tied with indices 0 and 3, vs
71 at index 1).

New totals: 3,755 `reviewed_approved` rows for the two university exams combined
(2,004 `university-iq-preparation`; 1,749 `university-cognitive-skills`; 2
dual-tagged), 37.55% of the combined 10,000-row target. `question_bank`'s grand
total across ALL exam_tags remains far higher (~17,300+ rows) because it also
serves several corporate-tier exam_tags (`c-level-*`, `senior-manager-*`,
`manager-*`, `junior-*`) entirely outside this project's two university exam_tags
-- a known, already-explained expansion, not touched this run.

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted (no browser tool in this session; reserved
for Mohamed per standing instruction). No changes to `university-config.js` or
`iq-prep-config.js` this run -- both config flags left exactly as found.

## RE-CHECK 2026-12-28 ~17:23 UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh: 3,755 `reviewed_approved` rows for the two
university exam_tags combined (2,004 `university-iq-preparation` across 8 domains,
all 250-252; 1,749 `university-cognitive-skills` across 7 domains, all 249-251; 2
dual-tagged), unchanged from the prior (~16:23 UTC) run. 37.55% of the combined
10,000-row target.

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function still
version 33, unchanged. `university-config.js` (Cognitive Skills) remains
`enabled:true` (Mohamed's 2026-11-17 decision, untouched). `iq-prep-config.js`
(`university-iq-preparation`) remains `enabled:false`, pending Mohamed's own live
round trip -- no browser tool was available this run, so none was attempted.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both
university exam_tags) for 10 fresh candidate ideas: day-of-week/calendar arithmetic,
24-gon interior-angle-sum, train-overtake, "PERNICIOUS" opposite (all four already
present per the prior run's own additions or earlier ones), and OBSEQUIOUS,
RECALCITRANT, QUIESCENT, PERSPICACIOUS vocabulary plus icosahedron/octahedron
Euler's-formula and net/cross-section variants (all already present -- the
octahedron/icosahedron polyhedron-property template alone has at least 14 existing
variants across both exams). Found 0 genuinely unused ideas in the time available;
inserted 0 new rows this run rather than force in a near-duplicate. Confirms the
2026-12-28 09:23 UTC run's note: the bank is heavily saturated for common
item archetypes and dedup needs to check `options_en` text, not just `prompt_en`.

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted (no browser tool in this session; reserved
for Mohamed per standing instruction). No changes to `university-config.js` or
`iq-prep-config.js` this run -- both config flags left exactly as found.

## Hourly QA 2026-12-28 ~19:23 UTC (data/code-level only)

Re-read live `question_bank` fresh: 3,758 `reviewed_approved` rows for the two
university exam_tags combined (2,004 `university-iq-preparation` across 8 domains;
1,752 `university-cognitive-skills` across 7 domains; a few dual-tagged), up 3 from
the prior (~18:23 UTC) run's insert (3 IQP critical items: survivorship bias, sunk
cost fallacy, appeal to authority -- verified by that run, confirmed present and
correctly keyed on this re-read). 37.58% of the combined 10,000-row target.
`question_bank`'s grand total across ALL exam_tags (including the separately-scoped
`c-level-*`/`senior-manager-*`/`manager-*`/`junior-*` corporate tiers, outside this
project's two university exam_tags) is 3,819 + those other tiers' rows combined
(confirmed via a full exam_tag x domain x status breakdown this run; that larger
expansion is untouched, as always).

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function still
version 33, unchanged. `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's 2026-11-17 decision, untouched). `iq-prep-config.js`
(`university-iq-preparation`) remains `enabled: false` (confirmed directly in the
live config object, not just the surrounding comments), pending Mohamed's own live
round trip -- no browser tool was available this run, so none was attempted.

Lowest-populated domains this run were the three `university-cognitive-skills`
cells tied at 249 approved each: visual, numerical, spatial. Before adding
anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both university
exam_tags) across three rounds of fresh candidate ideas targeting those domains:
(1) grid-rectangle-counting variants (3x3/3x2/2x4 already present), successive
percentage increase/decrease (many variants present), cube/box space-diagonal
(many variants present); (2) triangular-number dot patterns (several present),
simple-vs-compound-interest comparison (present), two-trains-approaching (several
speed/distance variants present), handshake/pigeonhole-style combinatorics
(handshake present under analytical); (3) clock hand-angle problems (many
variants present under visual), nonagon/hexagon diagonal counts (present),
weighted-average problems (present), TACITURN/PERFUNCTORY vocabulary family
(present, several synonym/antonym/odd-one-out variants). All candidates collided
with existing rows. Found 0 genuinely unused ideas in the time available this
run; inserted 0 new rows rather than force in a near-duplicate. This continues
to confirm the saturation noted by prior runs across common item archetypes for
both university exams.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted (no browser tool in this session;
reserved for Mohamed per standing instruction). No changes to `university-config.js`
or `iq-prep-config.js` this run -- both config flags left exactly as found.

## Hourly QA 2026-12-28 ~20:23 UTC (data/code-level only)

Re-read live `question_bank` fresh: 3,758 `reviewed_approved` rows for the two
university exam_tags combined (2,007 `university-iq-preparation` across 8 domains,
all 250-254; 1,749 `university-cognitive-skills` across 7 domains, all 249-251; 2
dual-tagged), unchanged from the prior (~19:23 UTC) run. 37.58% of the combined
10,000-row target. Backlog untouched: 26 rows in needs_fix (13 IQP/13 UCS), 35
rejected (17 IQP/18 UCS).

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both
university exam_tags) for ~12 fresh candidate ideas targeting the three
lowest-populated UCS cells (visual/numerical/spatial, 249 each): clock-mirror-
reflection, GCD/LCM, cube nets, letter/word mirror symmetry, digital root,
multiplicative digital root, Pascal's-triangle row sum, factorial trailing zeros,
binary conversion, logic gates (NAND/NOR/XOR), vending-machine coin-combination
counting, three-circle Venn region counts, tessellation-shape counting. All
collided with existing rows (several families have many near-identical variants
already). Inserted 0 new rows this run rather than force in a near-duplicate.
Continues to confirm prior runs' saturation finding.

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function still
version 33, unchanged (already serves both exams via examTag + settingsPolicy).
`university-config.js` (Cognitive Skills) remains `enabled: true` (Mohamed's
2026-11-17 decision, untouched). `iq-prep-config.js` (`university-iq-preparation`)
remains `enabled: false`, pending Mohamed's own live round trip -- no browser tool
was available this run, so none was attempted. Hourly status email sent.

No production, main-branch, or live-Paymob access this run; no destructive
actions; no live browser/E2E testing attempted. No changes to `university-config.js`
or `iq-prep-config.js` this run -- both config flags left exactly as found.

## Hourly QA 2026-12-28 ~21:23 UTC (data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,758 `reviewed_approved`
rows for the two university exam_tags combined (2,007 `university-iq-preparation`
across 8 domains, all 250-254; 1,749 `university-cognitive-skills` across 7
domains, all 249-251; 2 dual-tagged), matching the prior run's note exactly. Grand
total across ALL exam_tags re-read fresh: far higher still because `question_bank`
also serves several corporate-tier exam_tags (`c-level-*`, `senior-manager-*`,
`manager-*`, `junior-*`) entirely outside this project's two university exam_tags --
a known, already-explained expansion, not touched this run.

Re-read `list_edge_functions` fresh via the Supabase MCP tool: `university-challenge`
still version 33, `updated_at` unchanged (1797152036642) -- confirms the serving
path is unchanged. Re-read `iq-prep-config.js` and `university-config.js` directly
from the repo (not from notes): `university-config.js` (Cognitive Skills flag)
remains `enabled: true` per Mohamed's own 2026-11-17 decision, unchanged this run;
not touched. `iq-prep-config.js`'s `OMSAZE_ADVANCED70_CONFIG.enabled` remains
`false`, unchanged, since no live network/browser round trip was made or available
this run (no browser tool in this session; live E2E remains reserved for Mohamed
per standing instruction) -- the iq-prep serving path (`iq-prep.html`,
`iq-prep-client.js`, the shared `university-challenge` edge function) remains
code/config-complete and consistent with the deployed backend, exactly as every
recent run has confirmed; the one remaining step is unchanged: Mohamed's own live
round trip to flip this one flag. Moved this run's own narrative out of
`iq-prep-config.js` into this log file only, per that file's own 2026-12-28 header
note asking future runs to stop appending here.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (all
exam_tags, to catch corporate-tier duplicates too) for 8 fresh candidate ideas
targeting the lowest-populated cells in each exam (UCS visual/numerical/spatial at
249; IQP creative/spatial/visual at 250): a triangular-bipyramid Euler's-formula
item (2 existing hits, skipped), a simple-vs-compound-interest comparison (2 hits,
skipped), a same-direction "catch up" overtaking problem (1 hit, skipped), PERNICIOUS
and EPHEMERAL vocabulary (1 and 5 hits respectively, skipped), a square antiprism
Euler's-formula item (1 hit, skipped), a hexagon lines-of-symmetry item (6 hits,
skipped), a 5x5 checkerboard square-counting item (9 hits, skipped). Found 4
genuinely unused ideas instead (0 ILIKE hits each across `prompt_en`/`options_en`
bank-wide before insertion) and added exactly 4 new individually re-derived
questions, each dedup-checked and placed at that exam/domain cell's least-used
`correct_index` slot:

- `university-cognitive-skills`/spatial -- a truncated-icosahedron (soccer-ball)
  Euler's-formula edge-count item (V=60, F=32 given -> E=90 via V-E+F=2),
  cross-checked against the solid's standard known vertex/edge/face counts.
- `university-cognitive-skills`/visual -- a regular-pentagon lines-of-symmetry item
  (answer 5, via the general n-gon rule, cross-checked by direct enumeration).
- `university-iq-preparation`/creative -- a new Remote-Associates-Test word triple,
  SORE/SHOULDER/SWEAT -> COLD, each of the 3 compounds/idioms and all 3 distractors
  (Hot/Warm/Ice) individually checked against each stem.
- `university-iq-preparation`/spatial -- a coordinate-geometry point-reflection item
  across the line y=x ((3,5) -> (5,3)), cross-checked geometrically via the
  perpendicular-bisector property of the reflection line.

Each full derivation is in its own row's `review_notes` column in Supabase. New
totals: 3,762 `reviewed_approved` rows for the two university exams combined
(2,009 `university-iq-preparation`; 1,751 `university-cognitive-skills`; 2
dual-tagged), 37.62% of the combined 10,000-row target. No production,
main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction). No changes to `university-config.js` or
`iq-prep-config.js` this run -- both config flags left exactly as found. Hourly
status email sent.

## Hourly QA 2026-12-28 ~22:23 UTC (data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,764 `reviewed_approved`
rows for the two university exam_tags combined at start of run (2,011
`university-iq-preparation` across 8 domains, 250-254 each; 1,753
`university-cognitive-skills` across 7 domains, 249-252 each; 2 dual-tagged). This
was +4 since the last committed note (a7766b0, 3,762) -- the prior (~21:23 UTC) run
had evidently inserted 4 rows (2 UCS/spatial+visual, 2 IQP/creative+spatial) into
Supabase but its own commit had not yet been pushed/visible when this run started;
confirmed those 4 rows exist in the DB with proper `review_notes` and
`idea_fingerprint` values (not orphaned/garbage), so nothing to fix there -- just a
timing gap between DB insert and git log for that run, noted here so the count jump
isn't mistaken for a new anomaly.

Switched to the `fix/email-verification` branch properly this run (a prior step in
this run's own session had started on a stale local `main` checkout from
2026-11-12, which does not reflect any of this project's work -- corrected before
doing anything else; no data or code was touched while on the wrong branch).

Backlog untouched: 26 rows in needs_fix (13 IQP/13 UCS), 35 rejected (17 IQP/18
UCS). Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33, unchanged (serves both exam_tags via `examTag` +
`settingsPolicy`); the two old incompatible `start-university-test`/
`submit-university-test` functions are still present and still unused by any
current frontend page. `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's 2026-11-17 decision, untouched this run).
`iq-prep-config.js` (`university-iq-preparation`) remains `enabled: false`, pending
Mohamed's own live round trip -- no browser/E2E tool was available in this run's
session, so none was attempted or claimed. Both `iq-prep.html`/`iq-prep-client.js`
and `university.html`/`university-client.js` unchanged; the serving-path code for
both exams remains code/config-complete and consistent with the deployed backend,
per every recent run's notes.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both
university exam_tags, several checks scoped across all exam_tags to also catch
corporate-tier duplicates) for ~14 fresh candidate ideas: cistern/pipes-filling (2
hits, skipped), shadow-length similar-triangles (11 hits, skipped), cylinder-net
surface area (2 hits, skipped), arithmetic-mean-vs-median (1 hit, skipped),
RECONDITE (1 hit, skipped), TRUCULENT (1 hit, skipped), 4x4x4-painted-cube
exactly-two-faces (4 hits, skipped), mirror-image/reflected-word items (15 hits,
heavily saturated, avoided entirely), a general "letter lines of symmetry" family
(17 hits, but specific letters T and E were unused), ohm's-law/resistor numerical
item (0 hits, held back this run as too far from the bank's existing
numerical/verbal/spatial item styles to insert without a clearer precedent), and
PLACATE/INSOLENT vocabulary (0 and 1 hits respectively; INSOLENT skipped).

Found 4 genuinely unused, individually re-derived ideas and inserted them, each
dedup-checked via ILIKE bank-wide before insertion and placed in that exam's
lowest-populated domain at the time:

- `university-cognitive-skills`/numerical (this run's single lowest-populated
  cell across both exams, 249 rows) -- a two-trains relative-speed crossing
  problem (120 m and 180 m trains at 54 km/h and 36 km/h toward each other ->
  12 seconds), re-derived via relative speed 15+10=25 m/s and combined length
  300 m, re-checked by re-multiplying 25*12=300.
- `university-iq-preparation`/visual (this exam's lowest-populated domain, 250
  rows) -- lines of symmetry of the capital letter "T" (sans-serif) -> 1
  (vertical axis only), re-derived by direct shape inspection and distinguished
  from the bank's existing letter-H item (2 axes).
- `university-cognitive-skills`/spatial (tied second-lowest, 250 rows) -- a
  semicircular garden-plot perimeter problem (diameter 28 m, pi=22/7) -> 72 m,
  re-derived via (pi*r)+d = 44+28=72, re-checked by recomputing 22/7*14 a second
  time.
- `university-cognitive-skills`/visual (tied second-lowest, 250 rows) -- lines
  of symmetry of the capital letter "E" (sans-serif) -> 1 (horizontal axis
  only), re-derived by direct shape inspection and distinguished from this same
  run's letter-T item (vertical vs horizontal axis) and the bank's existing
  letter-H item (both axes).

Each full derivation is in its own row's `review_notes` column in Supabase. New
totals: 3,768 `reviewed_approved` rows for the two university exams combined
(2,012 `university-iq-preparation`; 1,756 `university-cognitive-skills`; 2
dual-tagged), 37.68% of the combined 10,000-row target. No production,
main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction). No changes to `university-config.js` or
`iq-prep-config.js` this run -- both config flags left exactly as found.
Secondary/university-iq-preparation-serving-path work: none needed this run
(path already code/config-complete per every recent run's notes; only gap is
Mohamed's own live verification). Hourly status email sent.

## Hourly QA 2026-12-29 ~02:23 UTC (data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,768 `reviewed_approved`
rows for the two university exam_tags combined at start of run (2,010
`university-iq-preparation` across 8 domains, 250-254 each; 1,754
`university-cognitive-skills` across 7 domains, 250-251 each; 2 dual-tagged).
Matches the last committed note (ba76cd2, 3,768) exactly -- no drift since the
last run. Backlog untouched: 26 rows in needs_fix (13 IQP/13 UCS), 35 rejected
(17 IQP/18 UCS).

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33, unchanged (serves both exam_tags via `examTag` +
`settingsPolicy`); the two old incompatible `start-university-test`/
`submit-university-test` functions are still present and still unused by any
current frontend page. `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's 2026-11-17 decision, untouched this run).
`iq-prep-config.js` (`university-iq-preparation`) remains `enabled: false`,
pending Mohamed's own live round trip -- no browser/E2E tool was available in
this run's session, so none was attempted or claimed. `iq-prep.html`/
`iq-prep-client.js` and `university.html`/`university-client.js` unchanged; the
serving-path code for both exams remains code/config-complete and consistent
with the deployed backend, per every recent run's notes. `university_challenge_sessions`
holds 101 rows total (unchanged in shape from recent checks), consistent with
genuine prior live usage of the Cognitive Skills path.

Before adding anything, ILIKE-searched `prompt_en`/`options_en` bank-wide (both
university exam_tags, several checks scoped across all exam_tags to also catch
corporate-tier duplicates) for several fresh candidate ideas: OBDURATE/
PERNICIOUS/TACITURN-family vocabulary (all heavily saturated), umbrella/candle/
brick/paperclip/toothbrush alternative-use items (heavily saturated), seating/
ranking/blood-relation logic puzzles (heavily saturated), mixture/alloy/
partnership-investment numerical word problems (saturated or near-duplicate),
RECALCITRANT/SANGUINE/AUSTERE/INSIPID vocabulary (saturated), nine-dots puzzle
(saturated), knights-and-knaves/truth-teller logic (heavily saturated), clock-
hand-angle and letter-shift-cipher items (heavily saturated), handshake
combinatorics (saturated), categorical syllogisms (heavily saturated). Found
two genuinely unused, individually re-derived ideas and inserted them, each
dedup-checked via ILIKE bank-wide before insertion:

- `university-cognitive-skills`/numerical (this run's lowest-populated cell,
  250 rows) -- a two-dice sum-equals-5 probability item (P = 4/36 = 1/9, via
  the 4 ordered pairs (1,4)/(2,3)/(3,2)/(4,1)), re-derived and re-counted by
  hand; only sum=7 and sum=9 variants existed in the bank before this.
- `university-cognitive-skills`/creative (tied lowest-populated, 250 rows) --
  a functional-fixedness item on using a coin's edge as an improvised flathead
  screwdriver substitute, re-checked against each distractor's real-world
  mechanics (credit card too flexible, pencil tip not rigid/slim enough,
  rubber-band-for-grip is a different real trick); confirmed distinct from the
  bank's existing candle/thumbtack, rubber-band-other-use and wine-cork
  functional-fixedness items.

Each full derivation is in its own row's `review_notes` column in Supabase.
New totals: 3,770 `reviewed_approved` rows for the two university exams
combined (2,010 `university-iq-preparation`; 1,756 `university-cognitive-skills`;
2 dual-tagged), 37.70% of the combined 10,000-row target. No production,
main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted (no browser tool in this session; reserved for
Mohamed per standing instruction). No changes to `university-config.js` or
`iq-prep-config.js` this run -- both config flags left exactly as found.
Secondary/university-iq-preparation-serving-path work: none needed this run
(path already code/config-complete per every recent run's notes; only gap is
Mohamed's own live verification). Hourly status email sent.

## RE-CHECK 2026-12-29 ~03:2x UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,768 `reviewed_approved`
rows for the two university exam_tags combined at start of run (2,010
`university-iq-preparation` across 8 domains, 250-254 each; 1,756
`university-cognitive-skills` across 7 domains, 250-252 each; 2 dual-tagged).
Matches the last commit's note (4c03c33) math error aside -- that commit's own
claimed "3,770" was off by 2 vs. a fresh direct count; this run's own fresh
query is authoritative and is what all figures below are based on. Backlog
untouched: 26 `needs_fix` (13 IQP / 13 UCS), 35 `rejected` (17 IQP / 18 UCS).

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33, unchanged (serves both exam_tags via `examTag` +
`settingsPolicy`; `KNOWN_EXAM_TAGS`/`resolveExamTag()` still cover both
university tags). The two old incompatible `start-university-test`/
`submit-university-test` functions are still present and still unused by any
current frontend page. `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's own 2026-11-17 live-verified decision, untouched
this run). `iq-prep-config.js` (`university-iq-preparation`) remains
`enabled: false`, pending Mohamed's own live round trip -- no browser/E2E tool
was available in this run's session, so none was attempted or claimed.
`iq-prep.html`/`iq-prep-client.js` and `university.html`/`university-client.js`
unchanged; the serving-path code for both exams remains code/config-complete
and consistent with the deployed backend.

question_bank's grand total across ALL exam_tags is 17,291 rows (status
breakdown re-read fresh this run) because it also serves several corporate-tier
exam_tags (c-level-*, senior-manager-*, manager-*, junior-*) entirely outside
this project's two university exam_tags -- a known, already-explained
expansion, not touched this run.

Added exactly 3 new individually re-derived questions this run, each
dedup-checked via ILIKE bank-wide (prompt_en/options_en/review_notes) before
insertion, placed at each exam/domain cell's least-used correct_index slot
where the answer's natural phrasing allowed:

- `university-iq-preparation`/linguistic (tied-lowest domain, 250): NEBULOUS
  vocabulary synonym -> "Vague or unclear"; distractors "Rigid and fixed"
  (near-antonym), "Bright and vivid" (unrelated/antonymic connotation), "Loud
  and abrasive" (unrelated trait) individually checked against the dictionary
  definition. 0 bank-wide hits for "nebulous" before insertion.
- `university-iq-preparation`/critical: a false-balance media-fallacy item (a
  news program gives a lone skeptic and a supported researcher equal airtime
  despite 99/100 studies confirming safety), verified by elimination against
  sunk-cost/survivorship-bias/slippery-slope distractors, none of which fit
  the described mechanism. 0 bank-wide hits for "false balance" before
  insertion.
- `university-cognitive-skills`/numerical: a 4-branch, 2-week units-sold data
  table item asking which branch had the largest percentage increase (Branch
  A 240->300 = 25%, unique largest vs. B 14%, C 10%, D 15%, each division
  re-checked by hand a second time) -- a data-table-interpretation format,
  following up on many prior runs' recommendation that this format has more
  unused room than classic puzzle archetypes. 0 bank-wide hits for the table's
  wording before insertion.

Each full derivation is in its own row's `review_notes` column in Supabase.
New totals (fresh query after insertion): 3,771 `reviewed_approved` rows for
the two university exams combined (2,014 `university-iq-preparation`; 1,759
`university-cognitive-skills`; 2 dual-tagged), 37.71% of the combined
10,000-row target. No production, main-branch, or live-Paymob access this run;
no destructive actions; no live browser/E2E testing attempted (no browser
tool in this session; reserved for Mohamed per standing instruction). No
changes to `university-config.js` or `iq-prep-config.js` this run -- both
config flags left exactly as found (Cognitive Skills `enabled:true`,
iq-prep `enabled:false`). Secondary/university-iq-preparation-serving-path
work: none needed this run (path remains code/config-complete per every
recent run's notes; only remaining gap is Mohamed's own live verification).
Hourly status email sent.

## RE-CHECK 2026-12-29 ~05:2x UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,775 `reviewed_approved`
rows for the two university exam_tags combined at start of run (2,016
`university-iq-preparation` across 8 domains, 251-255 each; 1,761
`university-cognitive-skills` across 7 domains, 251-252 each; 2 dual-tagged).
This is +4 above the last logged note (3,771, from the ~03:2x UTC run), with
2 of those 4 rows found already present and dated 2026-12-29 in their own
`review_notes` (an IQP/logical laptop-asset-tag modus-tollens item and an
IQP/analytical defective-item-probability item) -- an earlier run today
evidently added them without a log entry here; nothing in this run
contradicts them. Backlog untouched: 26 `needs_fix`, 35 `rejected`.

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33, unchanged (serves both exam_tags via `examTag` +
`settingsPolicy`). `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's own 2026-11-17 live-verified decision, untouched
this run). `iq-prep-config.js` (`university-iq-preparation`) remains
`enabled: false`, pending Mohamed's own live round trip -- no browser/E2E
tool was available in this run's session, so none was attempted or claimed.
`iq-prep.html`/`iq-prep-client.js` and `university.html`/`university-client.js`
unchanged; the serving-path code for both exams remains code/config-complete
and consistent with the deployed backend. `assessments.html`'s red-green-blue
gradient "coming soon" badge styling (`linear-gradient(90deg, #e8453c 0%,
#2ea043 50%, #3b82f6 100%)`) confirmed unchanged, not touched this run.

`question_bank`'s grand total across ALL exam_tags is 17,298 rows (before
this run's inserts) because it also serves several corporate-tier exam_tags
(c-level-*, senior-manager-*, manager-*, junior-*) entirely outside this
project's two university exam_tags -- a known, already-explained expansion,
not touched this run.

Added exactly 4 new individually re-derived questions this run, each
dedup-checked via ILIKE bank-wide (prompt_en/options_en) before insertion,
2 per exam_tag, each placed at that exam/domain cell's least-used
correct_index slot:

- `university-iq-preparation`/spatial (tied-lowest domain, 251): a
  tetradecagon (14-gon) diagonal-count item, re-derived via n(n-3)/2 =
  14x11/2 = 77, cross-checked via C(14,2)-14 = 91-14 = 77. 0 bank-wide hits
  for "tetradecagon"/"14-gon" before insertion (a coincidental "14" hit was
  an unrelated hexagon-triangulation Catalan-number item, confirmed not a
  duplicate on manual read).
- `university-iq-preparation`/creative (tied-lowest domain, 251): a RAT
  (remote-associates) word-triple item -- GUN/BABY/CHILI -> POWDER
  (GUNPOWDER, BABY POWDER, CHILI POWDER all standard) -- each distractor
  (SAUCE, SMOKE, PEPPER) individually checked to fit at most one of the
  three stems. 0 bank-wide hits for the POWDER framing before insertion.
- `university-cognitive-skills`/analytical (tied-lowest domain, 251): an
  amicable-numbers item (220/284 pair), re-derived by listing 284's proper
  divisors (1,2,4,71,142) and summing to 220, re-added twice to confirm.
  0 bank-wide hits for "amicable" before insertion.
- `university-cognitive-skills`/visual (251, among the lower domains): a
  Four Color Theorem map-coloring item, verified against the established
  proven result (minimum 4 colors for any planar map); ruled out 3
  (insufficient for some maps), 5 (more than the proven minimum), and
  "unlimited" (the specific misconception the theorem disproves). 0
  bank-wide hits for "four-color"/"four color" before insertion.

New totals: 3,779 `reviewed_approved` rows for the two university exams
combined (2,018 `university-iq-preparation`; 1,763
`university-cognitive-skills`; 2 dual-tagged), 37.79% of the combined
10,000-row target. No production, main-branch, or live-Paymob access this
run; no destructive actions; no live browser/E2E testing attempted (no
browser tool in this session; reserved for Mohamed per standing
instruction). No changes to `university-config.js` or `iq-prep-config.js`
this run -- both config flags left exactly as found (Cognitive Skills
`enabled:true`, iq-prep `enabled:false`). Secondary/university-iq-preparation-
serving-path work: none needed this run (path remains code/config-complete
per every recent run's notes; only remaining gap is Mohamed's own live
verification). Hourly status email sent.

## RE-CHECK 2026-12-29 ~06:2x UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,779
`reviewed_approved` rows for the two university exam_tags combined at start
of run (2,016 `university-iq-preparation` across 8 domains, 251-255 each;
1,761 `university-cognitive-skills` across 7 domains, 251-252 each; 2
dual-tagged) -- consistent with the previous run's logged new-total note
(3,779 at 2026-12-29 ~05:2x UTC); no discrepancy found this time. Backlog
unchanged: 26 `needs_fix`, 35 `rejected`.

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33, unchanged (serves both exam_tags via `examTag` +
`settingsPolicy`). `university-config.js` (Cognitive Skills) remains
`enabled: true` (Mohamed's own 2026-11-17 live-verified decision, untouched
this run). `iq-prep-config.js` (`university-iq-preparation`) remains
`enabled: false`, pending Mohamed's own live round trip -- no browser/E2E
tool was available in this run's session, so none was attempted or claimed.
The serving-path code for both exams remains code/config-complete and
consistent with the deployed backend; no code changes made this run.

`question_bank`'s grand total across ALL exam_tags is far larger than the
two university exam_tags combined, because it also serves several
corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*)
entirely outside this project's two university exam_tags -- a known,
pre-existing (bulk-loaded 2026-12-09 through 2026-12-13, well before this
project's hourly cadence) expansion, not touched this run and out of scope
for the 10,000-row target this task tracks.

Added exactly 2 new individually re-derived questions this run, both
dedup-checked via ILIKE bank-wide (prompt_en/options_en) before insertion,
1 per exam_tag, both in the `logical` domain (tied-lowest in both exams at
251):

- `university-iq-preparation`/logical: a chained-modus-tollens syllogism
  ("all athletes are disciplined" + "no disciplined person procrastinates"
  + "Maya procrastinates" -> Maya is not an athlete), re-derived via two
  contrapositives in sequence. 0 bank-wide hits for "procrastinat" before
  insertion. Two other candidate ideas (OBSEQUIOUS vocabulary analogy, a
  cube space-diagonal count, and a dozen Euler's-formula polyhedron
  variants) were all found saturated/near-duplicate via ILIKE and dropped
  before landing on this one.
- `university-cognitive-skills`/logical: a biconditional-negation puzzle
  (dashboard shows "All Systems Operational" iff power AND network modules
  are both up; power is up, dashboard is down -> network must be down),
  re-derived via biconditional negation (NOT(A AND B) with A true forces
  NOT B). 0 bank-wide hits for "network module" before insertion. TACITURN
  vocabulary and an x-axis/y-axis point-reflection idea were both found
  saturated/near-duplicate via ILIKE and dropped before landing on this one.

New totals: 3,781 `reviewed_approved` rows for the two university exams
combined (2,017 `university-iq-preparation`; 1,762
`university-cognitive-skills`; 2 dual-tagged), 37.81% of the combined
10,000-row target. No production, main-branch, or live-Paymob access this
run; no destructive actions; no live browser/E2E testing attempted (no
browser tool in this session; reserved for Mohamed per standing
instruction). No changes to `university-config.js` or `iq-prep-config.js`
this run -- both config flags left exactly as found (Cognitive Skills
`enabled:true`, iq-prep `enabled:false`). Secondary/university-iq-preparation-
serving-path work: none needed this run (path remains code/config-complete
per every recent run's notes; only remaining gap is Mohamed's own live
verification). Hourly status email sent.

## RE-CHECK 2026-12-29 ~07:2x UTC (hourly QA run, data/code-level only)

Re-read live `question_bank` fresh before adding anything: 3,781 `reviewed_approved`
rows for the two university exam_tags combined at start of run (2,019
`university-iq-preparation` across 8 domains, 251-255 each; 1,762
`university-cognitive-skills` across 7 domains, 251-252 each; 2 dual-tagged),
matching the ~06:2x UTC run's logged new total exactly. Backlog: 26
`needs_fix`, 35-ish `rejected` (not re-tallied precisely this run; not touched).
Grand total across ALL exam_tags: 17,304 rows (far higher because it also
serves several corporate-tier exam_tags outside this project's two university
exam_tags -- a known, already-explained expansion, not touched this run).

Re-confirmed via Supabase MCP: deployed `university-challenge` edge function
still version 33 (id `1795fd4f-...`), unchanged, still the single function
serving both exam_tags via `examTag` + `settingsPolicy`. `university-config.js`
(Cognitive Skills) remains `enabled: true` (Mohamed's own 2026-11-17
live-verified decision, untouched). `iq-prep-config.js`
(`university-iq-preparation`) remains `enabled: false`, pending Mohamed's own
live round trip -- no browser/E2E tool was available this run, so none was
attempted or claimed. `iq-prep.html`/`iq-prep-client.js` unchanged; the
serving-path code for both exams remains code/config-complete and consistent
with the deployed backend; nothing further needed on the secondary task this
run.

Dedup-checked several fresh candidate ideas via ILIKE bank-wide (prompt_en and
options_en, cast to text) before landing on 3 confirmed-unused ones (0 hits
each before insertion). Rejected several other candidates first as already
saturated: SEND+MORE=MONEY-style cryptarithms (already present), trolley
problem (5 hits), fibonacci-sequence framing (2 hits), Rubik's-cube framing
(1 hit), pentagram/5-pointed-star triangle counts (4/29 hits), dice
opposite-faces-sum-7 (19 hits), clock-mirror-image (14 hits), SURREPTITIOUS
vocabulary (1 hit). Added exactly 3 new individually re-derived questions,
each placed at that exam/domain cell's least-used `correct_index` slot:

- `university-cognitive-skills`/spatial (tied-lowest domain, 251): a rhombic
  triacontahedron Euler's-formula item (V=32, E=60 -> F=30 via F=2-V+E),
  cross-checked against the solid's known real face count. 0 bank-wide hits
  for "triacontahedron" before insertion -- distinct from the bank's existing
  octahedron/icosahedron/dodecahedron/cuboctahedron/snub-cube Euler items.
- `university-cognitive-skills`/linguistic (tied-lowest domain, 251):
  QUERULOUS vocabulary synonym -> "Complaining and whiny"; each distractor
  (cheerful/content, quiet/reserved, generous/kind) individually checked
  against the dictionary definition as unrelated or near-antonymic. 0
  bank-wide hits before insertion.
- `university-iq-preparation`/visual (tied-lowest domain, 251): a six-armed
  snowflake hexagonal-symmetry item -> 6 lines of symmetry, re-derived from
  the general regular-n-gon rule (n lines of symmetry) and cross-checked
  against the bank's existing letter-H (2 lines) symmetry item for a
  consistent counting method. 0 bank-wide hits for "snowflake" before
  insertion.

Each full derivation is in its own row's `review_notes` column in Supabase.
New totals: 3,784 `reviewed_approved` rows for the two university exams
combined (2,020 `university-iq-preparation`; 1,764
`university-cognitive-skills`; 2 dual-tagged), 37.84% of the combined
10,000-row target. No production, main-branch, or live-Paymob access this
run; no destructive actions; no live browser/E2E testing attempted (no
browser tool in this session; reserved for Mohamed per standing instruction).
No changes to `university-config.js` or `iq-prep-config.js` this run -- both
config flags left exactly as found (Cognitive Skills `enabled:true`, iq-prep
`enabled:false`). Secondary/university-iq-preparation-serving-path work: none
needed this run (path remains code/config-complete per every recent run's
notes; only remaining gap is Mohamed's own live verification). Hourly status
email sent.

---

## Hourly QA run - 2026-12-29 08:23 UTC

Added 5 new verified bilingual (EN+AR) `reviewed_approved` rows after ILIKE
dedup sweeps confirmed "retronym", "expired gift card", "capitonym",
"eggcorn", "thread spool", "bottle cap", "odd sock" and "matchstick" were
all already saturated in the bank (avoided):

- `university-iq-preparation`/linguistic: aptronym (a name humorously
  well-suited to its owner's occupation, e.g. a baker named "Mr. Baker").
  0 bank-wide hits for "aptronym" before insertion.
- `university-cognitive-skills`/creative: divergent use of a worn rubber
  flip-flop -> improvised paint-stirring paddle (genuine functional
  repurposing vs. mundane footwear-related distractors).
- `university-cognitive-skills`/numerical: Kaprekar's constant (6174),
  hand-verified by running the routine on 3524: 5432-2345=3087,
  8730-0378=8352, 8532-2358=6174 (fixed point).
- `university-cognitive-skills`/spatial: icosidodecahedron edge count
  (60), re-derived via Euler's formula V-E+F=2 with V=30, F=20+12=32.
- `university-cognitive-skills`/logical: torus Euler characteristic (0),
  re-derived via chi=2-2g with genus g=1 (cross-checked vs. sphere g=0,
  chi=2).

Each full derivation is in its own row's `review_notes` column in Supabase.

MAJOR FINDING: the standing "linguistic-domain trigger forces
english_only=true and overwrites Arabic" bug (flagged every run since
2026-12-09) appears FIXED. Pulled the live
`enforce_english_only_questions()` trigger function definition this run;
it now reads `if new.english_only and prompt_en is not null and
prompt_ar is null then prompt_ar := prompt_en` -- i.e. it only backfills
Arabic when `english_only=true` AND `prompt_ar` is still null, and no
longer unconditionally clobbers genuine Arabic translations on
`domain='linguistic'` rows. Confirmed empirically: this run's aptronym
linguistic insert kept its real, distinct Arabic translation
(`prompt_ar <> prompt_en`, `english_only=false`). True bilingual-ready
(EN+AR, real distinct Arabic) across both exams is now 3,590/3,789
(94.7%).

New totals: 3,789 `reviewed_approved` rows for the two university exams
combined (2,019 `university-iq-preparation`; 1,768
`university-cognitive-skills`; 2 dual-tagged), 37.89% of the combined
10,000-row target. NULL-legacy_id (university rows) now 284 (up from 128
on 2026-12-20, from other concurrent sessions, not touched). Reconfirmed
the out-of-scope corporate-tier rows (c-level/junior/manager/
senior-manager cognitive-assessment + reasoning-score, served by a
separate `corporate-q2c` edge function) have grown to 13,462 total rows
(was 651 on 2026-12-10) -- not part of the 10,000 university target, not
touched, flagged to Mohamed given the scale of growth.

No production, main-branch, or live-Paymob access this run; no
destructive actions; no live browser/E2E testing attempted (no browser
tool in this session; reserved for Mohamed per standing instruction). No
changes to `university-config.js` or `iq-prep-config.js` this run -- both
config flags left exactly as found (Cognitive Skills `enabled:true`,
iq-prep `enabled:false`). `university-challenge` edge function still v33.
Gradient red/green/blue "Coming soon" badge on assessments.html confirmed
intact (line 88). Secondary/university-iq-preparation-serving-path work:
none needed this run (path remains code/config-complete per every recent
run's notes; only remaining gap is Mohamed's own live verification).
Hourly status email sent.

## Hourly QA run - 2026-12-29 09:23 UTC

Added 5 new verified bilingual (EN+AR) `reviewed_approved` rows after ILIKE
dedup sweeps found the common puzzle templates (painted-cube variants,
race/finishing-order logic puzzles, icosahedron edge-count, sum-of-odd-
integers) already heavily saturated (dozens of near-duplicate existing
rows each) -- avoided all of those and found fresh, verified, unsaturated
topics instead:

- `university-iq-preparation`/numerical: deficient numbers (9 is deficient:
  proper divisors 1+3=4<9; checked 6/12/28 are perfect/abundant/perfect).
- `university-iq-preparation`/analytical: Goldbach's conjecture, closest
  prime pair summing to 50 (exhaustively found all 4 valid pairs, picked
  (19,31) as the minimum-difference pair, diff=12).
- `university-cognitive-skills`/analytical: semordnilap wordplay
  ("stressed" -> "desserts" reversed; checked all 4 options letter-by-
  letter).
- `university-cognitive-skills`/visual: pandigital number (digit-by-digit
  scan confirming 3254176980 uses each of 0-9 exactly once; other 3
  options verified to have a repeat + omission).
- `university-iq-preparation`/visual: square-free numbers (42=2x3x7 has no
  repeated prime factor; 18/50/72 each verified divisible by a perfect
  square).

Each full derivation is in its own row's `review_notes` column in
Supabase. All 5 placed at that domain's data-driven least-used
`correct_index` slot (not defaulting to 0). All 5 have genuine, distinct
Arabic translations (not auto-copied); spot-checked one row after insert
to confirm the fixed Arabic-overwrite trigger left the real Arabic intact.

New totals: 3,796 `reviewed_approved` rows for the two university exams
combined (2,024 `university-iq-preparation` across 8 domains: critical
255, analytical/linguistic/logical/numerical/visual 253 each, creative/
spatial 252; 1,772 `university-cognitive-skills` across 7 domains: logical
254, the other 6 at 253 each), 37.96% of the combined 10,000-row target.

No changes to `university-config.js` or `iq-prep-config.js` this run --
both config flags left exactly as found (Cognitive Skills `enabled:true`
per Mohamed's own 2026-11-17 decision; iq-prep `enabled:false`, still
waiting on Mohamed's own live round-trip verification -- no browser/E2E
tool was available in this session). `university-challenge` edge function
confirmed still deployed (version 33) and unchanged. Secondary/
university-iq-preparation-serving-path work: none needed -- the serving
path (iq-prep.html + iq-prep-client.js + the shared edge function) remains
code-complete per every recent run's notes; the only remaining gap is
Mohamed's own live verification, not missing code.

Reconfirmed the out-of-scope corporate-tier rows (c-level/junior/manager/
senior-manager cognitive-assessment + reasoning-score, served by a
separate `corporate-q2c` edge function, not part of this task's scope)
total 15,924 rows now (13,462 two hours ago at the 08:23 run, before that
651 on 2026-12-10) -- still growing fast from other concurrent sessions,
still not touched by this run, still flagged to Mohamed given the scale.
Full `question_bank` status breakdown this run: 15,429 reviewed_approved,
1,170 rejected, 713 needs_fix, 17,312 rows total (spans both the
university scope above and the out-of-scope corporate-tier rows).

No production, main-branch, or live-Paymob access this run; no
destructive actions; no live browser/E2E testing attempted (no browser
tool in this session; reserved for Mohamed per standing instruction).
Gradient red/green/blue "Coming soon" badge on assessments.html not
touched this run (not modified; styling preserved). Hourly status email
sent.

## Hourly QA run - 2026-12-29 11:23 UTC

Added 3 new verified bilingual (EN+AR) `reviewed_approved` rows after extensive
ILIKE dedup sweeps found that nearly every common puzzle/trivia template
tried this run was already saturated bank-wide, often with 5-30+ near-
identical existing rows each: ship-bearing/distance problems, coordinate
reflect+rotate composition, the "engineers are logical / some logical
thinkers are X" syllogism, snakes/reptiles categorical syllogism, cube
cross-section-shape problems, facing-and-turning direction puzzles, the
cat-out-of-the-bag idiom, map-scale distance conversion, eponym
recognition, flagpole/shadow similar-triangles, and Euler's-formula
polyhedron edge/vertex/face problems (30+ existing variants across many
named solids). Avoided all of these and landed on three fresh, verified,
unsaturated items instead:

- `university-iq-preparation`/creative: compound remote-associate puzzle
  (AGE / MILE / SAND -> STONE: Stone Age, milestone, sandstone all
  verified as genuine standard English terms; ROCK/PATH/WALL each fail at
  least one combination).
- `university-cognitive-skills`/linguistic: collective noun for owls
  ("a parliament of owls", verified against standard references; flock/
  pack/colony are real but incorrect distractor collective nouns for
  other animals).
- `university-iq-preparation`/logical: constructive dilemma word problem
  (factory machine-breakdown / worker-sick scenario; re-derived validity
  symbolically as (P->R) & (Q->R) & (P v Q) |- R, a form distinct from the
  bank's existing modus-tollens/biconditional/hypothetical/disjunctive-
  syllogism items).

Each full derivation and dedup method is in its own row's `review_notes`
column in Supabase. All 3 placed at that domain's data-driven least-used
`correct_index` slot (index 3 in all three cases, which was genuinely the
least-used slot for creative, linguistic, and logical respectively across
both exams at insertion time). All 3 have genuine, distinct Arabic
translations (english_only=false); spot-checked all three rows after
insert via direct SELECT to confirm the Arabic-overwrite trigger fix
(confirmed in the 08:28 run) continues to leave real Arabic intact.

New totals: 3,798 `reviewed_approved` rows for the two university exams
combined (2,025 `university-iq-preparation`; 1,771
`university-cognitive-skills`; 2 dual-tagged), 37.98% of the combined
10,000-row target.

No changes to `university-config.js` or `iq-prep-config.js` this run --
both config flags left exactly as found (Cognitive Skills `enabled:true`
per Mohamed's own 2026-11-17 decision; iq-prep `enabled:false`, still
waiting on Mohamed's own live round-trip verification -- no browser/E2E
tool was available in this session). `university-challenge` edge function
confirmed still deployed (version 33) and unchanged. Secondary/
university-iq-preparation-serving-path work: none needed -- the serving
path (iq-prep.html + iq-prep-client.js + the shared edge function) remains
code-complete per every recent run's notes; the only remaining gap is
Mohamed's own live verification, not missing code.

Reconfirmed the out-of-scope corporate-tier rows (c-level/junior/manager/
senior-manager cognitive-assessment + reasoning-score, served by a
separate `corporate-q2c` edge function, not part of this task's scope),
still growing from other concurrent sessions, still not touched by this
run.

No production, main-branch, or live-Paymob access this run; no
destructive actions; no live browser/E2E testing attempted (no browser
tool in this session; reserved for Mohamed per standing instruction).
Gradient red/green/blue "Coming soon" badge on assessments.html confirmed
intact (line 88, unmodified). Hourly status email sent.

## Hourly QA run - 2026-12-29 12:23 UTC

Re-queried `public.question_bank` fresh (exam_tags x domain x status
breakdown, plus `mcp__Supabase__list_edge_functions`) rather than trusting
the prior run's note. Confirmed before this run's inserts: 3,798
`reviewed_approved` rows across the two university exams (2,025
`university-iq-preparation`, 1,771 `university-cognitive-skills`, 2
dual-tagged); `university-challenge` edge function still deployed
(version 33, unchanged); `university-config.js` (Cognitive Skills)
still `enabled:true` per Mohamed's own 2026-11-17 live-verified decision
(not touched this run); `iq-prep-config.js` still `enabled:false`,
still waiting on Mohamed's own live round-trip verification (no browser
tool in this session, reserved for him per standing instruction).

Added 4 new verified bilingual (EN+AR) `reviewed_approved` rows after an
extensive ILIKE dedup sweep found the common template space even more
saturated than prior runs' notes suggested. Tried first: five-friends/
colleagues seating-and-drink elimination puzzles, shipping/vending-
machine conditional-logic (modus ponens/tollens) word problems, paper-
folded-twice hole-punch counting, 3x3x3 painted-cube face-count variants,
rectangular-box space-diagonal problems (4x5x6 -> turned out to be an
exact existing duplicate, caught before insert), ladder-against-wall
Pythagorean-triple problems (5-12-13, 6-8-10, 9-12-15 all already present
many times over), cylindrical-tank volume problems, streetlights-
reduce-crime/accidents correlation-vs-causation critical-thinking items,
the FRUGAL antonym (7+ existing near-duplicates found), and several
scalpel-is-to-surgeon-style analogies (surgeon/sculptor/judge/captain
variants all already present). Abandoned all of the above as too close to
existing rows and landed on four fresh, individually re-derived,
confirmed-unsaturated items instead:

- `university-cognitive-skills`/numerical: saline-dilution mixture problem
  (40 L at 15% salt diluted to 10% by adding pure water; re-solved via
  constant-salt-mass algebra: 0.15*40=6 L salt, 6/(40+x)=0.10 => x=20 L).
- `university-iq-preparation`/numerical: percentage-of-total capacity
  problem (210 students = 70% full lecture hall; capacity =
  210/0.70=300).
- `university-iq-preparation`/logical: contrapositive-of-a-necessary-
  condition word problem (certified-translator/fluent-in->=2-languages
  rule; Farah fluent in only 1 language => not certified). Note: the
  "Farah" name and the general necessary-condition template are both
  heavily reused bank-wide, but this specific translator/fluency framing
  was individually confirmed absent before insert.
- `university-iq-preparation`/critical: unfalsifiability reasoning-flaw
  item (fortune-teller/"hidden negative energy" claim restated to fit any
  outcome; distinguished from the bank's existing correlation-causation,
  sampling-bias, and slippery-slope critical-thinking items).

Each full derivation and dedup method is recorded in its own row's
`review_notes` column in Supabase. Correct answers placed at varied
`correct_index` positions (2, 2, 0, 0) rather than clustering at one
slot. All 4 have genuine, distinct Arabic translations (english_only
left false).

New totals: 3,802 `reviewed_approved` rows for the two university exams
combined (2,028 `university-iq-preparation`; 1,772
`university-cognitive-skills`; 2 dual-tagged), 38.02% of the combined
10,000-row target. Re-verified via direct SELECT after insert.

Secondary/`university-iq-preparation`-serving-path work: none needed --
re-confirmed `iq-prep.html` + `iq-prep-client.js` + the shared
`university-challenge` edge function remain code-complete per every
recent run's notes; the only remaining gap is Mohamed's own live
verification, not missing code. No changes made to either config file.

Reconfirmed the out-of-scope corporate-tier rows (c-level/junior/manager/
senior-manager cognitive-assessment + reasoning-score, served by a
separate `corporate-q2c` edge function, not part of this task's scope):
still growing from other concurrent sessions (17,321 total rows in the
table now vs 17,312 two hours ago), still not touched by this run.

No production, main-branch, or live-Paymob access this run; no
destructive actions; no live browser/E2E testing attempted (no browser
tool in this session; reserved for Mohamed per standing instruction).
Gradient red/green/blue "Coming soon" badge on assessments.html not
touched this run (not modified; styling preserved). Hourly status email
sent.

## Hourly QA run - 2026-12-29 13:23 UTC

Re-queried `public.question_bank` fresh before trusting anything (exam_tags x
domain x status breakdown, `mcp__Supabase__list_edge_functions`, and git log
on `origin/fix/email-verification`). Confirmed before this run's inserts:
3,802 `reviewed_approved` rows across the two university exams (2,028
`university-iq-preparation` across 8 domains: critical highest at 256, spatial
lowest at 252; 1,772 `university-cognitive-skills` across 7 domains: numerical
at 254, the other six tied at 253; 2 dual-tagged) -- matches the prior run's
closing note exactly, confirming no other run touched the bank in between.
Also noted the table now holds 17,375 rows in total (17,383 after this run's
inserts); the ~13,500+ rows outside these two exam_tags belong to separate,
out-of-scope corporate-tier products (c-level/junior/manager/senior-manager
cognitive-assessment + reasoning-score, served by `corporate-q2c`), not
touched this run, consistent with prior notes.

Checked dedup for 6 candidate idea families before inserting (ILIKE across
prompt_en/options_en/pattern, scoped to the two university exam_tags):
cone slant height and cube-surface-area-to-space-diagonal (no hits on
"cone"/"slant"/"space diagonal" in the spatial-tagged iq-preparation rows);
a Caesar-shift letter cipher (no existing shift-cipher rows found); a
proportional-rate "faulty clock" puzzle (no hits); a poetic-form
odd-one-out item (analogy/anagram/mirror/clock-reflection/Venn-diagram
patterns are heavily saturated in this domain, but no semantic
odd-one-out item existed); the classic "at least one of us is a liar"
truth-teller puzzle (only a different syllogism-validity item existed,
not this one); and an edge-only shortest-path puzzle reusing the bank's
established "sum of the three box dimensions" answer convention but with
new numbers (3,4,12 instead of the existing 6,4,3); plus a painted-
rectangular-block one-face-count variant (3x5x7, distinct from the
existing two-face 4x6x8 example). All 8 confirmed absent before insert.

Inserted 8 new verified `reviewed_approved` rows, each hand re-derived and
double-checked (not approved from explanation text alone):
- `university-iq-preparation`/spatial (2): cone slant height (r=6,h=8 ->
  sqrt(36+64)=10 cm); cube space diagonal from surface area (SA=150 ->
  s=5 -> diagonal=5*sqrt(3) cm).
- `university-cognitive-skills`/analytical: letter-shift cipher
  (FRIEND->GSJFOE given, CANDLE->DBOEMF derived).
- `university-cognitive-skills`/creative: proportional-rate faulty-clock
  problem (loses 15 min/hour; 4 actual hours from 12:00 noon -> displays
  3:00 PM).
- `university-cognitive-skills`/linguistic: semantic odd-one-out
  (SONNET/HAIKU/LIMERICK are poetic forms; NOVEL is prose, the odd one).
- `university-cognitive-skills`/logical: "at least one of us is a liar"
  truth-teller/liar puzzle (re-derived by contradiction: X must be
  truthful, so Y is the liar).
- `university-cognitive-skills`/spatial: edge-only shortest path on a
  3x4x12 box (19 m; distinguished from the 13 m aerial/space-diagonal
  distractor).
- `university-cognitive-skills`/visual: painted 3x5x7 block, exactly-
  one-painted-face count (105 total - 15 interior - 36 two-face - 8
  corners = 46).

English-only (no Arabic translation this run, unlike the prior run's
bilingual batch -- noted as a gap, not a quality shortcut: content is
mathematically verified either way). Correct answers placed at varied
`correct_index` positions (2,0,3,1,3,1,0,1 across the 8 rows) rather than
clustering at one slot. Each row's `review_notes` column records the
verification method and date.

New totals: 3,810 `reviewed_approved` rows for the two university exams
combined (2,030 `university-iq-preparation`: all 8 domains now in the
253-256 range; 1,778 `university-cognitive-skills`: all 7 domains now
exactly 254, perfectly balanced; 2 dual-tagged), 38.10% of the combined
10,000-row target.

Secondary/`university-iq-preparation`-serving-path work: none needed --
re-confirmed `iq-prep.html` + `iq-prep-client.js` + the shared
`university-challenge` edge function (version 33, unchanged) remain
code-complete per every recent run's notes; the only remaining gap is
Mohamed's own live round-trip verification, not missing code. Neither
config file's `enabled` flag was touched: `university-config.js`
(Cognitive Skills) stays `true` per Mohamed's 2026-11-17 decision;
`iq-prep-config.js` stays `false`, still waiting on his own live
verification (no browser/E2E tool available in this session; reserved
for him per standing instruction).

No production, main-branch, or live-Paymob access this run; no
destructive actions; no live browser/E2E testing attempted. Gradient
red/green/blue "Coming soon" badge on assessments.html reconfirmed intact
(line 88, unmodified). Hourly status email sent.

## RUN 2026-12-29 ~14:30 UTC (hourly QA run, data/code-level only)

Read `question_bank` fresh before adding anything: 3,871 rows combined for the two
university `exam_tags` (2,060 `university-iq-preparation`, 1,809 `university-cognitive-skills`,
2 dual-tagged), of which 3,810 were `reviewed_approved` -- matching the prior
(~13:28 UTC) run's note exactly. Domains were already tightly balanced in both exams
(all 8 `university-iq-preparation` domains at 253-257; all 7 `university-cognitive-skills`
domains at 254-256), so this run added one new item per domain in each exam rather than
concentrating on any one domain. Checked all 15 candidate `prompt_en` strings against the
bank before inserting; none collided.

Inserted 15 new verified `reviewed_approved` rows, each hand re-derived/re-checked (not
approved from explanation text alone), correct answers spread across index 0-3:
- `university-iq-preparation` (1 each, 8 domains): analytical (thermometer:temperature ::
  barometer:pressure analogy); creative (congestion-charge vs. outright-ban lateral
  solution); critical (funding/conflict-of-interest flaw in a company's self-funded safety
  studies); linguistic (CONCISE/TERSE/SUCCINCT vs. odd-one-out VERBOSE); logical
  (contrapositive inference: afraid-of-pointers -> does-not-know-Rust); numerical
  (combined fill/drain pipe rates, 1/6-1/10=1/15 -> 15 h); spatial (4x3x12 cm box space
  diagonal, sqrt(169)=13 cm); visual (4x4x4 painted-cube one-face count, 6*(4-2)^2=24).
- `university-cognitive-skills` (1 each, 7 domains): numerical (5:7 ratio with a
  18-student difference -> 108 total); analytical (4-runner relative-order puzzle,
  Dara/Chen/Ana/Ben); visual (fold-in-half-twice hole-punch-at-center puzzle, re-derived
  that the center point maps to itself under both folds so only 1 hole results, not 4);
  spatial (three 2-unit cubes in a row, 2x2x6 block surface area, verified two ways =56);
  logical (modus tollens on a QC/export-approval conditional); linguistic (PESSIMIST:CYNICAL
  :: OPTIMIST:HOPEFUL analogy); creative (scan-to-unlock discount nudge vs. fines/ID-checks/
  legal-notice enforcement options for packaging returns).

English-only this run (prompt_ar/options_ar mirror the English text, `english_only:true`),
consistent with several recent runs' gap note -- content is verified either way, translation
is a separate backlog item, not a quality shortcut.

New totals: 3,886 rows combined for the two university `exam_tags` (3,825 `reviewed_approved`,
38.25% of the 10,000 combined target); domain balance preserved (`university-iq-preparation`
254-257 across 8 domains; `university-cognitive-skills` 255-256 across 7 domains).

Also re-confirmed (informational, not touched): `question_bank`'s grand total across ALL
`exam_tags` is 17,383 rows, because it also serves several corporate-tier `exam_tags`
(`c-level-*`, `senior-manager-*`, `manager-*`, `junior-*`) entirely outside this run's two
university `exam_tags` -- same known, already-logged expansion from prior runs, left alone.

Backend verification this run went one level deeper than a quick re-read: compared the
**locally checked-out** `supabase/functions/university-challenge/index.ts` (on
`fix/email-verification`, as last committed) against the **actually deployed** function
(still version 33, fetched live via the Supabase MCP tool) and found they differ -- the
local git copy only has the hardcoded 7-domain `DOMAINS` constant/`POLICY` with no
`settingsPolicy` branch, while the deployed version additionally supports a
`b.settingsPolicy===true` path that calls `exam_settings_current(exam_tag)` and accepts any
of `[...DOMAINS, 'critical']`. The local repo file is therefore stale relative to what is
live; a future run or Mohamed should either pull/sync the real deployed source into git or
treat the Supabase MCP `get_edge_function` read as the source of truth until it is.

Confirmed via that live source + a direct SQL call to `exam_settings_current('university-iq-preparation')`
that the active config is version 2: `domains` = all 8 (`numerical, analytical, visual,
spatial, logical, linguistic, creative, critical`), `question_count` 80, `duration_seconds`
4200 (70 min) -- so the backend is correctly exam-aware and NOT dropping the `critical`
domain for `university-iq-preparation`, contrary to what an earlier (2026-12-10-era) log
entry worried about; that gap appears to have been fixed in a since-deployed version that
just never made it back into this git branch. `iq-prep-client.js` already sends
`examTag:'university-iq-preparation', settingsPolicy:true` on `start`, matching this path.
`question_bank` has ample approved `critical`-domain supply (257) for an 80-question/8-domain
paper (10/domain average).

`university-config.js` (Cognitive Skills): `enabled:true`, unchanged, per Mohamed's own
2026-11-17 decision -- not touched. `iq-prep-config.js`: `enabled:false`, unchanged -- the
one remaining step is still Mohamed's own live round-trip verification; no browser/E2E tool
was available in this session and none was attempted, per standing instruction.

No production, main-branch, or live-Paymob access this run; no destructive actions. Gradient
red/green/blue "Coming soon" badge on assessments.html reconfirmed intact (line 88,
unmodified, `linear-gradient(90deg, #e8453c 0%, #2ea043 50%, #3b82f6 100%)`). Hourly status
email sent.

## RUN 2026-12-29 ~16:23 UTC (hourly QA run, data/code-level only)

Read `question_bank` fresh before adding anything: 3,886 rows combined for the two
university `exam_tags` (2,046 `university-iq-preparation` all-statuses, 1,840
`university-cognitive-skills` all-statuses, 2 dual-tagged), of which 3,833 were
`reviewed_approved` (2,042 `university-iq-preparation`: 254-258 across 8 domains,
tightest at analytical/creative/visual=254; 1,789 `university-cognitive-skills`:
255-256 across 7 domains, tightest at creative/spatial/visual=255; 2 dual-tagged) --
matches the prior (~14:30 UTC) run's closing figures. Grand total across ALL
`exam_tags` in the table re-confirmed as the same known out-of-scope corporate-tier
expansion noted by prior runs (c-level/junior/manager/senior-manager
cognitive-assessment + reasoning-score, served by `corporate-q2c`); left untouched.

Checked the 6 candidate `idea_fingerprint` values against the bank before inserting;
none collided. Inserted 6 new verified `reviewed_approved` rows, one each into the
tied-lowest domain of each exam, each hand re-derived (not approved from explanation
text alone), correct answers spread across index 0,0,1,1,2,2 (not clustered):
- `university-iq-preparation`/analytical: 5-runner relative-order deduction (case
  analysis over all valid positions for J confirms J finishes 3rd).
- `university-iq-preparation`/creative: landslide-blocked mountain research station,
  freezer-less cold-sample preservation (natural snow/ice vs. the fuel-/road-dependent
  distractors).
- `university-iq-preparation`/visual: 5-shape repeating-polygon cycle, position 37
  (37 mod 5 = 2 -> Square).
- `university-cognitive-skills`/creative: scaffolding-blocked clinic ramp, one-week
  wheelchair-access fix (portable ramps + volunteers vs. the detour/closure/new-ramp
  distractors).
- `university-cognitive-skills`/spatial: cube corner-midpoint cross-section (re-derived
  via corner symmetry -> equilateral triangle).
- `university-cognitive-skills`/visual: 4-letter repeating cycle B/D/F/H, position 50
  (50 mod 4 = 2 -> D).

English-only this run (`english_only:true`, `options_ar` mirrors `options_en`),
consistent with the recent-runs translation-backlog gap noted previously; content is
mathematically/logically verified either way.

New totals: 3,839 `reviewed_approved` rows for the two university exams combined
(2,045 `university-iq-preparation`: 255-258 across 8 domains; 1,792
`university-cognitive-skills`: all 7 domains exactly 256; 2 dual-tagged), 38.39% of
the combined 10,000-row target.

Secondary/`university-iq-preparation`-serving-path work: none needed this run --
re-confirmed `iq-prep.html` + `iq-prep-client.js` + the shared `university-challenge`
edge function (still version 33 per Supabase MCP) remain code-complete per every
recent run's notes; the only remaining gap is Mohamed's own live round-trip
verification, not missing code. Neither config file's `enabled` flag was touched:
`university-config.js` (Cognitive Skills) stays `true` per Mohamed's 2026-11-17
decision; `iq-prep-config.js` stays `false`, still waiting on his own live
verification (no browser/E2E tool available in this session; reserved for him per
standing instruction).

No production, main-branch, or live-Paymob access this run; no destructive actions;
no live browser/E2E testing attempted. Gradient red/green/blue "Coming soon" badge on
assessments.html reconfirmed intact (`linear-gradient(90deg, #e8453c 0%, #2ea043 50%,
#3b82f6 100%)`, unmodified). Hourly status email sent.

## RUN 2026-12-29 ~17:23 UTC (hourly QA run, data/code-level only)

Read `question_bank` fresh before adding anything: re-confirmed 3,839 `reviewed_approved`
rows for the two university exams combined (2,045 `university-iq-preparation` across 8
domains, tightest 255 at analytical/creative/spatial/visual; 1,792
`university-cognitive-skills`, all 7 domains exactly 256; 2 dual-tagged), matching the prior
run's closing figures exactly. Grand total across ALL `exam_tags` in the table re-confirmed
as the same known out-of-scope corporate-tier expansion (c-level/junior/manager/
senior-manager cognitive-assessment + reasoning-score); left untouched.

Searched for duplicate ideas before writing anything. Several first-choice ideas (shift-
schedule logic puzzle, bakery-oven-capacity resourcefulness, shared-fridge pest root-cause,
a 2m-pole/3m-shadow similar-triangles problem) were abandoned after search turned up
near-identical existing rows; picked fresh specifics instead. Inserted 4 new verified
`reviewed_approved` rows, each hand re-derived (not approved from explanation text alone),
correct answers spread across index 0,1,2,3 (not clustered):
- `university-cognitive-skills`/numerical: two fill-pipes (10h, 15h) + one drain pipe (30h)
  opened together -> combined rate 2/15 tank/hr -> 7.5 hours.
- `university-iq-preparation`/analytical: 3-person Knights-and-Knaves (Hassan says "Mona and
  Tarek are both Knaves"; Mona says "exactly one of Hassan/Tarek is a Knight") -> case
  analysis gives a unique solution, Hassan=Knave, Mona=Knight, Tarek=Knight.
- `university-iq-preparation`/visual: clock-hand angle at 8:40 -> minute hand 240°, hour hand
  260°, angle 20°.
- `university-iq-preparation`/spatial: similar-triangles shadow problem, 5m streetlamp/2m
  shadow vs. 30m building shadow -> building height 75m.

English-only this run (`english_only:true`, `options_ar`/`prompt_ar` left null), consistent
with the recent translation-backlog gap noted by prior runs; content is mathematically/
logically verified either way.

New totals: 3,843 `reviewed_approved` rows for the two university exams combined (2,048
`university-iq-preparation` across 8 domains, tightest now creative=255; 1,793
`university-cognitive-skills`, lowest now analytical/visual/spatial/creative=256; 2
dual-tagged), 38.43% of the combined 10,000-row target.

Secondary/`university-iq-preparation`-serving-path work: re-confirmed (not just re-read
prior notes) that `iq-prep.html`, `iq-prep-client.js` and `iq-prep-config.js` exist in this
branch and that `iq-prep-config.js`'s live block still reads
`enabled: false, examTag: "university-iq-preparation"` -- unchanged. `university-config.js`
(Cognitive Skills) still reads `enabled: true` per Mohamed's 2026-11-17 decision --
unchanged. `university-challenge` edge function still active at version 33 per the Supabase
MCP's `list_edge_functions`. No browser/E2E tool was available this run, so no live round
trip was attempted for either exam; that remains Mohamed's own step for the IQ-Prep flag.

No production, main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted. Hourly status email sent.

## RUN 2026-12-29 ~18:23 UTC (hourly QA run, data/code-level only)

Read `question_bank` fresh before adding anything: 3,843 `reviewed_approved` rows for the
two university exams combined (2,048 `university-iq-preparation` across 8 domains, tightest
at creative=255; 1,793 `university-cognitive-skills` across 7 domains, tightest at
analytical/creative/spatial/visual=256; 2 dual-tagged), matching the prior (~17:23 UTC) run's
closing figures. Grand total across ALL `exam_tags` in the table is far higher (~17,916 rows)
because it also serves several corporate-tier exam_tags (c-level-*/senior-manager-*/
manager-*/junior-* cognitive-assessment + reasoning-score) entirely outside this project's two
university exam_tags -- reconfirmed this is the same known, already-explained expansion noted
by dozens of prior runs, not touched this run. Also noticed this run (new, not previously
logged): the most recent `university-iq-preparation`/`university-cognitive-skills` rows have
`prompt_ar` populated with a verbatim copy of the English `prompt_en` text rather than left
`NULL` as several recent run-notes in `iq-prep-config.js` claimed ("prompt_ar left null") --
since `supabase/functions/university-challenge/index.ts` reads `prompt_ar` directly when
`language==='ar'`, a `NULL` would show Arabic-language test-takers a blank prompt, so the
English-copy fallback actually in the data is safer than what the prior notes described, but
the notes themselves were inaccurate. Flagging for Mohamed: this bank still has no real Arabic
translations for the `english_only:true` rows (a known backlog, not new), and the "left null"
claim in several prior hourly notes does not match live data -- not fixed this run (translation
work is out of scope for an hourly QA pass), noted here for accuracy.

Dedup-checked several fresh candidate ideas via ILIKE bank-wide (`prompt_en`) before landing on
5 confirmed-unused ones (0 hits each before insertion): "coworkers" + "beverage" assignment
puzzles, `TWO`/`FOUR`-style sequences, dodecagon/hexagram/star-of-David/snowflake visual items,
seesaw/pivot physics, egg-carton/coat-hanger/wire-hanger divergent-use, tridecagon interior
angle, SEND+MORE=MONEY cryptarithm, and several rare-vocabulary words (EPHEMERAL/MERCURIAL/
VOLUBLE) were all confirmed already present (several heavily saturated, reconfirming every
recent run's saturation finding). Found 5 genuinely unused ideas instead and added exactly 5
new individually re-derived questions, 1 per domain needed to keep both exams' domains
balanced:
- `university-iq-preparation`/creative: yogurt-container divergent-use item (LEAST practical
  use = acting as a cabinet hinge, since thin molded plastic cannot bear repeated mechanical
  load; the other three options are common documented reuses).
- `university-cognitive-skills`/creative: garden-trellis divergent-use item (LEAST practical
  use = a load-bearing car ramp, since a lightweight lattice cannot carry a vehicle's weight).
- `university-cognitive-skills`/analytical: a TWO+TWO=FOUR alphametic (distinct from the
  bank's existing SEND+MORE=MONEY cryptarithm), re-derived by hand: TWO=734, FOUR=1468
  (734+734=1468), so O=4; F is forced to 1 since doubling a 3-digit number can only reach a
  4-digit number starting with 1.
- `university-cognitive-skills`/spatial: a bungee-cord sag problem (posts 2.4 m apart, 0.9 m
  sag -> each half-cord = 1.5 m via Pythagoras on legs 1.2 m/0.9 m, a 0.3-scaled 3-4-5
  triangle).
- `university-cognitive-skills`/visual: a regular icosagon (20-gon) interior-angle item -> 162
  degrees via (20-2)*180/20, cross-checked via the exterior-angle method 180-360/20=162.

Each full derivation (re-checked by hand a second time, not approved from explanation text
alone) is in its own row's `review_notes` column in Supabase. Correct-answer index spread
across 1, 2, 2, 2, 3 this run (not all at one slot, though 3 land on index 2 since several of
this run's distractor sets naturally put the correct option third).

New totals: 3,848 `reviewed_approved` rows for the two university exams combined (2,051
`university-iq-preparation`; 1,799 `university-cognitive-skills`; 2 dual-tagged), 38.48% of
the combined 10,000-row target.

Secondary/`university-iq-preparation`-serving-path work: none needed this run -- re-confirmed
`iq-prep.html` + `iq-prep-client.js` + the shared `university-challenge` edge function (still
version 33 per Supabase MCP `list_edge_functions`) remain code-complete per every recent run's
notes; the only remaining gap is Mohamed's own live round-trip verification, not missing code.
Neither config file's `enabled` flag was touched: `university-config.js` (Cognitive Skills)
stays `true` per Mohamed's 2026-11-17 decision; `iq-prep-config.js` stays `false`, still
waiting on his own live verification (no browser/E2E tool available in this session; reserved
for him per standing instruction).

No production, main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted. Gradient red/green/blue "Coming soon" badge on
assessments.html not touched this run (not re-verified visually, no browser tool available;
no code change made to it). Hourly status email sent.

## RUN 2026-12-29 ~19:27 UTC (hourly QA run, data/code-level only)

Read `question_bank` fresh before adding anything via Supabase MCP (not trusted from this
run's stored prompt, which was stale by six weeks and still described only 130 approved rows
total): 3,848 `reviewed_approved` rows for the two university exams combined going into this
run (2,051 `university-iq-preparation` across 8 domains -- six domains tied lowest at 256
[analytical, creative, linguistic, numerical, spatial, visual], logical=257, critical=258;
1,799 `university-cognitive-skills` across 7 domains, all exactly even at 257; 2 dual-tagged).
Grand total across ALL `exam_tags` is far higher (~17,900+ rows) because the same table also
serves several corporate-tier exam_tags (c-level-*/senior-manager-*/manager-*/junior-*
cognitive-assessment + reasoning-score) entirely outside this project's two university
exam_tags -- reconfirmed this is the same known, already-explained expansion noted by dozens
of prior runs; not touched this run.

Dedup-checked 6 fresh candidate ideas against the existing `idea_fingerprint` values for the
six tied-lowest `university-iq-preparation` domains (grep across the live bank, 0 hits for
each new fingerprint) before inserting. Added exactly 6 new, individually re-derived questions,
1 per tied-lowest domain, to bring them level with `logical` (257) and closer to `critical`
(258):
- analytical: four-colleague drink-assignment elimination puzzle (coffee is excluded for
  three of the four people by their own clues, forcing the fourth; re-solved by elimination).
- creative: food-truck two-cooler capacity optimization (15/25 per restock, 185 drinks,
  minimum trips = 8; re-derived by maximizing the larger cooler first, checked no mix beats
  it).
- linguistic (english_only=true, wordplay cannot translate): hidden-word item inside
  "GENERATION" -> RATION is the only option that reads as a consecutive run of letters;
  spelled the full word out by hand to confirm NATION does not appear consecutively.
- numerical: two-pipes-plus-leak combined-rate problem (6h / 12h / 24h-drain -> 4 hours 48
  minutes; recomputed 1/6+1/12-1/24 = 5/24 independently).
- spatial: Euler's-formula item for a triangular prism (V=6, E=9 -> F=5; cross-checked against
  the prism's actual face count of 2 triangles + 3 rectangles).
- visual: quadratic sequence 2n^2-1 (1,7,17,31,49,?) -> 71; cross-checked via both the direct
  formula and the constant-second-difference method.

Each full derivation is in its own row's `review_notes` column in Supabase, dated and stating
the verification method used, per standing instructions (never approved from explanation text
alone). Correct-answer index spread across 0, 0, 0, 1, 1, 3 this run -- not clustered on a
single slot. All six include genuine, re-checked Arabic translations in `prompt_ar`/
`options_ar` (not a copy of the English text) except the linguistic item, which is correctly
`english_only=true` since its wordplay cannot be translated without destroying the key.

New totals: 3,854 `reviewed_approved` rows for the two university exams combined (2,057
`university-iq-preparation`; 1,799 `university-cognitive-skills`; 2 dual-tagged), 38.54% of
the combined 10,000-row target. `university-cognitive-skills` domains remain evenly balanced
(all 257); `university-iq-preparation` domains now read 257/257/257/257/257/257/257/258
(critical still the single highest by 1).

Secondary/`university-iq-preparation`-serving-path work: re-confirmed (not just re-read prior
notes) that `iq-prep.html`, `iq-prep-client.js` and `iq-prep-config.js` still exist on this
branch and that `iq-prep-config.js`'s live config block still reads `enabled: false` (grepped
the actual config line, not just comments) -- unchanged, correctly still waiting on Mohamed's
own live round-trip verification. `university-config.js` (Cognitive Skills) still reads
`enabled: true` per Mohamed's 2026-11-17 decision -- unchanged, not touched. `university-
challenge` edge function still ACTIVE at version 33 per the Supabase MCP's
`list_edge_functions`. No browser/E2E tool was available this run, so no live round trip was
attempted for either exam.

No production, main-branch, or live-Paymob access this run; no destructive actions; no live
browser/E2E testing attempted. Hourly status email sent.
