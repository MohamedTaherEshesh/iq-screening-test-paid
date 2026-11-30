-- OMS-MND-261130-37 = OMS-DEV-098: payment reconciliation on the internal OMSAZE ERP foundation, external ERP interface prepared.
-- PROPOSED, not applied. Needs 202611300010, 202611300012, 202611300021. Apply after 202611300021.
-- What it adds:
--   * Bank statement lines (credits) entered or pasted by the OMSAZE admin, de-duplicated, matched to recorded bank-transfer
--     payments automatically (same reference + amount + currency, then same amount + currency + date when only one fits) or by hand.
--   * q2c_reconciliation(from, to): one report that checks invoices <-> payments <-> bank lines <-> Paymob checkouts <-> ERP outbox
--     <-> service request balances (corporate_request_ledger), and lists every exception with a code and the action to take.
--   * Sign-off runs (corporate_reconciliation_runs): a period can be signed off only with zero exceptions, or with a written note.
--   * q2c_reconciliation_export(run): the signed-off period as JSON schema 'omsaze-erp-reconciliation-v1', ready for an external ERP
--     later. Nothing is sent: the internal ERP foundation stays the only destination (erp_mode internal), so no external dependency.
begin;
create table if not exists public.corporate_bank_statement_lines (
  id            bigint generated always as identity primary key,
  account       text not null default 'main' check (account ~ '^[a-z0-9_-]{2,30}$'),
  value_date    date not null,
  amount_minor  bigint not null check (amount_minor > 0),          -- credits only (money received)
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  bank_ref      text not null check (char_length(bank_ref) between 3 and 120),
  description   text check (char_length(description) <= 300),
  status        text not null default 'unmatched' check (status in ('unmatched','matched','ignored')),
  matched_payment_id bigint unique references public.corporate_invoice_payments(id),
  match_rule    text check (match_rule in ('reference','amount_date','manual')),
  note          text check (char_length(note) <= 300),
  imported_by   text not null, imported_at timestamptz not null default clock_timestamp(),
  matched_by    text, matched_at timestamptz,
  unique (account, bank_ref, value_date, amount_minor),
  check ((status = 'matched') = (matched_payment_id is not null))
);
create table if not exists public.corporate_reconciliation_runs (
  id            bigint generated always as identity primary key,
  period_from   date not null, period_to date not null check (period_to >= period_from),
  report        jsonb not null,
  exceptions    int not null,
  signed_off_by text not null, signed_off_at timestamptz not null default clock_timestamp(),
  note          text check (char_length(note) <= 1000),
  check (exceptions = 0 or char_length(coalesce(note, '')) >= 10)
);
alter table public.corporate_bank_statement_lines enable row level security;
alter table public.corporate_reconciliation_runs enable row level security;
revoke all on public.corporate_bank_statement_lines, public.corporate_reconciliation_runs from public, anon, authenticated;
grant select on public.corporate_bank_statement_lines, public.corporate_reconciliation_runs to service_role;

alter table public.corporate_q2c_audit drop constraint if exists corporate_q2c_audit_entity_check;
alter table public.corporate_q2c_audit add constraint corporate_q2c_audit_entity_check
  check (entity in ('request','quotation','po','invoice','payment','reminder','erp','email','settings','checkout','reconciliation'));

