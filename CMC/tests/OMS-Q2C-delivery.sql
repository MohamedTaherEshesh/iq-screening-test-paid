-- Q2C round 2 (202611300012): quotation/invoice emails, retry and dead letter, ERP destinations, settings, audit.
-- DISPOSABLE PostgreSQL only. Run after 202611300010 + 202611300012 on the chain built by CMC/tests/OMS-DEV-084-100-q2c.sh.
\set ON_ERROR_STOP 1
create temp table ctx (k text primary key, v text);
create or replace function pg_temp.ctx(k text) returns text language sql as $$ select v from ctx where ctx.k = $1 $$;
create or replace function pg_temp.put(k text, v text) returns void language sql as $$ insert into ctx values ($1, $2) on conflict (k) do update set v = excluded.v $$;
create or replace function pg_temp.fails(sql text, expect text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then
  if sqlerrm !~* expect then raise notice 'unexpected error for [%]: %', left(sql, 80), sqlerrm; return false; end if; return true; end $$;

do $$
declare r jsonb; cid uuid; code text; tok text; ref text; qno text;
begin
  r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', 'Mail Test Co', 'country', 'EG', 'contact_name', 'Mail Person',
        'email', 'mail@t31.example', 'phone', '+20 1000000001', 'consent', 'yes', 'language', 'ar'));
  ref := r ->> 'reference';
  select id into cid from public.corporate_accounts where reference = ref;
  update public.corporate_accounts set status = 'active', billing_email = 'AP@T31.example', tax_no = '1', address = 'x' where id = cid;
  code := public.corporate_request_code(ref, 'mail@t31.example') ->> 'code';
  tok := public.corporate_verify_code(ref, 'mail@t31.example', code) ->> 'token';
  perform pg_temp.put('tok', tok);
  r := public.corporate_request_service(tok, '{"service":"assessment","lines":{"mindproof_manager":4}}');
  perform pg_temp.put('req', r ->> 'reference');
  qno := public.q2c_quote_create(r ->> 'reference', '{}', 'admin') ->> 'quote_no';
  perform pg_temp.put('qno', qno);
  raise notice 'SETUP company (Arabic, billing AP@T31.example), request %, draft %', r ->> 'reference', qno;
end $$;

-- ------------------------------------------------------------ E1 quotation email is queued on send, once
do $$
declare e public.corporate_email_outbox; n int;
begin
  select count(*) into n from public.corporate_email_outbox where quote_no = pg_temp.ctx('qno');
  assert n = 0, 'E1-1 a draft is not mailed';
  perform public.q2c_quote_send(pg_temp.ctx('qno'), 'admin');
  select * into e from public.corporate_email_outbox where quote_no = pg_temp.ctx('qno');
  assert e.kind = 'quotation_sent' and e.doc_no = pg_temp.ctx('qno') || '-R1' and e.status = 'queued', 'E1-2 sending the quotation queues one email';
  assert e.to_email = 'ap@t31.example' and e.language = 'ar', 'E1-3 goes to the billing email (lower case) in the company language';
  assert exists (select 1 from public.corporate_q2c_audit where entity = 'email' and entity_no = e.doc_no and action = 'queued'), 'E1-4 queueing is audited';
  raise notice 'PASS E1 quotation email queued on send (4 checks)';
end $$;

-- ------------------------------------------------------------ E2 retry with back-off, then dead, then admin requeue
do $$
declare c public.corporate_email_outbox; d jsonb; i int; id0 bigint;
begin
  select id into id0 from public.corporate_email_outbox where quote_no = pg_temp.ctx('qno');
  select * into c from public.q2c_email_claim(10) where id = id0;
  assert c.status = 'sending' and c.attempts = 1, 'E2-1 worker claims the email';
  assert (select count(*) from public.q2c_email_claim(10) where id = id0) = 0, 'E2-2 a claimed email is not claimed twice';
  d := public.q2c_email_done(id0, false, null, 'HTTP 503');
  assert d ->> 'status' = 'failed' and (d ->> 'next_attempt_at')::timestamptz > clock_timestamp() + interval '4 minutes', 'E2-3 temporary failure -> retry in 5 minutes';
  assert (select count(*) from public.q2c_email_claim(10) where id = id0) = 0, 'E2-4 not retried before its time';
  for i in 2..5 loop
    update public.corporate_email_outbox set next_attempt_at = clock_timestamp() - interval '1 second' where id = id0;
    perform 1 from public.q2c_email_claim(10) where id = id0;
    d := public.q2c_email_done(id0, false, null, 'HTTP 503');
  end loop;
  assert d ->> 'status' = 'dead' and (d ->> 'attempts')::int = 5, 'E2-5 after 5 attempts the email is dead (no endless retry)';
  assert (select count(*) from public.corporate_q2c_audit where entity = 'email' and entity_no = d ->> 'doc_no' and action = 'retry_scheduled') = 4
     and exists (select 1 from public.corporate_q2c_audit where entity = 'email' and entity_no = d ->> 'doc_no' and action = 'gave_up'), 'E2-6 every failure and the give-up are audited';
  update public.corporate_email_outbox set next_attempt_at = clock_timestamp() - interval '1 second' where id = id0;
  assert (select count(*) from public.q2c_email_claim(10) where id = id0) = 0, 'E2-7 a dead email is never claimed';
  assert pg_temp.fails(format('select public.q2c_email_requeue(%s, ''admin'', ''not-an-email'')', id0), 'not valid'), 'E2-8 requeue checks a corrected address';
  d := public.q2c_email_requeue(id0, 'admin@omsaze', 'finance@t31.example');
  assert d ->> 'status' = 'queued' and (d ->> 'attempts')::int = 0 and d ->> 'to_email' = 'finance@t31.example', 'E2-9 admin requeue with a corrected address';
  perform 1 from public.q2c_email_claim(10) where id = id0;
  d := public.q2c_email_done(id0, true, 'resend-123', null);
  assert d ->> 'status' = 'sent' and d ->> 'provider_id' = 'resend-123', 'E2-10 successful send stores the provider id';
  assert pg_temp.fails(format('select public.q2c_email_done(%s, true, ''x'', null)', id0), 'not being sent'), 'E2-11 a finished email cannot be finished twice';
  raise notice 'PASS E2 back-off, dead letter after 5, audited, admin requeue (11 checks)';
