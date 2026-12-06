-- OMS-MND-261201-21..28 service request lifecycle (202611300030): database test (122 checks). DISPOSABLE PostgreSQL only.
-- Run after the chain + 010 + 012 + 020 + 021 + 022 + 030 (CMC/tests/OMS-DEV-PKG-SR-lifecycle.sh builds it).
\set ON_ERROR_STOP 1
create temp table if not exists ctx (k text primary key, v text);
create or replace function pg_temp.ctx(k text) returns text language sql as $$ select v from ctx where ctx.k = $1 $$;
create or replace function pg_temp.put(k text, v text) returns void language sql as $$ insert into ctx values ($1, $2) on conflict (k) do update set v = excluded.v $$;
create or replace function pg_temp.fails(sql text, expect text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then
  if sqlerrm !~* expect then raise notice 'unexpected error for [%]: %', left(sql, 80), sqlerrm; return false; end if; return true; end $$;
create or replace function pg_temp.req(ref text) returns public.corporate_service_requests language sql as $$ select * from public.corporate_service_requests where reference = $1 $$;
create or replace function pg_temp.stage(ref text) returns text language sql as $$ select public.q2c_request_stage(r) from public.corporate_service_requests r where reference = $1 $$;
-- run every ERP message that is waiting through the internal destination (what the delivery worker does)
create or replace function pg_temp.erp_flush() returns int language plpgsql as $$
declare o record; n int := 0; ref text;
begin
  for o in select * from public.q2c_erp_claim(100) loop
    begin ref := public.q2c_erp_post_internal(o.id); perform public.q2c_erp_done(o.id, true, ref, null); n := n + 1;
    exception when others then perform public.q2c_erp_done(o.id, false, null, sqlerrm, true); end;
  end loop;
  return n;
end $$;
create or replace function pg_temp.to_paid(tok text, lines jsonb, method text default 'bank_transfer', payref text default null) returns text language plpgsql as $$
declare r jsonb; q jsonb; inv jsonb;
begin
  r := public.corporate_request_service(tok, jsonb_build_object('service', 'assessment', 'lines', lines));
  q := public.q2c_quote_create(r ->> 'reference', '{"currency":"USD"}', 'sales@omsaze.test');
  perform public.q2c_quote_send(q ->> 'quote_no', 'sales@omsaze.test');
  perform public.corporate_quote_accept(tok, q ->> 'quote_no', 1, 'Signer Name', 'CFO');
  inv := public.q2c_invoice_issue(q ->> 'quote_no', 'finance@omsaze.test', 'test: PO waived');
  perform public.q2c_invoice_record_payment(inv ->> 'invoice_no', (inv ->> 'total_minor')::bigint, method, coalesce(payref, 'PAY-' || (inv ->> 'invoice_no')), now(), 'finance@omsaze.test');
  return r ->> 'reference';
end $$;

-- ---------------------------------------------------------------- setup: staff, two companies, prices
do $$
declare r jsonb; cid uuid; code text; tok text; i int; ref text; mail text;
begin
  for i in 1..2 loop
    mail := 'sr' || i || '@t01.example';
    r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', case i when 1 then 'Pyramid Test Co' else 'شركة الدلتا للاختبار' end,
          'country', 'EG', 'contact_name', 'Test Person', 'email', mail, 'phone', '+20 1000000000', 'consent', 'yes'));
    ref := r ->> 'reference';
    select id into cid from public.corporate_accounts where reference = ref;
    perform pg_temp.put('ref' || i, ref);
    update public.corporate_accounts set status = 'active', tax_no = '123-456-789', address = '1 Nile St', billing_email = 'ap' || i || '@t01.example',
           language = case i when 1 then 'en' else 'ar' end where id = cid;
    code := public.corporate_request_code(ref, mail) ->> 'code';
    tok := public.corporate_verify_code(ref, mail, code) ->> 'token';
    perform pg_temp.put('cid' || i, cid::text); perform pg_temp.put('tok' || i, tok);
  end loop;
  if not exists (select 1 from public.exam_prices where exam_tag = 'manager-reasoning-score' and price_type = 'individual') then
    insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
    values ('Price_Manager_MindProof_Reasoning_Score', 'manager-reasoning-score', 'USD', 2500, now() - interval '1 day', 'test', 'individual');
  end if;
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'test');
  raise notice 'SETUP two active companies (EN, AR), corporate price 20.00 USD';
end $$;

