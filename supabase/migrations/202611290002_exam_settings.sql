-- OMS-MND-261129-14: Dynamic Exam Configuration (owner request 2026-11-29 22:20Z).
-- One database source of truth for each assessment's question count, total duration, sections,
-- activation and passing score. Prices stay in the existing price tables (set_exam_price /
-- current_exam_price, OMS-MND-261126-06) and are shown next to these settings, not copied.
--
-- * Append-only versions: every change is a new row (old rows are never edited), so history and
--   rollback come for free. The current setting is the highest version of an exam.
-- * Audit: exam_settings_audit keeps old values, new values, who and when for every change.
-- * New sessions record the settings version they were issued under (university_challenge_sessions.settings_version).
--   A session's question count and time limit are fixed when it starts (item_codes, expires_at), so a later
--   change never touches an exam in progress or an existing booking (exam_payments keeps its own price).
-- * Only the service role (edge functions) can call these functions; the admin edge function checks the
--   admin sign-in first. No browser value is trusted for count, time or price.
--
-- Rollback: supabase/migrations/202611290002_rollback.sql

begin;

create table if not exists public.exam_settings (
  id               bigint generated always as identity primary key,
  exam_tag         text        not null check (exam_tag ~ '^[a-z0-9-]{3,80}$'),
  version          int         not null check (version >= 1),
  question_count   int         not null check (question_count between 10 and 300),
  duration_seconds int         not null check (duration_seconds between 60 and 21600),
  domains          text[]      not null check (cardinality(domains) between 1 and 20),
  active           boolean     not null default true,
  passing_percent  numeric(5,2)         check (passing_percent is null or (passing_percent > 0 and passing_percent <= 100)),
  changed_by       text        not null,
  note             text,
  rolled_back_from int,
  created_at       timestamptz not null default clock_timestamp(),
  unique (exam_tag, version),
  check (question_count >= cardinality(domains))
);
comment on table public.exam_settings is 'OMS-MND-261129-14: append-only exam settings versions; current = highest version per exam_tag.';

create table if not exists public.exam_settings_audit (
  id         bigint generated always as identity primary key,
  exam_tag   text        not null,
  action     text        not null check (action in ('create','update','rollback')),
  version    int         not null,
  old_values jsonb,
  new_values jsonb       not null,
  changed_by text        not null,
  changed_at timestamptz not null default clock_timestamp()
);

alter table public.exam_settings       enable row level security;
alter table public.exam_settings_audit enable row level security;
revoke all on public.exam_settings, public.exam_settings_audit from anon, authenticated;

alter table public.university_challenge_sessions add column if not exists settings_version int;
comment on column public.university_challenge_sessions.settings_version is 'OMS-MND-261129-14: exam_settings version this session was issued under (null = before dynamic settings).';

-- Settings row as JSON for the edge functions.
create or replace function public.exam_settings_json(s public.exam_settings) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('exam_tag', s.exam_tag, 'version', s.version, 'question_count', s.question_count,
    'duration_seconds', s.duration_seconds, 'domains', to_jsonb(s.domains), 'active', s.active,
    'passing_percent', s.passing_percent, 'changed_by', s.changed_by, 'note', s.note,
    'rolled_back_from', s.rolled_back_from, 'created_at', s.created_at)
$$;