-- Automatic matching. Rule 1: same reference, amount and currency. Rule 2: same amount, currency and date, only when exactly one
-- line and one payment fit (never guesses between two).
create or replace function public.q2c_bank_auto_match(p_by text) returns int language plpgsql security definer set search_path = '' as $$
declare l record; n int := 0; cand bigint; cnt int;
begin
  for l in select * from public.corporate_bank_statement_lines where status = 'unmatched' order by id for update loop
    select p.id into cand from public.corporate_invoice_payments p
     where p.method = 'bank_transfer' and p.currency = l.currency and p.amount_minor = l.amount_minor and upper(p.payment_ref) = upper(l.bank_ref)
       and not exists (select 1 from public.corporate_bank_statement_lines x where x.matched_payment_id = p.id) limit 1;
    if cand is not null then
      update public.corporate_bank_statement_lines set status = 'matched', matched_payment_id = cand, match_rule = 'reference', matched_by = p_by, matched_at = clock_timestamp() where id = l.id;
      n := n + 1; continue;
    end if;
    select count(*), min(p.id) into cnt, cand from public.corporate_invoice_payments p
     where p.method = 'bank_transfer' and p.currency = l.currency and p.amount_minor = l.amount_minor and p.received_at::date = l.value_date
       and not exists (select 1 from public.corporate_bank_statement_lines x where x.matched_payment_id = p.id);
    if cnt = 1 and (select count(*) from public.corporate_bank_statement_lines y where y.status = 'unmatched' and y.currency = l.currency
                      and y.amount_minor = l.amount_minor and y.value_date = l.value_date) = 1 then
      update public.corporate_bank_statement_lines set status = 'matched', matched_payment_id = cand, match_rule = 'amount_date', matched_by = p_by, matched_at = clock_timestamp() where id = l.id;
      n := n + 1;
    end if;
  end loop;
  if n > 0 then perform public.q2c_log('reconciliation', 'bank', 'auto_matched', jsonb_build_object('lines', n), p_by); end if;
  return n;
end $$;

