-- Rollback OMS-MND-261130-37 (202611300022). Run BEFORE 202611300021_rollback.sql.
-- Statement lines and sign-off runs are copied to cmc_backup_reconciliation_* first.
begin;
drop table if exists public.cmc_backup_reconciliation_bank_lines, public.cmc_backup_reconciliation_runs;
create table public.cmc_backup_reconciliation_bank_lines as table public.corporate_bank_statement_lines;
create table public.cmc_backup_reconciliation_runs as table public.corporate_reconciliation_runs;
revoke all on public.cmc_backup_reconciliation_bank_lines, public.cmc_backup_reconciliation_runs from public, anon, authenticated;
drop function if exists public.q2c_reconciliation_overview(), public.q2c_reconciliation_export(bigint), public.q2c_reconciliation_sign_off(date,date,text,text),
  public.q2c_reconciliation(date,date), public.q2c_bank_ignore(bigint,text,text), public.q2c_bank_unmatch(bigint,text,text), public.q2c_bank_match(bigint,bigint,text),
  public.q2c_bank_lines_import(jsonb,text), public.q2c_bank_auto_match(text);
drop table if exists public.corporate_reconciliation_runs, public.corporate_bank_statement_lines;
delete from public.corporate_q2c_audit where entity = 'reconciliation';
alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings','checkout'));
commit;
