-- Live omsaze-staging objects read 30 Nov 2026 (pg_get_functiondef / pg_class, read-only) that OMS-MND-261130-06.sql's setup
-- does not create. Line endings normalised to LF; live md5 of each definition is in the evidence file backup-integrity.txt.
alter table public.exam_price_history enable row level security;
alter table public.corporate_price_history enable row level security;
alter table public.exam_payments enable row level security;
alter table public.university_challenge_sessions enable row level security;
comment on table public.exam_price_history is 'OMS-MND-261126-06: Price_<ExamName> global variables. valid_to null = current price. Old price valid_to = new price valid_from.';
comment on table public.corporate_price_history is 'OMS-MND-261126-13: negotiated price per company per exam. valid_to null = current. No open row = global Price_<ExamName> applies.';
alter table public.exam_price_history alter column id set generated always;
alter table public.corporate_price_history alter column id set generated always;
CREATE OR REPLACE FUNCTION public.current_corporate_price(p_company uuid, p_exam_tag text)
 RETURNS TABLE(source text, price_id bigint, amount_cents integer, valid_from timestamp with time zone)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  select * from (
    select 'company'::text, id, amount_cents, valid_from from public.corporate_price_history where company_id = p_company and exam_tag = p_exam_tag and valid_to is null
    union all
    select 'global'::text, id, amount_cents, valid_from from public.exam_price_history where exam_tag = p_exam_tag and valid_to is null
  ) x(source, price_id, amount_cents, valid_from) order by x.source = 'global' limit 1
$function$;
CREATE OR REPLACE FUNCTION public.set_exam_price(p_exam_tag text, p_amount_cents integer, p_changed_by text, p_note text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare t timestamptz := clock_timestamp(); old public.exam_price_history; nw public.exam_price_history; v text;
begin
  if p_amount_cents is null or p_amount_cents < 100 or p_amount_cents > 100000 then raise exception 'Price must be between 1 and 1000 USD'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam-price:' || coalesce(p_exam_tag, ''), 61));
  select * into old from public.exam_price_history where exam_tag = p_exam_tag and valid_to is null for update;
  if not found then
    v := public.exam_price_variable(p_exam_tag);
    if v is null then raise exception 'Unknown exam %', p_exam_tag; end if;
    insert into public.exam_price_history(variable_name, exam_tag, amount_cents, valid_from, changed_by, note)
    values (v, p_exam_tag, p_amount_cents, t, left(p_changed_by, 200), coalesce(left(p_note, 500), 'First price')) returning * into nw;
    return jsonb_build_object('changed', true, 'previous', null, 'current', to_jsonb(nw));
  end if;
  if old.amount_cents = p_amount_cents then return jsonb_build_object('changed', false, 'current', to_jsonb(old)); end if;
  update public.exam_price_history set valid_to = t where id = old.id;
  insert into public.exam_price_history(variable_name, exam_tag, amount_cents, valid_from, changed_by, note)
  values (old.variable_name, p_exam_tag, p_amount_cents, t, left(p_changed_by, 200), left(p_note, 500)) returning * into nw;
  return jsonb_build_object('changed', true, 'previous', to_jsonb(old) || jsonb_build_object('valid_to', t), 'current', to_jsonb(nw));
end $function$;
CREATE OR REPLACE FUNCTION public.set_corporate_price(p_company uuid, p_exam_tag text, p_amount_cents integer, p_changed_by text, p_note text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare t timestamptz := clock_timestamp(); old public.corporate_price_history; nw public.corporate_price_history;
begin
  if not exists (select 1 from public.corporate_accounts where id = p_company) then raise exception 'Unknown company'; end if;
  if p_amount_cents is not null and (p_amount_cents < 100 or p_amount_cents > 100000) then raise exception 'Price must be between 1 and 1000 USD'; end if;
  select * into old from public.corporate_price_history where company_id = p_company and exam_tag = p_exam_tag and valid_to is null for update;
  if found then update public.corporate_price_history set valid_to = t where id = old.id; end if;
  if p_amount_cents is not null then
    insert into public.corporate_price_history(company_id, exam_tag, amount_cents, valid_from, changed_by, note)
    values (p_company, p_exam_tag, p_amount_cents, t, left(p_changed_by, 200), left(p_note, 500)) returning * into nw;
  end if;
  return jsonb_build_object('changed', true, 'current', to_jsonb(nw));
end $function$;
revoke all on function public.current_corporate_price(uuid, text), public.set_exam_price(text, integer, text, text),
  public.set_corporate_price(uuid, text, integer, text, text), public.current_exam_price(text), public.exam_price_variable(text) from public, anon, authenticated;
grant execute on function public.current_corporate_price(uuid, text), public.set_exam_price(text, integer, text, text),
  public.set_corporate_price(uuid, text, integer, text, text), public.current_exam_price(text), public.exam_price_variable(text) to service_role;
