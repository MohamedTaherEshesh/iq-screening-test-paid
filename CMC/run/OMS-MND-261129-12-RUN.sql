-- OMS-MND-261129-12: give the 204 approved University questions that have no legacy_id a code, so the exam can issue them.
-- NOT RUN. Needs owner approval (shared DB omsaze-staging serves dev, preview and staging).
-- Effect: about +11 to +16 questions per section (+6 to +9 usable in Arabic). No question text, answer or status changes.
-- Backup and rollback included. Run as one script in the Supabase SQL Editor (project cbklbucvidcutshhmwjy).
begin;
create table if not exists public.cmc_backup_oms_mnd_261129_12 as
  select id, legacy_id from public.question_bank where status = 'reviewed_approved' and legacy_id is null;
update public.question_bank q
   set legacy_id = 'REC1129-' || upper(q.domain) || '-' || left(replace(q.id::text, '-', ''), 10)
 where q.status = 'reviewed_approved' and q.legacy_id is null;
-- Must return 0 rows: no duplicate codes after the update.
select legacy_id, count(*) from public.question_bank where legacy_id is not null group by 1 having count(*) > 1;
-- Expect 0:
select count(*) as still_without_code from public.question_bank where status = 'reviewed_approved' and legacy_id is null;
commit;
-- ROLLBACK (only if no exam has issued a REC1129- code yet):
-- update public.question_bank q set legacy_id = null from public.cmc_backup_oms_mnd_261129_12 b where b.id = q.id;
