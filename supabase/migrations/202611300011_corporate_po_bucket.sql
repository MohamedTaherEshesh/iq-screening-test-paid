-- OMS-DEV-091: private storage bucket for purchase order files (PDF, PNG, JPEG, max 10 MB). Only the corporate-q2c edge
-- function (service role) writes and reads it; the administrator opens a file through a 2-minute signed link.
-- Rollback: 202611300011_rollback.sql (only when the bucket is empty).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('corporate-po', 'corporate-po', false, 10485760, array['application/pdf','image/png','image/jpeg'])
on conflict (id) do nothing;
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'corporate-po';
