\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema vault;
create table vault.decrypted_secrets(name text, decrypted_secret text);
create schema net;
create table net.calls (url text, headers jsonb, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
returns bigint language sql as $$
  insert into net.calls values(url,headers,body);
  select 1::bigint;
$$;
create table public.exam_payments (
  id uuid primary key,
  test_id uuid not null,
  candidate_id uuid not null,
  paymob_order_id bigint not null unique,
  state text not null,
  report_emailed_at timestamptz
);
grant all on public.exam_payments to service_role;
create function public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text)
returns text language sql as $$
  update public.exam_payments set state=$6 where paymob_order_id=$2 returning state;
$$;

\ir ../supabase/migrations/20261217113424_exam_deliverables_queue.sql

insert into vault.decrypted_secrets values ('omsaze_exam_delivery_scheduler',repeat('a',64));
insert into omsaze_internal.exam_delivery_scheduler_auth values (sha256(convert_to(repeat('a',64),'UTF8')));
insert into public.exam_payments values
('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021',101,'ready',null),
('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000022',102,'ready',null);

do $$
begin
  if has_table_privilege('authenticated','public.exam_deliverables','SELECT')
     or has_function_privilege('anon','public.queue_exam_resend(uuid,uuid)','EXECUTE')
     or has_table_privilege('service_role','vault.decrypted_secrets','SELECT')
  then raise exception 'Private queue access was granted'; end if;
end $$;

set role service_role;
do $$
declare
  sitting uuid := '00000000-0000-4000-8000-000000000011';
  candidate uuid := '00000000-0000-4000-8000-000000000021';
  token text := repeat('a',64);
  job public.exam_deliverables;
  first_stamp timestamptz;
begin
  perform public.record_exam_payment_and_enqueue(1,101,1,1,'EGP','pending');
  if exists(select 1 from public.exam_deliverables) then raise exception 'Pending payment enqueued'; end if;
  perform public.record_exam_payment_and_enqueue(1,101,1,1,'EGP','paid');
  perform public.record_exam_payment_and_enqueue(1,101,1,1,'EGP','paid');
  if (select count(*) from public.exam_deliverables)<>1 then raise exception 'Webhook replay duplicated the row'; end if;
  if public.queue_exam_resend(sitting,candidate) then raise exception 'Pending may not resend'; end if;
  if exists(select 1 from public.claim_exam_deliverable(sitting,'render',repeat('b',64)))
    then raise exception 'Invalid scheduler token claimed an item'; end if;
  select * into job from public.claim_exam_deliverable(sitting,'render',token);
  if job.lease_id is null then raise exception 'No render lease'; end if;
  if exists(select 1 from public.claim_exam_deliverable(sitting,'render',token))
    then raise exception 'Duplicate render lease'; end if;
  update public.exam_deliverables set status='rendered',rendered_at=now(),attempts=0,lease_until=null,lease_id=null
    where sitting_id=sitting;
  select * into job from public.claim_exam_deliverable(sitting,'deliver',token);
  if job.lease_id is null or not public.finish_exam_mail(sitting,job.lease_id,'synthetic-one')
    then raise exception 'Delivery was not finalized'; end if;
  select report_emailed_at into first_stamp from public.exam_payments where test_id=sitting;
  if first_stamp is null then raise exception 'Payment stamp missing'; end if;
  if public.queue_exam_resend(sitting,'00000000-0000-4000-8000-000000000022')
    then raise exception 'Wrong account queued resend'; end if;
  if not public.queue_exam_resend(sitting,candidate) then raise exception 'Sent item failed resend'; end if;
  if public.queue_exam_resend(sitting,candidate) then raise exception 'Cooldown failed'; end if;
  select * into job from public.claim_exam_deliverable(sitting,'deliver',token);
  if job.lease_id is null or not public.finish_exam_mail(sitting,job.lease_id,'synthetic-resend')
    then raise exception 'Resend was not finalized'; end if;
  if public.queue_exam_resend(sitting,candidate) then raise exception 'Cooldown failed after send'; end if;
  if (select provider_message_id from public.exam_deliverables where sitting_id=sitting)<>'synthetic-one'
    or (select report_emailed_at from public.exam_payments where test_id=sitting) is distinct from first_stamp
    then raise exception 'Resend overwrote original delivery proof'; end if;
end $$;
reset role;

select public.record_exam_payment_and_enqueue(2,102,1,1,'EGP','paid');
select omsaze_internal.dispatch_exam_deliverables();
do $$
begin
  if (select count(*) from net.calls where url like '%/exam-render')<>1 then raise exception 'Pending row not dispatched'; end if;
  if (select count(*) from net.calls where url like '%/exam-deliver')<>0 then raise exception 'Unrendered row dispatched for delivery'; end if;
end $$;
select 'queue SQL regression passed' result;
