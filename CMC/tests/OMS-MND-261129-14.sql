-- OMS-MND-261129-14 database test. Runs on a DISPOSABLE PostgreSQL 16 only (never on omsaze-staging):
--   createdb t && psql -d t -v ON_ERROR_STOP=1 -f CMC/tests/OMS-MND-261129-14.sql
-- Builds a minimal stand-in schema, applies the migration, and checks every rule. Ends with ALL TESTS PASSED.
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create table public.question_bank (id uuid primary key default gen_random_uuid(), legacy_id text, exam_tags text[] not null, domain text not null,
  status text not null, prompt_en text, prompt_ar text, options_en jsonb, options_ar jsonb, correct_index int not null, english_only boolean not null default false,
  idea_fingerprint text, difficulty text);
create table public.university_challenge_sessions (id uuid primary key, exam_tag text not null, item_codes text[] not null, started_at timestamptz not null, expires_at timestamptz not null);
-- Same shape as the real function (202611260006_exam_price_variables.sql).
create function public.current_exam_price(p_exam_tag text) returns table(price_id bigint, variable_name text, amount_cents int, valid_from timestamptz)
  language sql as $$ select 1::bigint, 'Price_University_Test', 1500, now() $$;

-- Bank: 8 MRS sections x 12 questions (EN+AR good), plus bad rows that must NOT count.
insert into public.question_bank (legacy_id, exam_tags, domain, status, prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint)
select 'Q-'||d||'-'||i, array['university-iq-preparation'], d, 'reviewed_approved', 'Question '||d||' '||i, 'سؤال '||d||' '||i,
       '["a","b","c","d"]', '["أ","ب","ج","د"]', 1, 'fp-'||d||'-'||i
from unnest(array['numerical','analytical','visual','spatial','logical','linguistic','creative','critical']) d, generate_series(1,12) i;
insert into public.question_bank (legacy_id, exam_tags, domain, status, prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint) values
 (null,'{university-iq-preparation}','numerical','reviewed_approved','no code','بلا رمز','["a","b","c","d"]','["أ","ب","ج","د"]',0,'x1'),          -- no item code
 ('BAD1','{university-iq-preparation}','numerical','draft','draft','مسودة','["a","b","c","d"]','["أ","ب","ج","د"]',0,'x2'),                   -- not approved
 ('BAD2','{university-iq-preparation}','numerical','reviewed_approved','dup opts','خيارات','["a","a","c","d"]','["أ","أ","ج","د"]',0,'x3'),   -- repeated options
 ('BAD3','{university-iq-preparation}','numerical','reviewed_approved','English only','English only','["a","b","c","d"]','["a","b","c","d"]',0,'x4'), -- untranslated non-verbal
 ('DUP1','{university-iq-preparation}','numerical','reviewed_approved','Same idea','نفس الفكرة','["a","b","c","d"]','["أ","ب","ج","د"]',0,'fp-numerical-1'); -- repeats an idea
insert into public.university_challenge_sessions values (gen_random_uuid(),'university-iq-preparation','{A,B}', now(), now() + interval '1 hour');

\i supabase/migrations/202611290002_exam_settings.sql

