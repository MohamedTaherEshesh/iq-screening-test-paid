BEGIN;

-- Arabic eligibility comes from the bank flag. A populated prompt is only a completeness check.
CREATE FUNCTION public.mindproof_question_pool(p_exam_tag text, p_domain text, p_lang text)
RETURNS SETOF public.question_bank
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT q.* FROM public.question_bank q
  WHERE p_lang IN ('ar','en')
    AND q.status = 'reviewed_approved'
    AND p_exam_tag = ANY(q.exam_tags)
    AND (p_domain IS NULL OR q.domain = p_domain)
    AND q.legacy_id IS NOT NULL
    AND (p_lang = 'en' OR q.english_only IS FALSE)
    AND CASE WHEN p_lang = 'ar' THEN q.prompt_ar IS NOT NULL ELSE q.prompt_en IS NOT NULL END
$$;

REVOKE ALL ON FUNCTION public.mindproof_question_pool(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mindproof_question_pool(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.demo_start(p_exam_tag text, p_lang text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := auth.uid(); v_email text; v_used int; v_run uuid;
  v_seen text[]; v_seen_fp text[]; v_domains text[] := '{}'; v_pick text[] := '{}'; v_diff text; v_id text; v_dom text;
  v_q jsonb; v_ids text[]; v_key smallint[];
begin
  if p_lang is null or p_lang not in ('ar','en') then raise exception 'invalid_language' using errcode = '22023'; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  if v_email is null then raise exception 'sign_in_required' using errcode = '28000'; end if;
  -- 2026-12-10 (owner, 20:40): the free demo is open to all ten exams, not the two university ones.
  if p_exam_tag not in ('university-iq-preparation','university-cognitive-skills',
    'junior-reasoning-score','junior-cognitive-assessment',
    'manager-reasoning-score','manager-cognitive-assessment',
    'senior-manager-reasoning-score','senior-manager-cognitive-assessment',
    'c-level-reasoning-score','c-level-cognitive-assessment') then
    raise exception 'unknown_exam' using errcode = '22023'; end if;
  insert into public.demo_usage as d (email, exam_tag, used_count) values (v_email, p_exam_tag, 1)
  on conflict (email, exam_tag) do update set used_count = d.used_count + 1, last_at = now()
    where d.used_count < 2
  returning d.used_count into v_used;
  if v_used is null then raise exception 'demo_limit_reached' using errcode = 'P0001'; end if;

  select coalesce(array_agg(distinct c), '{}') into v_seen from (
    select unnest(item_codes) c from public.university_challenge_sessions where candidate_id = v_uid
    union select unnest(item_ids) from public.demo_runs where (user_id = v_uid or email = v_email) and item_ids is not null) s;
  select coalesce(array_agg(distinct idea_fingerprint), '{}') into v_seen_fp
    from public.question_bank where legacy_id = any(v_seen) and idea_fingerprint is not null;

  foreach v_diff in array array['hard','easy','medium','medium','medium'] loop
    v_id := null;
    select q.legacy_id, q.domain into v_id, v_dom
    from public.mindproof_question_pool(p_exam_tag, null, p_lang) q
    where case
      when p_lang = 'ar' and jsonb_typeof(q.options_ar) = 'array' then jsonb_array_length(q.options_ar) between 2 and 6
      when p_lang = 'en' and jsonb_typeof(q.options_en) = 'array' then jsonb_array_length(q.options_en) between 2 and 6
      else false end
      and not (q.domain = any(v_domains)) and not (q.legacy_id = any(v_seen))
      and (q.idea_fingerprint is null or not (q.idea_fingerprint = any(v_seen_fp)))
    order by case when q.difficulty = v_diff then 0 when q.difficulty = 'medium' then 1 else 2 end, random()
    limit 1;
    if v_id is null then raise exception 'demo_no_questions' using errcode = 'P0001'; end if;
    v_pick := v_pick || v_id; v_domains := v_domains || v_dom;
  end loop;

  with s as (select q.*, row_number() over (order by random()) rn from public.question_bank q where q.legacy_id = any(v_pick))
  select jsonb_agg(jsonb_build_object('id', s.rn, 'domain', public.demo_domain_label(s.domain),
           'question', jsonb_build_array(s.prompt_en, s.prompt_ar),
           'options', (select jsonb_agg(jsonb_build_object(
                         'en', s.options_en ->> (i.n::int - 1), 'ar', s.options_ar ->> (i.n::int - 1)) order by i.n)
                       from jsonb_array_elements(case when p_lang='ar' then s.options_ar else s.options_en end)
                            with ordinality i(value, n)),
           'englishOnly', s.english_only, 'grid', s.visual_grid) order by s.rn),
         array_agg(s.legacy_id order by s.rn), array_agg(s.correct_index::smallint order by s.rn)
    into v_q, v_ids, v_key from s;

  insert into public.demo_runs (user_id, email, exam_tag, run_no, set_no, item_ids, answer_key)
  values (v_uid, v_email, p_exam_tag, v_used, 0, v_ids, v_key) returning id into v_run;
  return jsonb_build_object('runId', v_run, 'runNo', v_used, 'language', p_lang, 'remaining', 2 - v_used, 'questions', v_q);
end $function$;

-- Older clients can change the display language during a run and send no language.
-- Keep their shared pool safe in Arabic until those clients supply a language.
CREATE OR REPLACE FUNCTION public.demo_start(p_exam_tag text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT public.demo_start(p_exam_tag,'ar') $$;
REVOKE ALL ON FUNCTION public.demo_start(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_start(text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.exam_bank_capacity(p_exam_tag text, p_domains text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        and english_only is false) as ar_ok
    from q
  )
  select jsonb_build_object(
    'en', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select d, (select count(distinct concept) from ok where domain = d and en_ok) n from unnest(p_domains) d) x),
    'ar', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (select d, (select count(distinct concept) from ok where domain = d and ar_ok) n from unnest(p_domains) d) x))
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
