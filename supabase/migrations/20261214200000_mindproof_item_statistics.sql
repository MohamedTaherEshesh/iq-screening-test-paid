-- OMS-MND-261214-17: owner analytics, derived from the immutable result register.
begin;

create function public.mindproof_item_statistics(
  p_exam_tag text,
  p_language text default null,
  p_after_question_id uuid default null,
  p_limit integer default 50
)
returns table (
  question_id uuid,
  question_code text,
  exam_tag text,
  complexity_rank smallint,
  validation_status text,
  administered_count bigint,
  answered_count bigint,
  correct_count bigint,
  omitted_count bigint,
  p_value numeric
)
language sql
stable
security definer
set search_path = ''
as $report$
  with questions as materialized (
    select
      q.id,
      nullif(q.legacy_id, '') as code,
      case
        when jsonb_typeof(q.item_meta -> 'complexity_rank') = 'number'
          and q.item_meta ->> 'complexity_rank' in ('1', '2', '3', '4', '5')
        then (q.item_meta ->> 'complexity_rank')::smallint
      end as rank,
      q.status::text as validation_status
    from public.question_bank q
    where nullif(p_exam_tag, '') is not null
      and (p_language is null or p_language in ('ar', 'en'))
      and q.exam_tags @> array[p_exam_tag]
      and (p_after_question_id is null or q.id > p_after_question_id)
    order by q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ),
  totals as (
    select
      item.code,
      count(*) filter (where item.outcome is null or item.outcome in (0, 1)) as administered,
      count(*) filter (where item.outcome in (0, 1)) as answered,
      count(*) filter (where item.outcome = 1) as correct,
      count(*) filter (where item.outcome is null) as omitted
    from public.exam_results r
    cross join lateral unnest(r.item_codes, r.item_outcomes) as item(code, outcome)
    where r.exam_tag = p_exam_tag
      and (p_language is null or r.language = p_language)
      and r.submitted_at is not null
      and cardinality(r.item_codes) = cardinality(r.item_outcomes)
      and r.item_codes && array(select q.code from questions q where q.code is not null)
      and item.code in (select q.code from questions q where q.code is not null)
    group by item.code
  )
  select
    q.id,
    q.code,
    p_exam_tag,
    q.rank,
    q.validation_status,
    coalesce(t.administered, 0),
    coalesce(t.answered, 0),
    coalesce(t.correct, 0),
    coalesce(t.omitted, 0),
    round(t.correct::numeric / nullif(t.answered, 0), 6)
  from questions q
  left join totals t on t.code = q.code
  order by q.id
$report$;

revoke all on function public.mindproof_item_statistics(text, text, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.mindproof_item_statistics(text, text, uuid, integer)
  to service_role;

comment on function public.mindproof_item_statistics(text, text, uuid, integer)
  is 'Service-role-only aggregate item report. p is correct divided by answered for the exam and optional language. Unanswered items are counted separately.';

commit;
