begin;
drop trigger if exists check_assessment_question_history on public.demo_runs;
drop trigger if exists check_assessment_question_history on public.university_challenge_sessions;
drop function if exists public.check_assessment_question_history();
commit;
