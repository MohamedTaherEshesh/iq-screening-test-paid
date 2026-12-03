-- OMS-MND-261129-10: serialize issuance of exam and demo items for a candidate.
-- The assessment and demo APIs already filter past items during selection. Recheck
-- item codes and tracked ideas at insert so simultaneous starts cannot issue either twice.
begin;

create or replace function public.check_assessment_question_history()
returns trigger language plpgsql volatile set search_path = '' as $$
declare
  candidate uuid;
  proposed_codes text[];
begin
  if tg_table_name = 'university_challenge_sessions' then
    candidate := new.candidate_id;
    proposed_codes := new.item_codes;
  else
    candidate := new.user_id;
    proposed_codes := new.item_ids;
  end if;
  if candidate is null or coalesce(cardinality(proposed_codes), 0) = 0 then
    return new;
  end if;

  -- The lock is shared by both tables and released with the insert transaction.
  perform pg_advisory_xact_lock(hashtextextended('assessment-questions:' || candidate::text, 0));
  if exists (
    with previously_issued as (
      select unnest(s.item_codes) as code from public.university_challenge_sessions s where s.candidate_id = candidate
      union
      select unnest(d.item_ids) from public.demo_runs d where d.user_id = candidate
    )
    select 1 from previously_issued p
    left join public.question_bank seen on seen.legacy_id = p.code
    where p.code = any(proposed_codes) or seen.idea_fingerprint in (
      select selected.idea_fingerprint from public.question_bank selected
      where selected.legacy_id = any(proposed_codes) and nullif(selected.idea_fingerprint, '') is not null
    )
  ) then
    raise exception using errcode = '23514', message = 'assessment_question_already_issued';
  end if;
  return new;
end $$;

revoke all on function public.check_assessment_question_history() from public, anon, authenticated;
grant execute on function public.check_assessment_question_history() to service_role;

drop trigger if exists check_assessment_question_history on public.university_challenge_sessions;
create trigger check_assessment_question_history before insert on public.university_challenge_sessions
for each row execute function public.check_assessment_question_history();

drop trigger if exists check_assessment_question_history on public.demo_runs;
create trigger check_assessment_question_history before insert on public.demo_runs
for each row execute function public.check_assessment_question_history();

commit;
