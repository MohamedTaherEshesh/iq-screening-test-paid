-- OMS-MND-261130-30 / OMS-DEV-093. Apply after 202611300012.
-- Expose original currency and exact minor-unit amounts to the authenticated
-- delivery screen without returning the underlying document payload.
begin;
create or replace function public.q2c_delivery_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', public.q2c_settings_get(),
    'email', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_email_outbox group by status) z),
    'erp', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.corporate_erp_outbox group by status) z),
    'email_items', coalesce((select jsonb_agg(to_jsonb(e) order by e.id desc) from (select id, kind, doc_no, to_email, status, attempts, next_attempt_at, sent_at, last_error, created_at
                    from public.corporate_email_outbox order by id desc limit 100) e), '[]'::jsonb),
    'erp_items', coalesce((select jsonb_agg(to_jsonb(e) order by e.id desc) from (select id, kind, doc_no, destination, status, attempts, next_attempt_at, sent_at, erp_ref, last_error, created_at,
                    case when kind in ('invoice','payment') then payload ->> 'currency' end as currency,
                    case kind when 'invoice' then payload ->> 'total_minor'
                              when 'payment' then payload ->> 'amount_minor' end as amount_minor
                    from public.corporate_erp_outbox order by id desc limit 100) e), '[]'::jsonb)) $$;

revoke all on function public.q2c_delivery_overview() from public, anon, authenticated;
grant execute on function public.q2c_delivery_overview() to service_role;
commit;