-- ---------------------------------------------------------------- -27 customer master to ERP (runs first: the setup activated two companies)
do $$
declare o public.corporate_erp_outbox; n int; ref text;
begin
  assert (select count(*) from public.corporate_erp_outbox where kind = 'customer') = 2, '27-1 activating a company sends it to the ERP once';
  select * into o from public.corporate_erp_outbox where kind = 'customer' and doc_no = pg_temp.ctx('ref1') || ':v1';
  assert o.payload ->> 'schema' = 'omsaze-erp-customer-v1' and o.payload ->> 'billing_email' = 'ap1@t01.example' and o.payload ->> 'tax_no' = '123-456-789',
    '27-2 customer message: schema, tax number and billing email';
  update public.corporate_accounts set notes = 'internal note only' where id = pg_temp.ctx('cid1')::uuid;
  assert (select count(*) from public.corporate_erp_outbox where kind = 'customer') = 2, '27-3 a change outside the customer master sends nothing';
  update public.corporate_accounts set billing_email = 'finance1@t01.example' where id = pg_temp.ctx('cid1')::uuid;
  assert exists (select 1 from public.corporate_erp_outbox where kind = 'customer' and doc_no = pg_temp.ctx('ref1') || ':v2'
                 and payload ->> 'billing_email' = 'finance1@t01.example' and (payload ->> 'version')::int = 2), '27-4 billing change sends version 2';
  ref := (public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', 'Pending Co', 'country', 'EG', 'contact_name', 'P P',
          'email', 'pending@t01.example', 'phone', '+20 1000000001', 'consent', 'yes'))) ->> 'reference';
  assert not exists (select 1 from public.corporate_erp_outbox where kind = 'customer' and doc_no like ref || ':%'), '27-5 a company that is not active is not sent';
  n := pg_temp.erp_flush();
  select * into o from public.corporate_erp_outbox where kind = 'customer' and doc_no = pg_temp.ctx('ref1') || ':v2';
  assert o.status = 'sent' and o.erp_ref = 'OMSAZE:CUST:' || pg_temp.ctx('ref1') || ':v2', '27-6 internal ERP destination posts the customer';
  assert exists (select 1 from public.corporate_q2c_audit where entity = 'customer' and action = 'sent_to_erp'), '27-7 audit row';
  raise notice 'PASS -27 customer master to ERP (7 checks)';
end $$;

