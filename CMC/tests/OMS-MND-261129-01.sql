\set ON_ERROR_STOP 1
\pset tuples_only on
grant select on public.corporate_accounts to service_role;
insert into public.corporate_accounts(id, reference, status) values ('11111111-1111-1111-1111-111111111111','CORP-261127-AAAAA','active');
set role service_role;
select public.set_exam_price('university-cognitive-skills', 1200, 't') is not null;
select 'T1 ' || case when amount_cents = 1200 then 'PASS individual now' else 'FAIL' end from public.current_exam_price('university-cognitive-skills');
select 'T2a ' || case when (public.set_exam_price('university-cognitive-skills', 1500, 't', null, now() + interval '10 days')->>'scheduled')::boolean then 'PASS scheduled' else 'FAIL' end;
select 'T2b ' || case when amount_cents = 1200 then 'PASS current unchanged' else 'FAIL' end from public.current_exam_price('university-cognitive-skills');
select 'T3a ' || case when (public.set_exam_price('university-cognitive-skills', 1400, 't', null, now() + interval '5 days')->>'cancelled')::int = 1 then 'PASS later schedule cancelled' else 'FAIL' end;
select 'T3b ' || case when count(*) = 1 then 'PASS one open row' else 'FAIL ' || count(*) end from public.exam_prices where exam_tag='university-cognitive-skills' and valid_to is null;
select 'T3c ' || string_agg(amount_cents || ':' || to_char(valid_from,'MM-DD') || '>' || coalesce(to_char(valid_to,'MM-DD'),'open'), ' ' order by id) from public.exam_prices where exam_tag='university-cognitive-skills';
select public.set_corporate_price('11111111-1111-1111-1111-111111111111', 'university-cognitive-skills', 900, 't') is not null;
select 'T4 ' || case when amount_cents = 900 and source = 'company' then 'PASS company price wins' else 'FAIL' end from public.current_corporate_price('11111111-1111-1111-1111-111111111111', 'university-cognitive-skills');
select public.set_corporate_price('11111111-1111-1111-1111-111111111111', 'university-cognitive-skills', null, 't') is not null;
select 'T5 ' || case when amount_cents = 1200 and source = 'global' then 'PASS closed company price uses individual' else 'FAIL' end from public.current_corporate_price('11111111-1111-1111-1111-111111111111', 'university-cognitive-skills');
select 'T6 ' || case when (select count(*) from public.corporate_price_history) = 1 and (select count(*) from public.exam_price_history where exam_tag='university-cognitive-skills') >= 4 then 'PASS views split' else 'FAIL' end;
reset role;
