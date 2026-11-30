-- OMS-MND-261130 (owner finding 2 and 7): exact restore to the snapshot taken by 202611290000_cmc_snapshot.sql.
-- PROPOSED, not applied. Run LAST in a rollback, after the five package rollbacks in reverse order:
--   202611300002_rollback -> 202611290003_rollback -> 202611300001_rollback -> 202611290002_rollback -> 202611290001_rollback
-- What it does, in one transaction:
--   1. Functions: every function in the snapshot is re-created from its saved definition (byte for byte) with its saved
--      privileges; functions with those names that the snapshot did not have are dropped.
--   2. Tables in the snapshot: columns the package added are copied to cmc_backup_oms_mnd_261130_columns (row id + value,
--      so paid history is never lost) and then dropped; constraints, indexes, identity, defaults, not null, row level
--      security, comments and privileges are set back to the snapshot.
--   3. cmc_snapshot_verify() compares everything with the snapshot. Any difference aborts the whole restore (nothing
--      changes) and the error lists the differences.
begin;
create table if not exists public.cmc_backup_oms_mnd_261130_columns (
  table_name text not null, column_name text not null, row_key jsonb not null, value jsonb, saved_at timestamptz not null default clock_timestamp());
alter table public.cmc_backup_oms_mnd_261130_columns enable row level security;
revoke all on public.cmc_backup_oms_mnd_261130_columns from public, anon, authenticated;