-- ---------------------------------------------------------------- -21 staff, automatic assignment, SLA dates
do $$
declare r jsonb; a text; b text; c text; x public.corporate_service_requests; n int;
begin
  -- no staff yet: a request stays unassigned
  a := (public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":1}}')) ->> 'reference';
  assert (pg_temp.req(a)).assignee_email is null and pg_temp.stage(a) = 'submitted', '21-1 no sales staff: request stays unassigned (stage submitted)';
  perform pg_temp.put('reqNoStaff', a);
  perform public.q2c_staff_set('{"email":"Amal@OMSAZE.test","name":"Amal","role":"sales"}', 'admin@omsaze.test');
  perform public.q2c_staff_set('{"email":"basem@omsaze.test","name":"Basem","role":"sales"}', 'admin@omsaze.test');
  perform public.q2c_staff_set('{"email":"finance@omsaze.test","name":"Fatma","role":"finance"}', 'admin@omsaze.test');
  perform public.q2c_staff_set('{"email":"old@omsaze.test","name":"Aaron","role":"sales","active":false}', 'admin@omsaze.test');
  assert (select email from public.corporate_staff where name = 'Amal') = 'amal@omsaze.test', '21-2 staff email stored in lower case';
  assert pg_temp.fails($q$select public.q2c_staff_set('{"email":"x@y","role":"sales"}', 'a')$q$, 'not valid'), '21-3 invalid staff email refused';
  assert pg_temp.fails($q$select public.q2c_staff_set('{"email":"z@omsaze.test","role":"ceo"}', 'a')$q$, 'check constraint'), '21-4 unknown role refused';
  a := (public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":2}}')) ->> 'reference';
  b := (public.corporate_request_service(pg_temp.ctx('tok2'), '{"service":"assessment","lines":{"mindproof_manager":2}}')) ->> 'reference';
  c := (public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":2}}')) ->> 'reference';
  assert (pg_temp.req(a)).assignee_email = 'amal@omsaze.test' and (pg_temp.req(b)).assignee_email = 'basem@omsaze.test'
     and (pg_temp.req(c)).assignee_email = 'amal@omsaze.test', '21-5 auto-assign: active sales staff with the fewest open requests (inactive Aaron and finance skipped)';
  assert pg_temp.stage(a) = 'assigned', '21-6 stage assigned';
  x := pg_temp.req(a);
  assert x.sla_response_due = x.created_at + interval '24 hours' and x.sla_quote_due = x.created_at + interval '72 hours', '21-7 SLA dates: response 24 h, quotation 72 h';
  assert exists (select 1 from public.corporate_request_assignments where request_id = x.id and assigned_by = 'auto-assign'), '21-8 assignment history';
  assert exists (select 1 from public.corporate_email_outbox where kind = 'staff_alert' and to_email = 'amal@omsaze.test' and doc_no like 'ALERT-assigned-' || a || '-%'),
    '21-9 assigned staff member gets an alert email';
  assert pg_temp.fails(format('select public.q2c_request_assign(%L, ''old@omsaze.test'', ''a'')', a), 'inactive'), '21-10 inactive staff cannot be assigned';
  assert pg_temp.fails(format('select public.q2c_request_assign(%L, ''nobody@omsaze.test'', ''a'')', a), 'Unknown'), '21-11 unknown staff cannot be assigned';
  assert pg_temp.fails(format('select public.q2c_request_assign(%L, ''amal@omsaze.test'', ''a'')', a), 'already assigned'), '21-12 same assignee refused';
  r := public.q2c_request_assign(a, 'Basem@omsaze.test', 'admin@omsaze.test', 'Amal on leave');
  assert (pg_temp.req(a)).assignee_email = 'basem@omsaze.test' and (select count(*) from public.corporate_request_assignments where request_id = x.id) = 2,
    '21-13 manual reassignment kept in history';
  assert (select note from public.corporate_request_assignments where request_id = x.id order by id desc limit 1) = 'Amal on leave', '21-14 reassignment note kept';
  perform public.q2c_settings_set('{"auto_assign":false,"sla_response_hours":4}', 'admin@omsaze.test');
  a := (public.corporate_request_service(pg_temp.ctx('tok2'), '{"service":"assessment","lines":{"mindproof_manager":1}}')) ->> 'reference';
  x := pg_temp.req(a);
  assert x.assignee_email is null and x.sla_response_due = x.created_at + interval '4 hours', '21-15 auto-assign off and SLA hours from settings';
  assert pg_temp.fails($q$select public.q2c_settings_set('{"sla_response_hours":0}', 'a')$q$, 'check'), '21-16 SLA hours must be 1 or more';
  perform public.q2c_settings_set('{"auto_assign":true,"sla_response_hours":24}', 'admin@omsaze.test');
  perform pg_temp.put('reqA', c);   -- company 1, assigned to Amal
  perform pg_temp.put('reqB', b);   -- company 2, assigned to Basem
  raise notice 'PASS -21 staff, automatic assignment, SLA (16 checks)';
end $$;

-- ---------------------------------------------------------------- -22 communication and status emails
do $$
declare a text := pg_temp.ctx('reqA'); r jsonb; m bigint; e public.corporate_email_outbox; d jsonb; n int; q bigint; v jsonb;
begin
  assert (pg_temp.req(a)).first_response_at is null, '22-1 no first response yet';
  r := public.q2c_message_post(a, 'Thank you, we are preparing your quotation.', 'amal@omsaze.test');
  m := (r ->> 'message')::bigint;
  assert (pg_temp.req(a)).first_response_at is not null, '22-2 first message from OMSAZE sets the first response time';
  select * into e from public.corporate_email_outbox where kind = 'message_posted' and doc_no = 'MSG-' || m;
  assert e.to_email = 'sr1@t01.example' and e.language = 'en' and e.status = 'queued', '22-3 the company admin gets the message by email in its language';
  d := public.q2c_lifecycle_mail_doc('message_posted', 'MSG-' || m);
  assert d ->> 'reference' = a and d -> 'message' ->> 'body' like 'Thank you%' and d ->> 'company' = 'Pyramid Test Co', '22-4 email content: request, company, message';
  -- company side
  assert pg_temp.fails(format('select public.corporate_message_post(%L, %L, ''hi'')', pg_temp.ctx('tok2'), a), 'Unknown request'), '22-5 another company cannot write on this request';
  assert pg_temp.fails(format('select public.corporate_message_post(%L, %L, ''  '')', pg_temp.ctx('tok1'), a), '1 to 4000'), '22-6 empty message refused';
  assert pg_temp.fails(format('select public.corporate_message_post(''bad-token'', %L, ''hi'')', a), 'invalid_session|Sign-in'), '22-7 sign-in required';
  r := public.corporate_message_post(pg_temp.ctx('tok1'), a, 'Can we start next week?');
  assert exists (select 1 from public.corporate_email_outbox where kind = 'staff_alert' and doc_no = 'ALERT-message-' || (r ->> 'message') and to_email = 'amal@omsaze.test'),
    '22-8 a company message alerts the assigned staff member';
  d := public.q2c_lifecycle_mail_doc('staff_alert', 'ALERT-message-' || (r ->> 'message'));
  assert d ->> 'what' = 'message' and d -> 'message' ->> 'side' = 'company', '22-9 staff alert content';
  perform public.q2c_settings_set('{"notify_staff":false}', 'admin@omsaze.test');
  r := public.corporate_message_post(pg_temp.ctx('tok1'), a, 'One more detail');
  assert not exists (select 1 from public.corporate_email_outbox where kind = 'staff_alert' and doc_no = 'ALERT-message-' || (r ->> 'message')), '22-10 staff alerts can be turned off';
  perform public.q2c_settings_set('{"notify_staff":true}', 'admin@omsaze.test');
  -- rate limit: 20 company messages per hour per request
  select count(*) into n from public.corporate_request_messages where request_id = (pg_temp.req(a)).id and side = 'company';
  for i in n + 1 .. 20 loop perform public.corporate_message_post(pg_temp.ctx('tok1'), a, 'message ' || i); end loop;
  assert pg_temp.fails(format('select public.corporate_message_post(%L, %L, ''21st'')', pg_temp.ctx('tok1'), a), 'Too many'), '22-11 the 21st message in one hour is refused';
  -- status emails
  update public.corporate_service_requests set status = 'in_process' where reference = a;
  select * into e from public.corporate_email_outbox where kind = 'status_changed' and doc_no = a || ':in_process:1';
  assert e.id is not null and e.to_email = 'sr1@t01.example', '22-12 status change to in_process is emailed';
  q := (public.q2c_clarification_ask(a, 'How many sites?', 'amal@omsaze.test') ->> 'question')::bigint;
  assert exists (select 1 from public.corporate_email_outbox where kind = 'message_posted' and doc_no = 'MSG-' || q), '22-13 a clarification question is emailed';
  assert not exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no like a || ':clarification:%'), '22-14 no extra status email for clarification';
  perform public.corporate_clarification_answer(pg_temp.ctx('tok1'), a, q, 'Two sites');
  assert exists (select 1 from public.corporate_email_outbox where kind = 'staff_alert' and doc_no like 'ALERT-answer-%' and to_email = 'amal@omsaze.test'), '22-15 the answer alerts the staff member';
  assert (pg_temp.req(a)).status = 'in_process'
     and (select count(*) from public.corporate_email_outbox where kind = 'status_changed' and doc_no like a || ':in_process:%') = 1, '22-16 back to in_process after the answer: no second status email';
  d := public.q2c_lifecycle_mail_doc('status_changed', a || ':in_process:1');
  assert d ->> 'status' = 'in_process' and d ->> 'assignee' = 'amal@omsaze.test', '22-17 status email content';
  -- company view: stage and thread, internal notes hidden, other companies' requests hidden
  insert into public.corporate_request_messages (request_id, side, kind, body, created_by) values ((pg_temp.req(a)).id, 'omsaze', 'note', 'INTERNAL margin note', 'amal');
  v := public.corporate_sr_view(pg_temp.ctx('tok1'));
  assert exists (select 1 from jsonb_array_elements(v) x where x ->> 'reference' = a and x ->> 'stage' = 'in_review'), '22-18 company sees the lifecycle stage';
  assert v::text not like '%INTERNAL margin note%', '22-19 internal notes are never shown to the company';
  assert v::text not like '%' || pg_temp.ctx('reqB') || '%', '22-20 a company sees only its own requests';
  raise notice 'PASS -22 communication and status emails (20 checks)';
end $$;

-- ---------------------------------------------------------------- full commercial path, stages, first response on a quotation
do $$
declare b text := pg_temp.ctx('reqB'); q jsonb; inv jsonb; st text[] := '{}';
begin
  st := st || pg_temp.stage(b);
  q := public.q2c_quote_create(b, '{"currency":"USD"}', 'basem@omsaze.test');
  perform public.q2c_quote_send(q ->> 'quote_no', 'basem@omsaze.test');
  assert (pg_temp.req(b)).first_response_at is not null, 'F-1 sending a quotation counts as the first response';
  assert not exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no like b || ':quoted:%'), 'F-2 quoted: no status email (the quotation email covers it)';
  st := st || pg_temp.stage(b);
  perform public.corporate_quote_accept(pg_temp.ctx('tok2'), q ->> 'quote_no', 1, 'سارة علي', 'CFO');
  st := st || pg_temp.stage(b);
  assert exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no = b || ':approved:1' and language = 'ar'), 'F-3 approved is emailed in Arabic';
  inv := public.q2c_invoice_issue(q ->> 'quote_no', 'finance@omsaze.test', 'test: PO waived');
  st := st || pg_temp.stage(b);
  perform public.q2c_invoice_record_payment(inv ->> 'invoice_no', (inv ->> 'total_minor')::bigint, 'bank_transfer', 'NBE-SR-B-1', now(), 'finance@omsaze.test');
  st := st || pg_temp.stage(b);
  assert st = array['assigned','quoted','accepted','invoiced','paid'], 'F-4 stages in order: ' || array_to_string(st, ',');
  assert not exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no like b || ':paid:%'), 'F-5 paid by invoice: no status email (payment confirmation covers it)';
  perform pg_temp.put('invB', inv ->> 'invoice_no');
  raise notice 'PASS full path to paid with stages (5 checks)';