-- Current settings of one exam, with its current individual price when the price function exists.
create or replace function public.exam_settings_current(p_exam_tag text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.exam_settings; j jsonb; price jsonb;
begin
  select * into s from public.exam_settings where exam_tag = p_exam_tag order by version desc limit 1;
  if not found then return null; end if;
  j := public.exam_settings_json(s);
  begin
    -- current_exam_price returns (price_id, variable_name, amount_cents, valid_from); read by name, shown read-only.
    execute 'select jsonb_build_object(''usd_cents'', p.amount_cents, ''variable'', p.variable_name, ''valid_from'', p.valid_from) from public.current_exam_price($1) p limit 1' into price using p_exam_tag;
  exception when others then price := null;
  end;
  return j || jsonb_build_object('price', price);
end $$;

-- How many questions each section can draw from, per language, using the same rules as the exam engine
-- (approved, tagged for the exam, has an item code, 4 distinct options, valid key; in Arabic a non-verbal
-- question must really be in Arabic). Distinct ideas are counted, because one exam never repeats an idea.
create or replace function public.exam_bank_capacity(p_exam_tag text, p_domains text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (
    select b.domain, b.prompt_en, b.prompt_ar, b.options_en, b.options_ar, b.correct_index, b.english_only,
           coalesce('fp:' || b.idea_fingerprint, 'tx:' || lower(regexp_replace(coalesce(b.prompt_en, ''), '[^A-Za-z0-9]+', ' ', 'g'))) as concept
    from public.question_bank b
    where b.status = 'reviewed_approved' and p_exam_tag = any(b.exam_tags) and b.legacy_id is not null
      and b.domain = any(p_domains) and b.correct_index between 0 and 3
  ), ok as (
    select domain, concept,
      (nullif(btrim(prompt_en), '') is not null and jsonb_typeof(options_en) = 'array' and jsonb_array_length(options_en) = 4
        and (select count(distinct btrim(x)) from jsonb_array_elements_text(options_en) x) = 4) as en_ok,
      (nullif(btrim(prompt_ar), '') is not null and jsonb_typeof(options_ar) = 'array' and jsonb_array_length(options_ar) = 4
        and (select count(distinct btrim(x)) from jsonb_array_elements_text(options_ar) x) = 4
        and ((english_only and domain = 'linguistic')
             or (btrim(prompt_ar) <> btrim(coalesce(prompt_en, '')) and prompt_ar ~ '[؀-ۿ]'))) as ar_ok
    from q
  )
  select jsonb_build_object(
    'en', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select d, (select count(distinct concept) from ok where domain = d and en_ok) n from unnest(p_domains) d) x),
    'ar', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select d, (select count(distinct concept) from ok where domain = d and ar_ok) n from unnest(p_domains) d) x))
$$;

-- Questions per section for a total: as even as possible (the engine gives the extra ones to random sections).
create or replace function public.exam_section_need(p_count int, p_sections int) returns int
language sql immutable as $$ select ceil(p_count::numeric / greatest(p_sections, 1))::int $$;

