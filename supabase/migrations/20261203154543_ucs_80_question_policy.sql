-- OMS-MND-261129-14: version the UCS 80 questions / 40 minutes default for new attempts.
-- Apply after 202611290002_exam_settings.sql. Keep issued attempts and the prior settings history intact.
do $$
declare
  current_settings public.exam_settings;
begin
  perform pg_advisory_xact_lock(hashtext('exam_settings:university-cognitive-skills'));
  select * into strict current_settings from public.exam_settings
    where exam_tag = 'university-cognitive-skills' order by version desc limit 1;

  if current_settings.question_count <> 80 or current_settings.duration_seconds <> 2400 then
    perform public.exam_settings_set('university-cognitive-skills', 80, 2400,
      current_settings.active, current_settings.passing_percent,
      'OMS-MND-261129-14', 'UCS default for new attempts: 80 questions in 40 minutes');
  end if;
end $$;
