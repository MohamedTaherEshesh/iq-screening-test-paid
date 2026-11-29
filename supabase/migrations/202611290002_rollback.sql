-- Rollback of OMS-MND-261129-14 (Dynamic Exam Configuration). Keeps a copy of the settings and audit first.
-- After this, the exam engine falls back to its built-in defaults (it treats a missing exam_settings_current as "no settings").
begin;
create table if not exists public.cmc_backup_oms_mnd_261129_14_settings as select * from public.exam_settings;
create table if not exists public.cmc_backup_oms_mnd_261129_14_audit as select * from public.exam_settings_audit;
drop function if exists public.exam_settings_public(text);
drop function if exists public.exam_settings_history(text);
drop function if exists public.exam_settings_rollback(text, int, text, text);
drop function if exists public.exam_settings_set(text, int, int, boolean, numeric, text, text, text[], int);
drop function if exists public.exam_section_need(int, int);
drop function if exists public.exam_bank_capacity(text, text[]);
drop function if exists public.exam_settings_current(text);
drop function if exists public.exam_settings_json(public.exam_settings);
drop table if exists public.exam_settings_audit;
drop table if exists public.exam_settings;
-- settings_version on sessions is kept (harmless, nullable) so issued sessions keep their record.
commit;
