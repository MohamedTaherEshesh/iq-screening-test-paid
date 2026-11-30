-- Rollback OMS-DEV-084..100 quote-to-cash. Copies every new table into cmc_backup_oms_dev_084_100_* first, then removes
-- the new objects and restores the request status list of OMS-MND-261127-07 (requests in a new state go back to in_process
-- or approved, and the change is logged in the backup).
begin;
do $$ declare t text; begin
  foreach t in array array['corporate_q2c_audit','corporate_request_messages','corporate_quotations','corporate_quotation_lines','corporate_agreed_prices',
    'corporate_purchase_orders','corporate_doc_counters','corporate_invoices','corporate_invoice_payments','corporate_erp_outbox',
    'corporate_collection_notes','corporate_invoice_reminders'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop table if exists public.%I', 'cmc_backup_oms_dev_084_100_' || t);
      execute format('create table public.%I as table public.%I', 'cmc_backup_oms_dev_084_100_' || t, t);
      execute format('revoke all on public.%I from anon, authenticated', 'cmc_backup_oms_dev_084_100_' || t);
    end if;
  end loop;
end $$;
-- 202611300012 must be rolled back first; this guard stops a half rollback.
do $$ begin if to_regclass('public.corporate_email_outbox') is not null then raise exception 'Run 202611300012_rollback.sql first'; end if; end $$;
drop view if exists public.corporate_receivables;
drop function if exists public.corporate_q2c_view(text), public.corporate_document(text,text,text,int), public.q2c_document(text,text,int),
  public.q2c_admin_overview(), public.q2c_reminder_done(bigint,boolean,text,text), public.q2c_reminder_claim(int), public.q2c_reminders_enqueue(date),
  public.q2c_collection_note(text,text,date,text), public.q2c_collections(), public.q2c_erp_done(bigint,boolean,text,text), public.q2c_erp_claim(int),
  public.q2c_invoice_void(text,text,text), public.q2c_invoice_record_payment(text,bigint,text,text,timestamptz,text), public.q2c_invoice_issue(text,text,text),
  public.q2c_next_no(text), public.q2c_po_review(bigint,text,text,text,boolean), public.corporate_po_submit(text,text,jsonb), public.q2c_expire_quotations(),
  public.corporate_quote_decline(text,text,int,text), public.corporate_quote_accept(text,text,int,text,text), public.q2c_counter_respond(text,text,text,text),
  public.corporate_quote_counter(text,text,jsonb), public.q2c_quote_withdraw(text,text,text), public.q2c_quote_send(text,text), public.q2c_quote_revise(text,jsonb,text),
  public.q2c_quote_create(text,jsonb,text), public.corporate_clarification_answer(text,text,bigint,text), public.q2c_clarification_ask(text,text,text),
  public.q2c_fill_lines(public.corporate_quotations,jsonb,jsonb), public.q2c_price_line(uuid,text,int,text,bigint,numeric),
  public.q2c_quote_json(public.corporate_quotations), public.q2c_recalc(bigint), public.q2c_latest(text,boolean), public.q2c_request(text,boolean);
drop table if exists public.corporate_invoice_reminders, public.corporate_collection_notes, public.corporate_erp_outbox, public.corporate_invoice_payments,
  public.corporate_invoices, public.corporate_doc_counters, public.corporate_purchase_orders, public.corporate_agreed_prices, public.corporate_quotation_lines,
  public.corporate_quotations, public.corporate_request_messages, public.corporate_q2c_audit;
drop function if exists public.q2c_log(text,text,text,jsonb,text), public.q2c_item_exam_tag(text), public.q2c_messages_no_change(), public.q2c_quotation_guard(),
  public.q2c_quotation_lines_guard(), public.q2c_agreed_no_change(), public.q2c_po_guard(), public.q2c_invoice_guard();
update public.corporate_service_requests set status = 'in_process', status_note = left(coalesce(status_note || ' ', '') || '(rollback OMS-DEV-084..100: was clarification/quoted)', 500)
 where status in ('clarification','quoted');
alter table public.corporate_service_requests drop constraint if exists corporate_service_requests_status_check;
alter table public.corporate_service_requests add constraint corporate_service_requests_status_check
  check (status in ('new','in_process','approved','paid','rejected','cancelled'));
select 'OMS-DEV-084..100 rolled back' as result;
commit;