-- Admin: add statement lines (JSON array of {value_date, amount_minor, currency, bank_ref, description, account}); duplicates skipped.
create or replace function public.q2c_bank_lines_import(p_lines jsonb, p_by text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x jsonb; added int := 0; skipped int := 0; matched int; rid bigint;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 500 then raise exception 'Add between 1 and 500 statement lines'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    if coalesce(x ->> 'amount_minor', '') !~ '^[0-9]{1,12}$' then raise exception 'Amount must be digits only, in minor units (line %)', added + skipped + 1; end if;
    if (x ->> 'value_date')::date > current_date then raise exception 'Value date must not be in the future (line %)', added + skipped + 1; end if;
    insert into public.corporate_bank_statement_lines (account, value_date, amount_minor, currency, bank_ref, description, imported_by)
    values (coalesce(nullif(x ->> 'account', ''), 'main'), (x ->> 'value_date')::date, (x ->> 'amount_minor')::bigint, upper(x ->> 'currency'),
            btrim(x ->> 'bank_ref'), left(x ->> 'description', 300), left(p_by, 200))
    on conflict (account, bank_ref, value_date, amount_minor) do nothing returning id into rid;
    if rid is null then skipped := skipped + 1; else added := added + 1; end if;
    rid := null;
  end loop;
  matched := public.q2c_bank_auto_match(p_by);
  perform public.q2c_log('reconciliation', 'bank', 'imported', jsonb_build_object('added', added, 'skipped', skipped, 'matched', matched), p_by);
  return jsonb_build_object('added', added, 'duplicates_skipped', skipped, 'auto_matched', matched);
end $$;

create or replace function public.q2c_bank_match(p_line bigint, p_payment bigint, p_by text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.corporate_bank_statement_lines; p public.corporate_invoice_payments;
begin
  select * into l from public.corporate_bank_statement_lines where id = p_line for update;
  select * into p from public.corporate_invoice_payments where id = p_payment;
  if l.id is null or p.id is null then raise exception 'Unknown statement line or payment'; end if;
  if l.status <> 'unmatched' then raise exception 'Statement line is already %', l.status; end if;
  if p.method <> 'bank_transfer' then raise exception 'Only bank transfers are matched to bank lines'; end if;
  if p.currency <> l.currency or p.amount_minor <> l.amount_minor then raise exception 'Amount or currency differs (line %, payment %)', l.amount_minor, p.amount_minor; end if;
  if exists (select 1 from public.corporate_bank_statement_lines where matched_payment_id = p.id) then raise exception 'Payment is already matched'; end if;
  update public.corporate_bank_statement_lines set status = 'matched', matched_payment_id = p.id, match_rule = 'manual', matched_by = p_by, matched_at = clock_timestamp() where id = l.id returning * into l;
  perform public.q2c_log('reconciliation', 'bank', 'matched', jsonb_build_object('line', l.id, 'payment', p.id), p_by);
  return to_jsonb(l);
end $$;
create or replace function public.q2c_bank_unmatch(p_line bigint, p_by text, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.corporate_bank_statement_lines;
begin
  if char_length(coalesce(btrim(p_note), '')) < 5 then raise exception 'A note is required'; end if;
  update public.corporate_bank_statement_lines set status = 'unmatched', matched_payment_id = null, match_rule = null, matched_by = null, matched_at = null, note = left(p_note, 300)
   where id = p_line and status in ('matched','ignored') returning * into l;
  if l.id is null then raise exception 'Statement line is not matched or ignored'; end if;
  perform public.q2c_log('reconciliation', 'bank', 'unmatched', jsonb_build_object('line', l.id, 'note', p_note), p_by);
  return to_jsonb(l);
end $$;
create or replace function public.q2c_bank_ignore(p_line bigint, p_by text, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.corporate_bank_statement_lines;
begin
  if char_length(coalesce(btrim(p_note), '')) < 5 then raise exception 'A note is required (why this credit is not a customer payment)'; end if;
  update public.corporate_bank_statement_lines set status = 'ignored', note = left(p_note, 300), matched_by = p_by, matched_at = clock_timestamp()
   where id = p_line and status = 'unmatched' returning * into l;
  if l.id is null then raise exception 'Only an unmatched statement line can be ignored'; end if;
  perform public.q2c_log('reconciliation', 'bank', 'ignored', jsonb_build_object('line', l.id, 'note', p_note), p_by);
  return to_jsonb(l);
end $$;

-- The report. Every exception: code, document, detail, action. Read-only.
create or replace function public.q2c_reconciliation(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ex jsonb := '[]'::jsonb; summary jsonb; erp_mode text;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'Choose a period of up to one year'; end if;
  select s.erp_mode into erp_mode from public.corporate_q2c_settings s where id = 1;
  -- R1 invoice paid amount = sum of its payments;  R2 status agrees with the amounts
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R1', 'doc', i.invoice_no, 'detail', format('invoice says %s paid, payments add up to %s', i.paid_minor, coalesce(s.t, 0)),
             'action', 'Check the payment history of this invoice')) from public.corporate_invoices i
             left join lateral (select sum(p.amount_minor) t from public.corporate_invoice_payments p where p.invoice_id = i.id) s on true
            where i.issue_date between p_from and p_to and i.paid_minor <> coalesce(s.t, 0)), '[]');
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R2', 'doc', i.invoice_no, 'detail', format('status %s with %s of %s paid', i.status, i.paid_minor, i.total_minor),
             'action', 'Status must follow the amounts')) from public.corporate_invoices i
            where i.issue_date between p_from and p_to and i.status <> 'void'
              and ((i.paid_minor = i.total_minor) <> (i.status = 'paid') or (i.paid_minor > 0 and i.paid_minor < i.total_minor) <> (i.status = 'partially_paid'))), '[]');
  -- R3 / R4 every payment and invoice reached the ERP (internal foundation or external)
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R3', 'doc', i.invoice_no || '/' || p.id, 'detail', coalesce('ERP message ' || o.status || coalesce(': ' || o.last_error, ''), 'no ERP message'),
             'action', 'Delivery page: requeue the ERP message')) from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id
             left join public.corporate_erp_outbox o on o.kind = 'payment' and o.doc_no = i.invoice_no || '/' || p.id
            where p.received_at::date between p_from and p_to and (o.id is null or (o.status <> 'sent' and o.created_at < clock_timestamp() - interval '1 hour'))), '[]');
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R4', 'doc', i.invoice_no, 'detail', coalesce('ERP message ' || o.status || coalesce(': ' || o.last_error, ''), 'no ERP message'),
             'action', 'Delivery page: requeue the ERP message')) from public.corporate_invoices i
             left join public.corporate_erp_outbox o on o.kind = 'invoice' and o.doc_no = i.invoice_no
            where i.issue_date between p_from and p_to and (o.id is null or (o.status <> 'sent' and o.created_at < clock_timestamp() - interval '1 hour'))), '[]');
  -- R5 bank transfers recorded but not on the bank statement;  R6 money on the statement not linked to a payment
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R5', 'doc', i.invoice_no || '/' || p.id, 'detail', format('%s %s ref %s on %s not found on the bank statement', p.currency, p.amount_minor, p.payment_ref, p.received_at::date),
             'action', 'Add the statement line or match it by hand')) from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id
            where p.method = 'bank_transfer' and p.received_at::date between p_from and p_to
              and not exists (select 1 from public.corporate_bank_statement_lines l where l.matched_payment_id = p.id)), '[]');
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R6', 'doc', 'BANK-' || l.id, 'detail', format('%s %s ref %s on %s', l.currency, l.amount_minor, l.bank_ref, l.value_date),
             'action', 'Record the customer payment, match it, or ignore it with a note')) from public.corporate_bank_statement_lines l
            where l.status = 'unmatched' and l.value_date between p_from and p_to), '[]');
  -- R7 Paymob money received that must be refunded;  R8 Paymob paid without a booked payment
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R7', 'doc', i.invoice_no, 'detail', coalesce(k.note, 'needs refund') || ' (Paymob transaction ' || coalesce(k.transaction_id::text, '?') || ')',
             'action', 'Refund in the Paymob dashboard (sandbox), then note it')) from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id = k.invoice_id
            where k.status = 'needs_refund' and k.created_at::date between p_from and p_to), '[]');
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R8', 'doc', i.invoice_no, 'detail', 'Paymob checkout paid without a booked payment', 'action', 'Investigate before sign-off'))
             from public.corporate_invoice_checkouts k join public.corporate_invoices i on i.id = k.invoice_id
            where k.status = 'paid' and (k.payment_id is null or not exists (select 1 from public.corporate_invoice_payments p where p.id = k.payment_id))
              and k.created_at::date between p_from and p_to), '[]');
  -- R9 internal ERP foundation: a fully paid invoice must have opened its service request balance
  ex := ex || coalesce((select jsonb_agg(jsonb_build_object('code', 'R9', 'doc', i.invoice_no, 'detail', format('request %s is %s, %s seat grants', r.reference, r.status,
                 (select count(*) from public.corporate_request_ledger g where g.request_id = r.id and g.kind = 'grant')),
             'action', 'Open the balance of the request (approve, then mark paid)')) from public.corporate_invoices i join public.corporate_service_requests r on r.id = i.request_id
            where i.status = 'paid' and i.paid_at::date between p_from and p_to
              and (r.status <> 'paid' or not exists (select 1 from public.corporate_request_ledger g where g.request_id = r.id and g.kind = 'grant'))), '[]');
  summary := jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to), 'erp_mode', coalesce(erp_mode, 'internal'),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'count', n, 'total_minor', t, 'paid_minor', pd, 'outstanding_minor', t - pd)) from
                  (select currency, count(*) n, sum(total_minor) t, sum(paid_minor) pd from public.corporate_invoices where status <> 'void' and issue_date between p_from and p_to group by currency) z), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'currency', currency, 'count', n, 'amount_minor', a)) from
                  (select method, currency, count(*) n, sum(amount_minor) a from public.corporate_invoice_payments where received_at::date between p_from and p_to group by method, currency) z), '[]'),
    'bank_lines', jsonb_build_object('matched', (select count(*) from public.corporate_bank_statement_lines where status = 'matched' and value_date between p_from and p_to),
                                     'unmatched', (select count(*) from public.corporate_bank_statement_lines where status = 'unmatched' and value_date between p_from and p_to),
                                     'ignored', (select count(*) from public.corporate_bank_statement_lines where status = 'ignored' and value_date between p_from and p_to)),
    'paymob', jsonb_build_object('paid', (select count(*) from public.corporate_invoice_checkouts where status = 'paid' and created_at::date between p_from and p_to),
                                 'needs_refund', (select count(*) from public.corporate_invoice_checkouts where status = 'needs_refund' and created_at::date between p_from and p_to)));
  return jsonb_build_object('summary', summary, 'exceptions', ex, 'exception_count', jsonb_array_length(ex), 'checked_at', clock_timestamp());
