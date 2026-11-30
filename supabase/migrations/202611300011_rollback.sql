-- Rollback OMS-DEV-091 bucket: refuses while files are stored (copy them first).
do $$ begin
  if exists (select 1 from storage.objects where bucket_id = 'corporate-po') then raise exception 'corporate-po still holds files: copy them before removing the bucket'; end if;
  delete from storage.buckets where id = 'corporate-po';
end $$;
