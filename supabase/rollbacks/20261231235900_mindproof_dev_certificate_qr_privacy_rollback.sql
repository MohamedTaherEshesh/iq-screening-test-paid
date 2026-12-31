BEGIN;
-- Application rollback can keep certificate privacy in place. Use this only if
-- restoring the previous DEV public verifier is explicitly intended.
DROP FUNCTION public.verify_certificate(text);
ALTER FUNCTION public.verify_legacy_certificate_before_qr_privacy(text) RENAME TO verify_certificate;
GRANT EXECUTE ON FUNCTION public.verify_certificate(text) TO anon, authenticated, service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
