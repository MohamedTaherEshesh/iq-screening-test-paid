begin;

create table public.exam_deliverables (
  id uuid primary key default gen_random_uuid(),
  sitting_id uuid not null unique references public.university_challenge_sessions(id),
  payment_id uuid not null unique references public.exam_payments(id),
  certificate_path text,
  report_path text,
  status text not null default 'pending' check (status in ('pending','rendered','sent','failed')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  last_error text,
  created_at timestamptz not null default now(),
  rendered_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  lease uuid,
  lease_until timestamptz,
  send_started_at timestamptz,
  mail_request jsonb,
  check ((certificate_path is null) = (report_path is null)),
  check (status not in ('rendered','sent') or rendered_at is not null),
  check (status <> 'sent' or (sent_at is not null and provider_message_id is not null))
);
alter table public.exam_deliverables enable row level security;
revoke all on public.exam_deliverables from public, anon, authenticated;
grant select, update on public.exam_deliverables to service_role;
create index exam_deliverables_retry_idx on public.exam_deliverables (created_at)
  where status in ('pending','rendered','failed');

insert into storage.buckets (id, name, public)
values ('exam-deliverables', 'exam-deliverables', false);

-- Disallow client access even if the project has broader Storage policies.
create policy exam_deliverables_no_client_access on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'exam-deliverables')
  with check (bucket_id <> 'exam-deliverables');

create function public.record_exam_payment_and_enqueue(
  p_txn bigint, p_order bigint, p_integration bigint, p_amount integer, p_currency text, p_outcome text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare payment_state text; sitting uuid;
begin
  payment_state := public.record_exam_payment_event(p_txn, p_order, p_integration, p_amount, p_currency, p_outcome);
  if payment_state = 'paid' and p_outcome = 'paid' then
    insert into public.exam_deliverables (sitting_id, payment_id)
      select p.test_id, p.id from public.exam_payments p
      where p.paymob_order_id = p_order and p.state = 'paid' and p.report_emailed_at is null
      on conflict (sitting_id) do nothing returning sitting_id into sitting;
  end if;
  return jsonb_build_object('state', payment_state, 'sitting_id', sitting);
end;
$$;

-- The sender can suppress retries after an ambiguous provider response outlives
-- Resend's 24-hour idempotency window. An operator must reconcile that case.
create function public.claim_exam_deliverable(p_sitting uuid, p_stage text)
returns setof public.exam_deliverables language sql security invoker set search_path = '' as $$
  update public.exam_deliverables d
  set lease = gen_random_uuid(), lease_until = now() + interval '4 minutes',
      attempts = attempts + case when p_stage = 'render' or send_started_at is not null then 1 else 0 end,
      status = case when p_stage = 'render' then 'pending' else 'rendered' end,
      last_error = null,
      send_started_at = case when p_stage = 'send' then coalesce(send_started_at, now()) else send_started_at end
  where d.sitting_id = p_sitting and d.status <> 'sent'
    and (d.lease_until is null or d.lease_until <= now())
    and exists (select 1 from public.exam_payments p
      where p.id = d.payment_id and p.test_id = d.sitting_id and p.state = 'paid' and p.report_emailed_at is null)
    and ((p_stage = 'render' and d.report_path is null and d.attempts < 3)
      or (p_stage = 'send' and d.report_path is not null and
        (d.send_started_at is null or (d.attempts < 3 and d.send_started_at > now() - interval '23 hours'))))
  returning d.*;
$$;

create function public.finish_exam_deliverable(p_sitting uuid, p_lease uuid, p_provider_id text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare paid_id uuid; finished timestamptz := clock_timestamp();
begin
  update public.exam_deliverables
    set status = 'sent', sent_at = finished, provider_message_id = p_provider_id,
      lease = null, lease_until = null, mail_request = null, last_error = null
    where sitting_id = p_sitting and lease = p_lease and status = 'rendered'
      and p_provider_id is not null and length(btrim(p_provider_id)) > 0
    returning payment_id into paid_id;
  if paid_id is null then return false; end if;
  update public.exam_payments set report_emailed_at = finished where id = paid_id and state = 'paid';
  if not found then raise exception 'Delivery payment is not paid'; end if;
  return true;
end;
$$;

revoke execute on function public.record_exam_payment_and_enqueue(bigint,bigint,bigint,integer,text,text),
  public.claim_exam_deliverable(uuid,text), public.finish_exam_deliverable(uuid,uuid,text)
  from public, anon, authenticated;
grant insert on public.exam_deliverables to service_role;
grant execute on function public.record_exam_payment_and_enqueue(bigint,bigint,bigint,integer,text,text),
  public.claim_exam_deliverable(uuid,text), public.finish_exam_deliverable(uuid,uuid,text) to service_role;

create function public.retry_exam_deliverables()
returns void language plpgsql security definer set search_path = '' as $$
declare cfg record; job record;
begin
  select
    max(decrypted_secret) filter (where name = 'exam_delivery_staging_url') as url,
    max(decrypted_secret) filter (where name = 'exam_delivery_worker_secret') as secret
  into cfg from vault.decrypted_secrets
  where name in ('exam_delivery_staging_url', 'exam_delivery_worker_secret');
  if cfg.url is distinct from 'https://cbklbucvidcutshhmwjy.supabase.co'
    or coalesce(length(cfg.secret), 0) < 32 then return; end if;
  update public.exam_deliverables set status = 'failed', lease = null, lease_until = null,
      last_error = coalesce(last_error, 'retry_limit_or_provider_window')
    where status <> 'sent' and (lease_until is null or lease_until <= now())
      and ((attempts >= 3 and (report_path is null or send_started_at is not null)) or
        send_started_at <= now() - interval '23 hours');
  for job in select sitting_id, report_path
    from public.exam_deliverables
    where status in ('pending','rendered','failed') and created_at < now() - interval '2 minutes'
      and (lease_until is null or lease_until <= now())
      and (attempts < 3 or (report_path is not null and send_started_at is null))
      and (send_started_at is null or send_started_at > now() - interval '23 hours')
    order by created_at limit 25
  loop
    perform net.http_post(
      url := cfg.url || '/functions/v1/' || case when job.report_path is null then 'exam-render' else 'exam-deliver' end,
      headers := jsonb_build_object('content-type','application/json','x-exam-delivery-secret',cfg.secret),
      body := jsonb_build_object('sitting_id',job.sitting_id), timeout_milliseconds := 300000
    );
  end loop;
end;
$$;
revoke execute on function public.retry_exam_deliverables() from public, anon, authenticated;
select cron.schedule('retry-exam-deliverables', '*/5 * * * *', 'select public.retry_exam_deliverables()');

notify pgrst, 'reload schema';
commit;
