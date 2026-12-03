-- OMS-DEV-054 / work order #3. Apply only after both paid functions and their QR page are verified.
-- The default applies to new result rows. Existing rows retain NULL and their legacy QR.
alter table public.exam_results
  alter column report_verification_code set default public.new_report_verification_code();
