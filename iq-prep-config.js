// Public, isolated STAGING configuration (omsaze-staging / cbklbucvidcutshhmwjy). No production credentials.
// Shares the same proven exam engine (university-client.js) as University Cognitive
// Skills, pointed at the separate 'university-iq-preparation' question bank via examTag.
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
window.OMSAZE_ADVANCED70_CONFIG = Object.freeze({
  enabled: false,
  apiBase: "https://cbklbucvidcutshhmwjy.supabase.co/functions/v1",
  publishableKey: "sb_publishable_Xg48L8YEyp6wLSgDo4_7ww_ljIgB3H_",
  examTag: "university-iq-preparation"
});