end $$;

-- ---------------------------------------------------------------- -23 assessment invitations
do $$
declare b text := pg_temp.ctx('reqB'); t text := pg_temp.ctx('tok2'); r jsonb; c1 text; c2 text; c3 text; c4 text; v jsonb; s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
begin
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''nope'', ''Ali Hassan'', ''ali@cand.example'')', t), 'Unknown assessment'), '23-1 unknown assessment refused';
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''mindproof_manager'', ''Ali Hassan'', ''ali@x'')', t), 'not valid'), '23-2 invalid candidate email refused';
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''mindproof_manager'', ''A'', ''ali@cand.example'')', t), '2 to 120'), '23-3 candidate name required';
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''mindproof_manager'', ''Ali Hassan'', ''ali@cand.example'')', pg_temp.ctx('tok1')), 'No paid seat'),
    '23-4 a company without paid seats cannot invite';
  r := public.corporate_invite_candidate(t, 'mindproof_manager', 'Ali Hassan', 'Ali@Cand.example', 'ar'); c1 := r ->> 'code';
  assert c1 ~ '^[A-HJ-NP-Z2-9]{10}$' and r ->> 'request' = b and (r ->> 'available_after')::int = 1, '23-5 invitation books a paid seat from the right request (1 left)';
  assert exists (select 1 from public.corporate_email_outbox where kind = 'assessment_invite' and doc_no = c1 and to_email = 'ali@cand.example' and language = 'ar'),
    '23-6 the candidate gets the invitation email in the chosen language';
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''mindproof_manager'', ''Ali Again'', ''ali@cand.example'')', t), 'already has an open'), '23-7 one open invitation per candidate and assessment';
  c2 := public.corporate_invite_candidate(t, 'mindproof_manager', 'Mona Adel', 'mona@cand.example') ->> 'code';
  assert pg_temp.fails(format('select public.corporate_invite_candidate(%L, ''mindproof_manager'', ''Omar Said'', ''omar@cand.example'')', t), 'No paid seat'), '23-8 no more invitations than paid seats';
  v := public.corporate_invite_lookup(lower(c1));
  assert v ->> 'candidate' = 'Ali Hassan' and v ->> 'status' = 'invited' and v ->> 'company' = 'شركة الدلتا للاختبار', '23-9 candidate page lookup by code (case-insensitive)';
  assert public.corporate_invite_lookup('AAAAAAAAAA') is null, '23-10 an unknown code shows nothing';
  -- cancel frees the seat and stops the email
  assert pg_temp.fails(format('select public.corporate_invite_cancel(%L, %L)', pg_temp.ctx('tok1'), c2), 'Unknown invitation'), '23-11 another company cannot cancel';
  perform public.corporate_invite_cancel(t, c2);
  assert (select k.status from public.corporate_seat_bookings k join public.corporate_assessment_invites i on i.booking_id = k.id where i.code = c2) = 'cancelled'
     and (select status from public.corporate_email_outbox where kind = 'assessment_invite' and doc_no = c2) = 'cancelled', '23-12 cancel returns the seat and cancels the email';
  assert pg_temp.fails(format('select public.corporate_invite_cancel(%L, %L)', t, c2), 'not started'), '23-13 cancel twice refused';
  c3 := public.corporate_invite_candidate(t, 'mindproof_manager', 'Mona Adel', 'mona@cand.example') ->> 'code';
  assert c3 <> c2, '23-14 the freed seat can be used for a new invitation';
  -- exam engine hooks
  r := public.q2c_invite_start(c1, s1);
  assert r ->> 'status' = 'started' and r ->> 'exam_tag' = 'manager-reasoning-score' and r ->> 'language' = 'ar', '23-15 start links the exam session';
  assert (public.q2c_invite_start(c1, s1)) ->> 'status' = 'started', '23-16 starting again with the same session is harmless';
  assert pg_temp.fails(format('select public.q2c_invite_start(%L, %L)', c1, gen_random_uuid()), 'started'), '23-17 a second session for the same invitation refused';
  assert pg_temp.fails(format('select public.corporate_invite_cancel(%L, %L)', t, c1), 'not started'), '23-18 a started invitation cannot be cancelled';
  assert public.q2c_invite_complete(gen_random_uuid(), '{}') is null, '23-19 a non-corporate exam session is ignored';
  r := public.q2c_invite_complete(s1, '{"band":"high","certificate":"MP-TEST1"}');
  assert r ->> 'status' = 'completed' and exists (select 1 from public.corporate_request_ledger where kind = 'use' and ref = 'exam:' || s1), '23-20 completion uses the seat (ledger use row)';
  assert (public.q2c_invite_complete(s1, '{}')) ->> 'duplicate' = 'true'
     and (select count(*) from public.corporate_request_ledger where ref = 'exam:' || s1) = 1, '23-21 a repeated completion does not use a second seat';
  -- expiry: start after the date frees the seat; the daily job frees the rest
  update public.corporate_assessment_invites set expires_at = now() - interval '1 minute' where code = c3;
  assert (public.corporate_invite_lookup(c3)) ->> 'status' = 'expired', '23-22 candidate page shows expired after the date';
  r := public.q2c_invite_start(c3, s2);
  assert r ->> 'status' = 'expired' and (select status from public.corporate_assessment_invites where code = c3) = 'expired'
     and (select k.status from public.corporate_seat_bookings k join public.corporate_assessment_invites i on i.booking_id = k.id where i.code = c3) = 'cancelled',
     '23-23 starting after the date: invitation expired, seat freed, no exam';
  c4 := public.corporate_invite_candidate(t, 'mindproof_manager', 'Omar Said', 'omar@cand.example') ->> 'code';
  update public.corporate_assessment_invites set expires_at = now() - interval '1 minute' where code = c4;
  assert public.q2c_invites_expire() = 1, '23-24a daily job expires one invitation';
  assert (select status from public.corporate_assessment_invites where code = c4) = 'expired', '23-24 daily job expires unused invitations';
  assert (select k.status from public.corporate_seat_bookings k join public.corporate_assessment_invites i on i.booking_id = k.id where i.code = c4) = 'cancelled', '23-25 and frees their seats';
  v := public.corporate_assessments_view(t);
  assert jsonb_array_length(v -> 'invites') = 4 and (v -> 'balances' -> 0 ->> 'used')::int = 1 and (v -> 'balances' -> 0 ->> 'available')::int = 1, '23-26 company view: balances and invitations';
  assert v::text not like '%sr1@%', '23-27 company view contains only its own data';
  perform pg_temp.put('codeDone', c1);
  raise notice 'PASS -23 assessment invitations (27 checks)';