do $$
declare r record; x record; col jsonb; con jsonb; cur jsonb; d text; pk text; stmt text; role text;
begin
  if not exists (select 1 from public.cmc_backup_oms_mnd_261130_snapshot) then raise exception 'No snapshot: 202611290000_cmc_snapshot.sql was not run'; end if;

  -- 1. functions -------------------------------------------------------------------------------------------------
  for r in select p.oid::regprocedure::text sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in (select split_part(name, '(', 1) from public.cmc_backup_oms_mnd_261130_snapshot where kind = 'function')
              and p.oid::regprocedure::text not in (select name from public.cmc_backup_oms_mnd_261130_snapshot where kind = 'function') loop
    execute 'drop function ' || r.sig;                         -- e.g. set_exam_price with the extra valid_from argument
  end loop;
  for r in select name, detail, ddl from public.cmc_backup_oms_mnd_261130_snapshot where kind = 'function' loop
    if to_regprocedure(r.name) is not null and md5(pg_get_functiondef(to_regprocedure(r.name))) = r.detail->>'md5' then
      null;                                                    -- already identical
    else
      begin execute r.ddl;                                     -- CREATE OR REPLACE with the saved text
      exception when invalid_function_definition or duplicate_function or feature_not_supported then
        execute 'drop function ' || r.name; execute r.ddl;     -- return type changed: drop and create
      end;
    end if;
    -- privileges exactly as saved: remove every grant (PUBLIC included), then grant the saved list
    execute format('revoke all on function %s from public', r.name);
    for x in select (aclexplode(p.proacl)).* from pg_proc p where p.oid = to_regprocedure(r.name) loop
      continue when x.grantee = (select proowner from pg_proc where oid = to_regprocedure(r.name));   -- owner keeps its rights
      execute format('revoke all on function %s from %s', r.name, case when x.grantee = 0 then 'public' else quote_ident(x.grantee::regrole::text) end);
    end loop;
      for x in select (aclexplode(('{' || (r.detail->>'acl') || '}')::aclitem[])).* loop
        if x.grantee <> (select proowner from pg_proc where oid = to_regprocedure(r.name)) then
          execute format('grant %s on function %s to %s', x.privilege_type, r.name, case when x.grantee = 0 then 'public' else quote_ident(x.grantee::regrole::text) end);
        end if;
      end loop;
  end loop;

  -- 2. tables ----------------------------------------------------------------------------------------------------
  for r in select name, detail from public.cmc_backup_oms_mnd_261130_snapshot where kind = 'table' loop
    if to_regclass('public.' || r.name) is null then continue; end if;   -- reported by verify
    select detail into cur from public.cmc_snapshot_state() where kind = 'table' and name = r.name;
    select string_agg(format('%I', a.attname), ',') into pk from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = ('public.' || r.name)::regclass and i.indisprimary;
    -- 2a. added columns: save values, then drop
    for col in select * from jsonb_array_elements(cur->'columns') loop
      if not exists (select 1 from jsonb_array_elements(r.detail->'columns') s where s->>0 = col->>0) then
        execute format('insert into public.cmc_backup_oms_mnd_261130_columns(table_name, column_name, row_key, value) select %L, %L, jsonb_build_array(%s), to_jsonb(%I) from public.%I where %I is not null',
                       r.name, col->>0, pk, col->>0, r.name, col->>0);
        execute format('alter table public.%I drop column %I cascade', r.name, col->>0);
      end if;
    end loop;
    -- 2b. column default / not null / identity / comment
    for col in select * from jsonb_array_elements(r.detail->'columns') loop
      execute format('alter table public.%I alter column %I %s', r.name, col->>0, case when (col->>2)::boolean then 'set not null' else 'drop not null' end);
      if coalesce(col->>4, '') = '' then
        if exists (select 1 from pg_attribute where attrelid = ('public.'||r.name)::regclass and attname = col->>0 and attidentity <> '') then
          execute format('alter table public.%I alter column %I drop identity', r.name, col->>0); end if;
        if col->>3 is null then execute format('alter table public.%I alter column %I drop default', r.name, col->>0);
        else execute format('alter table public.%I alter column %I set default %s', r.name, col->>0, col->>3); end if;
      else
        if exists (select 1 from pg_attribute where attrelid = ('public.'||r.name)::regclass and attname = col->>0 and attidentity = '') then
          execute format('alter table public.%I alter column %I drop default', r.name, col->>0);
          execute format('alter table public.%I alter column %I add generated %s as identity', r.name, col->>0, case col->>4 when 'a' then 'always' else 'by default' end);
        else
          execute format('alter table public.%I alter column %I set generated %s', r.name, col->>0, case col->>4 when 'a' then 'always' else 'by default' end);
        end if;
      end if;
      execute format('comment on column public.%I.%I is %L', r.name, col->>0, col->>5);
    end loop;
    -- 2c. constraints: drop the ones not in the snapshot or with another definition, add the missing ones
    for con in select * from jsonb_array_elements(coalesce((select detail from public.cmc_snapshot_state() where kind='table' and name=r.name)->'constraints', '[]')) loop
      if not exists (select 1 from jsonb_array_elements(coalesce(r.detail->'constraints','[]')) s where s->>0 = con->>0 and s->>1 = con->>1) then
        execute format('alter table public.%I drop constraint %I', r.name, con->>0);
      end if;
    end loop;
    for con in select * from jsonb_array_elements(coalesce(r.detail->'constraints','[]')) loop
      if not exists (select 1 from pg_constraint where conrelid = ('public.'||r.name)::regclass and conname = con->>0) then
        execute format('alter table public.%I add constraint %I %s%s', r.name, con->>0, regexp_replace(con->>1, ' NOT VALID$', ''),
                       case when (con->>2)::boolean then '' else ' not valid' end);
      elsif (con->>2)::boolean and not (select convalidated from pg_constraint where conrelid = ('public.'||r.name)::regclass and conname = con->>0) then
        execute format('alter table public.%I validate constraint %I', r.name, con->>0);
      end if;
    end loop;
    -- 2d. indexes (constraint indexes were handled above)
    for x in select i.indexrelid::regclass::text iname, pg_get_indexdef(i.indexrelid) idef from pg_index i
              where i.indrelid = ('public.'||r.name)::regclass and not exists (select 1 from pg_constraint where conindid = i.indexrelid) loop
      if not (r.detail->'indexes') ? x.idef then execute 'drop index ' || x.iname; end if;
    end loop;
    for d in select jsonb_array_elements_text(coalesce(r.detail->'indexes','[]')) loop
      if not exists (select 1 from pg_index where indrelid = ('public.'||r.name)::regclass and pg_get_indexdef(indexrelid) = d) then execute d; end if;
    end loop;
    -- 2e. row level security, comment, privileges
    execute format('alter table public.%I %s row level security', r.name, case when (r.detail->>'rls')::boolean then 'enable' else 'disable' end);
    execute format('comment on table public.%I is %L', r.name, r.detail->>'comment');
    execute format('revoke all on public.%I from public', r.name);
    for x in select distinct (aclexplode(c.relacl)).grantee g from pg_class c where c.oid = ('public.'||r.name)::regclass loop
      if x.g <> (select relowner from pg_class where oid = ('public.'||r.name)::regclass) then
        execute format('revoke all on public.%I from %s', r.name, case when x.g = 0 then 'public' else quote_ident(x.g::regrole::text) end);
      end if;
    end loop;
    if coalesce(r.detail->>'acl','') <> '' then
      for x in select (aclexplode(('{' || (r.detail->>'acl') || '}')::aclitem[])).* loop
        if x.grantee <> (select relowner from pg_class where oid = ('public.'||r.name)::regclass) then
          execute format('grant %s on public.%I to %s', x.privilege_type, r.name, case when x.grantee = 0 then 'public' else quote_ident(x.grantee::regrole::text) end);
        end if;
      end loop;
    end if;
  end loop;

  -- 3. proof ------------------------------------------------------------------------------------------------------
  select string_agg(kind || ' ' || name || ': ' || difference, E'\n') into d from public.cmc_snapshot_verify();
  if d is not null then raise exception E'Restore is not exact, nothing was changed:\n%', d; end if;
  raise notice 'CMC restore verified: every function, table, privilege and object list equals the snapshot of %',
    (select min(taken_at) from public.cmc_backup_oms_mnd_261130_snapshot);
end $$;
commit;
