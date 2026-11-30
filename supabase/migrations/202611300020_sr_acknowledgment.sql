-- OMS-MND-261130-35 = OMS-DEV-083: automatic, bilingual (EN + AR) acknowledgment email when a company submits a service request.
-- PROPOSED, not applied. Needs 202611300012 (email outbox + delivery worker). Apply after 202611300013.
-- How: an AFTER INSERT trigger on corporate_service_requests queues one 'request_received' email per request in the existing
-- corporate_email_outbox (unique kind + doc_no = one email per request, never two). The corporate-q2c delivery worker sends it on
-- its next run (every 15 minutes, or "Send now" on the admin page) with the same retry / dead-letter / audit rules as quotations.
-- The trigger never blocks a request: if the company has no usable email the request is saved and nothing is queued.
-- Requests submitted before this change are not mailed retroactively.
begin;
alter table public.corporate_email_outbox drop constraint if exists corporate_email_outbox_kind_check;
alter table public.corporate_email_outbox add constraint corporate_email_outbox_kind_check
  check (kind in ('quotation_sent','invoice_issued','request_received'));

create or replace function public.q2c_email_enqueue_request() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.corporate_accounts; addr text;
begin
  select * into c from public.corporate_accounts where id = new.company_id;
  addr := lower(btrim(c.email));
  if addr is null or addr !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    perform public.q2c_log('email', new.reference, 'not_queued', jsonb_build_object('kind', 'request_received', 'reason', 'company has no usable email'), 'system');
    return new;
  end if;
  insert into public.corporate_email_outbox (kind, doc_no, company_id, to_email, language)
  values ('request_received', new.reference, new.company_id, addr, coalesce(c.language, 'en'))
  on conflict (kind, doc_no) do nothing;
  perform public.q2c_log('request', new.reference, 'acknowledgment_queued', jsonb_build_object('kind', 'request_received', 'to', addr), 'system');
  return new;
end $$;
drop trigger if exists q2c_email_on_request on public.corporate_service_requests;
create trigger q2c_email_on_request after insert on public.corporate_service_requests
  for each row execute function public.q2c_email_enqueue_request();

-- What the acknowledgment says. Read at send time, so the lines (inserted after the request row) are complete.
create or replace function public.q2c_request_ack_doc(p_ref text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference', r.reference, 'created_at', r.created_at, 'year', r.request_year, 'status', r.status, 'total', r.total_qty, 'notes', r.notes,
    'company', c.company_name, 'service_en', s.name_en, 'service_ar', s.name_ar,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('code', l.item_code, 'qty', l.quantity,
                         'name_en', coalesce(it ->> 'name_en', l.item_code), 'name_ar', coalesce(it ->> 'name_ar', l.item_code)) order by l.item_code)
                         from public.corporate_service_request_lines l
                         left join lateral (select x from jsonb_array_elements(s.items) x where x ->> 'code' = l.item_code limit 1) j(it) on true
                        where l.request_id = r.id and l.quantity > 0), '[]'::jsonb))
    from public.corporate_service_requests r
    join public.corporate_accounts c on c.id = r.company_id
    join public.corporate_service_catalog s on s.code = r.service_code
   where r.reference = p_ref $$;

do $$ declare f text; begin
  foreach f in array array['q2c_email_enqueue_request()','q2c_request_ack_doc(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
do $$ begin raise notice 'OMS-MND-261130-35 service request acknowledgment (202611300020) applied'; end $$;
commit;
