-- OMSAZE: the candidate's Arabic name, so an Arabic certificate prints the Arabic name instead of a
-- transliteration (owner decision, 2026-12-07). Nullable: English candidates and rows written before
-- this migration have none, and the certificate then prints the name exactly as the candidate typed it.
--
-- Rollback:
--   alter table public.university_challenge_sessions drop constraint if exists university_challenge_sessions_candidate_name_ar_check;
--   alter table public.university_challenge_sessions drop column if exists candidate_name_ar;

alter table public.university_challenge_sessions
  add column if not exists candidate_name_ar text;

alter table public.university_challenge_sessions
  drop constraint if exists university_challenge_sessions_candidate_name_ar_check;

alter table public.university_challenge_sessions
  add constraint university_challenge_sessions_candidate_name_ar_check
  check (candidate_name_ar is null or char_length(btrim(candidate_name_ar)) between 2 and 120);

comment on column public.university_challenge_sessions.candidate_name_ar is
  'Arabic full name as the candidate typed it; printed on the Arabic certificate. Never transliterated.';