end $$;

-- ---------------------------------------------------------------- -24 delivery
do $$
declare b text := pg_temp.ctx('reqB'); t text := pg_temp.ctx('tok2'); p jsonb; c text; s uuid := gen_random_uuid(); a text;
begin
  p := public.q2c_delivery_progress((pg_temp.req(b)).id);
  assert (p ->> 'granted')::int = 2 and (p ->> 'used')::int = 1 and (p ->> 'remaining')::int = 1 and (p ->> 'percent')::int = 50, '24-1 progress: 2 granted, 1 used, 50%';
  assert pg_temp.stage(b) = 'delivering', '24-2 stage delivering once a seat is used';
  assert pg_temp.fails(format('select public.q2c_request_mark_delivered(%L, ''a'', ''x'')', b), 'note is required'), '24-3 marking delivered needs a note';
  c := public.corporate_invite_candidate(t, 'mindproof_manager', 'Hany Fawzy', 'hany@cand.example') ->> 'code';
  assert pg_temp.fails(format('select public.q2c_request_mark_delivered(%L, ''a'', ''company will not use it'')', b), 'still booked'), '24-4 not while a seat is booked';
  assert pg_temp.fails(format('select public.q2c_request_mark_delivered(%L, ''a'', ''not paid request'')', pg_temp.ctx('reqA')), 'Only a paid'), '24-5 only a paid request';
  perform public.q2c_invite_start(c, s); perform public.q2c_invite_complete(s, '{"band":"mid"}');
  assert (pg_temp.req(b)).delivered_at is not null and (pg_temp.req(b)).delivered_by = 'system' and pg_temp.stage(b) = 'delivered', '24-6 last seat used: delivered automatically';
  assert exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no = b || ':delivered:1'), '24-7 delivery is emailed to the company';
  assert pg_temp.fails(format('select public.q2c_request_mark_delivered(%L, ''a'', ''again please'')', b), 'already delivered'), '24-8 delivered once';
  -- admin delivery with seats left
  a := pg_temp.to_paid(pg_temp.ctx('tok1'), '{"mindproof_manager":3}', 'paymob', 'PMB-1');
  perform public.q2c_request_mark_delivered(a, 'amal@omsaze.test', 'Company used 0 of 3; agreed to close');
  assert (pg_temp.req(a)).delivery_note = 'Company used 0 of 3; agreed to close' and pg_temp.stage(a) = 'delivered', '24-9 admin delivery with a note';
  assert (public.q2c_lifecycle_mail_doc('status_changed', a || ':delivered:1')) ->> 'note' = 'Company used 0 of 3; agreed to close', '24-10 the delivery email carries the note';
  perform pg_temp.put('reqC', a);
  raise notice 'PASS -24 delivery (10 checks)';