end $$;

-- ------------------------------------------------------------ E3 permanent refusal goes dead at once; stale documents are cancelled
do $$
declare d jsonb; id1 bigint; q2 text;
begin
  q2 := public.q2c_quote_revise(pg_temp.ctx('qno'), '{"reason":"new discount","lines":{"mindproof_manager":{"discount_percent":5}}}', 'admin') ->> 'quote_no';
  perform public.q2c_quote_send(pg_temp.ctx('qno'), 'admin');
  select id into id1 from public.corporate_email_outbox where doc_no = pg_temp.ctx('qno') || '-R2';
  assert id1 is not null, 'E3-1 the new revision is mailed too';
  perform 1 from public.q2c_email_claim(10) where id = id1;
  d := public.q2c_email_done(id1, false, null, 'HTTP 422 invalid to address', true);
  assert d ->> 'status' = 'dead' and (d ->> 'attempts')::int = 1, 'E3-2 permanent refusal -> dead after 1 attempt';
  -- an email queued for R2 is cancelled when R2 is withdrawn
  perform public.q2c_email_requeue(id1, 'admin', null);
  perform public.q2c_quote_withdraw(pg_temp.ctx('qno'), 'admin', 'test');
  perform 1 from public.q2c_email_claim(10);
  assert (select status from public.corporate_email_outbox where id = id1) = 'cancelled', 'E3-3 a withdrawn quotation is not mailed';
  raise notice 'PASS E3 permanent refusal and stale-document cancel (3 checks)';
end $$;

-- ------------------------------------------------------------ E4 invoice email + ERP internal destination (OMSAZE ERP foundation)
do $$
declare r jsonb; qno text; inv text; e public.corporate_email_outbox; o public.corporate_erp_outbox; ref text; req text;
begin
  req := (public.corporate_request_service(pg_temp.ctx('tok'), '{"service":"assessment","lines":{"mindproof_manager":3}}')) ->> 'reference';
  qno := public.q2c_quote_create(req, '{}', 'admin') ->> 'quote_no';
  perform public.q2c_quote_send(qno, 'admin');
  r := public.corporate_quote_accept(pg_temp.ctx('tok'), qno, 1, 'Signer', '');
  inv := public.q2c_invoice_issue(qno, 'admin', 'PO waived for test') ->> 'invoice_no';
  select * into e from public.corporate_email_outbox where invoice_no = inv;
  assert e.kind = 'invoice_issued' and e.to_email = 'ap@t31.example' and e.status = 'queued', 'E4-1 issuing an invoice queues the invoice email';
  assert (public.q2c_settings_get() ->> 'erp_mode') = 'internal', 'E4-2 default ERP destination is the internal OMSAZE ERP foundation';
  select * into o from public.q2c_erp_claim(50) x where x.doc_no = inv;
  assert o.destination = 'internal', 'E4-3 claim records the destination';
  ref := public.q2c_erp_post_internal(o.id);
  assert ref = 'OMSAZE:' || req || ':' || inv, 'E4-4 internal post returns the request reference';
  perform public.q2c_erp_done(o.id, true, ref, null);
  r := public.q2c_invoice_record_payment(inv, (select total_minor from public.corporate_invoices where invoice_no = inv), 'bank_transfer', 'MAIL-PAY-1', now(), 'admin');
  select * into o from public.q2c_erp_claim(50) x where x.kind = 'payment' and x.doc_no like inv || '/%';
  ref := public.q2c_erp_post_internal(o.id);
  assert ref like 'OMSAZE:' || req || ':paid:%-grants', 'E4-5 full payment is confirmed in the request ledger (seat grants)';
  perform public.q2c_erp_done(o.id, true, ref, null);
  perform pg_temp.put('inv', inv);
  raise notice 'PASS E4 invoice email queued; internal ERP posting confirms customer, request and ledger (5 checks)';
