-- OMS-ERP-261201-01 database test. Run on a DISPOSABLE database after the 4 recovered erp files + 202612010001.
-- Every check prints PASS/FAIL; the runner fails on any FAIL or error.
\set ON_ERROR_STOP 1
create temp table r (n serial, name text, ok boolean, detail text);
grant all on r to service_role; grant usage on sequence r_n_seq to service_role;

-- T1 browser roles are locked out, service_role is in
insert into r(name, ok, detail) select 'T1 anon/authenticated have no erp access and cannot call erp_* functions',
  not has_schema_privilege('anon','erp','USAGE') and not has_schema_privilege('authenticated','erp','USAGE')
  and not has_function_privilege('anon','public.erp_post_journal(jsonb,uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.erp_post_journal(jsonb,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.erp_trial_balance(date,date,text)','EXECUTE'), null;
insert into r(name, ok, detail) select 'T2 service_role can use erp and call the posting API',
  has_schema_privilege('service_role','erp','USAGE') and has_table_privilege('service_role','erp.journal_entry','INSERT')
  and has_function_privilege('service_role','public.erp_post_journal(jsonb,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.erp_reverse_journal(text,text,date,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.erp_trial_balance(date,date,text)','EXECUTE'), null;
insert into r(name, ok, detail) select 'T3 seeds intact (18 GL, 10 products, 6 profit centres, 7 cost centres, 7 BUs)',
  (select count(*) from erp.gl_account) = 18 and (select count(*) from erp.product) = 10 and (select count(*) from erp.profit_center) = 6
  and (select count(*) from erp.cost_center) = 7 and (select count(*) from erp.business_unit) = 7, null;

set role service_role;
-- T4 individual MindProof sale paid by Paymob: Dr Paymob clearing / Cr deferred revenue
do $$ declare j jsonb; src uuid := '00000000-0000-0000-0000-00000000a001'; begin
  j := public.erp_post_journal(jsonb_build_object('posting_date','2026-12-01','source_type','EXAM_PAYMENT','source_id',src,
       'description','MindProof University Reasoning paid (Paymob)','lines', jsonb_build_array(
         jsonb_build_object('gl_code','112100','debit',750),
         jsonb_build_object('gl_code','221000','credit',750,'profit_center_code','PC-300','product_code','MP-UN-R'))));
  insert into r(name, ok, detail) values ('T4 balanced journal posts with number JE-2026-000001',
    j ->> 'journal_number' = 'JE-2026-000001' and not (j ->> 'duplicate')::boolean
    and (select status from erp.journal_entry where id = (j ->> 'journal_id')::uuid) = 'POSTED', j::text);
  -- T5 same source again (webhook retry) = same journal, no second posting
  j := public.erp_post_journal(jsonb_build_object('posting_date','2026-12-01','source_type','EXAM_PAYMENT','source_id',src,
       'description','retry','lines', jsonb_build_array(jsonb_build_object('gl_code','112100','debit',750), jsonb_build_object('gl_code','221000','credit',750))));
  insert into r(name, ok, detail) values ('T5 retried source returns the same journal (duplicate=true), one journal stored',
    (j ->> 'duplicate')::boolean and j ->> 'journal_number' = 'JE-2026-000001'
    and (select count(*) from erp.journal_entry where source_id = src) = 1, j::text);
end $$;

-- T6..T12 refusals
create or replace function pg_temp.refuses(p jsonb, expect text) returns boolean language plpgsql as $$
begin perform public.erp_post_journal(p); return false;
exception when others then return sqlerrm ilike '%' || expect || '%'; end $$;
insert into r(name, ok, detail) select 'T6 unbalanced journal refused (Codex balance trigger)', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"111000","debit":100},{"gl_code":"113000","credit":90}]}', 'not balanced'), null;
insert into r(name, ok, detail) select 'T7 group account 430000 refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"111000","debit":10},{"gl_code":"430000","credit":10,"profit_center_code":"PC-300"}]}', 'group account'), null;
insert into r(name, ok, detail) select 'T8 unknown GL refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"999999","debit":10},{"gl_code":"111000","credit":10}]}', 'unknown or inactive GL'), null;
insert into r(name, ok, detail) select 'T9 revenue line without profit centre refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"113000","debit":10},{"gl_code":"431003","credit":10}]}', 'need a profit centre'), null;
insert into r(name, ok, detail) select 'T10 expense line without cost centre refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"611200","debit":10},{"gl_code":"112100","credit":10}]}', 'need a cost centre'), null;
insert into r(name, ok, detail) select 'T11 line with both debit and credit refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"111000","debit":10,"credit":10},{"gl_code":"113000","credit":10}]}', 'exactly one'), null;
insert into r(name, ok, detail) select 'T12 profit centre outside the stated business unit refused', pg_temp.refuses(
  '{"source_type":"T","description":"x","lines":[{"gl_code":"113000","debit":10},{"gl_code":"431003","credit":10,"profit_center_code":"PC-100","business_unit":"MINDPROOF_ASSESSMENT"}]}', 'not in business unit'), null;
insert into r(name, ok, detail) select 'T13 refused journals leave no rows and no number gap in stored journals',
  (select count(*) from erp.journal_entry) = 1 and (select count(*) from erp.journal_line) = 2, null;