-- Save a new settings version. Refuses a question count the bank cannot supply in English and Arabic.
create or replace function public.exam_settings_set(p_exam_tag text, p_question_count int, p_duration_seconds int,
  p_active boolean, p_passing_percent numeric, p_changed_by text, p_note text default null,
  p_domains text[] default null, p_rolled_back_from int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur public.exam_settings; nxt public.exam_settings; doms text[]; cap jsonb; need int; d text; lang text; have int; short text[] := '{}';
begin
  if p_exam_tag is null or p_exam_tag !~ '^[a-z0-9-]{3,80}$' then raise exception 'Unknown exam'; end if;
  if coalesce(btrim(p_changed_by), '') = '' then raise exception 'Administrator required'; end if;
  perform pg_advisory_xact_lock(hashtext('exam_settings:' || p_exam_tag));
  select * into cur from public.exam_settings where exam_tag = p_exam_tag order by version desc limit 1;
  doms := coalesce(p_domains, cur.domains);
  if doms is null then raise exception 'Unknown exam'; end if;
  if p_question_count is null or p_question_count < 10 or p_question_count > 300 then raise exception 'Question count must be between 10 and 300'; end if;
  if p_question_count < cardinality(doms) then raise exception 'Question count must be at least the number of sections (%)', cardinality(doms); end if;
  if p_duration_seconds is null or p_duration_seconds < 60 or p_duration_seconds > 21600 then raise exception 'Duration must be between 1 and 360 minutes'; end if;
  if p_passing_percent is not null and (p_passing_percent <= 0 or p_passing_percent > 100) then raise exception 'Passing score must be between 1 and 100 percent'; end if;
  need := public.exam_section_need(p_question_count, cardinality(doms));
  cap := public.exam_bank_capacity(p_exam_tag, doms);
  foreach lang in array array['en','ar'] loop
    foreach d in array doms loop
      have := coalesce((cap -> lang ->> d)::int, 0);
      if have < need then short := short || format('%s %s: %s of %s', d, lang, have, need); end if;
    end loop;
  end loop;
  if cardinality(short) > 0 then raise exception 'Not enough approved questions for % questions (needed per section, available): %', p_question_count, array_to_string(short, '; '); end if;
  if cur.id is not null and cur.question_count = p_question_count and cur.duration_seconds = p_duration_seconds
     and cur.active = coalesce(p_active, cur.active) and cur.passing_percent is not distinct from p_passing_percent
     and cur.domains = doms then
    return public.exam_settings_json(cur) || jsonb_build_object('unchanged', true);
  end if;
  insert into public.exam_settings (exam_tag, version, question_count, duration_seconds, domains, active, passing_percent, changed_by, note, rolled_back_from)
  values (p_exam_tag, coalesce(cur.version, 0) + 1, p_question_count, p_duration_seconds, doms, coalesce(p_active, cur.active, true),
          p_passing_percent, btrim(p_changed_by), nullif(btrim(coalesce(p_note, '')), ''), p_rolled_back_from)
  returning * into nxt;
  insert into public.exam_settings_audit (exam_tag, action, version, old_values, new_values, changed_by)
  values (p_exam_tag, case when p_rolled_back_from is not null then 'rollback' when cur.id is null then 'create' else 'update' end,
          nxt.version, case when cur.id is null then null else public.exam_settings_json(cur) end, public.exam_settings_json(nxt), btrim(p_changed_by));
  return public.exam_settings_json(nxt) || jsonb_build_object('capacity', cap, 'per_section', need);
end $$;

-- Restore an earlier version as a NEW version (history is never rewritten).
create or replace function public.exam_settings_rollback(p_exam_tag text, p_to_version int, p_changed_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.exam_settings;
begin
  select * into old from public.exam_settings where exam_tag = p_exam_tag and version = p_to_version;
  if not found then raise exception 'Unknown version'; end if;
  return public.exam_settings_set(p_exam_tag, old.question_count, old.duration_seconds, old.active, old.passing_percent,
    p_changed_by, coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Rollback to version ' || p_to_version), old.domains, p_to_version);
end $$;

-- History for the admin page (newest first).
create or replace function public.exam_settings_history(p_exam_tag text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.exam_settings_json(s) order by s.version desc), '[]'::jsonb) from public.exam_settings s where s.exam_tag = p_exam_tag
$$;

-- Public, read-only facts the exam page shows before sign-in (no admin names, notes or history).
create or replace function public.exam_settings_public(p_exam_tag text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('examTag', s.exam_tag, 'version', s.version, 'questionCount', s.question_count,
    'durationSeconds', s.duration_seconds, 'sections', to_jsonb(s.domains), 'active', s.active)
  from public.exam_settings s where s.exam_tag = p_exam_tag order by s.version desc limit 1
$$;
revoke all on function public.exam_settings_public(text) from public;
grant execute on function public.exam_settings_public(text) to anon, authenticated, service_role;

revoke all on function public.exam_settings_json(public.exam_settings), public.exam_settings_current(text),
  public.exam_bank_capacity(text, text[]), public.exam_settings_set(text, int, int, boolean, numeric, text, text, text[], int),
  public.exam_settings_rollback(text, int, text, text), public.exam_settings_history(text) from public, anon, authenticated;
grant execute on function public.exam_settings_current(text), public.exam_bank_capacity(text, text[]),
  public.exam_settings_set(text, int, int, boolean, numeric, text, text, text[], int),
  public.exam_settings_rollback(text, int, text, text), public.exam_settings_history(text) to service_role;

-- Initial approved settings. University MRS: owner decision 2026-11-29 22:20Z, 80 questions in 40 minutes
-- (30 seconds per question is only the starting default). University Cognitive keeps its current 70 / 105 min.
-- Inserted directly (not through exam_settings_set) so the seed never fails on a bank count; the admin page
-- shows the bank capacity for both.
insert into public.exam_settings (exam_tag, version, question_count, duration_seconds, domains, active, passing_percent, changed_by, note)
select 'university-iq-preparation', 1, 80, 2400, array['numerical','analytical','visual','spatial','logical','linguistic','creative','critical'], true, null,
       'owner (chat 2026-11-29 22:20Z)', 'Initial approved configuration: 80 questions, 40 minutes'
where not exists (select 1 from public.exam_settings where exam_tag = 'university-iq-preparation');
insert into public.exam_settings (exam_tag, version, question_count, duration_seconds, domains, active, passing_percent, changed_by, note)
select 'university-cognitive-skills', 1, 70, 6300, array['numerical','analytical','visual','spatial','logical','linguistic','creative'], true, null,
       'migration OMS-MND-261129-14', 'Carried over from the fixed 70-question / 105-minute policy'
where not exists (select 1 from public.exam_settings where exam_tag = 'university-cognitive-skills');
insert into public.exam_settings_audit (exam_tag, action, version, old_values, new_values, changed_by)
select s.exam_tag, 'create', s.version, null, public.exam_settings_json(s), s.changed_by
from public.exam_settings s where s.version = 1
  and not exists (select 1 from public.exam_settings_audit a where a.exam_tag = s.exam_tag and a.version = 1);

commit;
