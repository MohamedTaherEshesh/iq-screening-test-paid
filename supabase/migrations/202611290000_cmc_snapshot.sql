-- OMS-MND-261130 (owner finding 2 and 7, 30 Nov 2026): exact restore point for the OMS-MND-261129/261130 database package.
-- PROPOSED, not applied. Run FIRST, before 202611290001, with the owner's approval. It only READS live objects and writes
-- one new backup table; nothing that MindProof uses is changed.
--
-- It records, exactly as Postgres prints them today:
--   * the full definition and privileges (privileges compared as a sorted list; no explicit privileges = Postgres defaults) of every function the package replaces or drops (pg_get_functiondef + proacl),
--   * for each table the package alters: columns (type, not null, default, identity), constraints (definition and
--     whether validated), indexes, row level security, comments and privileges,
--   * the list of public tables, views and functions, so that anything the package adds can be found after a rollback.
-- 202611290000_cmc_restore.sql (run LAST in a rollback) puts these back and then proves it with cmc_snapshot_verify():
-- the rollback is accepted only when every fingerprint is equal to this snapshot.
begin;
create table if not exists public.cmc_backup_oms_mnd_261130_snapshot (
  kind text not null, name text not null, detail jsonb not null, ddl text, taken_at timestamptz not null default clock_timestamp(),
  primary key (kind, name));
alter table public.cmc_backup_oms_mnd_261130_snapshot enable row level security;
revoke all on public.cmc_backup_oms_mnd_261130_snapshot from public, anon, authenticated;

-- Fingerprint of the objects the package touches. Same function is used by restore/verify, so the comparison is like for like.
create or replace function public.cmc_snapshot_state() returns table(kind text, name text, detail jsonb, ddl text)
language sql stable set search_path = '' as $$
  with fn_names(n) as (values
    ('reserve_exam_payment'),('record_exam_payment_event'),('current_exam_price'),('current_corporate_price'),('set_exam_price'),
    ('set_corporate_price'),('exam_price_variable'),('assert_exam_price_quote'),('assert_sandbox_usd_quote'),('attach_exam_payment'),
    ('claim_report_email'),('release_report_email'),('release_exam_checkout'),('report_email_failed'),('report_email_due'),('price_set'),
    ('exam_settings_public'),('exam_settings_set'),('exam_settings_json'),('exam_settings_current'),('price_quote_create'),
    ('commerce_policy_get'),('commerce_policy_set')),
  tbl(n) as (values ('exam_price_history'),('corporate_price_history'),('exam_payments'),('university_challenge_sessions'))
  select 'function', p.oid::regprocedure::text,
         jsonb_build_object('md5', md5(pg_get_functiondef(p.oid)), 'acl', coalesce((select string_agg(a::text, ',' order by a::text) from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) a), '')),
         pg_get_functiondef(p.oid)
    from pg_proc p join fn_names f on f.n = p.proname where p.pronamespace = 'public'::regnamespace
  union all
  select 'table', c.relname, jsonb_build_object(
      'kind', c.relkind::text, 'rls', c.relrowsecurity, 'comment', obj_description(c.oid, 'pg_class'), 'acl', coalesce((select string_agg(a::text, ',' order by a::text) from unnest(coalesce(c.relacl, acldefault('r', c.relowner))) a), ''),
      'columns', (select jsonb_agg(jsonb_build_array(a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
                    pg_get_expr(d.adbin, d.adrelid), a.attidentity::text, col_description(c.oid, a.attnum)) order by a.attnum)
                    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                   where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
      'constraints', (select jsonb_agg(jsonb_build_array(conname, pg_get_constraintdef(oid), convalidated) order by conname)
                        from pg_constraint where conrelid = c.oid),
      'indexes', (select jsonb_agg(pg_get_indexdef(indexrelid) order by indexrelid::regclass::text) from pg_index where indrelid = c.oid)),
    null
    from pg_class c join tbl t on t.n = c.relname where c.relnamespace = 'public'::regnamespace
  union all
  select 'objects', 'public', jsonb_build_object(
      'relations', (select jsonb_agg(relname::text || ':' || relkind::text order by relname) from pg_class
                     where relnamespace = 'public'::regnamespace and relkind in ('r','v','m','p') and relname not like 'cmc_backup_%'),
      'functions', (select jsonb_agg(oid::regprocedure::text order by oid::regprocedure::text) from pg_proc
                     where pronamespace = 'public'::regnamespace and proname not like 'cmc_snapshot%')), null
$$;
revoke all on function public.cmc_snapshot_state() from public, anon, authenticated;

-- Differences between the snapshot and the database now (empty = identical). Read-only; can be run at any time.
create or replace function public.cmc_snapshot_verify() returns table(kind text, name text, difference text)
language sql stable set search_path = '' as $$
  with s as (select kind, name, detail from public.cmc_backup_oms_mnd_261130_snapshot),
       c as (select kind, name, detail from public.cmc_snapshot_state())
  select coalesce(s.kind, c.kind), coalesce(s.name, c.name),
         case when s.name is null then 'not in snapshot (added)' when c.name is null then 'missing (snapshot has it)'
              else (select string_agg(k, ', ' order by k) from jsonb_object_keys(s.detail) k where s.detail -> k is distinct from c.detail -> k) || ' differ' end
    from s full join c on c.kind = s.kind and c.name = s.name
   where s.detail is distinct from c.detail
$$;
revoke all on function public.cmc_snapshot_verify() from public, anon, authenticated;

-- Take the snapshot once. Re-running this file never overwrites the first (live) snapshot.
insert into public.cmc_backup_oms_mnd_261130_snapshot (kind, name, detail, ddl)
select kind, name, detail, ddl from public.cmc_snapshot_state()
on conflict (kind, name) do nothing;
commit;