-- T14 revenue recognition on report delivery + gateway fee with cost centre; BU derived from profit/cost centre
do $$ declare j jsonb; begin
  j := public.erp_post_journal('{"posting_date":"2026-12-02","source_type":"EXAM_DELIVERED","source_id":"00000000-0000-0000-0000-00000000a002",
    "description":"Report delivered: recognise revenue","lines":[{"gl_code":"221000","debit":750,"profit_center_code":"PC-300"},
    {"gl_code":"431003","credit":750,"profit_center_code":"PC-300","product_code":"MP-UN-R"}]}');
  j := public.erp_post_journal('{"posting_date":"2026-12-02","source_type":"PAYMOB_SETTLEMENT","source_id":"00000000-0000-0000-0000-00000000a003",
    "description":"Paymob settlement less fee","lines":[{"gl_code":"111000","debit":727.50},{"gl_code":"611200","debit":22.50,"cost_center_code":"CC-300"},
    {"gl_code":"112100","credit":750}]}');
  insert into r(name, ok, detail) values ('T14 delivery and settlement journals post; BU derived = MINDPROOF_ASSESSMENT on PC/CC lines',
    (select count(*) from erp.journal_entry where status='POSTED') = 3
    and not exists (select 1 from erp.journal_line where (profit_center_code is not null or cost_center_code is not null) and business_unit is distinct from 'MINDPROOF_ASSESSMENT'), null);
end $$;

-- T15 posted journal immutable (Codex trigger), even for service_role
do $$ begin
  begin update erp.journal_line set debit = 1 where gl_code = '112100' and debit > 0;
    insert into r(name, ok) values ('T15 posted lines cannot be changed', false);
  exception when others then insert into r(name, ok, detail) values ('T15 posted lines cannot be changed', sqlerrm ilike '%immutable%', sqlerrm); end;
end $$;

-- T16 reversal
do $$ declare j jsonb; ok boolean; begin
  j := public.erp_reverse_journal('JE-2026-000001', 'Paymob refund test', '2026-12-03');
  insert into r(name, ok, detail) values ('T16 reversal posts a mirror journal; original stays POSTED',
    j ->> 'journal_number' = 'JE-2026-000004'
    and (select status from erp.journal_entry where journal_number = 'JE-2026-000001') = 'POSTED'
    and (select sum(debit) from erp.journal_line jl join erp.journal_entry je on je.id = jl.journal_entry_id where je.journal_number='JE-2026-000004' and gl_code='221000') = 750, j::text);
  begin perform public.erp_reverse_journal('JE-2026-000001', 'again'); ok := false;
  exception when others then ok := sqlerrm ilike '%already reversed%'; end;
  insert into r(name, ok) values ('T17 second reversal refused', ok);
  begin perform public.erp_reverse_journal('JE-2026-000004', 'reverse the reversal'); ok := false;
  exception when others then ok := sqlerrm ilike '%cannot be reversed%'; end;
  insert into r(name, ok) values ('T18 reversing a reversal refused', ok);
  begin perform public.erp_reverse_journal('JE-2026-000002', ' '); ok := false;
  exception when others then ok := sqlerrm ilike '%needs a reason%'; end;
  insert into r(name, ok) values ('T19 reversal without reason refused', ok);
end $$;

-- T20 trial balance
do $$ declare tb jsonb; tb_bu jsonb; begin
  tb := public.erp_trial_balance('2026-12-01', '2026-12-31');
  tb_bu := public.erp_trial_balance('2026-12-02', '2026-12-31', 'MINDPROOF_ASSESSMENT');
  insert into r(name, ok, detail) values ('T20 trial balance balances; bank 727.50, revenue 750 credit, clearing 750 credit after reversal',
    (tb ->> 'balanced')::boolean and (tb ->> 'total_debit')::numeric = 3000
    and (select (a ->> 'closing')::numeric from jsonb_array_elements(tb -> 'accounts') a where a ->> 'gl_code' = '111000') = 727.50
    and (select (a ->> 'closing')::numeric from jsonb_array_elements(tb -> 'accounts') a where a ->> 'gl_code' = '431003') = -750
    and (select (a ->> 'closing')::numeric from jsonb_array_elements(tb -> 'accounts') a where a ->> 'gl_code' = '112100') = -750, tb::text);
  insert into r(name, ok, detail) values ('T21 trial balance from 2 Dec carries 1 Dec as opening balance',
    (select (a ->> 'opening')::numeric from jsonb_array_elements(tb_bu -> 'accounts') a where a ->> 'gl_code' = '221000') = -750, tb_bu::text);
end $$;
reset role;

-- T22 concurrency-safe numbering: numbers are unique and gap-free across committed journals
insert into r(name, ok, detail) select 'T22 journal numbers unique and sequential',
  (select array_agg(journal_number order by journal_number) from erp.journal_entry)
  = array['JE-2026-000001','JE-2026-000002','JE-2026-000003','JE-2026-000004'], null;

select format('%s %s%s', case when ok then 'PASS' else 'FAIL' end, name, case when ok then '' else ' :: ' || coalesce(detail,'') end) from r order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from r \gset
\echo RESULT :passed passed, :failed failed
select :failed = 0 as all_ok \gset
\if :all_ok
\else
  \echo FAILED
  select 1/0;
\endif
