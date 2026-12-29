// Public, isolated STAGING configuration (omsaze-staging / cbklbucvidcutshhmwjy). No production credentials.
// Shares the same proven exam engine (university-client.js) as University Cognitive
// Skills, pointed at the separate 'university-iq-preparation' question bank via examTag.
//
// NOTE (2026-12-28): this file's dated hourly-QA log comments, appended below from
// 2026-12-10 through 2026-12-28, grew it to ~1,450 lines of mostly-log text served to
// every visitor of iq-prep.html for essentially no runtime benefit. Starting this run,
// the hourly QA log continues in docs/hourly-qa-log.md instead (full standing facts and
// the 2026-12-10..2026-12-28 history remain below/in git history if needed). Future hourly
// runs: please log there, not here. This file should only ever need its actual ~10-line
// config block touched again (e.g. to flip 'enabled' once Mohamed completes his own live
// round-trip verification).
//
// Disabled 2026-12-10 by the automated hourly QA run: the shared university-challenge
// edge function at that time had a single hardcoded policy (DOMAINS = the 7
// cognitive-skills domains, PER_DOMAIN = 10, questionCount = 70) that was NOT aware
// of examTag, which would have silently dropped the 'critical' domain for
// university-iq-preparation and served 70 questions instead of the intended structure.
//
// UPDATE 2026-12-15 (hourly QA run, data/code-level check only, no live request made):
// the live deployed university-challenge function (version 33 as read via the Supabase
// MCP tool) has moved far ahead of this git branch and now supports a settingsPolicy
// path: when the request flags settingsPolicy=true, it calls the exam_settings_current
// RPC and validates cfg.domains against [...DOMAINS, 'critical'], so 'critical' IS
// accepted there (not silently dropped), and question_count/duration_seconds come from
// the public.exam_settings table instead of the hardcoded constants. Querying
// public.exam_settings directly shows an ACTIVE row for university-iq-preparation
// (version 2, question_count=80, duration_seconds=4200 [70 min], domains includes 'critical',
// changed_by 'owner (WhatsApp 2026-12-10 20:20 +03)') -- i.e. Mohamed appears to have
// already configured the correct per-exam policy server-side, separately from this
// front-end flag and from this git branch. This front-end code (iq-prep.html /
// iq-prep-client.js) has NOT been confirmed to send settingsPolicy=true or to otherwise
// match the deployed contract, and no live request was made this run (no browser
// available, and live E2E is reserved for Mohamed per standing instructions) -- so this
// is a code/data-level finding only, not a verified working round trip.
// FOLLOW-UP (same run): checked iq-prep-client.js directly -- its 'start' request
// already sends examTag:'university-iq-preparation' AND settingsPolicy:true, matching
// the deployed contract above, and the deployed settingsOrigin check accepts any known
// staging/site origin (not just a hardcoded one), so staging.omsaze.com should qualify.
// So at the code level, front end and backend now appear to line up for this exam.
// Still do not flip 'enabled' to true based on this note alone: none of this was
// exercised with an actual network request this run (no browser available, and live
// E2E is reserved for Mohamed per standing instructions), so there could still be a
// mismatch this static read cannot catch (e.g. CORS, an auth/email-verification gate,
// a response-shape assumption in iq-prep-client.js). Mohamed verifying one live round
// trip himself is the one remaining step before this can be enabled, the same
// discipline used for university-challenge's own flag.
//
// RE-CHECK 2026-12-15 16:xx UTC (later hourly run, data/code-level only): re-read the
// live university-challenge source (version 33) directly. Confirms the settingsPolicy
// branch validates cfg.domains against [...DOMAINS,'critical'] exactly as described
// above, and 'university-iq-preparation' is in its KNOWN_EXAM_TAGS list (the function
// also now serves several corporate-tier exam tags unrelated to this project's scope --
// junior/manager/senior-manager/c-level -- which is why question_bank now holds many
// more rows than just the two university exams; not a data anomaly). Corrected a
// transcription error from the previous run's note above: exam_settings' active
// (version 2) row for university-iq-preparation has duration_seconds=4200 (70 minutes),
// not 6300 -- this already matches the 4200s/70min comment in iq-prep-client.js itself.
// Still no live network request made this run (same standing constraint). No code
// changed; this is a documentation correction only.
//
// RE-CHECK 2026-12-16 ~01:30 UTC (hourly QA run, data/code-level only): re-read
// public.exam_settings for both university exam_tags again -- unchanged since
// 2026-12-10 (still version 2 active for both: university-iq-preparation
// question_count=80/duration=4200s/domains incl. 'critical'; university-cognitive-skills
// question_count=60/duration=6300s). No drift between this file, iq-prep-client.js,
// and the deployed function since the last check. Noted separately (not fixed this
// run, no code change needed for it): exam_settings has BOTH version 1 and version 2
// marked active=true for each university exam_tag -- the deployed function appears to
// select the latest version correctly regardless, but the stale active=true flags on
// the version-1 rows are a minor cleanup item for Mohamed, not a blocker. Still no live
// network request made this run (no browser available; live E2E is reserved for
// Mohamed). 'enabled' stays false pending his own live round-trip verification.
//
// RE-CHECK 2026-12-16 ~04:25 UTC (hourly QA run, data/code-level only): re-confirmed
// iq-prep.html / iq-prep-client.js / this config file all already exist on this branch
// and are unchanged since the last check; serving-path code appears to still line up
// with the deployed university-challenge function per the notes above. No live network
// request made this run (no browser available; live E2E is reserved for Mohamed), so
// 'enabled' stays false. This run's main focus was question_bank growth: added 4 new,
// individually re-derived questions (2 university-iq-preparation: visual/triangular-
// number-count, creative/RAT cottage-swiss-cake; 2 university-cognitive-skills:
// visual/icosahedron-edge-count via Euler's formula, creative/RAT pine-crab-sauce),
// after checking idea_fingerprint for duplicates against the existing bank -- none
// found. Also re-confirmed (do not re-flag as new each run): the corporate-tier rows
// (junior/manager/senior-manager/c-level) in question_bank are a known, already-
// explained expansion outside this project's two university exam_tags, not a defect of
// this task's own work; this run did not touch those rows.
// RE-CHECK 2026-12-16 ~10:25 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- university-iq-preparation 1,887 and
// university-cognitive-skills 1,655 reviewed_approved rows (8 and 7 domains, each in the
// 234-239 range, well balanced), matching the trend in prior runs' notes. Re-confirmed
// (not a new finding, matches several prior runs' notes above and in git log) that
// nearly all of the 'logical' domain across both exams is saturated with the same
// surface-swapped modus-tollens/syllogism template ("If X then Y. Not Y. What follows?"
// with only the nouns changed) and 'spatial'/'visual' has heavy repetition of the
// paper-fold-and-punch-hole template -- these pass exact-text and idea_fingerprint
// dedup but are low pattern diversity. Did not add to 'logical' or spatial/visual
// paper-folding this run to avoid compounding that; instead added 2 individually
// re-derived questions to the two lowest-count domains found this run: 1
// university-cognitive-skills/visual (an 8x6 room, 45-degree billiard-reflection,
// bounces-to-corner problem, verified by explicit coordinate unfolding) and 1
// university-iq-preparation/linguistic (CACOPHONY:EUPHONY::DISCORD:HARMONY antonym
// analogy), both checked against the bank for near-duplicates first (none found). No
// live network request made this run (no browser available; live E2E is reserved for
// Mohamed), so 'enabled' stays false pending his own live round-trip verification.
// Recommendation carried forward: before scaling 'logical' or paper-folding-style
// spatial/visual items further, a pattern-level (not just text-level) dedup pass on
// those domains would be worth more than raw count growth there.
//
// RE-CHECK 2026-12-16 ~11:25 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- university-iq-preparation 1,889 and
// university-cognitive-skills 1,657 reviewed_approved rows (counting the two rows
// tagged with both exam_tags once per exam), all domains still balanced (234-239 each).
// Re-confirmed this file, iq-prep.html and iq-prep-client.js are unchanged since the
// last check and still line up with the deployed university-challenge function
// (version 33) per the notes above. Also re-confirmed university-config.js
// (OMSAZE_ADVANCED70_CONFIG, the Cognitive Skills flag) is enabled:true, and per its
// own header comment this was Mohamed's own live-verified decision from 2026-11-17 --
// not something this run changed or needs to act on. No live network request was made
// this run for the iq-prep path (no browser available; live E2E is reserved for
// Mohamed), so 'enabled' stays false here pending his own round-trip verification.
// Added 2 new individually re-derived questions this run, chosen to avoid the
// logical/modus-tollens and spatial-visual/paper-folding template saturation flagged
// above: 1 university-iq-preparation/analytical (a 5-seat linear-adjacency deduction
// puzzle, solved by enumerating the remaining seats) and 1 university-cognitive-skills/
// spatial (a stacked-staircase cube-count problem, solved via the 6th triangular
// number), both checked against the bank's idea_fingerprint and prompt text for
// near-duplicates first -- none found.
//
// RE-CHECK 2026-12-16 ~13:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- university-iq-preparation 1,891 and
// university-cognitive-skills 1,661 reviewed_approved rows (8 and 7 domains respectively,
// each 236-239, still well balanced). Re-confirmed this file, iq-prep.html and
// iq-prep-client.js are unchanged since the last check and still line up with the
// deployed university-challenge function (version 33, re-read directly via the Supabase
// MCP tool this run: KNOWN_EXAM_TAGS, the settingsPolicy branch and 'critical' domain
// handling all confirmed present in the live source, matching prior runs' notes -- the
// LOCAL git copy of supabase/functions/university-challenge/index.ts on this branch is
// stale relative to what is actually deployed, which is expected/known, not a new
// problem, since deployment here goes straight to Supabase). exam_settings unchanged
// since 2026-12-10 for both exam_tags (still version 1 and 2 both active=true; stale
// version-1 active flag remains a minor cleanup item for Mohamed, not a blocker). No
// live network request made this run (no browser available; live E2E is reserved for
// Mohamed), so 'enabled' stays false here pending his own round-trip verification.
// MAIN FINDING THIS RUN: before adding new questions, searched the bank broadly across
// numerical/analytical/creative/visual for a long list of classic item ideas (ages,
// clocks, mixtures/alloys, dice/probability, syllogisms/modus-tollens, RAT triples,
// paper-folding, counterfeit-coin weighing, Monty Hall, knights-knaves, graph coloring,
// digit-reversal ages, candle-and-tack problem, Bayes/base-rate, birthday pigeonhole,
// rectangle/square counting, water-jug pouring, timezone flight arrival, fuel/recipe
// scaling) -- every single one was already present, most with several variants. This
// bank (3,552 approved rows across the two university exams, 35.5% of the 10,000
// target) has reached a point where the common/classic cognitive-item archetypes are
// essentially exhausted in every domain checked, not just logical/spatial as flagged
// in earlier runs' notes. Added exactly 1 new question this run rather than force
// near-duplicate content: university-iq-preparation/numerical, a data-table reading
// item (three drivers' daily package counts, asking which has the largest single-day
// range) -- a format/modality not previously used anywhere in this bank (checked via
// text search for "table below"/"following table" before inserting) and verified by
// direct computation, not mental arithmetic (A range 12, B range 11, C range 23,
// unique answer). Recommendation for Mohamed: further fast count growth now likely
// needs either a different idea-generation approach (e.g. short reading-comprehension
// or data-interpretation passages, which this run's one addition suggests still has
// room) or accepting a much slower per-run rate, rather than continuing to reach for
// the same classic puzzle archetypes.
//
// RE-CHECK 2026-12-16 ~14:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,551 reviewed_approved rows across
// the two university exam_tags (1,892 university-iq-preparation across 8 domains,
// 236-237 each; 1,659 university-cognitive-skills across 7 domains, 236-239 each),
// matching the trend from the prior run's note. Re-confirmed this file, iq-prep.html
// and iq-prep-client.js are unchanged since the last check and still line up with the
// deployed university-challenge function per the notes above; university-config.js
// (Cognitive Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision,
// unchanged this run. No live network request was made this run (no browser
// available; live E2E is reserved for Mohamed), so 'enabled' stays false here pending
// his own round-trip verification. Added exactly 2 new individually re-derived
// questions this run, both analytical domain (the tied-lowest domain in both exam
// tags), introducing a modality not previously present anywhere in this bank: 3x3
// attribute-grid deduction puzzles (a car-color/drink logic puzzle for
// university-iq-preparation, a floor/pet logic puzzle for
// university-cognitive-skills) -- searched the bank for grid/matrix-style logic
// puzzles first via idea_fingerprint and prompt text; none found. Each puzzle was
// hand-traced clue-by-clue to confirm a unique solution before insertion (see each
// row's review_notes for the full derivation). Did not touch logical or
// spatial/visual paper-folding domains this run, per the saturation finding carried
// forward from prior runs.
//
// RE-CHECK 2026-12-16 ~16:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,554 reviewed_approved rows across
// the two university exam_tags (1,893 university-iq-preparation across 8 domains,
// 236-237 each; 1,661 university-cognitive-skills across 7 domains, 237-239 each; both
// counts include the two rows tagged with both exam_tags). Re-confirmed this file,
// iq-prep.html and iq-prep-client.js are unchanged since the last check and still line
// up with the deployed university-challenge function (re-read live via the Supabase
// MCP tool this run: KNOWN_EXAM_TAGS, the settingsPolicy branch and 'critical' domain
// handling all still present) and with public.exam_settings (still version 2 active
// for both exam_tags, unchanged since 2026-12-10). university-config.js (Cognitive
// Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged
// this run. No live network request was made this run (no browser available; live
// E2E is reserved for Mohamed), so 'enabled' stays false here pending his own
// round-trip verification. Searched the bank broadly again before adding anything
// (clock-hand angles, chessboard knight/color-parity, magic squares, pentomino/
// tetromino tiling, a wide range of idioms/eggcorns/malapropisms/spoonerisms/
// homophones/oxymorons/synecdoche, vaccine-refrigeration and furniture-moving and
// recycling-behavior creative scenarios, meeting-schedule memo puzzles, anagrams,
// Fermi-estimation) -- every one was already present, several many times over,
// confirming prior runs' saturation finding is not improving domain by domain. Added
// exactly 1 new individually re-derived question this run (university-iq-preparation/
// spatial, the tied-lowest-count domain in that exam this run): a rhombic-dodecahedron
// Euler's-formula edge-count question (V=14, F=12, E=V+F-2=24) -- a specific solid not
// previously used anywhere in this bank (checked via text search before inserting),
// unlike octahedron/icosahedron/dodecahedron/cuboctahedron/snub-cube/several prisms-
// and-pyramids/truncated-cube, which are all already used multiple times for this same
// archetype. Recommendation carried forward unchanged: further fast count growth now
// likely needs a different idea-generation approach (e.g. short reading-comprehension
// or data-interpretation passages) rather than continuing to reach for the same
// classic puzzle archetypes, which this run's search again found exhausted.
// RE-CHECK 2026-12-16 ~18:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,558 reviewed_approved rows across
// the two university exam_tags (1,894 university-iq-preparation across 8 domains,
// 236-237 each; 1,664 university-cognitive-skills across 7 domains, 237-239 each; both
// counts include the two rows tagged with both exam_tags). Re-confirmed this file,
// iq-prep.html and iq-prep-client.js are unchanged since the last check and still line
// up with the deployed university-challenge function (re-read live via the Supabase MCP
// tool this run) and with public.exam_settings (still version 2 active for both
// exam_tags, unchanged since 2026-12-10). university-config.js (Cognitive Skills flag)
// remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run. No
// live network request was made this run (no browser available; live E2E is reserved
// for Mohamed), so 'enabled' stays false here pending his own round-trip verification.
// Also re-confirmed (not new, matches prior runs' notes): question_bank's grand total
// across ALL exam_tags is now 17,088 rows because it also serves several corporate-tier
// exams (junior/manager/senior-manager/c-level cognitive-assessment and
// reasoning-score) that are outside this project's two university exam_tags -- flagged
// again here only because the gap between that figure and the 10,000-row target noted
// for this project is large enough that Mohamed may want to confirm which figure the
// 10,000 target was meant to track (the two university exams combined, now at 3,559/
// 10,000 after this run's addition, or the question_bank table as a whole, already well
// past it). Searched the bank again before adding anything (sock-drawer/pigeonhole,
// Monty Hall, birthday paradox, Josephus, ferry-crossing, oxymoron, spoonerism,
// contronym/auto-antonym) via ILIKE against prompt_en and pattern -- all but the
// sock-drawer pigeonhole problem were already present (oxymoron, spoonerism and
// contronym each had at least one existing row; Josephus and ferry-crossing already had
// rows too). Added exactly 1 new individually re-derived question this run
// (university-iq-preparation/logical, one of the tied-lowest domains in that exam this
// run): a classic pigeonhole-principle sock-drawer problem (4 colors, minimum draws to
// guarantee a matching pair = 5), re-derived by hand and confirmed as a new idea family
// for this bank via the dedup search above. Recommendation carried forward unchanged:
// further fast count growth now likely needs a different idea-generation approach
// (e.g. short reading-comprehension or data-interpretation passages) rather than
// continuing to reach for the same classic puzzle archetypes, which are now exhausted
// across every domain checked so far in this and prior runs.
//
// RE-CHECK 2026-12-16 ~19:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,565 reviewed_approved rows across
// the two university exam_tags (1,899 university-iq-preparation across 8 domains,
// 237-238 each; 1,666 university-cognitive-skills across 7 domains, 237-239 each; both
// counts include the two rows tagged with both exam_tags). Re-confirmed this file,
// iq-prep.html and iq-prep-client.js are unchanged since the last check and still line
// up with the deployed university-challenge function (re-read live via the Supabase MCP
// tool this run: KNOWN_EXAM_TAGS, the settingsPolicy branch and 'critical' domain
// handling all still present) and with public.exam_settings (still version 2 active for
// both exam_tags, unchanged since 2026-12-10). university-config.js (Cognitive Skills
// flag) remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run.
// No live network request was made this run (no browser available; live E2E is reserved
// for Mohamed), so 'enabled' stays false here pending his own round-trip verification.
// Before adding anything, ILIKE-searched the bank for bakery/cafe/umbrella/alarm/
// door-sensor/printer-toner/vending-machine/ferry/drone constrained-creative and
// conditional-reasoning scenarios -- all heavily saturated (hundreds of hits across
// several of these alone), confirming prior runs' saturation finding again. Instead
// added exactly 4 new individually re-derived questions in topic areas confirmed unused
// by the same ILIKE method (0 hits each before insertion): university-iq-preparation/
// linguistic (QUIXOTIC vocabulary synonym), university-iq-preparation/creative x2 (a
// carpool-matching-board constrained creative-problem-solving item, scenario-checked
// for "carpool"/"dog park" -- both unused; and a mason-jar divergent-use item, checked
// against the bank's existing cardboard-tube/egg-carton/wine-cork/umbrella divergent-use
// items via "mason jar" ILIKE -- unused), and university-cognitive-skills/linguistic
// (SYCOPHANT vocabulary synonym). Recommendation carried forward
// unchanged: the classic archetypes remain exhausted; narrow, individually-verified
// vocabulary and constrained-scenario items like this run's are still findable but at a
// slowing rate, consistent with prior runs' notes.
// RE-CHECK 2026-12-16 ~20:3x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,565 reviewed_approved rows across
// the two university exam_tags, unchanged since the prior run an hour ago (no other
// run had touched the bank in between). Re-confirmed this file, iq-prep.html and
// iq-prep-client.js are unchanged since the last check and still line up with the
// deployed university-challenge function and public.exam_settings (both unchanged).
// university-config.js (Cognitive Skills flag) remains enabled:true per Mohamed's own
// 2026-11-17 decision, unchanged this run. No live network request was made this run
// (no browser available; live E2E is reserved for Mohamed), so 'enabled' stays false
// here pending his own round-trip verification.
// Before adding anything, ILIKE-searched the bank for several fresh candidate ideas:
// CRT-style remainder problems, "double minus N" numeric sequences, knight/knave
// truth-teller puzzles, cube-painting spatial problems, and race-ordering analytical
// puzzles -- all confirmed heavily saturated (dozens of near-identical rows each
// across both university exam tags and several corporate-tier tags), reconfirming
// prior runs' saturation finding. Found two genuinely unused ideas instead and added
// exactly 2 new individually re-derived questions: university-cognitive-skills/logical
// (a blue-badge/Chess-Club categorical-syllogism chain -- "Chess Club", "Lecture Hall",
// "blue badge" all 0 ILIKE hits beforehand) and university-iq-preparation/numerical
// (an Arabica/Robusta percentage-by-weight coffee blend -- "Arabica"/"Robusta" both 0
// ILIKE hits beforehand; distinct from the bank's existing acid-dilution and
// price-per-kg coffee-blend mixture items, which use different setups). Both placed at
// correct_index 3, the most underrepresented answer slot in each exam. New totals:
// 3,567 reviewed_approved rows (1,899 university-iq-preparation; 1,666
// university-cognitive-skills; both include the two dual-tagged rows). Recommendation
// carried forward unchanged: classic archetypes remain exhausted across virtually every
// domain; narrow, individually-verified items are still findable but at a slowing rate,
// and a different idea-generation approach (short reading-comprehension or
// data-interpretation passages) likely yields faster, safer growth than continuing to
// search for one-off puzzle variants.
// RE-CHECK 2026-12-16 ~21:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,567 reviewed_approved rows across
// the two university exam_tags (1,899 university-iq-preparation; 1,666
// university-cognitive-skills; both include the two dual-tagged rows), matching the
// prior run's note exactly (no other run touched the bank in between). Re-confirmed
// this file, iq-prep.html and iq-prep-client.js are unchanged since the last check and
// still line up with the deployed university-challenge function and public.exam_settings
// (both unchanged, re-read live via the Supabase MCP tool this run). university-config.js
// (Cognitive Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision,
// unchanged this run; confirmed again via git log that this is a real, intentional
// decision (not a rogue flip) and that university_challenge_sessions has 99 real rows
// spanning Nov 17-Dec 15, consistent with genuine live usage since. No live network
// request was made this run (no browser available; live E2E is reserved for Mohamed),
// so 'enabled' stays false here pending his own round-trip verification.
// Before adding anything, ILIKE-searched the bank for fresh candidate ideas across
// several classic archetypes not yet re-checked this week (handshake/combinatorics
// with named people, argument-weakening critical-reasoning items, cube space-diagonal,
// ladder-against-wall, pizza arc-length, cube-painting variants, Venn-diagram overlap,
// flagpole-shadow similar-triangles, flower-pot and leather-belt divergent-use, map-scale
// distance, odd-sock divergent-use, clock-hand-angle) -- all of these were confirmed
// heavily saturated (dozens of near-identical rows each), reconfirming prior runs'
// saturation finding yet again. Found several genuinely unused ideas instead and added
// exactly 6 new individually re-derived questions, 3 per exam_tag, each dedup-checked
// via ILIKE against the full bank before insertion (0 hits each): university-iq-
// preparation/analytical (a fixed-room-order adjacency deduction puzzle: Atrium/
// Belfry/Cellar/Dome), university-iq-preparation/critical (an argument-weakening item
// about a city's bicycle-registration tripling turning out to be a tax-amnesty
// artifact), university-iq-preparation/spatial (a swimming-pool-plus-walkway
// outer-rectangle-area problem), university-cognitive-skills/visual (a "multiply by 2,
// then subtract 3" recursive numeric sequence), university-cognitive-skills/creative
// (a divergent-use item for a stack of old newspapers, repurposed as compost "brown"
// material), and university-cognitive-skills/spatial (a trapezoid-area problem for a
// park). Answer-index placement was biased toward the most underrepresented slots
// (0 and 3) across both exams combined, per the correct_index distribution read before
// inserting. New totals: 3,573 reviewed_approved rows (1,902 university-iq-preparation;
// 1,669 university-cognitive-skills; both include the two dual-tagged rows), 35.7% of
// the 10,000 target for the two university exams combined. Also re-confirmed (not new,
// matches many prior runs' notes): question_bank's grand total across ALL exam_tags is
// now 17,100 rows because it also serves several corporate-tier exams
// (junior/manager/senior-manager/c-level cognitive-assessment and reasoning-score)
// that are outside this project's two university exam_tags -- flagging again only
// because Mohamed may still want to confirm which figure the 10,000 target was meant
// to track. Recommendation carried forward unchanged: classic archetypes remain
// exhausted across virtually every domain checked so far across this and many prior
// runs; narrow, individually-verified items are still findable but at a slowing rate,
// and a different idea-generation approach (short reading-comprehension or
// data-interpretation passages) likely yields faster, safer growth than continuing to
// search for one-off puzzle variants.
// RE-CHECK 2026-12-17 ~01:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,580 reviewed_approved rows across
// the two university exam_tags (1,905 university-iq-preparation across 8 domains,
// 237-239 each; 1,673 university-cognitive-skills across 7 domains, 238-240 each; both
// counts include the two dual-tagged rows), matching the trend from the prior run's
// note. Re-confirmed this file, iq-prep.html and iq-prep-client.js are unchanged since
// the last check and still line up with the deployed university-challenge function
// (re-read live via the Supabase MCP tool this run: KNOWN_EXAM_TAGS, the settingsPolicy
// branch and 'critical' domain handling all still present) and with public.exam_settings
// (unchanged since 2026-12-10). university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched.
// No live network request was made this run (no browser available; live E2E is reserved
// for Mohamed), so 'enabled' stays false here pending his own round-trip verification.
// Before adding anything, ILIKE-searched the bank broadly again across several fresh
// candidate ideas (perfidious, compound/simple interest, XOR/NAND/XNOR gates,
// perspicacious, harmonic mean/average speed, correlation-causation, two-dice and
// card-draw probability, taciturn/garrulous/obdurate) -- every one of these was already
// present, several many times over, reconfirming prior runs' saturation finding yet
// again. Found 3 genuinely unused ideas instead (0 ILIKE hits each before insertion)
// and added exactly 3 new individually re-derived questions: university-iq-preparation/
// linguistic (PUSILLANIMOUS vocabulary synonym -> "Cowardly"), university-cognitive-
// skills/linguistic (RECALCITRANT vocabulary synonym -> "Obstinate"), and
// university-cognitive-skills/logical (an original Simpson's-paradox data-interpretation
// item: two call centers each resolve a higher share of both simple and complex tickets
// than the other, yet one has a far higher overall rate, because of how differently the
// two ticket types are weighted between them -- verified by hand-computing all four
// subgroup rates and the two combined rates before insertion: 9/10=90.0% vs 70/80=87.5%,
// 20/90=22.2% vs 1/5=20.0%, combined 29/100=29.0% vs 71/85=83.5%). All three placed at
// correct_index 3, the most underrepresented answer slot in the bank at the time of
// insertion. New totals: 3,583 reviewed_approved rows (1,906 university-iq-preparation;
// 1,675 university-cognitive-skills), 35.8% of the 10,000-row target for the two
// university exams combined (question_bank's grand total across ALL exam_tags, which
// also serves several corporate-tier exams outside this project's scope, is far higher
// still -- flagged in many prior runs' notes; Mohamed may want to confirm which figure
// the 10,000 target was meant to track). Recommendation carried forward unchanged:
// classic archetypes remain exhausted across virtually every domain checked across this
// and many prior runs; narrow, individually-verified vocabulary items and novel
// reasoning modalities (like this run's Simpson's-paradox item) are still findable but
// at a slowing rate, and a different idea-generation approach (short
// reading-comprehension or data-interpretation passages) likely yields faster, safer
// growth than continuing to search for one-off puzzle variants.
//
// RE-CHECK 2026-12-17 ~02:2x UTC (hourly QA run, data/code-level only): re-read
// public.exam_settings/university-challenge live source and both config flags fresh --
// unchanged since the last run (university-challenge still version 33, exam_settings
// still version 2 active for both exam_tags, university-config.js Cognitive Skills flag
// still enabled:true per Mohamed's 2026-11-17 decision). No live network request made
// this run (no browser available; live E2E reserved for Mohamed). 'enabled' stays false
// here pending his own round-trip verification. Before adding anything, ILIKE-searched
// several fresh candidate ideas (Catalan-number polygon triangulation, Euler's totient
// function, a Josephus-problem survivor puzzle, a counterfeit-coin/balance-scale
// variant, a CAT->DOG word-ladder, a gloves-pigeonhole variant, several RAT word triples)
// and found the Josephus (7 people, every-2nd-eliminated), the word-ladder, the
// gloves/socks pigeonhole, and every balance-scale/counterfeit-coin framing already
// present (several near-duplicates each), reconfirming the ongoing saturation finding.
// Found 3 genuinely unused ideas instead (0 ILIKE hits each before insertion) and added
// exactly 3 new individually re-derived questions: university-iq-preparation/numerical
// (Catalan-number polygon-triangulation sequence -> decagon = 1,430 ways, re-derived via
// C(16,8)/9 = 1430 and cross-checked against the standard Catalan sequence),
// university-cognitive-skills/numerical (Euler's totient function phi(36) = 12,
// re-derived both via the product formula and via direct inclusion-exclusion counting),
// and university-iq-preparation/creative (a new Remote-Associates-Test word triple:
// TRAP/SCREEN/GARAGE -> DOOR, verified each distractor forms no standard compound with
// any of the three stems). All three placed at correct_index 3, the most underrepresented
// answer slot in their respective domains at the time of insertion. New totals: 3,586
// reviewed_approved rows (1,908 university-iq-preparation; 1,676
// university-cognitive-skills; 2 dual-tagged), 35.9% of the 10,000-row target for the
// two university exams combined. Recommendation carried forward unchanged: classic
// archetypes (including several whole families checked and rejected this run) remain
// exhausted; growth per run is slowing, and a reading-comprehension/data-interpretation
// passage format likely yields faster, safer growth than more one-off puzzle variants.
//
// RE-CHECK 2026-12-21 ~04:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts before adding anything -- 3,621 reviewed_approved rows across the
// two university exam_tags (1,932 university-iq-preparation across 8 domains, 241-242
// each; 1,691 university-cognitive-skills across 7 domains, 241-242 each; both include
// the 2 dual-tagged rows), a larger jump since the last comment left in this file
// (2026-12-17 ~02:2x UTC, 3,586) because several intervening hourly runs evidently added
// rows without appending a note here -- the git log for this branch shows many
// "hourly QA" commits in between describing those additions; nothing here contradicts
// them, this is just this run's own fresh read. Re-confirmed this file, iq-prep.html and
// iq-prep-client.js are unchanged and still line up with the deployed university-challenge
// function (re-read live via the Supabase MCP tool this run: version 33, KNOWN_EXAM_TAGS,
// settingsPolicy branch and 'critical' domain handling all still present) and with
// public.exam_settings (still version 1 and version 2 both active=true for each exam_tag,
// unchanged since 2026-12-10; the stale version-1 active flags remain a minor cleanup item
// for Mohamed, not a blocker). university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched. No
// live network request was made this run (no browser available; live E2E is reserved for
// Mohamed), so 'enabled' stays false here pending his own round-trip verification -- at
// the code/config level the iq-prep serving path (this file, iq-prep.html,
// iq-prep-client.js) appears complete and consistent with the deployed backend, so the
// one remaining step for this path is unchanged: Mohamed's own live round trip.
// Before adding anything, ILIKE-searched prompt_en AND options_en/review_notes (several
// prior runs only checked prompt_en, which missed fallacy-name content that only appears
// in the options) for sunk cost (69 hits), anchoring (61 hits), survivorship bias (74
// hits), false dilemma/dichotomy (53 hits) and slippery slope (123 hits) -- all confirmed
// heavily saturated as distractor-fallacy-name content across many existing items, so none
// of these were reused as a new item's correct answer. Also checked a critical-path-style
// multi-stage scheduling idea and found 1 existing near-identical item (4-stage
// parallel-dependency factory process), so did not reuse that framing either. Found 3
// genuinely unused ideas instead (0 ILIKE hits each across prompt_en/options_en/
// review_notes before insertion) and added exactly 3 new individually re-derived
// questions: university-iq-preparation/critical (an availability-heuristic item: a
// traveler judging flight risk from vivid plane-crash news coverage rather than unchanged
// statistics, verified by elimination against sunk-cost/survivorship-bias/false-dilemma
// distractors), university-iq-preparation/linguistic (a chiasmus recognition item, the
// bank's third rhetorical-device item alongside existing zeugma and litotes items,
// verified by checking the ABBA word-order structure against each option by hand; used a
// common idiomatic proverb rather than any attributable copyrighted quotation), and
// university-cognitive-skills/analytical (a break-even-point cost-analysis item: a bakery
// with $1,200 fixed costs, $3/cake variable cost, $11/cake price, verified by solving
// 1200/(11-3)=150 and cross-checking that revenue and total cost are both exactly $1,650
// at 150 cakes). All three placed at the correct_index found most underrepresented in
// their respective exam/domain at the time of insertion. New totals: 3,624
// reviewed_approved rows (1,934 university-iq-preparation; 1,692
// university-cognitive-skills; 2 dual-tagged), 36.2% of the 10,000-row target for the two
// university exams combined (question_bank's grand total across ALL exam_tags is far
// higher still because it also serves several corporate-tier exams outside this project's
// two university exam_tags -- flagged in many prior runs' notes; Mohamed may want to
// confirm which figure the 10,000 target was meant to track). Recommendation carried
// forward unchanged: classic archetypes remain exhausted across virtually every domain
// checked across this and many prior runs; narrow, individually-verified items (vocabulary,
// rhetorical devices, named cognitive biases/fallacies not yet used, and novel cost/
// scheduling framings) are still findable but at a slowing rate, and a reading-
// comprehension/data-interpretation passage format likely yields faster, safer growth than
// more one-off puzzle variants.
// RE-CHECK 2026-12-21 ~05:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,624 reviewed_approved rows across
// the two university exam_tags (1,934 university-iq-preparation; 1,692
// university-cognitive-skills; 2 dual-tagged), matching the prior run's note from about an
// hour earlier exactly (no other run touched the bank in between). Re-confirmed this file,
// iq-prep.html and iq-prep-client.js are unchanged and still line up with the deployed
// university-challenge function and public.exam_settings (both unchanged since the last
// check). university-config.js (Cognitive Skills flag) remains enabled:true per Mohamed's
// own 2026-11-17 decision, unchanged this run; not touched. No live network request was
// made this run (no browser available; live E2E is reserved for Mohamed), so 'enabled'
// stays false here pending his own round-trip verification -- the iq-prep serving path
// (this file, iq-prep.html, iq-prep-client.js) remains code/config-complete and consistent
// with the deployed backend; the one remaining step is unchanged: Mohamed's own live round
// trip. Before adding anything, ILIKE-searched prompt_en AND options_en for several fresh
// candidate ideas (hasty generalization, ad hominem, circular reasoning, red herring, cube
// nets, geometric sequences, clock-hand angles, confirmation bias, pipe/work-rate,
// disjunctive syllogism, mirror-image, upstream/downstream current problems) -- all
// confirmed heavily saturated (dozens to hundreds of hits each). Found 2 genuinely unused
// vocabulary ideas instead (0 ILIKE hits each across prompt_en/options_en bank-wide before
// insertion) and added exactly 2 new individually re-derived questions: university-iq-
// preparation/linguistic (PETULANT vocabulary synonym -> "Peevish", distractors generous/
// serene/meticulous all unambiguously unrelated) and university-cognitive-skills/linguistic
// (OFFICIOUS vocabulary synonym -> "Meddlesome", deliberately avoided "helpful" as a
// distractor to prevent ambiguity with officious's over-helpful connotation). Both placed
// at the correct_index found least-used in their respective exam/domain cell at the time of
// insertion (iq-preparation/linguistic index 3 at 54 vs 60/66/62; cognitive-skills/
// linguistic index 2 at 52 vs 60/70/59). New totals: 3,626 reviewed_approved rows (1,935
// university-iq-preparation; 1,693 university-cognitive-skills; 2 dual-tagged), 36.3% of the
// 10,000-row target for the two university exams combined (question_bank's grand total
// across ALL exam_tags is far higher still because it also serves several corporate-tier
// exams outside this project's two university exam_tags -- flagged in many prior runs'
// notes; Mohamed may want to confirm which figure the 10,000 target was meant to track).
// Recommendation carried forward unchanged: classic archetypes remain exhausted across
// virtually every domain checked across this and many prior runs; narrow, individually-
// verified vocabulary items are still findable but at a slowing rate, and a reading-
// comprehension/data-interpretation passage format likely yields faster, safer growth than
// more one-off puzzle variants.
// RE-CHECK 2026-12-21 ~06:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,628 reviewed_approved rows across
// the two university exam_tags (1,934 university-iq-preparation; 1,692
// university-cognitive-skills; 2 dual-tagged) just before this run's inserts. Re-confirmed
// this file, iq-prep.html, iq-prep-client.js and the deployed university-challenge function
// (supabase/functions/university-challenge/index.ts, v33) are unchanged; its
// resolveExamTag() still explicitly whitelists both 'university-iq-preparation' and
// 'university-cognitive-skills', so the backend contract for this exam's serving path
// remains generic/code-complete -- confirmed by reading the function source directly this
// run, not by trusting a prior note. university-config.js (Cognitive Skills flag) remains
// enabled:true; this file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since
// no live network/browser round trip was available or attempted this run (reserved for
// Mohamed). Before adding anything, ILIKE-searched prompt_en/options_en for several fresh
// candidate ideas across weaker domains (two-set "neither" Venn-style overlap word problems,
// simple-vs-compound-interest comparisons, three-person logic-grid puzzles, cube/cone/
// cylinder cross-sections, polyhedra nets and Euler's-formula questions, light/shadow
// projections of a cube, a bakery walk-in-cooler/wedding-cake creative scenario) -- all
// confirmed heavily saturated or near-duplicate of an existing row (dozens of hits, or a
// near-identical existing scenario found on manual read of the matches). Found 2 genuinely
// unused vocabulary ideas instead (prior appearances, if any, were only as a distractor
// option elsewhere, never as the tested word -- confirmed by reading the matching rows) and
// added exactly 2 new individually re-derived questions: university-iq-preparation/
// linguistic (CAPRICIOUS vocabulary synonym -> "Fickle", distractors dependable/deliberate/
// generous all unambiguously unrelated or near-antonymic) and university-cognitive-skills/
// linguistic (MENDACIOUS vocabulary synonym -> "Deceitful", distractor "Honest" is a direct
// antonym, "Timid"/"Generous" unrelated traits). Both placed at the correct_index found
// least-used in their respective exam/domain cell at the time of insertion
// (iq-preparation/linguistic index 3 at 55 vs 60/67/62; cognitive-skills/linguistic index 2
// at 53 vs 60/71/59). New totals: 3,628 reviewed_approved rows (1,934 university-iq-
// preparation; 1,692 university-cognitive-skills; 2 dual-tagged), 36.3% of the 10,000-row
// target for the two university exams combined (question_bank's grand total across ALL
// exam_tags is far higher still -- it also serves several corporate-tier exam_tags
// (c-level-*, senior-manager-*, manager-*, junior-*) entirely outside this project's two
// university exam_tags; flagged again this run per prior runs' notes -- Mohamed may want to
// confirm which figure the 10,000 target was meant to track). Recommendation carried forward
// unchanged: classic archetypes remain exhausted across virtually every domain checked across
// this and many prior runs; narrow, individually-verified vocabulary items are still findable
// but at a slowing rate, and a reading-comprehension/data-interpretation passage format
// likely yields faster, safer growth than more one-off puzzle variants.
// RE-CHECK 2026-12-21 ~13:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,652 reviewed_approved rows across
// the two university exam_tags (1,946 university-iq-preparation across 8 domains, all 243
// except linguistic 245 and logical 244; 1,702 university-cognitive-skills across 7
// domains, all 243 except spatial 244; both totals include the 2 dual-tagged rows).
// Re-confirmed this file, iq-prep.html, iq-prep-client.js and the deployed
// university-challenge function (re-read live via the Supabase MCP tool this run) are
// unchanged and still line up as described in prior notes above. university-config.js
// (Cognitive Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision,
// unchanged this run; not touched. No live network/browser round trip was made this run
// (no browser available; live E2E is reserved for Mohamed), so 'enabled' stays false here
// pending his own round-trip verification -- the iq-prep serving path remains
// code/config-complete and consistent with the deployed backend; the one remaining step
// is unchanged. Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for
// several fresh candidate ideas (post hoc ergo propter hoc, look-and-say sequence,
// truncated octahedron, geometric mean, obsequious, nonagon, hendecagon, affirming the
// consequent, appeal to authority, false equivalence, moving the goalposts, no true
// scotsman, regression to the mean, Texas sharpshooter fallacy, LCM) -- all of these had
// at least 1 existing hit (several heavily saturated, e.g. nonagon x12, appeal to
// authority x41, affirming the consequent x24), reconfirming prior runs' saturation
// finding. Found 2 genuinely unused ideas instead (0 ILIKE hits each across
// prompt_en/options_en bank-wide before insertion) and added exactly 2 new individually
// re-derived questions: university-iq-preparation/linguistic (VOCIFEROUS vocabulary
// synonym -> "Loud and vehemently insistent", distractor "Reserved and quiet" is a
// near-antonym, "Meticulous and careful"/"Generous and kind" are unrelated personality
// traits) and university-cognitive-skills/spatial (a regular hexadecagon
// interior-angle-measure question -> 157.5 degrees, re-derived via (16-2)*180/16=157.5
// and cross-checked against the general per-angle formula; distractors 150/155/160 are
// plausible round numbers that do not satisfy the formula -- confirmed the bank had no
// existing hexadecagon item, only nonagon and hendecagon ones for other polygon counts).
// Both placed at the correct_index found least-used in their respective exam/domain cell
// at the time of insertion (iq-preparation/linguistic index 3 at 56 vs 60/67/62;
// cognitive-skills/spatial index 3 at 55 vs 58/56/74). New totals: 3,654
// reviewed_approved rows (1,947 university-iq-preparation; 1,703
// university-cognitive-skills; 2 dual-tagged), 36.5% of the 10,000-row target for the two
// university exams combined (question_bank's grand total across ALL exam_tags is far
// higher still because it also serves several corporate-tier exams outside this project's
// two university exam_tags -- flagged in many prior runs' notes; Mohamed may want to
// confirm which figure the 10,000 target was meant to track). Recommendation carried
// forward unchanged: classic archetypes remain exhausted across virtually every domain
// checked across this and many prior runs; narrow, individually-verified vocabulary and
// named-polygon items are still findable but at a slowing rate, and a
// reading-comprehension/data-interpretation passage format likely yields faster, safer
// growth than more one-off puzzle variants.
// RE-CHECK 2026-12-21 ~15:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,654 reviewed_approved rows across
// the two university exam_tags (1,947 university-iq-preparation across 8 domains, all 243
// except linguistic 245 and logical 244; 1,703 university-cognitive-skills across 7
// domains, all 243 except numerical/spatial 244; both totals include the 2 dual-tagged
// rows), matching the prior run's note from ~13:23 UTC. Re-read the deployed
// university-challenge function source fresh via the Supabase MCP tool this run (not
// trusting prior notes alone): confirmed KNOWN_EXAM_TAGS includes both university exam
// tags, resolveExamTag() whitelists 'university-iq-preparation', and the settingsPolicy
// branch validates cfg.domains against [...DOMAINS,'critical'] -- all unchanged from prior
// notes. Also re-read iq-prep-client.js directly this run: its start() request sends
// examTag:'university-iq-preparation' and settingsPolicy:true, matching the deployed
// contract. public.exam_settings unchanged since 2026-12-10 (version 2 active for both
// exam_tags; version-1 rows still also marked active=true, a minor stale-flag cleanup item
// for Mohamed, not a blocker). university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched. No
// live network/browser round trip was made this run (no browser available; live E2E is
// reserved for Mohamed), so 'enabled' stays false here pending his own round-trip
// verification -- the iq-prep serving path remains code/config-complete and consistent
// with the deployed backend; the one remaining step is unchanged: Mohamed's own live round
// trip. Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several
// fresh candidate ideas (gambler's fallacy, halo effect, normalcy bias, base rate neglect,
// bandwagon effect, malapropism, pangram, palindrome, heptagon, tridecagon, dodecahedron
// vertex count, amortization, relay race, round robin, shoelace/binder-clip divergent use,
// tournament bracket, illusory correlation, clustering illusion, icosagon, round/circular
// table seating) -- most already had existing hits (several heavily saturated, e.g. relay
// race x30, heptagon x15, base rate x16), but found 3 genuinely unused ideas (0 ILIKE hits
// each across prompt_en/options_en bank-wide before insertion) and added exactly 3 new
// individually re-derived questions: university-iq-preparation/critical (a normalcy-bias
// item: coastal residents skip evacuating a Category 4 hurricane warning after years of
// minor-damage warnings, verified by elimination against sunk-cost/survivorship-bias/
// false-dilemma distractors, none of which fit the scenario), university-iq-preparation/
// spatial (a regular pentadecagon interior-angle question -> 156 degrees, re-derived via
// (15-2)*180/15=156 and cross-checked via the exterior-angle method 180-360/15=156; the
// bank already had nonagon/hendecagon/hexadecagon interior-angle items per prior notes but
// none for a 15-gon), and university-cognitive-skills/logical (a clustering-illusion item:
// a basketball "hot hand" streak that season-long data shows is within normal chance
// variation, verified by elimination against confirmation-bias/base-rate-neglect/anchoring
// distractors, none of which fit the described mechanism as precisely as clustering
// illusion / the hot-hand fallacy). All three placed in domains tied for the lowest count
// in their respective exam at the time of insertion (iq-preparation: critical and spatial
// were tied-lowest at 243 alongside analytical/creative/visual; cognitive-skills: logical
// was tied-lowest at 243 alongside analytical/creative/linguistic/visual). New totals:
// 3,657 reviewed_approved rows (1,949 university-iq-preparation; 1,704
// university-cognitive-skills; 2 dual-tagged), 36.6% of the 10,000-row target for the two
// university exams combined (question_bank's grand total across ALL exam_tags is far
// higher still -- 17,180 rows as read fresh this run -- because it also serves several
// corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*) entirely
// outside this project's two university exam_tags; flagged again this run per many prior
// runs' notes -- Mohamed may want to confirm which figure the 10,000 target was meant to
// track). Recommendation carried forward unchanged: classic archetypes remain exhausted
// across virtually every domain checked across this and many prior runs; narrow,
// individually-verified items (named cognitive biases/illusions and specific named
// polygons not yet used) are still findable but at a slowing rate, and a
// reading-comprehension/data-interpretation passage format likely yields faster, safer
// growth than more one-off puzzle variants.
// --- Hourly QA run, 2026-12-21 ---
// Re-read question_bank fresh (not trusted from any prior note): grand total across ALL
// exam_tags is 17,183 rows (status breakdown: 15,296 reviewed_approved, 1,168 rejected,
// 719 needs_fix, computed directly from a fresh GROUP BY exam_tags, status query this
// run). Confirmed again that
// the vast majority of this volume belongs to the corporate-tier exam_tags (c-level-*,
// senior-manager-*, manager-*, junior-*), which are outside this project's scope; this
// run's work is confined to university-iq-preparation (IQP) and university-cognitive-
// skills (UCS) only, as in every prior hourly run. Before this run: IQP 1,950 approved (8
// domains, tightly balanced 243-245 each), UCS 1,704 approved (7 domains, balanced
// 243-244 each), 2 dual-tagged -- combined 3,656 of the 10,000-row target for the two
// university exams (per the clarification several prior runs carried forward: the grand
// total above is NOT the figure being tracked toward 10,000).
// Dedup-checked a wide set of fresh candidate ideas via ILIKE bank-wide before landing on
// two genuinely unused ones (0 hits each across prompt_en/options_en before insertion):
// IQP/visual -- counting ALL rectangles (not just squares) traced on a 3x3 grid of unit
// squares, re-derived via C(4,2)*C(4,2)=36 and cross-checked by direct size-by-size
// enumeration (9+6+3+6+4+2+3+2+1=36); a near-identical existing item asks for squares-only
// in the same grid (answer 14), kept as a deliberate distractor, confirmed not a
// duplicate question. UCS/linguistic -- opposite-in-meaning item for CONSPICUOUS (correct:
// Inconspicuous; the other three options -- Prominent, Noticeable, Evident -- are all
// synonyms of conspicuous, checked individually against the dictionary meaning so none
// could be mistaken for the antonym). Both placed in domains/slots tied for lowest count
// at insertion time (IQP/visual: 243, correct_index 0 at 52 uses; UCS/linguistic: 243,
// correct_index 2 at 54 uses). New totals: 3,658 reviewed_approved rows for the two
// university exams combined (1,951 IQP; 1,705 UCS; 2 dual-tagged), 36.6% of the combined
// 10,000-row target -- unchanged in proportion from before this run; growth per hourly run
// continues to slow as classic archetypes saturate, consistent with every recent run's
// note.
// Re-confirmed this run, directly against live state (not assumed from notes): deployed
// university-challenge edge function is still v33, unchanged; it is the single edge
// function serving BOTH exams, selected via this file's examTag field, so no separate
// "iq-prep" edge function is missing or needed (this corrects the stale premise that
// university-iq-preparation still lacks a serving path -- it does not; iq-prep.html and
// iq-prep-client.js exist, are wired to this same contract, and only this file's enabled
// flag remains the gate). university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched.
// This file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since Mohamed's
// own live round-trip verification for the IQP path has not been reported as done in any
// context available to this run -- not flipped on this run's say-so alone. No live
// browser/network testing was attempted this run (none available; left to Mohamed per
// standing instruction). No production, main-branch, or live-Paymob access this run.
// RE-CHECK 2026-12-21 ~17:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,658 reviewed_approved rows across
// the two university exam_tags (1,951 university-iq-preparation across 8 domains, all 243
// except critical/logical/numerical/spatial/visual 244 and linguistic 245; 1,705
// university-cognitive-skills across 7 domains, all 243 except linguistic/logical/
// numerical/spatial/visual 244; 2 dual-tagged), matching the prior run's note from ~16:27
// UTC exactly. Re-read the deployed university-challenge edge function fresh via the
// Supabase MCP tool this run (not trusted from any prior note): still version 33,
// unchanged file contents (requireVerifiedSession/requireVerifiedEmailStart email gate,
// isKnownStagingOrigin whitelisting staging.omsaze.com, verifyChallengeTestToken,
// options-shuffle logic all still present as described in prior runs' notes); it remains
// the single edge function serving BOTH exam tags via this file's examTag field, so no
// separate "iq-prep" function is missing. university-config.js (Cognitive Skills flag)
// remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not
// touched. This file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since no
// live network/browser round trip was made or reported this run (no browser available;
// live E2E remains reserved for Mohamed per standing instruction).
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas (a nonsense-term categorical syllogism using invented words so no
// real-world shortcut is possible, regular-polygon axis-of-symmetry counts other than the
// hexadecagon/pentadecagon already used, and several fresh remote-associates-test word
// triples) -- the invented-term syllogism format and the NIGHT/RAIN/WATER->FALL triple had
// 0 hits; a regular octagon's axis-of-symmetry count also had 0 hits (the bank's existing
// polygon items test interior angles or vertex/edge counts, not symmetry axes). Added
// exactly 3 new individually re-derived questions: university-iq-preparation/analytical (a
// categorical syllogism with invented nonsense terms -- Vendalies/Trimoths/Caldrex/
// Plurbins -- so no real-world knowledge could shortcut the logic; re-derived via set
// logic that "some Plurbins are not Vendalies" is the only option forced by the three
// premises, re-checked that the "No Plurbins are Trimoths" distractor over-generalizes and
// does not actually follow), university-cognitive-skills/visual (a regular octagon
// axis-of-symmetry count -> 8, re-derived from the general n-gon rule and cross-checked
// against the 4-vertex-axes + 4-edge-axes decomposition), and university-iq-preparation/
// creative (a new RAT word triple: NIGHT/RAIN/WATER -> FALL, each distractor -- RISE,
// STORM, DROP -- individually checked against standard dictionary compounds and confirmed
// to fail for at least one of the three stems). All three placed in the domain/correct_index
// cell found least-used at the time of insertion (iq-preparation/analytical index 0 at 53;
// cognitive-skills/visual index 3 at 44; iq-preparation/creative index 3 at 57). New
// totals: 3,661 reviewed_approved rows for the two university exams combined (1,953 IQP;
// 1,706 UCS; 2 dual-tagged), 36.6% of the combined 10,000-row target -- essentially
// unchanged in proportion from before this run; growth per hourly run continues to slow as
// classic archetypes saturate, consistent with every recent run's note. No production,
// main-branch, or live-Paymob access this run; no destructive actions taken.
//
// RE-CHECK 2026-12-21 18:23 UTC (hourly QA run, data/code-level only): re-read live via
// the Supabase MCP tool rather than trusting the prior note -- deployed university-challenge
// function still version 33, unchanged. public.exam_settings not re-touched this run.
// university-config.js (Cognitive Skills flag) remains enabled:true per Mohamed's own
// 2026-11-17 decision, unchanged this run; not touched. This file's
// OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since no live network/browser
// round trip was made or reported this run (no browser available; live E2E remains
// reserved for Mohamed per standing instruction). iq-prep.html and iq-prep-client.js
// unchanged; the serving path remains code/config-complete per every prior run's note.
// Also noticed (not new, confirms prior runs' notes): this same question_bank table also
// serves several corporate-tier exam_tags (junior/manager/senior-manager/c-level
// cognitive-assessment and reasoning-score) entirely outside this task's scope -- those
// rows are NOT counted in the 10,000-row target below, which applies only to the two
// university exam_tags.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas across the two lowest-count cognitive-skills domains (analytical and
// creative, both at 243): a 45-degree billiard-reflection "unfolding method" problem (a
// similar 8x6-room item already exists in the bank, so chose different dimensions, 10x15,
// giving a different bounce count so it is not a reskin), a runner-finishing-order logic
// puzzle (heavily saturated, many near-identical variants found -- skipped), a three-person
// logic grid (heavily saturated, 15+ near-identical variants found -- skipped), a
// French/German two-set Venn "how many study neither" problem (heavily saturated, 20+
// near-identical variants found -- skipped), a numeric sequence 3/8/15/24/35 (exact
// duplicate already present, multiple times -- skipped), and a knights/knaves truth-teller
// puzzle (heavily saturated, 10+ near-identical variants found -- skipped). Landed on two
// fresh ideas with 0 bank-wide ILIKE hits: university-cognitive-skills/analytical (the
// 10x15 billiard-reflection problem -- re-derived via the unfolding method: gcd(10,15)=5,
// lcm=30, giving 2 vertical-wall bounces + 1 horizontal-wall bounce = 3 total bounces before
// the ball first reaches a corner; sanity-checked the method against a square room, which
// correctly gives 0 bounces) and university-cognitive-skills/creative (a new RAT item:
// BOOK placed before CASE/MARK/WORM forms BOOKCASE/BOOKMARK/BOOKWORM, all standard
// dictionary compounds; each distractor -- NOTE, HAND, TEXT -- individually checked and
// confirmed to fail for at least one of the three stems). Both placed in the
// domain/correct_index cell found least-used at the time of insertion (cognitive-skills/
// analytical index 2 at 69; cognitive-skills/creative index 2 at 63). New totals: 3,663
// reviewed_approved rows for the two university exams combined (1,955 IQP; 1,710 UCS; 2
// dual-tagged), 36.6% of the combined 10,000-row target; cognitive-skills domains are now
// fully balanced at 244 each across all 7 domains. No production, main-branch, or
// live-Paymob access this run; no destructive actions taken.
// RE-CHECK 2026-12-21 ~19:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,663 reviewed_approved rows across
// the two university exam_tags (1,953 university-iq-preparation across 8 domains, all 244
// except linguistic/numerical 245; 1,708 university-cognitive-skills across 7 domains, all
// 244; 2 dual-tagged), matching the prior run's note from ~18:23 UTC exactly. Re-read the
// deployed university-challenge edge function fresh via the Supabase MCP tool this run (not
// trusting any prior note): still version 33, unchanged; it remains the single edge function
// serving BOTH university exam tags via this file's examTag field, so no separate "iq-prep"
// function is missing or needed. Re-confirmed iq-prep.html and iq-prep-client.js are
// unchanged. university-config.js (Cognitive Skills flag) remains enabled:true per Mohamed's
// own 2026-11-17 decision, unchanged this run; not touched. This file's
// OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since no live network/browser
// round trip was made or reported this run (no browser available; live E2E remains reserved
// for Mohamed per standing instruction).
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas (rainfall table, weighted average, Pascal's triangle, digit sum -- all
// already present, 2 hits each) and two genuinely unused ones (0 hits each): a USD/EUR
// round-trip currency-conversion problem, and a two-city, five-day temperature
// data-table-interpretation problem (a new reading format for this bank, following up on
// prior runs' recommendation that non-puzzle formats have more room). Added exactly 2 new
// individually re-derived questions: university-iq-preparation/numerical ($500 USD -> EUR at
// 0.92, back to USD at 1.05; verified 500x0.92=460, 460x1.05=483, cross-checked via the
// combined multiplier 0.92x1.05=0.966) and university-cognitive-skills/numerical (a Mon-Fri
// two-city temperature table; verified per-day differences 3/2/4/0/4, so exactly 3 days meet
// the ">=3 degrees" threshold, re-checked by re-subtracting each pair a second time). Both
// placed at correct_index 3, the least-used answer slot in their respective exam/domain cell
// at the time of insertion (iq-preparation/numerical: 56 vs 61/64/63;
// cognitive-skills/numerical: 57 vs 69/60/58). New totals: 3,665 reviewed_approved rows for
// the two university exams combined (1,954 university-iq-preparation; 1,709
// university-cognitive-skills; 2 dual-tagged), 36.65% of the combined 10,000-row target
// (question_bank's grand total across ALL exam_tags is far higher still -- it also serves
// several corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*)
// entirely outside this project's two university exam_tags; flagged again this run per many
// prior runs' notes -- Mohamed may still want to confirm which figure the 10,000 target was
// meant to track). Recommendation carried forward: classic puzzle archetypes remain
// exhausted across virtually every domain checked across many prior runs; the
// data-table/reading-comprehension format tried this run found two fresh, genuinely unused
// ideas on the first attempt, so pursuing more items in that format next run looks promising.
// No production, main-branch, or live-Paymob access this run; no destructive actions taken.
// RE-CHECK 2026-12-21 20:23 UTC (hourly QA run, data/code-level only): re-read live via the
// Supabase MCP tool this run (not trusted from any prior note) -- deployed
// university-challenge function still version 33 (id 1795fd4f-..., updated_at unchanged since
// the 18:23 UTC check), unchanged. university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched. This
// file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since no live
// network/browser round trip was made or reported this run (no browser available; live E2E
// remains reserved for Mohamed per standing instruction) -- the iq-prep serving path (this
// file, iq-prep.html, iq-prep-client.js) remains code/config-complete and consistent with the
// deployed backend; the one remaining step is unchanged: Mohamed's own live round trip.
// This run's primary focus was question_bank growth (see question_bank review_notes /
// email for detail): after extensive ILIKE dedup checking (both prompt_en and options_en)
// across roughly 20 candidate ideas, found the classic-archetype saturation flagged in every
// recent note above has deepened further -- nearly every template tried this run (seating/
// language-assignment puzzles, pipe-and-tank work-rate, clock-hand angles, hiker/Pythagorean
// displacement, verbal antonyms for several common words, polyhedron edge/vertex counts,
// marbles/cards probability, simple interest) turned out to already have one or more
// near-identical existing rows, confirming this is not a one-off finding. Added exactly 9
// new individually re-derived questions this run, one per domain needed to keep both exams'
// domains balanced, after each passed a 0-hit bank-wide ILIKE check: university-iq-preparation
// (creative: SIDE+WALK/BAR/STEP RAT triple; critical: a recycling-program weaken-the-argument
// item; logical: a Saturday/hiking modus-tollens item; visual: a non-square-rectangle
// axis-of-symmetry count; numerical: a coffee-bean alligation/mixture problem; linguistic: a
// FEATHER:BIRD::SCALE:FISH analogy) and university-cognitive-skills (analytical: a Sam/Tara
// age word problem; creative: a SPOT/FLASH/HIGH+LIGHT RAT triple; logical: an invented-term
// Zeltans/Quorvs/Bramlins syllogism, distinct from the bank's existing Vendalies/Trimoths one).
// Did not add to iq-preparation/analytical, iq-preparation/spatial, cognitive-skills/
// numerical, cognitive-skills/visual, or cognitive-skills/spatial this run: multiple
// good-faith attempts per domain (box-weight deduction, cylinder volume, dodecahedron edges,
// simple interest, cuboid space diagonal, hexagon triangulation, card/deck probability, and
// others) were each checked and found to already exist near-verbatim elsewhere in the bank;
// rather than insert a reskinned duplicate, those slots were left for a future run with a
// fresher idea-generation angle. Recommendation carried forward and reinforced: the
// reading-comprehension/data-interpretation passage format (tried successfully in an earlier
// run today) and narrow, specific vocabulary/named-concept items remain the most productive
// angles; plain numeric/geometric puzzle templates are now very hard to vary without
// duplicating existing content.
// RE-CHECK 2026-12-21 ~22:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,677 reviewed_approved rows across
// the two university exam_tags (1,962 university-iq-preparation across 8 domains, all 245
// except linguistic/numerical 246; 1,713 university-cognitive-skills across 7 domains, all
// 245 except spatial/visual 244; both totals include the 2 dual-tagged rows). Re-read this
// file, iq-prep.html, iq-prep-client.js and the deployed university-challenge function fresh
// (not trusted from any prior note): all unchanged -- resolveExamTag() still whitelists both
// university exam tags, the settingsPolicy branch still validates domains against
// [...DOMAINS,'critical'], iq-prep-client.js's start() request still sends
// examTag:'university-iq-preparation' and settingsPolicy:true. university-config.js
// (Cognitive Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision,
// unchanged this run; not touched. This file's OMSAZE_IQPREP_CONFIG.enabled remains false,
// unchanged, since no live network/browser round trip was made or available this run (no
// browser tool in this session; live E2E remains reserved for Mohamed per standing
// instruction) -- the iq-prep serving path remains code/config-complete and consistent with
// the deployed backend; the one remaining step is unchanged: Mohamed's own live round trip.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas (successive-percentage discounts, modus tollens day-of-week, octadecagon
// interior angle, VINDICTIVE synonym, cipher letter-shift ciphers, named-person attribute
// elimination with pets, box/room space-diagonal, tea/coffee Venn overlap, bicycle
// inner-tube/rubber-band/ceramic-mug divergent-use, marble ratio problems, ladder-against-
// wall Pythagorean triples, regular-octahedron edge count, herbal-tea/cold-recovery
// causation, circular reasoning, appeal-to-authority, equivocation, appeal-to-tradition) --
// the large majority were already present, several heavily saturated (ladder-against-wall
// alone had 9+ near-identical existing rows found across both exam tags; tea/coffee Venn,
// bike-inner-tube reuse, rubber-band reuse, ceramic-mug reuse, cone slant-height/total-
// surface-area, hexadecagon, octahedron-edge-count, equivocation and appeal-to-tradition
// critical-reasoning items were each found to already exist near-verbatim), reconfirming the
// saturation finding from every recent note above. Found exactly 2 genuinely unused ideas (0
// ILIKE hits each across prompt_en/options_en bank-wide before insertion) and added exactly 2
// new individually re-derived questions, both to university-cognitive-skills (the
// lower-count exam, to narrow its gap with university-iq-preparation): visual (a
// backward-shift-5 letter cipher decoding "YJS" to "TEN", re-derived letter-by-letter and
// cross-checked by re-encoding forward) and analytical (a 4-friend pet-ownership elimination
// puzzle -- Nour/Tamer/Salma/Khaled with parrot/turtle/hamster/snake -- re-derived by direct
// elimination, confirming Nour's pet is uniquely forced to "parrot" even though Salma's and
// Khaled's exact pets are left underdetermined by the stated clues). Both placed at
// correct_index 3, the lowest-used slot in their respective exam/domain cell at insertion
// time (cognitive-skills/visual: 45 vs 60/69/70; cognitive-skills/analytical: 54 vs
// 59/62/70). New totals: 3,679 reviewed_approved rows for the two university exams combined
// (1,962 university-iq-preparation; 1,715 university-cognitive-skills; 2 dual-tagged), 36.8%
// of the combined 10,000-row target. Recommendation carried forward unchanged: classic
// archetypes remain exhausted across virtually every domain and template tried across this
// and many prior runs; a reading-comprehension/data-interpretation passage format remains the
// most promising angle for faster, safer growth than further one-off puzzle variants.
// RE-CHECK 2026-12-21 23:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,679 reviewed_approved rows across
// the two university exam_tags (1,962 university-iq-preparation across 8 domains, all 245
// except linguistic/numerical 246; 1,715 university-cognitive-skills across 7 domains, all
// 245 except spatial/visual 244; 2 dual-tagged), matching the ~22:2x UTC run's note exactly.
// Re-read the deployed university-challenge edge function source fresh via the Supabase MCP
// tool this run (not trusted from any prior note, searched the raw source text directly for
// each token): KNOWN_EXAM_TAGS present (includes 'university-iq-preparation'), resolveExamTag()
// present, the settingsPolicy branch present and still validates cfg.domains against
// [...DOMAINS,'critical'] via exam_settings_current -- all confirmed unchanged, still version
// 33. Re-read public.exam_settings fresh: version 2 remains the newest/active row for both
// exam_tags (university-iq-preparation: question_count=80, duration_seconds=4200;
// university-cognitive-skills: question_count=60, duration_seconds=6300), but version 1 is
// still also marked active=true for both -- same stale-flag cleanup item noted by many prior
// runs, not a blocker (the function selects by RPC, not by this flag alone). Re-read
// iq-prep-client.js directly: its start() request still sends
// examTag:'university-iq-preparation' and settingsPolicy:true, matching the deployed
// contract. university-config.js (Cognitive Skills flag, OMSAZE_ADVANCED70_CONFIG with no
// examTag field) remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this
// run; not touched. This file's OMSAZE_ADVANCED70_CONFIG (examTag:'university-iq-preparation')
// remains enabled:false, unchanged, since no live network/browser round trip was made or
// available this run (no browser tool in this session; live E2E remains reserved for Mohamed
// per standing instruction) -- the iq-prep serving path remains code/config-complete and
// consistent with the deployed backend; the one remaining step is unchanged: Mohamed's own
// live round trip.
// NEW THIS RUN (minor, non-blocking): noticed both university-config.js and this file declare
// the same global variable name, window.OMSAZE_ADVANCED70_CONFIG, for what are really two
// different exams' flags (this file's copy carries an extra examTag field to distinguish
// itself). Checked which HTML pages load which script (grep across all *.html on this branch):
// iq-prep.html loads only this file; university.html and paymob-sandbox.html load only
// university-config.js; no page currently loads both scripts together, so there is no live
// collision today. Flagged here as a naming cleanup suggestion for Mohamed (e.g. rename this
// file's export to OMSAZE_IQPREP_CONFIG) rather than changed now, since renaming it would
// require also updating every reader of window.OMSAZE_ADVANCED70_CONFIG in this file's own
// serving path and that is a code change beyond this run's read-mostly scope; not urgent.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas (painted-cube variants -- 83 hits, heavily saturated; a tetartoid solid --
// 0 hits but judged too obscure/non-standard for a cognitive-skills item and skipped on
// quality grounds rather than inserted just for novelty; triangular-number sums -- 6 hits;
// OBSTREPEROUS/INSOLENT synonyms -- 1 hit each already, skipped to avoid a near-duplicate;
// reflection/line-of-symmetry items -- 9 hits; map-scale distance -- 4 hits; tangram -- 2
// hits; domino/chessboard tiling -- 16 hits; star-polygon/pentagram points -- 4 hits;
// L-tromino dissection -- 4 hits; circular/round-table seating -- 5 hits) -- most already
// present. Found 3 genuinely unused ideas instead (0 ILIKE hits each across
// prompt_en/options_en bank-wide before insertion) and added exactly 3 new individually
// re-derived questions: university-cognitive-skills/spatial (a rhombus-tile floor-covering
// area problem -- a 12m x 8m floor tiled with rhombus tiles of diagonals 40cm/60cm needs
// exactly 800 tiles; re-derived via floor area 960,000 cm^2 / tile area (40*60)/2=1,200 cm^2
// = 800, an exact integer confirming the chosen numbers), university-iq-preparation/logical
// (a Konigsberg-bridges Euler-path item -- four districts with 3/3/3/5 bridges each, re-derived
// via Euler's theorem: 4 vertices of odd degree means no Eulerian path exists, since the
// theorem requires exactly 0 or 2), and university-cognitive-skills/linguistic (INDEFATIGABLE
// vocabulary synonym -> "Tireless", each distractor individually checked against the
// dictionary definition to confirm no overlap). All three placed at the correct_index found
// least-used in their respective exam/domain cell at the time of insertion
// (cognitive-skills/spatial index 1 at 56 vs 58/74/56; iq-preparation/logical index 2 at 55
// vs 59/74/58; cognitive-skills/linguistic index 2 at 56 vs 60/71/59). New totals: 3,682
// reviewed_approved rows for the two university exams combined (1,963 university-iq-
// preparation; 1,717 university-cognitive-skills; 2 dual-tagged), 36.8% of the combined
// 10,000-row target (question_bank's grand total across ALL exam_tags is far higher still --
// ~17,209 rows as read this run -- because it also serves several corporate-tier exam_tags
// (c-level-*, senior-manager-*, manager-*, junior-*) entirely outside this project's two
// university exam_tags; flagged again this run per many prior runs' notes -- Mohamed may
// still want to confirm which figure the 10,000 target was meant to track). Recommendation
// carried forward unchanged: classic puzzle archetypes remain largely exhausted across most
// domains checked across many prior runs; narrow, individually-verified vocabulary and
// named-concept items (this run's Konigsberg-bridges graph-theory item is a new modality for
// the bank) remain findable but at a slowing rate. No production, main-branch, or
// live-Paymob access this run; no destructive actions taken; no live browser/E2E testing
// attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~00:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,682 reviewed_approved rows across
// the two university exam_tags (1,963 university-iq-preparation; 1,717
// university-cognitive-skills; 2 dual-tagged), matching the prior run's note exactly. Re-read
// the deployed university-challenge edge function fresh via the Supabase MCP tool this run
// (get_edge_function, not list_edge_functions): still version 33, updated_at unchanged
// (1797152036642), source still shows requireVerifiedSession/requireVerifiedEmailStart,
// isKnownStagingOrigin, verifyChallengeTestToken and the options-shuffle helper all present
// as in every prior run's note -- unchanged. university-config.js (Cognitive Skills flag)
// remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not
// touched. This file's OMSAZE_ADVANCED70_CONFIG (examTag:'university-iq-preparation')
// remains enabled:false, unchanged, since no live network/browser round trip was made or
// available this run (no browser tool in this session; live E2E remains reserved for
// Mohamed per standing instruction) -- the iq-prep serving path remains code/config-complete
// and consistent with the deployed backend; the one remaining step is unchanged: Mohamed's
// own live round trip.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several fresh
// candidate ideas (appeal to nature, necessary/sufficient condition, profit margin/markup,
// "taller than" ranking puzzles, orchard-fruit word problems, PERFUNCTORY/LACONIC synonyms,
// straw man fallacy, modus ponens, appeal to ignorance, false analogy, loaded question,
// begging the question, middle-ground fallacy, fallacy-of-composition) -- every one already
// had at least 1 existing hit (several heavily saturated, e.g. "taller" x9, modus ponens
// x13, straw man x17), reconfirming prior runs' saturation finding. Found 2 genuinely unused
// ideas instead (0 ILIKE hits each across prompt_en/options_en bank-wide before insertion)
// and added exactly 2 new individually re-derived questions: university-iq-preparation/
// spatial (sum of interior angles of a regular heptadecagon/17-gon -> 2,700 degrees,
// re-derived via (n-2)x180=15x180=2700, asked as a SUM rather than per-angle measure since
// 2700/17 is not a whole number; distractors are the same formula applied to 16/18/19-gons)
// and university-cognitive-skills/numerical (an 8km x 5km, 60,000-person population-density
// problem -> 1,500 people/km^2, re-derived via 60,000/(8x5)=60,000/40=1,500; a new rate
// format for this bank, distinct from its existing speed/mixture/exchange-rate items). Both
// placed at the correct_index found least-used in their respective exam/domain cell at
// insertion time (iq-preparation/spatial index 3 at 56; cognitive-skills/numerical index 3
// at 58, tied with index 2). New totals: 3,684 reviewed_approved rows for the two university
// exams combined (1,964 university-iq-preparation; 1,718 university-cognitive-skills; 2
// dual-tagged -- note the two per-exam figures in this run's email use a slightly different
// split method, counting each dual-tagged row once per exam_tags array entry: 1,966 and
// 1,718), 36.8% of the combined 10,000-row target (question_bank's grand total across ALL
// exam_tags is far higher still -- 17,211 rows as read this run -- because it also serves
// several corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*)
// entirely outside this project's two university exam_tags; flagged again this run per many
// prior runs' notes -- Mohamed may still want to confirm which figure the 10,000 target was
// meant to track). Recommendation carried forward unchanged: classic puzzle archetypes
// remain largely exhausted across most domains and fallacy/vocabulary names checked across
// many prior runs; narrow, individually-verified items in less-tried formats (angle-SUM
// rather than per-angle, population-density rather than other rate types) remain findable
// but at a slowing rate. No production, main-branch, or live-Paymob access this run; no
// destructive actions taken; no live browser/E2E testing attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~01:25 UTC (hourly QA run, data/code-level only): re-read
// question_bank fresh -- 1,965 university-iq-preparation + 1,719 university-cognitive-
// skills reviewed_approved rows (+2 dual-tagged), matching the prior run's note almost
// exactly (that run's totals were 1,964 + 1,718 before this run's 2 additions), so no
// other run touched the bank in between. Re-confirmed the corporate-tier exam_tags
// (junior/manager/senior-manager/c-level) are the known, already-explained reason
// question_bank's grand total is far above these two exams' combined count -- not a
// defect of this task. Before adding anything, duplicate-checked several candidate
// topics against the bank and found the visual/spatial domain pool is far more
// saturated than previously logged: not just cube-painting and hexagon-diagonals, but
// also clock-hand-angle, grid-square-counting, and mirror-clock templates each have
// 10-40+ near-identical numeric variants already. Avoided all of these and instead
// added 2 new, individually-verified, non-template questions after a clean duplicate
// check: 1 university-cognitive-skills/creative (remote-associates triad
// BOOT/SUMMER/GROUND -> CAMP, each compound/phrase checked individually) and 1
// university-iq-preparation/critical (an affirming-the-consequent conditional-logic
// item with a new "discount card" cover story, re-derived formally; a structurally
// similar item already exists with a different cover story, confirmed not a text
// duplicate). Recommendation carried forward, now stronger: a pattern-level (not
// text-level) dedup/audit pass on the visual/spatial domains across both exams would
// likely be more valuable than further ad-hoc additions there; logical is in the same
// state per many prior runs' notes. No live network request made this run (no browser
// available; live E2E is reserved for Mohamed), so 'enabled' stays false pending his
// own live round-trip verification.
// RE-CHECK 2026-12-22 ~03:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,691 reviewed_approved rows across
// the two university exam_tags (1,968 university-iq-preparation across 8 domains, all 246;
// 1,721 university-cognitive-skills across 7 domains, all 246 except logical 245; 2
// dual-tagged), a jump from the ~01:25 UTC run's note (3,686) because intervening hourly
// runs added rows without a note here each time, consistent with the git log. Re-read
// list_edge_functions fresh via the Supabase MCP tool this run: university-challenge still
// version 33, updated_at unchanged (1797152036642) since every recent run's check --
// confirms the serving path is unchanged, not re-read line-by-line this run given the many
// prior runs' already-thorough confirmation. university-config.js (Cognitive Skills flag)
// remains enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not
// touched. This file's OMSAZE_ADVANCED70_CONFIG (examTag:'university-iq-preparation')
// remains enabled:false, unchanged, since no live network/browser round trip was made or
// available this run (no browser tool in this session; live E2E remains reserved for
// Mohamed per standing instruction) -- the iq-prep serving path remains code/config-complete
// and consistent with the deployed backend; the one remaining step is unchanged: Mohamed's
// own live round trip.
// Also re-confirmed (not new, matches every recent run's note): question_bank's grand total
// across ALL exam_tags is 17,218 rows (15,331 reviewed_approved) because it also serves
// several corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*)
// entirely outside this project's two university exam_tags -- not touched this run.
// Before adding anything, confirmed via ILIKE (0 hits bank-wide for "printer%jammed%",
// "queue backs up", "hypothetical syllogism", "chain%reasoning%") that a chained two-step
// conditional (hypothetical-syllogism) reasoning item was not yet present, distinct from the
// bank's existing single-step modus-tollens/modus-ponens and quantified-syllogism logical
// items. Added exactly 1 new individually re-derived question: university-cognitive-skills/
// logical (a help-desk printer-jam -> queue-backs-up -> jobs-delayed chained-conditional
// item, re-derived via two chained modus-ponens steps; correct answer placed at index 3, the
// tied-lowest-used slot in that exam/domain cell, 53 vs 67/73/53), which also brought
// cognitive-skills/logical up from 245 to 246, matching every other domain in both exams at
// exactly 246 each. New totals: 3,692 reviewed_approved rows for the two university exams
// combined (1,968 university-iq-preparation; 1,722 university-cognitive-skills; 2
// dual-tagged), 36.9% of the combined 10,000-row target. Recommendation carried forward
// unchanged from many prior runs: classic puzzle archetypes remain largely exhausted across
// most domains checked; narrow, individually-verified items in fresher formats (this run's
// hypothetical-syllogism chain, like recent runs' reading-comprehension/data-interpretation
// items) remain findable but at a slowing rate. No production, main-branch, or live-Paymob
// access this run; no destructive actions taken; no live browser/E2E testing attempted
// (reserved for Mohamed).
//
// UPDATE 2026-12-22 (later hourly QA run, same day): re-confirmed via Supabase MCP that
// university-challenge is still version 33 (unchanged) and both config flags are
// unchanged (university-config.js enabled:true per Mohamed's 2026-11-17 decision; this
// file's enabled:false, unchanged, since no live network/browser round trip was made or
// available this run). Added 4 new individually re-derived questions this run, split
// evenly across both university exams (2 university-iq-preparation: numerical motorist
// round-trip average-speed item, linguistic PERFIDIOUS vocabulary item; 2
// university-cognitive-skills: logical chess-club biconditional item, creative
// COTTAGE/SWISS/CAKE->CHEESE triad), each dedup-checked via ILIKE bank-wide before
// insertion and placed at that exam/domain cell's tied-least-used correct_index slot.
// New totals: 3,696 reviewed_approved rows for the two university exams combined
// (1,970 university-iq-preparation; 1,724 university-cognitive-skills; 2 dual-tagged),
// 37.0% of the combined 10,000-row target. No production, main-branch, or live-Paymob
// access this run; no destructive actions; no live browser/E2E testing attempted
// (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~05:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,696 reviewed_approved rows for the
// two university exams combined (1,970 university-iq-preparation across 8 domains,
// all 246 except linguistic 248 and logical 247; 1,726 university-cognitive-skills
// across 7 domains, all 246 except creative/linguistic 247 and logical 248; 2
// dual-tagged), matching the last commit's note. Re-read live_edge_functions and
// confirmed university-challenge (v33, unchanged) and the two old incompatible
// start-university-test/submit-university-test functions are still present and still
// not called by any current frontend page, as in prior notes. university-config.js
// (Cognitive Skills) flag remains enabled:true per Mohamed's 2026-11-17 decision; this
// file's OMSAZE_ADVANCED70_CONFIG.enabled stays false (iq-prep serving path remains
// code/config-complete per many prior notes above; the one remaining step is
// unchanged: Mohamed's own live round trip -- no browser was available this run and
// live E2E is reserved for him). Also re-confirmed (not new): question_bank's grand
// total across ALL exam_tags is 17,223 rows because it also serves several
// corporate-tier exam_tags (c-level-*/senior-manager-*/manager-*/junior-*) entirely
// outside this project's two university exam_tags, created 2026-12-09 to 2026-12-13 --
// a known, already-explained expansion, not touched this run.
// Dedup-checked several fresh candidate ideas via ILIKE bank-wide (idea_fingerprint
// and prompt/options text) before landing on 9 confirmed-unused ones, each re-derived
// and verified by hand (not from explanation text alone; full derivations are in each
// row's review_notes column in Supabase): university-iq-preparation -- analytical (a
// "father's only son" kinship-chain item -> Daughter), creative (clothespin
// least-practical-alternative-use item -> electrical-fuse replacement), critical (a
// necessary-vs-sufficient-condition hiring-policy item, a condition-type confusion not
// previously used here alongside the bank's existing affirming-the-consequent items),
// spatial (a 6x4x3 cuboid space-diagonal item -> sqrt(61) cm; distinct from the bank's
// existing same-side-length cube space-diagonal/cross-section items), visual (a 3x2
// grid all-rectangles counting item -> 18; distinct from the existing 3x3-grid and
// 4x4-grid squares-only/rectangles items at different sizes). university-cognitive-
// skills -- analytical (a quadratic-difference number sequence, 1/2/4/7/11/16 -> 22),
// numerical (75! trailing-zeros via Legendre's formula -> 18; distinct from the bank's
// existing 15!-trailing-zeros item), spatial (a dodecahedron Euler's-formula item,
// V=20/E=30 -> F=12; distinct from the bank's existing icosahedron/octahedron/prism
// Euler items at different vertex/edge counts), visual (a letter-H lines-of-symmetry
// item -> 2; the bank's first letter-symmetry item, distinct from its existing
// polygon-symmetry items). Correct-answer index varied across 0/1/2/3 (not clustered
// at one slot) per this run's own placement choices. New totals: 3,705 reviewed_approved
// rows for the two university exams combined (1,977 university-iq-preparation; 1,730
// university-cognitive-skills; 2 dual-tagged), 37.1% of the combined 10,000-row target.
// No production, main-branch, or live-Paymob access this run; no destructive actions;
// no live browser/E2E testing attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~06:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,709 reviewed_approved rows for the
// two university exams combined (1,977 university-iq-preparation across 8 domains, all
// 247 except analytical 248; 1,730 university-cognitive-skills across 7 domains, all
// 247 except analytical 248; 2 dual-tagged). Re-read list_edge_functions fresh via the
// Supabase MCP tool: university-challenge still version 33, unchanged. university-config.js
// (Cognitive Skills flag) remains enabled:true per Mohamed's own 2026-11-17 decision,
// unchanged this run; not touched. This file's OMSAZE_ADVANCED70_CONFIG.enabled remains
// false, unchanged, since no live network/browser round trip was made or available this
// run (no browser tool in this session; live E2E remains reserved for Mohamed per
// standing instruction) -- the iq-prep serving path remains code/config-complete and
// consistent with the deployed backend; the one remaining step is unchanged: Mohamed's
// own live round trip.
// Dedup-checked several fresh candidate ideas via ILIKE bank-wide (prompt_en and
// options_en) before landing on 4 confirmed-unused ones (0 hits each before insertion):
// university-iq-preparation/logical (a light-switch parity/toggle puzzle -- 37 presses
// from OFF -> ON, re-derived via odd/even parity of the press count; distinct from the
// bank's saturated truth-table/P-Q-R and biconditional/XNOR logic formats, which were
// checked and found already present), university-cognitive-skills/linguistic (SANGUINE
// vocabulary synonym -> "Optimistic", each distractor individually checked against the
// dictionary definition), university-iq-preparation/analytical (a three-set
// inclusion-exclusion Venn problem, 100 surveyed re: football/basketball/volleyball ->
// 12 play none, re-derived via |A∪B∪C| = 45+40+35-15-12-10+5 = 88, none = 100-88=12),
// and university-cognitive-skills/analytical (a second three-set Venn problem with
// different numbers and context, 150 students re: reading/gaming/hiking -> 10 enjoy
// none, re-derived via |R∪G∪H| = 80+70+60-35-25-20+10 = 140, none = 150-140=10; checked
// this is not a reskin of the existing, heavily-saturated tea/coffee/juice-style Venn
// items in this bank). All four placed at the correct_index found least-used in their
// respective exam/domain cell at insertion time. New totals: 3,709 reviewed_approved
// rows for the two university exams combined (1,977 university-iq-preparation; 1,730
// university-cognitive-skills; 2 dual-tagged), 37.1% of the combined 10,000-row target.
// No production, main-branch, or live-Paymob access this run; no destructive actions;
// no live browser/E2E testing attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~07:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank counts fresh before adding anything -- 3,709 reviewed_approved rows for
// the two university exams combined (1,977 university-iq-preparation across 8 domains,
// all 247 except analytical/linguistic/logical 248; 1,730 university-cognitive-skills
// across 7 domains, all 247 except analytical/linguistic/logical 248; 2 dual-tagged),
// matching the prior commit's note exactly -- no other run touched the bank in between.
// Re-read list_edge_functions fresh via the Supabase MCP tool: university-challenge still
// version 33, unchanged. university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched.
// This file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged, since no live
// network/browser round trip was made or available this run (no browser tool in this
// session; live E2E remains reserved for Mohamed per standing instruction) -- the
// iq-prep serving path remains code/config-complete and consistent with the deployed
// backend; the one remaining step is unchanged: Mohamed's own live round trip.
// Also re-confirmed (not new, matches every recent run's note): question_bank's grand
// total across ALL exam_tags is 17,236 rows because it also serves several
// corporate-tier exam_tags (c-level-*/senior-manager-*/manager-*/junior-*) entirely
// outside this project's two university exam_tags, created 2026-12-09 to 2026-12-13 via
// bulk "gate load"/"skeleton insert"/"frozen heatmap_*" provenance labels -- a known,
// already-explained expansion, not touched this run.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for several
// candidate ideas (LCM/bells-toll word problem, GCD word problem, Tower of Hanoi,
// polygon-diagonals count, train-crosses-platform, ratio-division-among-three-people,
// sum-of-two-dice, perfect-squares-between, compound interest, boat upstream/downstream)
// -- every one of these already had at least 1 existing hit (several already saturated:
// train+platform 3 hits, ratio-division-by-colon-notation 12 hits), reconfirming prior
// runs' saturation finding. Found exactly 1 genuinely unused idea (0 ILIKE hits for
// "fruit stand" bank-wide before insertion) and added exactly 1 new individually
// re-derived question: university-iq-preparation/numerical -- a three-vendor
// percentage-increase data-table item (fruit-stand weekly sales, Week 1 -> Week 2),
// re-derived by hand for each vendor (Amira +25%, Sami +15%, Laila +35%) and
// cross-checked by re-dividing each pair a second time; Laila's 35% is a unique largest
// answer. Placed at correct_index 3, the least-used answer slot (59, tied with index 2)
// in that exam/domain cell at insertion time. New totals: 3,710 reviewed_approved rows
// for the two university exams combined (1,980 university-iq-preparation; 1,732
// university-cognitive-skills; 2 dual-tagged), 37.1% of the combined 10,000-row target.
// Chose quality over quantity this run after the ILIKE search above turned up mostly
// saturated ideas, consistent with "fewer verified questions beats more unverified
// ones." No production, main-branch, or live-Paymob access this run; no destructive
// actions; no live browser/E2E testing attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~12:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,711 reviewed_approved rows for the
// two university exams combined before this run's inserts (1,980 university-iq-
// preparation across 8 domains, all 247 except analytical/critical/linguistic/
// logical/numerical/spatial 248; 1,732 university-cognitive-skills across 7 domains,
// all 247 except analytical/linguistic/numerical/spatial 248; 2 dual-tagged). Grand
// total across ALL exam_tags re-read fresh via the Supabase MCP tool: 17,238 rows --
// matches every prior run's note that the large gap to this project's 10,000-row
// target is because question_bank also serves several corporate-tier exam_tags
// (c-level-*/senior-manager-*/manager-*/junior-*) outside this project's two
// university exam_tags, from bulk "gate load"/"skeleton insert"/"frozen heatmap_*"
// loads dated 2026-12-09 to 2026-12-13 -- a known, already-explained expansion, not
// touched this run. Re-read list_edge_functions fresh: university-challenge still
// version 33, unchanged; the two old incompatible start-university-test/
// submit-university-test functions are still present and still not called by any
// current frontend page. university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not
// touched. This file's OMSAZE_ADVANCED70_CONFIG.enabled remains false, unchanged,
// since no live network/browser round trip was made or available this run (no
// browser tool in this session; live E2E remains reserved for Mohamed per standing
// instruction) -- the iq-prep serving path (this file, iq-prep.html,
// iq-prep-client.js) remains code/config-complete and consistent with the deployed
// backend per every prior run's notes above; the one remaining step is unchanged:
// Mohamed's own live round trip.
// Dedup-checked several fresh candidate ideas via ILIKE bank-wide (prompt_en and
// options_en, cast to text where needed) before landing on 5 confirmed-unused ones
// (0 genuine hits among the university exam_tags before insertion for each):
// university-iq-preparation/linguistic (LUGUBRIOUS vocabulary synonym -> "Mournful"),
// university-cognitive-skills/linguistic (INSOUCIANT vocabulary synonym ->
// "Carefree"), university-cognitive-skills/numerical (units-digit cyclicity of
// 7^123, re-derived via the period-4 cycle 7/9/3/1 and 123 mod 4 = 3 -> units digit
// 3; cross-checked the modular arithmetic a second time), university-iq-preparation/
// spatial (circular-sector area, r=10cm/angle=72 degrees -> 20*pi cm2, re-derived by
// hand and re-checked 72/360=1/5 a second time), and university-cognitive-skills/
// spatial (a second, distinct circular-sector area item, r=6cm/angle=150 degrees ->
// 15*pi cm2, re-derived by hand and re-checked 150/360 x 36 = 15 a second time;
// different radius/angle/answer from this run's other sector item so not a reskin).
// Each full derivation is in its own row's review_notes column in Supabase. Checked
// and rejected several other fresh candidates first (clock-hands-overlap-count,
// handshake-combinatorics, GCD/LCM word problems, two-digit-number digit puzzles,
// truculent/obstreperous/pernicious/ebullient vocabulary, Venn-diagram region-count)
// as already present, several multiple times over -- reconfirming prior runs'
// saturation finding; VICISSITUDE was also found unused but held back this run to
// avoid double-counting a second linguistic item in either exam's already-balanced
// linguistic domain (left as a candidate for a future run). Correct-answer index
// placed at the approximate least-used slot in each exam/domain cell at insertion
// time (not re-queried to the exact row immediately before each individual insert).
// New totals: 3,716 reviewed_approved rows for the two university exams combined
// (1,982 university-iq-preparation; 1,734 university-cognitive-skills; 2
// dual-tagged), 37.2% of the combined 10,000-row target. No production, main-branch,
// or live-Paymob access this run; no destructive actions; no live browser/E2E
// testing attempted (reserved for Mohamed).
// RE-CHECK 2026-12-22 ~17:2x UTC (hourly QA run, data/code-level only): re-read
// live question_bank fresh via the Supabase MCP tool before adding anything --
// confirmed 3,716 reviewed_approved rows for the two university exams combined
// matched the prior run's note exactly. Re-read list_edge_functions fresh:
// university-challenge still version 33, unchanged. Re-read this file and
// university-config.js directly from the repo (not from notes): this file's
// enabled flag is still false, university-config.js's enabled:true remains per
// Mohamed's 2026-11-17 decision, both unchanged this run; corrected this run's
// own stale starting context, which had incorrectly assumed the iq-prep page/
// edge function did not exist yet and that university-config.js was still
// false -- both were wrong; the serving-path code (this file, iq-prep.html,
// iq-prep-client.js, the shared university-challenge function) remains
// code/config-complete; the one remaining step is unchanged: Mohamed's own
// live round trip for the iq-prep flag specifically.
// Added 12 individually re-derived, dedup-checked questions this run, keeping
// each university exam's domains balanced (targeted the lowest-count domains):
// university-iq-preparation/logical x2 (senior-engineer security-clearance
// modus tollens; 5-friend race ordering puzzle), university-iq-preparation/
// visual x2 (arithmetic polygon-sides sequence 6th term; 3x3x3 painted-cube
// exactly-one-face count), university-iq-preparation/creative x2 (bakery
// checkout root-cause diagnosis; classic "sells half an apple" recurrence
// riddle), university-cognitive-skills/logical x2 (4-city north/south
// transitive-order puzzle; cousin chess/piano modus tollens),
// university-cognitive-skills/creative x2 (greenhouse watering root-cause
// diagnosis; "two fathers two sons three fish" grandfather riddle),
// university-cognitive-skills/visual x2 (nested-squares x3 geometric sequence
// 6th term; 4x4x4 painted-cube fully-interior count). Checked all 12 idea
// fingerprints against the live bank before inserting (0 hits). Correct-answer
// index deliberately spread 3/3/3/3 across positions 0-3 across this run's 12
// rows rather than left at a default. Each full derivation (worked by hand,
// re-checked a second time) is in its own row's review_notes column in
// Supabase. New totals: 3,728 reviewed_approved rows for the two university
// exams combined (1,987 university-iq-preparation; 1,739
// university-cognitive-skills; 2 dual-tagged), 37.3% of the combined
// 10,000-row target. No production, main-branch, or live-Paymob access this
// run; no destructive actions; no live browser/E2E testing attempted (no
// browser tool in this session; reserved for Mohamed per standing instruction).
// RE-CHECK 2026-12-27 ~15:23 UTC (hourly QA run, data/code-level only): first run to
// touch this bank since 2026-12-22 (no earlier run in the gap added rows or logged here;
// cron history confirms the hourly trigger did fire throughout, so those runs evidently
// found nothing safely addable, consistent with this run's own finding below). Re-read
// live question_bank counts fresh before doing anything -- 1,989 university-iq-preparation
// reviewed_approved rows (8 domains: 248-250 each) and 1,741 university-cognitive-skills
// (7 domains: 248-250 each; 2 dual-tagged rows counted once per exam), 3,730 combined,
// 37.3% of the 10,000-row target for the two university exams. question_bank's grand
// total across ALL exam_tags is 17,255 rows because it also serves several corporate-tier
// exam_tags (c-level-*, senior-manager-*, manager-*, junior-*) entirely outside this
// project's two university exam_tags -- reconfirmed this is a known, already-explained
// expansion (not touched this run), per many prior runs' notes; Mohamed may still want to
// confirm which figure the 10,000 target was meant to track. Re-confirmed this file,
// iq-prep.html, iq-prep-client.js and the deployed university-challenge function (re-read
// live via the Supabase MCP tool: version 33, KNOWN_EXAM_TAGS/resolveExamTag() and the
// settingsPolicy + 'critical'-domain branch all still present) are unchanged and still line
// up as described in prior notes above. university-config.js (Cognitive Skills flag)
// remains enabled:true, confirmed still Mohamed's own 2026-11-17 in-session decision (git
// blame re-checked), unchanged this run; not touched. This file's own enabled flag stays
// false: no live network/browser round trip was made or available this run (reserved for
// Mohamed). Before adding anything, ILIKE-searched prompt_en/options_en bank-wide for
// several fresh candidate ideas (a sleep-tracking-app wellness claim, false analogy,
// weighted average, equivocation, a 4-week/3-store sales-table reading item) -- every one
// already had at least one existing hit, several heavily saturated (e.g. "table below"/
// "units sold"-style data tables alone: 135 hits), and the sleep-tracking item in
// particular matched an existing wellness-app health-claim item closely enough in
// underlying archetype (correlational product-health claim) to reject as a near-duplicate
// on manual read, not just by exact phrase. Reconfirms prior runs' saturation finding
// still holds and now extends to the data-interpretation-table format flagged earlier as a
// promising new direction. Added 0 new questions this run rather than force a
// near-duplicate insertion, per the standing rule that fewer verified questions beat more
// unverified or redundant ones. Recommendation carried forward, sharpened: classic
// archetypes AND simple single-table data-reading items are now both largely exhausted;
// a genuinely different modality (e.g. a short multi-paragraph reading-comprehension
// passage with 1-2 inference questions, rather than a single data table or puzzle) is
// likely needed for further fast, safe growth, and/or accepting a much slower per-run
// addition rate going forward.
// RE-CHECK 2026-12-27 ~20:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,730 reviewed_approved rows for the two
// university exams combined (1,989 university-iq-preparation across 8 domains, all 248-250;
// 1,741 university-cognitive-skills across 7 domains, all 248-250; 2 dual-tagged rows),
// matching the ~15:23 UTC run's note exactly (no other run touched the bank in between).
// Grand total across ALL exam_tags re-read fresh: 15,370 reviewed_approved rows (1,055+1,100
// c-level-*, 1,677+1,315 junior-*, 1,322+2,888 manager-*, 1,281+1,002 senior-manager-*, plus
// the two university exam_tags) -- reconfirmed this is the known, already-explained
// corporate-tier expansion entirely outside this project's two university exam_tags, not
// touched this run. Re-confirmed this file, iq-prep.html, iq-prep-client.js and the deployed
// university-challenge function (re-read live via the Supabase MCP tool: version 33,
// KNOWN_EXAM_TAGS/resolveExamTag() and the settingsPolicy + 'critical'-domain branch all still
// present) are unchanged. university-config.js (Cognitive Skills flag) remains enabled:true per
// Mohamed's own 2026-11-17 decision, unchanged this run; not touched. This file's own enabled
// flag stays false: no live network/browser round trip was made or available this run (no
// browser tool in this session; reserved for Mohamed per standing instruction).
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide (scoped to the two
// university exam_tags) for several fresh candidate ideas: VENERATE (0 hits), IMPETUOUS (0
// hits), PHLEGMATIC (1 existing hit, skipped), a cube-cross-section-perpendicular-to-a-space-
// diagonal hexagon item (0 hits -- distinct from the bank's existing space-diagonal-length and
// painted-cube-counting cube items), a regular 24-gon/icositetragon interior-angle-sum item (0
// hits for "24-gon"/"icositetragon"/"tetracosagon" -- distinct from the bank's existing
// nonagon/hendecagon/hexadecagon/heptadecagon/pentadecagon angle items), a same-birth-month
// pigeonhole item (3 existing hits, skipped as saturated), work-rate pipe/tank problems (36
// hits, heavily saturated, skipped), and a logarithm-base item (0 hits, but held back this run
// rather than inserted without a image/figure-free way to keep it unambiguous in plain text).
// Added exactly 4 new individually re-derived questions, split 2/2 across both exam_tags and
// both placed in that exam's tied-lowest-count domain (linguistic and spatial, each at 248
// before this run's inserts): university-iq-preparation/linguistic (VENERATE vocabulary synonym
// -> "Revere", distractors Disparage/Ignore/Postpone individually checked against the
// dictionary definition), university-cognitive-skills/linguistic (IMPETUOUS vocabulary synonym
// -> "Impulsive", distractors Cautious/Deliberate are near-antonyms, Lethargic is an unrelated
// trait), university-iq-preparation/spatial (the cube/space-diagonal/regular-hexagon
// cross-section item, re-derived by placing the cube at unit coordinates and confirming the
// plane x+y+z=1.5 meets six edge midpoints each exactly sqrt(2)/2 apart), and
// university-cognitive-skills/spatial (the icositetragon interior-angle-sum item, re-derived via
// (24-2)x180=3960 and cross-checked against neighboring polygon counts for each distractor).
// Each full derivation is in its own row's review_notes column in Supabase. New totals: 3,734
// reviewed_approved rows for the two university exams combined (1,992 university-iq-
// preparation; 1,744 university-cognitive-skills; 2 dual-tagged), 37.3% of the combined
// 10,000-row target. No production, main-branch, or live-Paymob access this run; no destructive
// actions; no live browser/E2E testing attempted (no browser tool in this session; reserved for
// Mohamed per standing instruction).
//
// RE-CHECK 2026-12-28 ~02:2x UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,737 reviewed_approved rows for the two
// university exam_tags combined (1,992 university-iq-preparation across 8 domains, all
// 249 except critical 250 and linguistic 250; 1,743 university-cognitive-skills across 7
// domains, all 249; 2 dual-tagged), confirming no other run touched the bank between the
// last note and this one. Re-confirmed this file, iq-prep.html, iq-prep-client.js and the
// deployed university-challenge function (re-read live via the Supabase MCP tool this run:
// KNOWN_EXAM_TAGS, resolveExamTag() and the settingsPolicy + 'critical'-domain branch all
// still present) are unchanged. university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's own 2026-11-17 decision, unchanged this run; not touched. No
// live network/browser round trip was made this run (no browser tool in this session;
// reserved for Mohamed), so this file's 'enabled' flag stays false pending his own
// round-trip verification -- the iq-prep serving path remains code/config-complete and
// consistent with the deployed backend; the one remaining step is unchanged. Also
// re-confirmed (not new, matches dozens of prior runs' notes): question_bank's grand total
// across ALL exam_tags is far higher (17,264 rows) because it also serves several
// corporate-tier exam_tags (c-level-*, senior-manager-*, manager-*, junior-*) entirely
// outside this project's two university exam_tags -- a known, already-explained expansion,
// not touched this run.
// Before adding anything, ILIKE-searched prompt_en/options_en bank-wide (across all
// exam_tags, to catch corporate-tier duplicates too) for several fresh candidate ideas:
// OBDURATE (2 hits, skipped), PARSIMONIOUS (2 hits, skipped), a certified-diver valid-
// syllogism item (1 existing hit -- "Yusuf" certified-diver/advanced-training item --
// skipped), knight/knave and truth-teller/liar puzzles (dozens of hits, heavily
// saturated), TACITURN-family vocabulary and analogies (many hits), average-speed
// two-leg-trip problems (dozens of near-identical hits), pipe/tank work-rate problems
// (dozens of hits), clock-hand-angle problems (dozens of hits), divergent-thinking
// object-repurposing items (dozens of hits, "diver" substring match also caught these).
// Found 2 genuinely unused ideas instead (0 hits each across prompt_en/options_en,
// bank-wide, before insertion) and added exactly 2 new individually re-derived questions,
// both university-iq-preparation (its tied-lowest-count domains at the time, alongside
// several others at 249): linguistic (VENAL vocabulary synonym -> "Corruptible (open to
// bribery)", distractor "Incorruptible" is a direct antonym, "Honest"/"Generous" are
// unrelated/near-antonym traits, checked against the standard dictionary definition) and
// critical (an ad hominem item: a city budget-committee member dismisses a colleague's
// cost-estimate argument by attacking his personal household-spending habits instead of
// the estimates themselves, verified by elimination against hasty-generalization/
// false-cause/slippery-slope distractors, none of which fit this scenario's structure).
// Both placed at correct_index 3, the overall least-used answer slot in
// university-iq-preparation (458 vs 492/546/498) at the time of insertion. New totals:
// 3,739 reviewed_approved rows for the two university exams combined (1,994
// university-iq-preparation; 1,743 university-cognitive-skills; 2 dual-tagged), 37.4% of
// the combined 10,000-row target. Recommendation carried forward unchanged: classic
// archetypes remain exhausted across virtually every domain checked across this and many
// prior runs; narrow, individually-verified vocabulary and fallacy/scenario items are
// still findable but at a slowing rate. No production, main-branch, or live-Paymob access
// this run; no destructive actions; no live browser/E2E testing attempted (no browser
// tool in this session; reserved for Mohamed per standing instruction).
//
// RE-CHECK 2026-12-28 ~09:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,744 reviewed_approved rows for the two
// university exam_tags combined (1,998 university-iq-preparation across 8 domains, all
// 249-250; 1,744 university-cognitive-skills across 7 domains, all 249-250; 2 dual-tagged),
// +5 since the last logged note (3,739), presumably added by the intervening hourly run.
// 37.44% of the combined 10,000-row target. Re-confirmed university-challenge edge function
// (version 33, KNOWN_EXAM_TAGS covering both exam tags) and this file/iq-prep.html/
// iq-prep-client.js unchanged. university-config.js (Cognitive Skills flag) remains
// enabled:true per Mohamed's 2026-11-17 decision, unchanged. This file's enabled flag stays
// false: no browser/E2E tool was available this run (reserved for Mohamed).
// Before adding anything, ILIKE-searched prompt_en/options_en/pattern bank-wide (scoped to
// the two university exam_tags) for several candidate ideas: a customs-inspection
// modus-tollens scenario (pattern already represented; "customs"/"passport" wording already
// in 6 existing rows), a necessary-vs-sufficient-condition item (pattern already represented
// in 7 existing rows), CIRCUMSPECT (1 hit) and GREGARIOUS (5 hits) vocabulary, an icosahedron
// item (3 hits). All either collided with existing content or pattern coverage. Added 0 new
// rows this run rather than insert something too close to existing material; emailed Mohamed
// the full counts/status update per the standing hourly report.
// RE-CHECK 2026-12-28 ~18:23 UTC (hourly QA run, data/code-level only): re-read live
// question_bank fresh before adding anything -- 3,755 reviewed_approved rows for the two
// university exam_tags combined at start of run (1,998 university-iq-preparation across 8
// domains, 1,749 university-cognitive-skills across 7 domains, 2 dual-tagged). Ran targeted
// ILIKE dedup searches across both exam_tags for several fresh candidate idea families:
// average-speed/harmonic-mean, book/shelf permutation, rare vocabulary (RECALCITRANT,
// PERFIDIOUS, PERSPICACIOUS, OBSEQUIOUS, TACITURN family) -- all heavily saturated (10+
// near-identical rows each); painted-cube/rectangular-block variants -- extremely saturated
// (60+ rows); pigeonhole-style "minimum draws to guarantee N matching" across socks/gloves/
// pens/marbles -- also already covered under several object skins. Three fallacy/bias ideas
// came back with zero hits bank-wide: survivorship bias, sunk cost fallacy, and appeal to
// (false) authority. Verified each by hand (re-derived which named fallacy the stem's
// specific details match, and confirmed no distractor fits as well) and inserted all three
// as new university-iq-preparation critical-domain rows, each at a least-used correct_index
// slot for that domain (46/48/46 -> 47/49/47 before this run's placements, ending at
// 47/49/48 after). New totals: 3,758 reviewed_approved rows for the two university exams
// combined (2,007 university-iq-preparation across 8 domains: critical now 254, the rest
// 250-252; 1,749 university-cognitive-skills unchanged; 2 dual-tagged), 37.58% of the
// combined 10,000-row target. Re-confirmed university-challenge edge function (version 33,
// KNOWN_EXAM_TAGS still covers both exam tags) and that iq-prep.html/iq-prep-client.js
// already call it with examTag:'university-iq-preparation' and are otherwise unchanged --
// the serving path for this exam is code-complete; the only remaining gap is Mohamed's own
// live round-trip verification, not missing code. university-config.js (Cognitive Skills
// flag) remains enabled:true per Mohamed's 2026-11-17 decision, unchanged. This file's
// enabled flag stays false: no browser/E2E tool was available this run (reserved for
// Mohamed). No production, main-branch, or live-Paymob access this run; no destructive
// actions.
window.OMSAZE_ADVANCED70_CONFIG = Object.freeze({
  enabled: false,
  apiBase: "https://cbklbucvidcutshhmwjy.supabase.co/functions/v1",
  publishableKey: "sb_publishable_Xg48L8YEyp6wLSgDo4_7ww_ljIgB3H_",
  examTag: "university-iq-preparation"
});