end $$;

create or replace function public.q2c_reconciliation_sign_off(p_from date, p_to date, p_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare rep jsonb := public.q2c_reconciliation(p_from, p_to); run public.corporate_reconciliation_runs;
begin
  if (rep ->> 'exception_count')::int > 0 and char_length(coalesce(btrim(p_note), '')) < 10 then
    raise exception '% exceptions are open: resolve them or write a note (10+ characters) explaining why the period is signed off', rep ->> 'exception_count';
  end if;
  insert into public.corporate_reconciliation_runs (period_from, period_to, report, exceptions, signed_off_by, note)
  values (p_from, p_to, rep, (rep ->> 'exception_count')::int, left(p_by, 200), nullif(btrim(p_note), '')) returning * into run;
  perform public.q2c_log('reconciliation', p_from || '..' || p_to, 'signed_off', jsonb_build_object('run', run.id, 'exceptions', run.exceptions), p_by);
  return jsonb_build_object('run_id', run.id, 'exceptions', run.exceptions);
end $$;

-- External ERP interface (prepared, not used): the signed-off period as one message. Same shape an ERP webhook would receive.
create or replace function public.q2c_reconciliation_export(p_run bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('schema', 'omsaze-erp-reconciliation-v1', 'run_id', r.id, 'period_from', r.period_from, 'period_to', r.period_to,
           'signed_off_by', r.signed_off_by, 'signed_off_at', r.signed_off_at, 'note', r.note, 'exceptions', r.exceptions,
           'summary', r.report -> 'summary',
           'payments', coalesce((select jsonb_agg(jsonb_build_object('invoice_no', i.invoice_no, 'payment_id', p.id, 'amount_minor', p.amount_minor, 'currency', p.currency,
                          'method', p.method, 'payment_ref', p.payment_ref, 'received_at', p.received_at,
                          'bank_line', (select jsonb_build_object('id', l.id, 'value_date', l.value_date, 'bank_ref', l.bank_ref, 'rule', l.match_rule)
                                          from public.corporate_bank_statement_lines l where l.matched_payment_id = p.id),
                          'erp_ref', (select o.erp_ref from public.corporate_erp_outbox o where o.kind = 'payment' and o.doc_no = i.invoice_no || '/' || p.id)) order by p.id)
                        from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id
                       where p.received_at::date between r.period_from and r.period_to), '[]'))
    from public.corporate_reconciliation_runs r where r.id = p_run $$;

create or replace function public.q2c_reconciliation_overview() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'bank_lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.value_date desc, l.id desc) from (select * from public.corporate_bank_statement_lines order by value_date desc, id desc limit 200) l), '[]'),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'from', r.period_from, 'to', r.period_to, 'exceptions', r.exceptions, 'by', r.signed_off_by,
                        'at', r.signed_off_at, 'note', r.note) order by r.id desc) from public.corporate_reconciliation_runs r), '[]'),
    'open_bank_transfers', coalesce((select jsonb_agg(jsonb_build_object('payment_id', p.id, 'invoice_no', i.invoice_no, 'amount_minor', p.amount_minor, 'currency', p.currency,
                        'payment_ref', p.payment_ref, 'received_at', p.received_at) order by p.id desc)
                        from public.corporate_invoice_payments p join public.corporate_invoices i on i.id = p.invoice_id
                       where p.method = 'bank_transfer' and not exists (select 1 from public.corporate_bank_statement_lines l where l.matched_payment_id = p.id)), '[]')) $$;

do $$ declare f text; begin
  foreach f in array array['q2c_bank_auto_match(text)','q2c_bank_lines_import(jsonb,text)','q2c_bank_match(bigint,bigint,text)','q2c_bank_unmatch(bigint,text,text)',
    'q2c_bank_ignore(bigint,text,text)','q2c_reconciliation(date,date)','q2c_reconciliation_sign_off(date,date,text,text)','q2c_reconciliation_export(bigint)',
    'q2c_reconciliation_overview()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
do $$ begin raise notice 'OMS-MND-261130-37 reconciliation (202611300022) applied'; end $$;
commit;