end $$;

-- ------------------------------------------------------------ E5 configurable destination and settings
do $$
declare s jsonb; n int;
begin
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_mode":"webhook"}'', ''admin'')', 'erp_url|check'), 'E5-1 webhook needs an address';
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_url":"http://erp.example.com/in"}'', ''admin'')', 'https'), 'E5-2 only https';
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_url":"https://192.168.1.5/in"}'', ''admin'')', 'public'), 'E5-3 no private network address';
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_url":"https://localhost/in"}'', ''admin'')', 'public'), 'E5-4 no localhost';
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_secret_name":"SUPABASE_SERVICE_ROLE_KEY"}'', ''admin'')', 'check'), 'E5-5 cannot point the signing secret at another secret';
  assert pg_temp.fails('select public.q2c_settings_set(''{"erp_secret":"abc"}'', ''admin'')', 'Unknown setting'), 'E5-6 a secret value cannot be stored in settings';
  s := public.q2c_settings_set('{"erp_mode":"webhook","erp_url":"https://erp.example.com/omsaze/in","erp_auth":"hmac_sha256","erp_secret_name":"Q2C_ERP_SECRET"}', 'admin@omsaze');
  assert s ->> 'erp_mode' = 'webhook' and s ->> 'erp_url' = 'https://erp.example.com/omsaze/in', 'E5-7 webhook destination saved';
  assert exists (select 1 from public.corporate_q2c_audit where entity = 'settings' and action = 'changed' and detail -> 'before' ->> 'erp_mode' = 'internal'
                 and detail -> 'after' ->> 'erp_mode' = 'webhook'), 'E5-8 settings change audited with before and after';
  perform public.q2c_settings_set('{"erp_mode":"off"}', 'admin');
  update public.corporate_erp_outbox set status = 'failed', attempts = 1, next_attempt_at = now() - interval '1 second' where kind = 'invoice' and doc_no = pg_temp.ctx('inv');
  select count(*) into n from public.q2c_erp_claim(50);
  assert n = 0, 'E5-9 erp_mode off holds every message';
  perform public.q2c_settings_set('{"erp_mode":"internal"}', 'admin');
  assert (select count(*) from public.q2c_erp_claim(50) where doc_no = pg_temp.ctx('inv')) = 1, 'E5-10 switching back releases held messages';
  raise notice 'PASS E5 ERP destination settings validated, audited, off/internal/webhook (10 checks)';
end $$;

-- ------------------------------------------------------------ E6 ERP failure handling and requeue
do $$
declare o bigint; d jsonb;
begin
  select id into o from public.corporate_erp_outbox where kind = 'invoice' and doc_no = pg_temp.ctx('inv') and status = 'sending';
  d := public.q2c_erp_done(o, false, null, 'HTTP 400 schema rejected', true);
  assert d ->> 'status' = 'dead', 'E6-1 ERP permanent refusal -> dead';
  assert pg_temp.fails(format('select public.q2c_erp_requeue(%s, ''admin'')', (select id from public.corporate_erp_outbox where status = 'sent' limit 1)), 'Only a failed or dead'), 'E6-2 a delivered ERP message is not requeued';
  d := public.q2c_erp_requeue(o, 'admin@omsaze');
  assert d ->> 'status' = 'pending' and (d ->> 'attempts')::int = 0, 'E6-3 admin requeue';
  assert exists (select 1 from public.corporate_q2c_audit where entity = 'erp' and action = 'requeued' and changed_by = 'admin@omsaze'), 'E6-4 requeue audited with who';
  raise notice 'PASS E6 ERP dead letter and requeue (4 checks)';
end $$;

-- ------------------------------------------------------------ E7 security
do $$
declare f text; bad int := 0;
begin
  foreach f in array array['q2c_settings_get()','q2c_settings_set(jsonb,text)','q2c_email_claim(integer)','q2c_email_done(bigint,boolean,text,text,boolean)',
    'q2c_email_requeue(bigint,text,text)','q2c_erp_claim(integer)','q2c_erp_done(bigint,boolean,text,text,boolean)','q2c_erp_requeue(bigint,text)',
    'q2c_erp_post_internal(bigint)','q2c_delivery_overview()'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') or has_function_privilege('authenticated', 'public.' || f, 'execute') then bad := bad + 1; raise notice 'open to public: %', f; end if;
    if not has_function_privilege('service_role', 'public.' || f, 'execute') then bad := bad + 1; raise notice 'service_role cannot run: %', f; end if;
  end loop;
  assert bad = 0, 'E7-1 delivery functions: service_role only';
  assert not has_table_privilege('anon', 'public.corporate_email_outbox', 'select') and not has_table_privilege('authenticated', 'public.corporate_q2c_settings', 'select'), 'E7-2 tables closed to the browser';
  assert (select relrowsecurity from pg_class where oid = 'public.corporate_email_outbox'::regclass), 'E7-3 RLS on';
  raise notice 'PASS E7 security (3 checks)';
end $$;
do $$ begin raise notice 'ALL Q2C DELIVERY DB TESTS PASSED'; end $$;
