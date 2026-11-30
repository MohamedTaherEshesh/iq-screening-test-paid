-- OMS-DEV-084..094, 099, 100 corporate quotation-to-cash: database test. DISPOSABLE PostgreSQL 16 only (never omsaze-staging).
-- Run on a database that already has the real chain 202611260006 -> ... -> 202611300001 (see CMC/tests/OMS-DEV-084-100-q2c.sh, which builds it):
--   psql -d <throwaway> -v ON_ERROR_STOP=1 -f supabase/migrations/202611300010_corporate_quote_to_cash.sql -f CMC/tests/OMS-DEV-084-100-q2c.sql
-- Every block prints "PASS OMS-DEV-0xx ..." or stops with the failing assertion.
\set ON_ERROR_STOP 1
create temp table ctx (k text primary key, v text);
create or replace function pg_temp.ctx(k text) returns text language sql as $$ select v from ctx where ctx.k = $1 $$;
create or replace function pg_temp.put(k text, v text) returns void language sql as $$ insert into ctx values ($1, $2) on conflict (k) do update set v = excluded.v $$;
create or replace function pg_temp.fails(sql text, expect text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then
  if sqlerrm !~* expect then raise notice 'unexpected error for [%]: %', left(sql, 80), sqlerrm; return false; end if; return true; end $$;

-- ------------------------------------------------------------ setup: two active companies with sessions, prices, CBE rate, requests
do $$
declare r jsonb; cid uuid; code text; tok text; i int; ref text;
begin
  for i in 1..2 loop
    r := public.corporate_register(jsonb_build_object('org_type', 'enterprise', 'company_name', case i when 1 then 'Nile Test Co' else 'Delta Other Co' end,
          'country', 'EG', 'contact_name', 'Test Person', 'email', 'q2c' || i || '@t30.example', 'phone', '+20 1000000000', 'consent', 'yes'));
    ref := r ->> 'reference';
    select id into cid from public.corporate_accounts where reference = ref;
    update public.corporate_accounts set status = 'active', tax_no = '123-456-789', address = '1 Nile St', billing_email = 'ap' || i || '@t30.example' where id = cid;
    code := public.corporate_request_code(ref, 'q2c' || i || '@t30.example') ->> 'code';
    tok := public.corporate_verify_code(ref, 'q2c' || i || '@t30.example', code) ->> 'token';
    perform pg_temp.put('cid' || i, cid::text); perform pg_temp.put('tok' || i, tok);
  end loop;
  -- first Manager prices as the owner's admin page would have set them (commerce_price_set only accepts exams that already
  -- have a price row or exam settings: see the note in CMC/changes/OMS-DEV-084-100.md)
  insert into public.exam_prices (variable_name, exam_tag, currency, amount_cents, valid_from, changed_by, price_type)
  values ('Price_Manager_MindProof_Reasoning_Score', 'manager-reasoning-score', 'USD', 2500, now() - interval '1 day', 'test', 'individual'),
         ('Price_Manager_Cognitive_Assessment', 'manager-cognitive-assessment', 'USD', 1800, now() - interval '1 day', 'test', 'individual');
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2000, 'USD', 'test');
  perform public.commerce_price_set('corporate', pg_temp.ctx('cid1')::uuid, 'manager-cognitive-assessment', 1500, 'USD', 'test');
  perform public.fx_rate_record('USD', 'EGP', 47.50, 'sell', 'CBE-manual', 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', now() - interval '2 hours', 'test');
  r := public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":40,"cognitive_manager":10},"notes":"Q1 hiring"}');
  perform pg_temp.put('req1', r ->> 'reference');
  r := public.corporate_request_service(pg_temp.ctx('tok1'), '{"service":"assessment","lines":{"mindproof_manager":5}}');
  perform pg_temp.put('req2', r ->> 'reference');
  r := public.corporate_request_service(pg_temp.ctx('tok2'), '{"service":"assessment","lines":{"cognitive_manager":3}}');
  perform pg_temp.put('req3', r ->> 'reference');
  raise notice 'SETUP 2 companies, 3 requests (%, %, %), CBE USD/EGP 47.50 sell', pg_temp.ctx('req1'), pg_temp.ctx('req2'), pg_temp.ctx('req3');
end $$;

-- ------------------------------------------------------------ 084 requirements clarification workflow
do $$
declare r jsonb; q1 bigint; q2 bigint; v jsonb;
begin
  r := public.q2c_clarification_ask(pg_temp.ctx('req1'), 'Which locations will the 40 managers sit the test from?', 'admin@omsaze');
  assert r ->> 'status' = 'clarification', '084-1 request moves to clarification'; q1 := (r ->> 'question')::bigint;
  q2 := (public.q2c_clarification_ask(pg_temp.ctx('req1'), 'Arabic or English?', 'admin@omsaze') ->> 'question')::bigint;
  assert pg_temp.fails(format('select public.q2c_quote_create(%L, ''{}'', ''admin'')', pg_temp.ctx('req1')), 'open clarification'), '084-2 no quotation while questions are open';
  assert pg_temp.fails(format('select public.corporate_clarification_answer(%L, %L, %s, ''x'')', pg_temp.ctx('tok2'), pg_temp.ctx('req1'), q1), 'Unknown request'), '084-3 another company cannot answer';
  v := public.corporate_q2c_view(pg_temp.ctx('tok1'));
  assert jsonb_array_length(v -> 'requests' -> 1 -> 'messages') = 2 or jsonb_array_length(v -> 'requests' -> 0 -> 'messages') = 2, '084-4 company sees both questions in its portal';
  r := public.corporate_clarification_answer(pg_temp.ctx('tok1'), pg_temp.ctx('req1'), q1, 'Cairo and Riyadh offices');
  assert (r ->> 'open_questions')::int = 1 and r ->> 'status' = 'clarification', '084-5 one answer of two keeps clarification';
  assert pg_temp.fails(format('select public.corporate_clarification_answer(%L, %L, %s, ''again'')', pg_temp.ctx('tok1'), pg_temp.ctx('req1'), q1), 'already answered'), '084-6 a question is answered once';
  r := public.corporate_clarification_answer(pg_temp.ctx('tok1'), pg_temp.ctx('req1'), q2, 'English');
  assert r ->> 'status' = 'in_process' and (select status from public.corporate_service_requests where reference = pg_temp.ctx('req1')) = 'in_process', '084-7 last answer returns request to in_process';
  assert pg_temp.fails(format('update public.corporate_request_messages set body = ''edited'' where id = %s', q1), 'kept as sent'), '084-8 messages cannot be edited';
  assert pg_temp.fails(format('delete from public.corporate_request_messages where id = %s', q1), 'kept as sent'), '084-9 messages cannot be deleted';
  assert (select count(*) from public.corporate_q2c_audit where entity = 'request' and entity_no = pg_temp.ctx('req1')) = 4, '084-10 every step audited';
  raise notice 'PASS OMS-DEV-084 clarification workflow (10 checks)';
end $$;

-- ------------------------------------------------------------ 085 quotation creation
do $$
declare q jsonb; e jsonb; l jsonb;
begin
  q := public.q2c_quote_create(pg_temp.ctx('req1'), '{"currency":"USD","valid_days":30,"payment_terms_days":30,"notes":"Includes Arabic/English reports"}', 'admin@omsaze');
  perform pg_temp.put('qno', q ->> 'quote_no');
  assert q ->> 'quote_no' ~ '^QTN-[0-9]{6}-[0-9A-F]{5}$' and (q ->> 'revision')::int = 1 and q ->> 'status' = 'draft', '085-1 number QTN-YYMMDD-XXXXX revision 1 draft';
  select x into l from jsonb_array_elements(q -> 'lines') x where x ->> 'item_code' = 'mindproof_manager';
  assert (l ->> 'unit_minor')::int = 2000 and l ->> 'exam_tag' = 'manager-reasoning-score' and (l ->> 'quantity')::int = 40, '085-2 MRS line uses corporate default price USD 20.00 x 40';
  select x into l from jsonb_array_elements(q -> 'lines') x where x ->> 'item_code' = 'cognitive_manager';
  assert (l ->> 'unit_minor')::int = 1500, '085-3 Cognitive line uses this company''s own price USD 15.00 (company > corporate default > individual)';
  assert (q ->> 'subtotal_minor')::int = 40*2000 + 10*1500 and (q ->> 'total_minor')::int = 95000, '085-4 total USD 950.00';
  assert pg_temp.fails(format('select public.q2c_quote_create(%L, ''{}'', ''admin'')', pg_temp.ctx('req1')), 'already has a quotation'), '085-5 one quotation family per request';
  assert pg_temp.fails(format('select public.q2c_quote_create(%L, ''{"lines":{"hacker_item":{"quantity":1}}}'', ''admin'')', pg_temp.ctx('req2')), 'Unknown item'), '085-6 unknown item refused';
  e := public.q2c_quote_create(pg_temp.ctx('req2'), '{"currency":"EGP","lines":{"mindproof_manager":{"discount_percent":10}}}', 'admin@omsaze');
  perform pg_temp.put('qno2', e ->> 'quote_no');
  assert (e -> 'lines' -> 0 ->> 'unit_minor')::int = 95000 and (e -> 'lines' -> 0 ->> 'line_total_minor')::int = 427500
     and e -> 'fx' ->> 'rate_kind' = 'sell' and (e -> 'fx' ->> 'rate')::numeric = 47.5, '085-7 EGP quotation: USD 20.00 x CBE sell 47.50 = EGP 950.00, 5 x 10% off = EGP 4,275.00, rate snapshot kept';
  assert pg_temp.fails(format('select public.q2c_quote_create(%L, ''{"currency":"JPY"}'', ''admin'')', pg_temp.ctx('req3')), 'not enabled'), '085-8 currency must be enabled';
  assert (select status from public.corporate_service_requests where reference = pg_temp.ctx('req2')) = 'in_process', '085-9 new request moves to in_process';
  raise notice 'PASS OMS-DEV-085 quotation creation (9 checks)';
end $$;

-- ------------------------------------------------------------ 086 quotation PDF data (PDF itself: tests/q2c-pdf.test.ts)
do $$ declare d jsonb; begin
  d := public.q2c_document('quotation', pg_temp.ctx('qno'));
  assert d -> 'company' ->> 'company_name' = 'Nile Test Co' and d -> 'company' ->> 'tax_no' = '123-456-789' and jsonb_array_length(d -> 'quotation' -> 'lines') = 2
     and d ->> 'request' = pg_temp.ctx('req1'), '086-1 document has bill-to, lines and request reference';
  assert pg_temp.fails(format('select public.corporate_document(%L, ''quotation'', %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'Unknown document'), '086-2 company cannot download a draft';
  raise notice 'PASS OMS-DEV-086 quotation document data (2 checks)';
end $$;

-- ------------------------------------------------------------ 087 revision control
do $$ declare q jsonb; r1 public.corporate_quotations; begin
  q := public.q2c_quote_send(pg_temp.ctx('qno'), 'admin@omsaze');
  assert q ->> 'status' = 'sent' and (select status from public.corporate_service_requests where reference = pg_temp.ctx('req1')) = 'quoted', '087-1 sent; request quoted';
  assert (public.corporate_document(pg_temp.ctx('tok1'), 'quotation', pg_temp.ctx('qno')) -> 'quotation' ->> 'status') = 'sent', '087-2 company can download the sent quotation';
  assert pg_temp.fails(format('update public.corporate_quotations set total_minor = 1 where quote_no = %L', pg_temp.ctx('qno')), 'cannot be changed'), '087-3 sent quotation is frozen';
  assert pg_temp.fails(format('update public.corporate_quotation_lines set unit_minor = 1 where quotation_id = (select id from public.corporate_quotations where quote_no = %L)', pg_temp.ctx('qno')), 'locked after sending'), '087-4 sent lines are frozen';
  assert pg_temp.fails(format('delete from public.corporate_quotations where quote_no = %L', pg_temp.ctx('qno')), 'kept'), '087-5 quotations are never deleted';
  assert pg_temp.fails(format('select public.q2c_quote_revise(%L, ''{}'', ''admin'')', pg_temp.ctx('qno')), 'reason required'), '087-6 revision needs a reason';
  q := public.q2c_quote_revise(pg_temp.ctx('qno'), '{"reason":"Volume discount on MRS","lines":{"mindproof_manager":{"discount_percent":5}}}', 'admin@omsaze');
  assert (q ->> 'revision')::int = 2 and q ->> 'status' = 'draft' and (q ->> 'total_minor')::int = 40*1900 + 15000, '087-7 revision 2 draft, MRS 5% off, total USD 910.00';
  select * into r1 from public.corporate_quotations where quote_no = pg_temp.ctx('qno') and revision = 1;
  assert r1.status = 'superseded' and r1.total_minor = 95000, '087-8 revision 1 superseded and unchanged (USD 950.00 kept)';
  perform public.q2c_quote_send(pg_temp.ctx('qno'), 'admin@omsaze');
  assert pg_temp.fails(format('select public.q2c_quote_send(%L, ''a'')', pg_temp.ctx('qno')), 'Only a draft'), '087-9 a revision is sent once';
  assert (select count(*) from public.corporate_q2c_audit where entity = 'quotation' and action = 'revised') = 1, '087-10 revision audited with old and new totals';
  raise notice 'PASS OMS-DEV-087 revision control (10 checks)';
end $$;

-- ------------------------------------------------------------ 088 negotiation and counteroffers
do $$ declare r jsonb; q jsonb; begin
  -- 087-9 above sent revision 2
  assert pg_temp.fails(format('select public.corporate_quote_counter(%L, %L, ''{"revision":1,"lines":{"mindproof_manager":1500}}'')', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'newer revision'), '088-1 counter on an old revision refused';
  assert pg_temp.fails(format('select public.corporate_quote_counter(%L, %L, ''{"revision":2,"lines":{"mindproof_manager":1500}}'')', pg_temp.ctx('tok2'), pg_temp.ctx('qno')), 'Unknown quotation'), '088-2 another company cannot counter';
  assert pg_temp.fails(format('select public.corporate_quote_counter(%L, %L, ''{"revision":2,"lines":{"mindproof_manager":15.5}}'')', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'whole minor'), '088-3 fractional price refused';
  r := public.corporate_quote_counter(pg_temp.ctx('tok1'), pg_temp.ctx('qno'), '{"revision":2,"message":"Budget is USD 15 per MRS seat","lines":{"mindproof_manager":1500}}');
  assert r ->> 'status' = 'countered', '088-4 counteroffer recorded, quotation countered';
  assert pg_temp.fails(format('select public.corporate_quote_accept(%L, %L, 2, ''A Person'', ''CFO'')', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'cannot be accepted'), '088-5 countered quotation cannot be accepted until OMSAZE answers';
  q := public.q2c_counter_respond(pg_temp.ctx('qno'), 'reject', 'Lowest is USD 18', 'admin@omsaze');
  assert q ->> 'status' = 'sent' and (q ->> 'revision')::int = 2, '088-6 reject: revision 2 stands, back to sent';
  r := public.corporate_quote_counter(pg_temp.ctx('tok1'), pg_temp.ctx('qno'), '{"revision":2,"message":"OK at USD 18","lines":{"mindproof_manager":1800}}');
  q := public.q2c_counter_respond(pg_temp.ctx('qno'), 'accept', null, 'admin@omsaze');
  assert (q ->> 'revision')::int = 3 and q ->> 'status' = 'draft' and (q ->> 'total_minor')::int = 40*1800 + 15000, '088-7 accept: revision 3 at the proposed USD 18.00, total USD 870.00';
  assert (select count(*) from public.corporate_request_messages where kind = 'counteroffer') = 2 and (select count(*) from public.corporate_request_messages where kind = 'counter_reply') = 2, '088-8 full negotiation history kept';
  perform public.q2c_quote_send(pg_temp.ctx('qno'), 'admin@omsaze');
  raise notice 'PASS OMS-DEV-088 negotiation and counteroffers (8 checks)';
end $$;

-- ------------------------------------------------------------ 089 company acceptance and 090 agreed price locking
do $$ declare r jsonb; h text; n int; begin
  assert pg_temp.fails(format('select public.corporate_quote_accept(%L, %L, 2, ''A Person'', ''CFO'')', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'newer revision'), '089-1 cannot accept an old revision';
  assert pg_temp.fails(format('select public.corporate_quote_accept(%L, %L, 3, '''', '''')', pg_temp.ctx('tok1'), pg_temp.ctx('qno')), 'Name'), '089-2 name of the person accepting required';
  assert pg_temp.fails(format('select public.corporate_quote_accept(%L, %L, 3, ''X Y'', '''')', pg_temp.ctx('tok2'), pg_temp.ctx('qno')), 'Unknown quotation'), '089-3 another company cannot accept';
  r := public.corporate_quote_accept(pg_temp.ctx('tok1'), pg_temp.ctx('qno'), 3, 'Mona Adel', 'HR Director');
  assert r ->> 'status' = 'accepted' and (r ->> 'total_minor')::int = 87000, '089-4 revision 3 accepted at USD 870.00';
  assert (select status from public.corporate_service_requests where reference = pg_temp.ctx('req1')) = 'approved', '089-5 request approved';
  assert (select decided_by from public.corporate_quotations where quote_no = pg_temp.ctx('qno') and revision = 3) = 'company:Mona Adel (HR Director)', '089-6 who accepted is recorded';
  -- decline path on request 2 (EGP)
  perform public.q2c_quote_send(pg_temp.ctx('qno2'), 'admin@omsaze');
  r := public.corporate_quote_decline(pg_temp.ctx('tok1'), pg_temp.ctx('qno2'), 1, 'Not this quarter');
  assert r ->> 'status' = 'declined' and (select status from public.corporate_service_requests where reference = pg_temp.ctx('req2')) = 'in_process', '089-7 decline returns request to in_process';
  -- expiry: a sent quotation past its validity cannot be accepted (validity moved back with the guard off, test only)
  perform public.q2c_quote_revise(pg_temp.ctx('qno2'), '{"reason":"reopen","reopen":true}', 'admin@omsaze');
  perform public.q2c_quote_send(pg_temp.ctx('qno2'), 'admin@omsaze');
  alter table public.corporate_quotations disable trigger corporate_quotations_guard;
  update public.corporate_quotations set valid_until = now() - interval '1 minute' where quote_no = pg_temp.ctx('qno2') and revision = 2;
  alter table public.corporate_quotations enable trigger corporate_quotations_guard;
  assert pg_temp.fails(format('select public.corporate_quote_accept(%L, %L, 2, ''Mona Adel'', '''')', pg_temp.ctx('tok1'), pg_temp.ctx('qno2')), 'expired'), '089-8 expired quotation cannot be accepted';
  n := public.q2c_expire_quotations(); raise notice 'expired %', n;
  assert n = 1 and (select status from public.corporate_quotations where quote_no = pg_temp.ctx('qno2') and revision = 2) = 'expired', '089-9 daily job expires it';
  raise notice 'PASS OMS-DEV-089 company quotation acceptance (9 checks)';

  -- 090
  select min(lock_hash) into h from public.corporate_agreed_prices where quotation_id = (select id from public.corporate_quotations where quote_no = pg_temp.ctx('qno') and revision = 3);
  assert (select count(*) from public.corporate_agreed_prices where request_id = (select id from public.corporate_service_requests where reference = pg_temp.ctx('req1'))) = 2
     and h ~ '^[0-9a-f]{64}$', '090-1 two agreed price rows with a SHA-256 lock';
  assert (select unit_minor from public.corporate_agreed_prices where item_code = 'mindproof_manager' and lock_hash = h) = 1800
     and (select list_unit_minor from public.corporate_agreed_prices where item_code = 'mindproof_manager' and lock_hash = h) = 2000, '090-2 agreed USD 18.00 kept next to list USD 20.00';
  assert pg_temp.fails('update public.corporate_agreed_prices set unit_minor = 1', 'locked'), '090-3 agreed prices cannot be changed';
  assert pg_temp.fails('delete from public.corporate_agreed_prices', 'locked'), '090-4 agreed prices cannot be deleted';
  assert pg_temp.fails(format('select public.q2c_quote_revise(%L, ''{"reason":"try"}'', ''admin'')', pg_temp.ctx('qno')), 'locked'), '090-5 accepted quotation cannot be revised';
  perform public.commerce_price_set('corporate_default', null, 'manager-reasoning-score', 2400, 'USD', 'test');
  assert (select unit_minor from public.corporate_agreed_prices where item_code = 'mindproof_manager' and lock_hash = h) = 1800, '090-6 later list price change (USD 24.00) does not touch the agreed price';
  assert h = encode(sha256(convert_to(public.q2c_quote_json((select q from public.corporate_quotations q where quote_no = pg_temp.ctx('qno') and revision = 3))::text, 'UTF8')), 'hex'), '090-7 lock hash re-computes from the stored quotation';
  assert (select jsonb_object_agg(item_code, quantity) from public.corporate_service_request_lines where request_id = (select id from public.corporate_service_requests where reference = pg_temp.ctx('req1')))
         = '{"mindproof_manager":40,"cognitive_manager":10}'::jsonb, '090-8 request lines equal the agreed quantities';
  raise notice 'PASS OMS-DEV-090 final agreed price locking (8 checks)';
end $$;

-- ------------------------------------------------------------ 091 PO upload and 092 PO validation / approval
do $$ declare r jsonb; cid text := pg_temp.ctx('cid1'); f jsonb; begin
  f := jsonb_build_object('po_number', 'PO-7781', 'po_date', current_date, 'amount_minor', 87000, 'currency', 'USD',
       'file_path', 'po/' || cid || '/PO-7781.pdf', 'file_name', 'PO-7781.pdf', 'file_mime', 'application/pdf', 'file_size', 48211,
       'file_sha256', repeat('ab', 32));
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno2'), f), 'No accepted quotation'), '091-1 PO only after acceptance';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok2'), pg_temp.ctx('qno'), f), 'No accepted quotation'), '091-2 another company cannot upload';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"file_mime":"application/x-msdownload"}'), 'not valid'), '091-3 only PDF/PNG/JPEG';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || jsonb_build_object('file_path', 'po/' || pg_temp.ctx('cid2') || '/x.pdf')), 'does not belong'), '091-4 file must sit in the company''s own folder';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"file_size":20000000}'), 'not valid'), '091-5 max 10 MB';
  -- wrong amount: accepted for review but flagged
  r := public.corporate_po_submit(pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"amount_minor":95000}');
  perform pg_temp.put('po1', r ->> 'po_id');
  assert (r -> 'checks' ->> 'amount_matches')::boolean is false and (r -> 'checks' ->> 'currency_matches')::boolean, '091-6 amount mismatch flagged at upload';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"po_number":"PO-7782"}'), 'already under review'), '091-7 one PO under review at a time';
  raise notice 'PASS OMS-DEV-091 purchase order upload (7 checks)';

  assert pg_temp.fails(format('select public.q2c_po_review(%s, ''approve'', null, ''admin'')', pg_temp.ctx('po1')), 'checks failed: amount_matches'), '092-1 approval refused while a check fails';
  assert pg_temp.fails(format('select public.q2c_po_review(%s, ''reject'', '''', ''admin'')', pg_temp.ctx('po1')), 'note is required'), '092-2 rejection needs a note';
  r := public.q2c_po_review(pg_temp.ctx('po1')::bigint, 'reject', 'PO amount must be USD 870.00', 'admin@omsaze');
  assert r ->> 'status' = 'rejected', '092-3 rejected with reason';
  assert pg_temp.fails(format('update public.corporate_purchase_orders set amount_minor = 87000 where id = %s', pg_temp.ctx('po1')), 'cannot be changed'), '092-4 PO details are immutable';
  assert pg_temp.fails(format('select public.corporate_po_submit(%L, %L, %L)', pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"po_date":"2099-01-01","po_number":"PO-7790"}'), 'x^') is false, '091/092 future-dated PO is accepted for review but flagged';
  assert (select (checks ->> 'date_not_future')::boolean from public.corporate_purchase_orders where po_number = 'PO-7790') is false, '092-5 future PO date flagged';
  perform public.q2c_po_review(id, 'reject', 'Date in the future', 'admin@omsaze') from public.corporate_purchase_orders where po_number = 'PO-7790';
  r := public.corporate_po_submit(pg_temp.ctx('tok1'), pg_temp.ctx('qno'), f || '{"po_number":"PO-7791"}');
  assert (select bool_and(value::text::boolean) from jsonb_each(r -> 'checks') where jsonb_typeof(value) = 'boolean'), '092-6 corrected PO passes every check';
  r := public.q2c_po_review((r ->> 'po_id')::bigint, 'approve', null, 'admin@omsaze');
  assert r ->> 'status' = 'approved', '092-7 approved';
  assert pg_temp.fails(format('select public.q2c_po_review(%s, ''reject'', ''late'', ''admin'')', r ->> 'po_id'), 'already approved'), '092-8 decision is final';
  raise notice 'PASS OMS-DEV-092 PO validation and approval (8 checks)';
end $$;

-- ------------------------------------------------------------ 093 invoice + ERP outbox and 094 invoice document
do $$ declare inv jsonb; o record; n int; d jsonb; begin
  -- request 3 (company 2): accepted without a PO -> invoice refused without waiver
  perform public.q2c_quote_create(pg_temp.ctx('req3'), '{}', 'admin@omsaze');
  perform pg_temp.put('qno3', (select quote_no from public.corporate_quotations where request_id = (select id from public.corporate_service_requests where reference = pg_temp.ctx('req3'))));
  perform public.q2c_quote_send(pg_temp.ctx('qno3'), 'admin@omsaze');
  perform public.corporate_quote_accept(pg_temp.ctx('tok2'), pg_temp.ctx('qno3'), 1, 'Omar Said', 'Owner');
  assert pg_temp.fails(format('select public.q2c_invoice_issue(%L, ''admin'')', pg_temp.ctx('qno3')), 'approved purchase order is required'), '093-1 no invoice without approved PO';
  assert pg_temp.fails(format('select public.q2c_invoice_issue(%L, ''admin'')', pg_temp.ctx('qno2')), 'No accepted quotation'), '093-2 no invoice for a quotation that is not accepted';
  inv := public.q2c_invoice_issue(pg_temp.ctx('qno'), 'admin@omsaze');
  perform pg_temp.put('inv1', inv ->> 'invoice_no');
  assert inv ->> 'invoice_no' = 'INV-' || extract(year from now() at time zone 'Africa/Cairo') || '-000001' and (inv ->> 'total_minor')::int = 87000
     and inv ->> 'currency' = 'USD' and (inv ->> 'due_date')::date = (inv ->> 'issue_date')::date + 30, '093-3 INV-YYYY-000001 = agreed USD 870.00, due in 30 days';
  assert inv -> 'bill_to' ->> 'billing_email' = 'ap1@t30.example' and inv -> 'bill_to' ->> 'tax_no' = '123-456-789', '093-4 bill-to snapshot with tax number and billing email';
  assert pg_temp.fails(format('select public.q2c_invoice_issue(%L, ''admin'')', pg_temp.ctx('qno')), 'already exists'), '093-5 one invoice per accepted quotation';
  inv := public.q2c_invoice_issue(pg_temp.ctx('qno3'), 'admin@omsaze', 'Small order, owner waived PO');
  perform pg_temp.put('inv2', inv ->> 'invoice_no');
  assert inv ->> 'invoice_no' like '%-000002' and inv ->> 'po_waiver_note' is not null and (inv ->> 'total_minor')::int = 3 * 1800, '093-6 waiver invoice numbered next (no gaps); company 2 pays individual Cognitive USD 18.00';
  assert pg_temp.fails(format('update public.corporate_invoices set total_minor = 1 where invoice_no = %L', pg_temp.ctx('inv1')), 'cannot be changed'), '093-7 issued invoice is frozen';
  assert pg_temp.fails(format('delete from public.corporate_invoices where invoice_no = %L', pg_temp.ctx('inv1')), 'kept'), '093-8 invoices are never deleted';
  assert (select count(*) from public.corporate_erp_outbox where kind = 'invoice') = 2
     and (select payload ->> 'schema' from public.corporate_erp_outbox where doc_no = pg_temp.ctx('inv1')) = 'omsaze-erp-invoice-v1', '093-9 each invoice queued once for ERP';
  select count(*) into n from public.q2c_erp_claim(10);
  assert n = 2 and (select count(*) from public.q2c_erp_claim(10)) = 0, '093-10 ERP rows claimed once (second worker gets nothing)';
  for o in select * from public.corporate_erp_outbox where status = 'sending' loop
    perform public.q2c_erp_done(o.id, o.doc_no = pg_temp.ctx('inv1'), case when o.doc_no = pg_temp.ctx('inv1') then 'ERP-DOC-1' end, 'ERP endpoint not configured');
  end loop;
  assert (select status from public.corporate_erp_outbox where doc_no = pg_temp.ctx('inv1')) = 'sent' and (select status from public.corporate_erp_outbox where doc_no = pg_temp.ctx('inv2')) = 'failed'
     and (select count(*) from public.q2c_erp_claim(10)) = 1, '093-11 failed ERP row is retried, sent row never again';
  raise notice 'PASS OMS-DEV-093 invoice generation and ERP outbox (11 checks)';

  d := public.corporate_document(pg_temp.ctx('tok1'), 'invoice', pg_temp.ctx('inv1'));
  assert d -> 'invoice' ->> 'invoice_no' = pg_temp.ctx('inv1') and d ->> 'po_number' = 'PO-7791' and d ->> 'quotation' = pg_temp.ctx('qno') || '-R3'
     and jsonb_array_length(d -> 'invoice' -> 'lines') = 2, '094-1 invoice document: lines, PO number, quotation revision';
  assert pg_temp.fails(format('select public.corporate_document(%L, ''invoice'', %L)', pg_temp.ctx('tok2'), pg_temp.ctx('inv1')), 'Unknown document'), '094-2 another company cannot download it';
  raise notice 'PASS OMS-DEV-094 invoice document data (2 checks)';
end $$;

-- ------------------------------------------------------------ 099 collections and 100 overdue reminders (+ payment closes the loop)
do $$ declare c jsonb; r jsonb; m jsonb; n int; begin
  r := public.q2c_invoice_record_payment(pg_temp.ctx('inv1'), 30000, 'bank_transfer', 'NBE-TRX-0001', now() - interval '1 hour', 'admin@omsaze');
  assert r ->> 'status' = 'partially_paid' and (r ->> 'paid_minor')::int = 30000, '099-1 partial payment USD 300.00';
  r := public.q2c_invoice_record_payment(pg_temp.ctx('inv1'), 30000, 'bank_transfer', 'NBE-TRX-0001', now() - interval '1 hour', 'admin@omsaze');
  assert (r ->> 'duplicate')::boolean and (r ->> 'paid_minor')::int = 30000, '099-2 same bank reference twice changes nothing';
  assert pg_temp.fails(format('select public.q2c_invoice_record_payment(%L, 99999, ''bank_transfer'', ''NBE-TRX-0002'', now(), ''a'')', pg_temp.ctx('inv1')), 'more than the outstanding'), '099-3 overpayment refused';
  -- move both invoices' due dates back (test only) to see aging
  alter table public.corporate_invoices disable trigger corporate_invoices_guard;
  update public.corporate_invoices set issue_date = current_date - 40, due_date = current_date - 10 where invoice_no = pg_temp.ctx('inv1');
  update public.corporate_invoices set issue_date = current_date - 100, due_date = current_date - 70 where invoice_no = pg_temp.ctx('inv2');
  alter table public.corporate_invoices enable trigger corporate_invoices_guard;
  c := public.q2c_collections();
  assert (c -> 'totals' -> 'USD' ->> 'outstanding_minor')::int = 57000 + 5400 and (c -> 'totals' -> 'USD' -> 'buckets' ->> '1_30')::int = 57000
     and (c -> 'totals' -> 'USD' -> 'buckets' ->> '61_90')::int = 5400, '099-4 outstanding USD 624.00 aged: 570.00 in 1-30 days, 54.00 in 61-90 days';
  assert (c -> 'invoices' -> 0 ->> 'invoice_no') = pg_temp.ctx('inv2'), '099-5 most overdue first';
  perform public.q2c_collection_note(pg_temp.ctx('inv1'), 'Called AP, promised transfer', current_date + 3, 'admin@omsaze');
  assert (select last_note ->> 'promised_date' from public.corporate_receivables where invoice_no = pg_temp.ctx('inv1')) = (current_date + 3)::text, '099-6 promise-to-pay note shows on the receivable';
  raise notice 'PASS OMS-DEV-099 outstanding collection management (6 checks)';

  -- 100
  n := public.q2c_reminders_enqueue();
  assert n = 2, '100-1 one reminder queued per overdue invoice';
  assert (select stage from public.corporate_invoice_reminders where status = 'queued' and invoice_id = (select id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1'))) = 'overdue_7'
     and (select count(*) from public.corporate_invoice_reminders where status = 'skipped' and invoice_id = (select id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1'))) = 2, '100-2 10 days overdue: overdue_7 queued, due_soon and overdue_1 skipped (no burst)';
  assert (select stage from public.corporate_invoice_reminders where status = 'queued' and invoice_id = (select id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv2'))) = 'overdue_30', '100-3 70 days overdue: overdue_30';
  assert public.q2c_reminders_enqueue() = 0, '100-4 running the job again queues nothing new';
  m := public.q2c_reminder_claim(10);
  assert jsonb_array_length(m) = 2 and jsonb_array_length(public.q2c_reminder_claim(10)) = 0, '100-5 claimed once; a parallel worker gets nothing (no duplicate send)';
  assert (select m0 ->> 'to' from jsonb_array_elements(m) m0 where m0 ->> 'invoice_no' = pg_temp.ctx('inv1')) = 'ap1@t30.example'
     and (select (m0 ->> 'outstanding_minor')::int from jsonb_array_elements(m) m0 where m0 ->> 'invoice_no' = pg_temp.ctx('inv1')) = 57000, '100-6 reminder goes to billing email with outstanding USD 570.00';
  perform public.q2c_reminder_done((m0 ->> 'reminder_id')::bigint, m0 ->> 'invoice_no' = pg_temp.ctx('inv1'), 'resend-1', 'smtp 451') from jsonb_array_elements(m) m0;
  assert pg_temp.fails(format('select public.q2c_reminder_done(%s, true, ''x'', null)', (select id from public.corporate_invoice_reminders where status = 'sent')), 'not being sent'), '100-7 a sent reminder cannot be sent again';
  for n in 2..6 loop
    m := public.q2c_reminder_claim(10);
    exit when jsonb_array_length(m) = 0;
    perform public.q2c_reminder_done((m -> 0 ->> 'reminder_id')::bigint, false, null, 'smtp 451');
  end loop;
  assert (select attempts from public.corporate_invoice_reminders where status = 'failed') = 5 and jsonb_array_length(public.q2c_reminder_claim(10)) = 0, '100-8 failed send retried up to 5 attempts, then left for a person';
  raise notice 'PASS OMS-DEV-100 overdue payment reminders (8 checks)';

  -- payment completes: invoice paid, reminders cancelled, request paid, seat balance opens (OMS-MND-261127-07)
  insert into public.corporate_invoice_reminders (invoice_id, stage) select id, 'overdue_14' from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1');
  r := public.q2c_invoice_record_payment(pg_temp.ctx('inv1'), 57000, 'paymob', 'PMB-998877', now(), 'admin@omsaze');
  assert r ->> 'status' = 'paid' and (r -> 'balance_opened' ->> 'status') = 'paid', '099-7 full payment: invoice paid, request marked paid';
  assert (select status from public.corporate_invoice_reminders where stage = 'overdue_14' and invoice_id = (select id from public.corporate_invoices where invoice_no = pg_temp.ctx('inv1'))) = 'cancelled', '100-9 paid invoice: queued reminder cancelled';
  assert (select jsonb_object_agg(item_code, granted) from public.corporate_request_balances where reference = pg_temp.ctx('req1')) = '{"mindproof_manager":40,"cognitive_manager":10}'::jsonb, '099-8 seat balance 40 MRS + 10 Cognitive opened';
  assert (select payment_ref from public.corporate_service_requests where reference = pg_temp.ctx('req1')) = pg_temp.ctx('inv1')
     and (select amount_usd_cents from public.corporate_service_requests where reference = pg_temp.ctx('req1')) = 87000, '099-9 request carries invoice number and USD 870.00';
  assert (select count(*) from public.corporate_erp_outbox where kind = 'payment') = 2, '099-10 both payments queued for ERP reconciliation';
  assert pg_temp.fails(format('select public.q2c_invoice_void(%L, ''x'', ''a'')', pg_temp.ctx('inv1')), 'has payments'), '093-12 paid invoice cannot be voided';
  raise notice 'PASS OMS-DEV-099/100 payment closes the loop (6 checks)';
end $$;

-- ------------------------------------------------------------ permissions (lesson 27 Nov: test as the real roles)
do $$ begin
  assert not has_function_privilege('anon', 'public.q2c_quote_create(text,jsonb,text)', 'execute'), 'SEC-1 anon cannot create quotations';
  assert not has_function_privilege('anon', 'public.q2c_invoice_record_payment(text,bigint,text,text,timestamptz,text)', 'execute'), 'SEC-2 anon cannot record payments';
  assert not has_function_privilege('anon', 'public.corporate_po_submit(text,text,jsonb)', 'execute'), 'SEC-3 PO submit only through the edge function (file stored first)';
  assert has_function_privilege('service_role', 'public.q2c_quote_create(text,jsonb,text)', 'execute')
     and has_function_privilege('service_role', 'public.q2c_reminder_claim(int)', 'execute')
     and has_function_privilege('service_role', 'public.corporate_po_submit(text,text,jsonb)', 'execute'), 'SEC-4 service_role keeps execute';
  assert has_function_privilege('service_role', 'public.corporate_company_for_token(text)', 'execute')
     and not has_function_privilege('anon', 'public.corporate_company_for_token(text)', 'execute'), 'SEC-4b service_role (not anon) resolves a company token for the PO folder';
  assert has_function_privilege('anon', 'public.corporate_quote_accept(text,text,int,text,text)', 'execute'), 'SEC-5 company functions callable with a session token';
  assert not has_table_privilege('anon', 'public.corporate_invoices', 'select') and not has_table_privilege('authenticated', 'public.corporate_quotations', 'select'), 'SEC-6 tables closed to anon/authenticated';
  assert (select bool_and(relrowsecurity) from pg_class where relname in ('corporate_quotations','corporate_invoices','corporate_purchase_orders','corporate_agreed_prices','corporate_invoice_reminders')), 'SEC-7 RLS on';
  raise notice 'PASS security (8 checks)';
end $$;
set role service_role;
do $$ begin
  perform public.q2c_admin_overview();
  perform public.q2c_collections();
  raise notice 'PASS service_role can run the admin overview and collections';
end $$;
reset role;
set role anon;
do $$ declare ok boolean; begin
  begin perform public.q2c_admin_overview(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'SEC-8 anon refused';
  raise notice 'PASS anon refused on admin functions';
end $$;
reset role;
select 'ALL Q2C TESTS PASSED' as result;