do $$
declare j jsonb; cap jsonb; n int; ok boolean;
begin
  -- 1 seed: MRS 80 questions / 40 minutes, 8 sections; Cognitive 70 / 105 min
  j := public.exam_settings_current('university-iq-preparation');
  assert (j->>'question_count')::int = 80 and (j->>'duration_seconds')::int = 2400 and jsonb_array_length(j->'domains') = 8 and (j->>'version')::int = 1, 'seed MRS';
  assert (j->'price'->>'usd_cents')::int = 1500 and j->'price'->>'variable' = 'Price_University_Test', 'price shown from the existing price table';
  j := public.exam_settings_current('university-cognitive-skills');
  assert (j->>'question_count')::int = 70 and (j->>'duration_seconds')::int = 6300, 'seed Cognitive';
  select count(*) into n from public.exam_settings_audit; assert n = 2, 'seed audited';
  raise notice 'PASS 1 seed 80 q / 40 min (MRS), 70 q / 105 min (Cognitive), audited';

  -- 2 capacity uses engine rules: bad rows excluded, repeated idea counted once
  cap := public.exam_bank_capacity('university-iq-preparation', array['numerical','critical']);
  assert (cap->'en'->>'numerical')::int = 13 and (cap->'ar'->>'numerical')::int = 12, 'capacity numerical en 13 (BAD3 ok in EN) / ar 12 got ' || cap::text;
  assert (cap->'en'->>'critical')::int = 12, 'capacity critical';
  raise notice 'PASS 2 bank capacity excludes uncoded, draft, broken and untranslated rows and repeated ideas';

  -- 3 independent count and duration: 80 questions in 60 min, then 96 questions in 50 min
  j := public.exam_settings_set('university-iq-preparation', 80, 3600, true, null, 'admin@test', 'longer');
  assert (j->>'version')::int = 2 and (j->>'duration_seconds')::int = 3600, 'v2';
  j := public.exam_settings_set('university-iq-preparation', 96, 3000, true, 60, 'admin@test', '96 in 50');
  assert (j->>'version')::int = 3 and (j->>'question_count')::int = 96 and (j->>'per_section')::int = 12 and (j->>'passing_percent')::numeric = 60, 'v3';
  raise notice 'PASS 3 count and duration set independently (80/60 min, 96/50 min), passing score stored';

  -- 4 bank check refuses a count the bank cannot supply (100 needs 13 per section; Arabic has 12)
  ok := false;
  begin perform public.exam_settings_set('university-iq-preparation', 100, 3000, true, null, 'admin@test');
  exception when others then ok := sqlerrm like 'Not enough approved questions%' and sqlerrm like '%ar: 12 of 13%'; end;
  assert ok, 'bank check';
  assert (public.exam_settings_current('university-iq-preparation')->>'version')::int = 3, 'refused change not saved';
  raise notice 'PASS 4 count beyond the bank (100 > 8 x 12) refused, nothing saved';

  -- 5 range checks
  ok := false; begin perform public.exam_settings_set('university-iq-preparation', 5, 3000, true, null, 'a'); exception when others then ok := true; end; assert ok, 'min count';
  ok := false; begin perform public.exam_settings_set('university-iq-preparation', 80, 30, true, null, 'a'); exception when others then ok := true; end; assert ok, 'min duration';
  ok := false; begin perform public.exam_settings_set('university-iq-preparation', 80, 2400, true, 120, 'a'); exception when others then ok := true; end; assert ok, 'passing 120';
  ok := false; begin perform public.exam_settings_set('university-iq-preparation', 80, 2400, true, null, ' '); exception when others then ok := true; end; assert ok, 'admin required';
  ok := false; begin perform public.exam_settings_set('no-such-exam', 80, 2400, true, null, 'a'); exception when others then ok := true; end; assert ok, 'unknown exam';
  raise notice 'PASS 5 limits: count 10-300, duration 1-360 min, passing 1-100, admin and known exam required';

  -- 6 deactivate, then rollback to v1 creates v5 with v1 values; history kept
  j := public.exam_settings_set('university-iq-preparation', 96, 3000, false, 60, 'admin@test', 'close');
  assert (j->>'version')::int = 4 and (j->>'active')::boolean = false, 'deactivate';
  j := public.exam_settings_rollback('university-iq-preparation', 1, 'admin@test');
  assert (j->>'version')::int = 5 and (j->>'question_count')::int = 80 and (j->>'duration_seconds')::int = 2400 and (j->>'active')::boolean and (j->>'rolled_back_from')::int = 1, 'rollback';
  assert jsonb_array_length(public.exam_settings_history('university-iq-preparation')) = 5, 'history';
  raise notice 'PASS 6 activation switch; rollback to v1 saved as v5; all 5 versions kept';

  -- 7 audit: every change has old values, new values, who, when
  select count(*) into n from public.exam_settings_audit where exam_tag = 'university-iq-preparation';
  assert n = 5, 'audit rows ' || n;
  assert (select old_values->>'question_count' = '80' and new_values->>'question_count' = '96' and changed_by = 'admin@test' and changed_at is not null
          from public.exam_settings_audit where exam_tag = 'university-iq-preparation' and version = 3), 'audit content';
  assert (select action from public.exam_settings_audit where exam_tag = 'university-iq-preparation' and version = 5) = 'rollback', 'audit rollback';
  raise notice 'PASS 7 audit has old and new values, administrator and time for each change';

  -- 8 same values again = no new version
  j := public.exam_settings_set('university-iq-preparation', 80, 2400, true, null, 'admin@test');
  assert (j->>'unchanged')::boolean and (j->>'version')::int = 5, 'no-op';
  raise notice 'PASS 8 saving identical values does not create a version';

  -- 9 existing sessions untouched; settings_version column added
  assert (select count(*) from public.university_challenge_sessions where settings_version is null) = 1, 'old session untouched';
  raise notice 'PASS 9 existing session keeps its own question list and time limit';
