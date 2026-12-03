-- OMS-DEV-054 / work order #3. Review and test on a disposable database first.
begin;

alter table public.exam_results
  add column report_verification_code text,
  add constraint exam_results_report_verification_code_key unique (report_verification_code),
  add constraint exam_results_report_verification_code_shape check (
    report_verification_code ~ '^RP(-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){4}$'
  );

create function public.new_report_verification_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  random_bytes bytea := extensions.gen_random_bytes(16);
  report_code text := 'RP';
begin
  for i in 0..15 loop
    if i % 4 = 0 then report_code := report_code || '-'; end if;
    report_code := report_code || substr(alphabet, (get_byte(random_bytes, i) % 32) + 1, 1);
  end loop;
  return report_code;
end;
$$;
revoke all on function public.new_report_verification_code() from public, anon, authenticated;
grant execute on function public.new_report_verification_code() to service_role;

-- Legacy MP links may have been printed on either document. Keep their route and code.
create or replace function public.verify_certificate(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  code text;
  document_status text;
begin
  code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(code) = 14 and left(code, 2) = 'MP' then code := substr(code, 3); end if;
  if code !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  code := 'MP-' || substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);

  select case
    when result.certificate_status = 'revoked' then 'revoked'
    when result.certificate_status = 'valid' then
      case when result.certificate_valid_until < now() then 'expired' else 'valid' end
  end into document_status
  from public.exam_results as result where result.verification_code = code;

  return jsonb_build_object('status', coalesce(document_status, 'not_found'));
end;
$$;

create function public.verify_report(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  code text := upper(btrim(coalesce(p_code, '')));
  document_status text;
begin
  if code !~ '^RP(-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){4}$' then
    return jsonb_build_object('status', 'not_found');
  end if;

  select case
    when result.certificate_status = 'revoked' then 'revoked'
    when result.certificate_status = 'valid' then
      case when result.certificate_valid_until < now() then 'expired' else 'valid' end
  end into document_status
  from public.exam_results as result where result.report_verification_code = code;

  return jsonb_build_object('status', coalesce(document_status, 'not_found'));
end;
$$;

revoke all on function public.verify_certificate(text), public.verify_report(text) from public;
grant execute on function public.verify_certificate(text), public.verify_report(text) to anon, authenticated;

commit;