end $$;

-- ---------------------------------------------------------------- -25 per-request reconciliation
do $$
declare b text := pg_temp.ctx('reqB'); rec jsonb; inv public.corporate_invoices; r jsonb;
begin
  rec := public.q2c_request_reconcile(b);
  assert not (rec ->> 'ok')::boolean, '25-1 not reconciled yet';
  assert (select x ->> 'ok' from jsonb_array_elements(rec -> 'checks') x where x ->> 'check' = 'bank_payments_matched') = 'false', '25-2 bank transfer not on a statement yet';
  assert (select x ->> 'ok' from jsonb_array_elements(rec -> 'checks') x where x ->> 'check' = 'erp_posted') = 'false', '25-3 ERP messages not delivered yet';
  assert (select bool_and((x ->> 'ok')::boolean) from jsonb_array_elements(rec -> 'checks') x where x ->> 'check' in ('paid','invoice_matches_agreed','invoice_paid_in_full','no_refund_pending','seats_granted')),
    '25-4 paid, invoice = agreed prices, paid in full, no refund, seats granted';
  select * into inv from public.corporate_invoices where invoice_no = pg_temp.ctx('invB');
  r := public.q2c_bank_lines_import(jsonb_build_array(jsonb_build_object('value_date', current_date, 'amount_minor', inv.total_minor::text, 'currency', inv.currency,
         'bank_ref', 'NBE-SR-B-1', 'description', 'Delta')), 'finance@omsaze.test');
  assert (r ->> 'auto_matched')::int = 1, '25-5 statement line matched to the payment';
  perform pg_temp.erp_flush();
  rec := public.q2c_request_reconcile(b);
  assert (rec ->> 'ok')::boolean, '25-6 reconciled: ' || (rec -> 'checks')::text;
  -- a paid-by-hand request (no invoice) reconciles on status and seats
  rec := public.q2c_request_reconcile(pg_temp.ctx('reqC'));
  assert (rec ->> 'ok')::boolean and rec ->> 'invoice' is not null, '25-7 Paymob-paid request reconciles without a bank line';
  raise notice 'PASS -25 per-request reconciliation (7 checks)';
