create schema if not exists omsaze_internal;
revoke all on schema omsaze_internal from public, anon, authenticated;
grant usage on schema omsaze_internal to service_role;
create table omsaze_internal.exam_delivery_scheduler_auth (token_hash bytea primary key);
alter table omsaze_internal.exam_delivery_scheduler_auth enable row level security;
grant select on omsaze_internal.exam_delivery_scheduler_auth to service_role;

create table public.exam_deliverables (
  sitting_id uuid primary key,
  payment_id uuid not null unique references public.exam_payments(id),
  status text not null default 'pending' check (status in ('pending','rendered','failed','sent')),
  created_at timestamptz not null default now(),
  rendered_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  attempts integer not null default 0 check (attempts between 0 and 3),
  payload jsonb,
  lease_id uuid,
  lease_until timestamptz,
  smtp_started boolean not null default false,
  resend_requested_at timestamptz,
  resend_completed_at timestamptz,
  last_error text
);
alter table public.exam_deliverables enable row level security;
revoke all on public.exam_deliverables from public, anon, authenticated;
grant select, insert, update on public.exam_deliverables to service_role;

create index exam_deliverables_work_idx on public.exam_deliverables (created_at)
  where status <> 'sent' or resend_requested_at is not null;

-- A failed insert rolls back the payment transition so Paymob can retry it.
create function public.record_exam_payment_and_enqueue(
  p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text
) returns text language plpgsql set search_path = '' as $$
declare
  v_state text;
begin
  v_state := public.record_exam_payment_event(p_txn,p_order,p_integration,p_amount,p_currency,p_outcome);
  if v_state = 'paid' and p_outcome = 'paid' then
    insert into public.exam_deliverables (sitting_id,payment_id)
    select test_id,id from public.exam_payments
    where paymob_order_id=p_order and state='paid' and report_emailed_at is null
    on conflict (sitting_id) do nothing;
  end if;
  return v_state;
end;
$$;

create function public.claim_exam_deliverable(p_sitting uuid, p_phase text, p_token text)
returns setof public.exam_deliverables language sql set search_path = '' as $$
  update public.exam_deliverables d
  set lease_id=gen_random_uuid(), lease_until=now()+interval '3 minutes',
      attempts=d.attempts+1
  from public.exam_payments p
  where d.sitting_id=p_sitting and p.id=d.payment_id and p.state='paid'
    and length(p_token)=64
    and exists (select 1 from omsaze_internal.exam_delivery_scheduler_auth a
                where a.token_hash=sha256(convert_to(p_token,'UTF8')))
    and (d.lease_until is null or d.lease_until<=now())
    and not d.smtp_started and d.attempts<3
    and (
      (p_phase='render' and d.status in ('pending','failed') and d.rendered_at is null)
      or
      (p_phase='deliver' and (
        (d.status in ('rendered','failed') and d.rendered_at is not null)
        or (d.status='sent' and d.resend_requested_at>d.resend_completed_at)
        or (d.status='sent' and d.resend_requested_at is not null and d.resend_completed_at is null)
      ))
    )
  returning d.*;
$$;

create function public.finish_exam_mail(p_sitting uuid, p_lease uuid, p_message_id text)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_payment uuid;
  v_sent_at timestamptz;
begin
  update public.exam_deliverables
  set status='sent', sent_at=coalesce(sent_at,now()),
      provider_message_id=coalesce(provider_message_id,p_message_id),
      resend_completed_at=case when status='sent' then now() else resend_completed_at end,
      attempts=0, lease_id=null, lease_until=null, smtp_started=false, last_error=null
  where sitting_id=p_sitting and lease_id=p_lease and p_message_id<>''
  returning payment_id,sent_at into v_payment,v_sent_at;
  if not found then return false; end if;

  update public.exam_payments set report_emailed_at=v_sent_at
    where id=v_payment and report_emailed_at is null;
  return true;
end;
$$;

create function public.queue_exam_resend(p_sitting uuid, p_candidate uuid)
returns boolean language sql set search_path = '' as $$
  with queued as (
    update public.exam_deliverables d
    set resend_requested_at=now(), attempts=0, last_error=null
    from public.exam_payments p
    where d.sitting_id=p_sitting and d.payment_id=p.id
      and p.candidate_id=p_candidate and p.state='paid' and d.status='sent'
      and (d.lease_until is null or d.lease_until<=now())
      and not d.smtp_started
      and (d.resend_requested_at is null or (
        d.resend_requested_at<=now()-interval '10 minutes'
        and (d.resend_completed_at>=d.resend_requested_at or d.attempts>=3)
      ))
    returning d.sitting_id
  ) select exists(select 1 from queued);
$$;

revoke all on function public.record_exam_payment_and_enqueue(bigint,bigint,bigint,integer,text,text),
  public.claim_exam_deliverable(uuid,text,text), public.finish_exam_mail(uuid,uuid,text),
  public.queue_exam_resend(uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_exam_payment_and_enqueue(bigint,bigint,bigint,integer,text,text),
  public.claim_exam_deliverable(uuid,text,text), public.finish_exam_mail(uuid,uuid,text),
  public.queue_exam_resend(uuid,uuid) to service_role;

create function omsaze_internal.dispatch_exam_deliverables()
returns void language plpgsql set search_path = '' as $$
declare
  v_token text;
  v_phase text;
  v_job record;
begin
  select decrypted_secret into v_token from vault.decrypted_secrets
    where name='omsaze_exam_delivery_scheduler';
  if v_token is null then raise exception 'Exam scheduler token is missing'; end if;

  -- An interrupted final attempt is visible to operations as failed.
  update public.exam_deliverables set status=case when sent_at is null then 'failed' else 'sent' end,
    attempts=3,last_error='Worker lease expired',lease_id=null,lease_until=null
  where lease_until<=now() and (attempts=3 or smtp_started);

  foreach v_phase in array array['render','deliver'] loop
    for v_job in
      select d.sitting_id from public.exam_deliverables d
      join public.exam_payments p on p.id=d.payment_id and p.state='paid'
      where (d.lease_until is null or d.lease_until<=now()) and not d.smtp_started and d.attempts<3
      and (
        (v_phase='render' and d.status in ('pending','failed') and d.rendered_at is null)
        or (v_phase='deliver' and (
          (d.status in ('rendered','failed') and d.rendered_at is not null)
          or (d.status='sent' and d.resend_requested_at is not null and
              (d.resend_completed_at is null or d.resend_completed_at<d.resend_requested_at))
        ))
      )
      order by d.created_at,d.sitting_id limit 20
    loop
      perform net.http_post(
        url := 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/exam-' || v_phase,
        headers := jsonb_build_object('content-type','application/json','authorization','Bearer '||v_token),
        body := jsonb_build_object('sittingId',v_job.sitting_id),
        timeout_milliseconds := 90000
      );
    end loop;
  end loop;
end;
$$;
revoke all on function omsaze_internal.dispatch_exam_deliverables() from public, anon, authenticated;
