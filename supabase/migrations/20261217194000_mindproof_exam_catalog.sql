begin;
create table public.mindproof_exam_catalog (
  exam_tag text primary key,
  display_order integer not null unique,
  level_en text not null,
  name_en text not null,
  name_ar text not null
);
alter table public.mindproof_exam_catalog enable row level security;
revoke all on public.mindproof_exam_catalog from public, anon, authenticated;
insert into public.mindproof_exam_catalog(exam_tag,display_order,level_en,name_en,name_ar) values
  ('junior-reasoning-score',1,'Junior','Junior — MindProof Reasoning Score','مؤشر MindProof للاستدلال للناشئين'),
  ('junior-cognitive-assessment',2,'Junior','Junior — Cognitive Assessment','التقييم المعرفي للناشئين'),
  ('university-iq-preparation',3,'Tertiary Education','Tertiary Education — MindProof Reasoning Score','مؤشر MindProof للاستدلال — التعليم الجامعي وما بعد الجامعي'),
  ('university-cognitive-skills',4,'Tertiary Education','Tertiary Education — Cognitive Assessment','التقييم المعرفي — التعليم الجامعي وما بعد الجامعي'),
  ('manager-reasoning-score',5,'Manager','Manager — MindProof Reasoning Score','مؤشر MindProof للاستدلال للمديرين'),
  ('manager-cognitive-assessment',6,'Manager','Manager — Cognitive Assessment','التقييم المعرفي للمديرين'),
  ('senior-manager-reasoning-score',7,'Senior Manager','Senior Manager — MindProof Reasoning Score','مؤشر MindProof للاستدلال لكبار المديرين'),
  ('senior-manager-cognitive-assessment',8,'Senior Manager','Senior Manager — Cognitive Assessment','التقييم المعرفي لكبار المديرين'),
  ('c-level-reasoning-score',9,'C-Level','C-Level — MindProof Reasoning Score','مؤشر MindProof للاستدلال للإدارة العليا'),
  ('c-level-cognitive-assessment',10,'C-Level','C-Level — Cognitive Assessment','التقييم المعرفي للإدارة العليا');

create function public.mindproof_exam_catalog_public()
returns table(exam_tag text, display_order integer, level_en text, name_en text, name_ar text,
  question_count integer, duration_seconds integer)
language sql stable security definer set search_path = '' as $$
  select c.exam_tag,c.display_order,c.level_en,c.name_en,c.name_ar,
    (s.settings->>'questionCount')::integer,(s.settings->>'durationSeconds')::integer
  from public.mindproof_exam_catalog c
  cross join lateral (select public.exam_settings_public(c.exam_tag) as settings) s
  order by c.display_order
$$;
revoke execute on function public.mindproof_exam_catalog_public() from public;
grant execute on function public.mindproof_exam_catalog_public() to anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