end $$;

-- ---------------------------------------------------------------- -26 closure and reopening
do $$
declare a text := pg_temp.ctx('reqA'); b text := pg_temp.ctx('reqB'); r jsonb; x public.corporate_service_requests; o public.corporate_erp_outbox; n int; rj text; d text;
begin
  assert pg_temp.fails(format('select public.q2c_request_close(%L, ''a'')', a), 'Only a paid'), '26-1 an open request cannot be closed';
  r := public.q2c_request_close(b, 'basem@omsaze.test', 'All done');
  x := pg_temp.req(b);
  assert x.closed_at is not null and pg_temp.stage(b) = 'closed' and (r -> 'reconcile' ->> 'ok')::boolean, '26-2 delivered + reconciled request closes';
  assert exists (select 1 from public.corporate_request_closures where request_id = x.id and action = 'closed' and not override), '26-3 closure record with the checks';
  select * into o from public.corporate_erp_outbox where kind = 'request_closed' and doc_no = b || ':1';
  assert o.payload ->> 'schema' = 'omsaze-erp-request-closed-v1' and (o.payload -> 'reconciliation' ->> 'ok')::boolean, '26-4 closure sent to the ERP with the reconciliation';
  assert exists (select 1 from public.corporate_email_outbox where kind = 'request_closed' and doc_no = b || ':closed:1' and language = 'ar'), '26-5 closure email to the company';
  assert pg_temp.fails(format('select public.q2c_request_close(%L, ''a'')', b), 'already closed'), '26-6 close twice refused';
  assert pg_temp.fails(format('select public.q2c_message_post(%L, ''hi'', ''a'')', b), 'closed'), '26-7 no messages on a closed request (staff)';
  assert pg_temp.fails(format('select public.corporate_message_post(%L, %L, ''hi'')', pg_temp.ctx('tok2'), b), 'closed'), '26-8 no messages on a closed request (company)';
  assert pg_temp.fails(format('select public.q2c_request_assign(%L, ''amal@omsaze.test'', ''a'')', b), 'closed'), '26-9 no reassignment when closed';
  assert pg_temp.fails(format('update public.corporate_service_requests set status = ''cancelled'' where reference = %L', b), 'closed'), '26-10 status cannot change when closed';
  perform pg_temp.erp_flush();
  assert (select erp_ref from public.corporate_erp_outbox where id = o.id) = 'OMSAZE:' || b || ':closed', '26-11 internal ERP posts the closure';
  assert pg_temp.fails(format('select public.q2c_request_reopen(%L, ''a'', ''short'')', b), '10 characters'), '26-12 reopening needs a reason';
  perform public.q2c_request_reopen(b, 'admin@omsaze.test', 'Company asked for one more report');
  x := pg_temp.req(b);
  assert x.closed_at is null and x.reopen_count = 1 and pg_temp.stage(b) = 'delivered', '26-13 reopened: back to its stage, counted';
  r := public.q2c_request_close(b, 'basem@omsaze.test', 'Closed again');
  assert exists (select 1 from public.corporate_erp_outbox where kind = 'request_closed' and doc_no = b || ':3')
     and exists (select 1 from public.corporate_email_outbox where kind = 'request_closed' and doc_no = b || ':closed:2'), '26-14 second closure: new ERP message and email';
  -- override
  r := public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":1}}');
  rj := r ->> 'reference';
  d := pg_temp.to_paid(pg_temp.ctx('tok1'), '{"mindproof_manager":1}', 'bank_transfer', 'CIB-SR-D-1');
  assert pg_temp.fails(format('select public.q2c_request_close(%L, ''a'')', d), 'not delivered'), '26-15 a paid request that is not delivered (or not reconciled) needs an override';
  assert pg_temp.fails(format('select public.q2c_request_close(%L, ''a'', ''short'', true)', d), 'at least 10'), '26-16 override needs a reason';
  r := public.q2c_request_close(d, 'admin@omsaze.test', 'Company cancelled the remaining assessment by letter', true);
  assert (r ->> 'override')::boolean and not (r -> 'reconcile' ->> 'ok')::boolean and exists (select 1 from public.corporate_request_closures c join public.corporate_service_requests s on s.id = c.request_id
          where s.reference = d and c.override), '26-17 override recorded with the failed checks';
  -- rejected requests close without checks
  update public.corporate_service_requests set status = 'rejected', status_note = 'Out of scope' where reference = rj;
  assert exists (select 1 from public.corporate_email_outbox where kind = 'status_changed' and doc_no = rj || ':rejected:1'), '26-18 rejection is emailed';
  perform public.q2c_request_close(rj, 'admin@omsaze.test');
  assert pg_temp.stage(rj) = 'closed', '26-19 a rejected request closes without checks';
  -- ERP refuses a closure message for a request that was reopened before delivery
  perform public.q2c_request_reopen(rj, 'admin@omsaze.test', 'Rejected by mistake, reviewing');
  select count(*) into n from public.corporate_erp_outbox where kind = 'request_closed' and doc_no = rj || ':1' and status in ('queued','failed');
  perform pg_temp.erp_flush();
  assert (select status from public.corporate_erp_outbox where kind = 'request_closed' and doc_no = rj || ':1') = 'dead'
     and (select last_error from public.corporate_erp_outbox where kind = 'request_closed' and doc_no = rj || ':1') like '%reopened%', '26-20 a closure message for a reopened request is not posted';
  raise notice 'PASS -26 closure and reopening (20 checks)';
