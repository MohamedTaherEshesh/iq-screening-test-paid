-- Setup for the OMS-MND-261201-21..28 concurrency tests (CMC/tests/OMS-DEV-PKG-SR-lifecycle.sh). DISPOSABLE PostgreSQL only.
\set ON_ERROR_STOP 1
\ir OMS-SR-lifecycle-prices.sql
create table public.zz_sr_cc (k text primary key, v text);
do $$
declare r jsonb; cid uuid; tok text; ref text; i int; mail text; q jsonb; inv jsonb; req text; c_ text; s uuid := gen_random_uuid(); o record; x text;
begin
  for i in 1..3 loop
    mail := 'cc' || i || '@t01.example';
    r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', 'CC Co ' || i, 'country', 'EG', 'contact_name', 'C C',
          'email', mail, 'phone', '+20 100000000' || i, 'consent', 'yes'));
    select id into cid from public.corporate_accounts where reference = r ->> 'reference';
    update public.corporate_accounts set status = 'active', tax_no = '1', address = 'a', billing_email = 'ap-cc' || i || '@t01.example' where id = cid;
    tok := public.corporate_verify_code(r ->> 'reference', mail, public.corporate_request_code(r ->> 'reference', mail) ->> 'code') ->> 'token';
    insert into public.zz_sr_cc values ('tok' || i, tok);
  end loop;
  insert into public.zz_sr_cc values ('tokInv', (select v from public.zz_sr_cc where k = 'tok3'));
  -- company 3: 1 + 3 paid seats (CC2 gets the 2 left after CC3) and one paid, delivered, reconciled request (CC4); staff assigned before the CC1 staff exist
  for i in 1..2 loop
    req := (public.corporate_request_service((select v from public.zz_sr_cc where k = 'tok3'), jsonb_build_object('service', 'assessment', 'lines', jsonb_build_object('mindproof_manager', case i when 1 then 1 else 3 end)))) ->> 'reference';
    q := public.q2c_quote_create(req, '{"currency":"USD"}', 'a'); perform public.q2c_quote_send(q ->> 'quote_no', 'a');
    perform public.corporate_quote_accept((select v from public.zz_sr_cc where k = 'tok3'), q ->> 'quote_no', 1, 'S N', 'C');
    inv := public.q2c_invoice_issue(q ->> 'quote_no', 'a', 'test: PO waived');
    perform public.q2c_invoice_record_payment(inv ->> 'invoice_no', (inv ->> 'total_minor')::bigint, 'paymob', 'PMB-CC-' || i, now(), 'a');
    if i = 1 then insert into public.zz_sr_cc values ('reqClose', req); end if;
  end loop;
  -- request 1 (1 seat): invite, start, complete -> delivered; CC3 re-completes a second invitation's session
  c_ := public.corporate_invite_candidate((select v from public.zz_sr_cc where k = 'tok3'), 'mindproof_manager', 'Done Cand', 'done@cc.example') ->> 'code';
  perform public.q2c_invite_start(c_, gen_random_uuid());
  perform public.q2c_invite_complete((select session_id from public.corporate_assessment_invites where code = c_), '{}');
  -- request 2 (3 seats): one invitation started for CC3, two seats left for CC2
  c_ := public.corporate_invite_candidate((select v from public.zz_sr_cc where k = 'tok3'), 'mindproof_manager', 'Race Cand', 'race@cc.example') ->> 'code';
  perform public.q2c_invite_start(c_, s);
  insert into public.zz_sr_cc values ('session', s::text);
  for o in select * from public.q2c_erp_claim(100) loop
    begin x := public.q2c_erp_post_internal(o.id); perform public.q2c_erp_done(o.id, true, x, null);
    exception when others then perform public.q2c_erp_done(o.id, false, null, sqlerrm, true); end;
  end loop;
  perform public.q2c_staff_set('{"email":"cc-a@omsaze.test","name":"CC A","role":"sales"}', 'a');
  perform public.q2c_staff_set('{"email":"cc-b@omsaze.test","name":"CC B","role":"sales"}', 'a');
end $$;