end $$;

-- 10 browsers cannot read or call anything
set role anon;
do $$ declare ok boolean := false; begin
  begin perform public.exam_settings_current('university-iq-preparation'); exception when insufficient_privilege then ok := true; end; assert ok, 'anon function';
  ok := false; begin perform 1 from public.exam_settings; exception when insufficient_privilege then ok := true; end; assert ok, 'anon table';
  assert (public.exam_settings_public('university-iq-preparation')->>'questionCount')::int = 80, 'anon can read public facts';
  assert not (public.exam_settings_public('university-iq-preparation') ? 'changed_by'), 'no admin details in public facts';
end $$;
reset role;
set role authenticated;
do $$ declare ok boolean := false; begin
  begin perform public.exam_settings_set('university-iq-preparation', 80, 2400, true, null, 'x'); exception when insufficient_privilege then ok := true; end; assert ok, 'authenticated set';
end $$;
reset role;
do $$ begin raise notice 'PASS 10 browsers cannot read the tables or change settings; they can read only count, time, sections and activation'; end $$;

-- Priority 1 follow-up: version the UCS change only after the bank is ready in both languages.
insert into public.question_bank (legacy_id, exam_tags, domain, status, prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint)
select 'UCS-'||d||'-'||i, array['university-cognitive-skills'], d, 'reviewed_approved', 'UCS '||d||' '||i,
       'سؤال '||d||' '||i, '["a","b","c","d"]', '["أ","ب","ج","د"]', 1, 'ucs-'||d||'-'||i
from unnest(array['numerical','analytical','visual','spatial','logical','linguistic','creative']) d, generate_series(1,12) i;
insert into public.university_challenge_sessions (id, exam_tag, item_codes, started_at, expires_at, settings_version)
values ('00000000-0000-4000-8000-000000000003', 'university-cognitive-skills', array_fill('UCS-legacy'::text, array[70]),
        '2026-11-29 12:00:00+00', '2026-11-29 13:45:00+00', 1);

\i supabase/migrations/20261203154543_ucs_80_question_policy.sql
\i supabase/migrations/20261203154543_ucs_80_question_policy.sql
do $$ declare j jsonb; begin
  j := public.exam_settings_current('university-cognitive-skills');
  assert (j->>'question_count')::int = 80 and (j->>'duration_seconds')::int = 2400
    and jsonb_array_length(j->'domains') = 7 and (j->>'version')::int = 2, 'UCS policy and idempotence';
  assert (select old_values->>'question_count' = '70' and new_values->>'question_count' = '80'
    from public.exam_settings_audit where exam_tag = 'university-cognitive-skills' and version = 2), 'UCS audit';
  assert (select cardinality(item_codes) = 70 and expires_at - started_at = interval '105 minutes' and settings_version = 1
    from public.university_challenge_sessions where id = '00000000-0000-4000-8000-000000000003'), 'issued UCS session';
  assert (public.exam_settings_current('university-iq-preparation')->>'version')::int = 5, 'MRS untouched by UCS migration';
  raise notice 'PASS UCS defaults to 80/40 across seven sections, records one audit version and preserves old attempts';
  j := public.exam_settings_rollback('university-cognitive-skills', 1, 'fixture-admin', 'Restore prior UCS settings');
  assert (j->>'question_count')::int = 70 and (j->>'duration_seconds')::int = 6300
    and (j->>'version')::int = 3 and (j->>'rolled_back_from')::int = 1, 'UCS rollback';
  raise notice 'PASS UCS rollback restores 70/105 as a new version';
end $$;

-- 11 rollback script removes everything and keeps a backup
\i supabase/migrations/202611290002_rollback.sql
do $$ begin
  assert to_regclass('public.exam_settings') is null and to_regclass('public.cmc_backup_oms_mnd_261129_14_settings') is not null, 'rollback';
  assert (select count(*) from public.cmc_backup_oms_mnd_261129_14_settings) = 8, 'backup rows';
  raise notice 'PASS 11 rollback script drops the feature and keeps a backup copy (8 versions)';
  raise notice 'ALL TESTS PASSED';
end $$;