end $$;

-- ---------------------------------------------------------------- -28 dashboard and detail
do $$
declare d jsonb; x jsonb; b text := pg_temp.ctx('reqB');
begin
  update public.corporate_service_requests set sla_response_due = now() - interval '1 hour' where reference = pg_temp.ctx('reqNoStaff');
  d := public.q2c_sr_dashboard();
  assert (d -> 'stages' ->> 'closed')::int = 2 and (d -> 'stages' ->> 'rejected')::int = 1, '28-1 stage counts (2 closed, 1 rejected)';
  assert (d ->> 'sla_response_breached')::int >= 1 and (d ->> 'unassigned')::int >= 1, '28-2 SLA breaches and unassigned requests counted';
  assert (select (w ->> 'open')::int from jsonb_array_elements(d -> 'workload') w where w ->> 'email' = 'amal@omsaze.test') >= 1, '28-3 workload per staff member';
  assert (d -> 'won' ->> 'USD') is not null and d ->> 'avg_days_to_close' is not null and (d -> 'invites' ->> 'completed')::int = 2, '28-4 won value, cycle time, invitations';
  assert exists (select 1 from jsonb_array_elements(d -> 'requests') r where r ->> 'reference' = pg_temp.ctx('reqNoStaff') and (r ->> 'response_late')::boolean)
     and (select r ->> 'stage' from jsonb_array_elements(d -> 'requests') r where r ->> 'reference' = b) = 'closed', '28-4b request list with stage and late flags';
  x := public.q2c_sr_detail(b);
  assert x ->> 'stage' = 'closed' and jsonb_array_length(x -> 'closures') = 3 and jsonb_array_length(x -> 'invites') = 5
     and (x -> 'delivery' ->> 'used')::int = 2 and x -> 'reconcile' ->> 'ok' = 'true', '28-5 request detail: closures, invitations, delivery, reconciliation';
  raise notice 'PASS -28 dashboard and detail (6 checks)';
end $$;

-- ---------------------------------------------------------------- security
do $$
declare f text;
begin
  foreach f in array array['q2c_request_close(text,text,text,boolean)','q2c_request_reopen(text,text,text)','q2c_sr_dashboard()','q2c_sr_detail(text)',
    'q2c_invite_start(text,uuid)','q2c_invite_complete(uuid,jsonb)','q2c_invites_expire()','q2c_staff_set(jsonb,text)','q2c_request_assign(text,text,text,text)',
    'q2c_message_post(text,text,text)','q2c_request_mark_delivered(text,text,text)','q2c_request_reconcile(text)','q2c_lifecycle_mail_doc(text,text)',
    'q2c_settings_set(jsonb,text)','q2c_erp_post_internal(bigint)'] loop
    assert not has_function_privilege('anon', 'public.' || f, 'execute') and not has_function_privilege('authenticated', 'public.' || f, 'execute')
       and has_function_privilege('service_role', 'public.' || f, 'execute'), 'S-1 service role only: ' || f;
  end loop;
  foreach f in array array['corporate_message_post(text,text,text)','corporate_invite_candidate(text,text,text,text,text)','corporate_invite_cancel(text,text)',
    'corporate_assessments_view(text)','corporate_sr_view(text)','corporate_invite_lookup(text)'] loop
    assert has_function_privilege('anon', 'public.' || f, 'execute'), 'S-2 company function reachable with a token: ' || f;
  end loop;
  assert not has_table_privilege('anon', 'public.corporate_assessment_invites', 'select') and not has_table_privilege('authenticated', 'public.corporate_staff', 'select')
     and not has_table_privilege('anon', 'public.corporate_request_closures', 'select'), 'S-3 new tables are not readable by anon / authenticated';
  assert (select bool_and(relrowsecurity) from pg_class where relname in ('corporate_staff','corporate_request_assignments','corporate_assessment_invites','corporate_request_closures')),
    'S-4 row level security on all new tables';
  raise notice 'PASS security (4 checks)';
end $$;
do $$ begin raise notice 'ALL SR LIFECYCLE DB TESTS PASSED'; end $$;
