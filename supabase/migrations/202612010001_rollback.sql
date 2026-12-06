-- Rollback OMS-ERP-261201-01 (202612010001). Returns the erp schema to the Codex foundation state of 27 Nov.
-- Refuses while any journal exists, so no posted accounting data can be lost by a rollback.
begin;
do $$ begin
  if exists (select 1 from erp.journal_entry) then
    raise exception 'Journals exist in erp.journal_entry; export them and agree a data decision before rolling back';
  end if;
end $$;
drop function if exists public.erp_trial_balance(date, date, text), public.erp_reverse_journal(text, text, date, uuid),
  public.erp_post_journal(jsonb, uuid), erp.next_doc_no(text, date);
drop index if exists erp.journal_entry_one_per_source;
drop table if exists erp.doc_counter;
delete from erp.status_history where entity_type = 'JOURNAL';
-- restore the Codex trigger function exactly as applied 27 Nov (including its defect)
create or replace function erp.prevent_posted_journal_mutation()
returns trigger language plpgsql security invoker set search_path = erp, pg_temp as $$
begin
  if tg_table_name = 'journal_entry' and old.status in ('POSTED','REVERSED') then
    raise exception 'Posted or reversed journals are immutable; create a reversal instead';
  end if;
  if tg_table_name = 'journal_line' and exists (
    select 1 from erp.journal_entry j
    where j.id = old.journal_entry_id and j.status in ('POSTED','REVERSED')
  ) then
    raise exception 'Lines on posted or reversed journals are immutable';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function erp.prevent_posted_journal_mutation() from public, anon, authenticated;
revoke execute on function erp.assert_journal_balanced(uuid) from service_role;
revoke all on all sequences in schema erp from service_role;
revoke all on all tables in schema erp from service_role;
revoke usage on schema erp from service_role;
commit;
