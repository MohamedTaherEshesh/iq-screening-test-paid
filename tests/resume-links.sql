-- Run only against a fresh disposable database. The fixture contains no candidate data.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA mindproof_identity;
CREATE TABLE public.university_challenge_sessions (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL, submitted boolean NOT NULL DEFAULT false
);
CREATE TABLE public.exam_payments (test_id uuid, candidate_id uuid, state text);
CREATE TABLE public.exam_results (session_id uuid, candidate_id uuid, certificate_status text, certificate_issued_at timestamptz);
CREATE TABLE public.mindproof_sitting_notices (sitting_id uuid, kind text, state text, sent_at timestamptz);
\ir ../supabase/migrations/20261212231343_mindproof_resume_links.sql

DO $$
DECLARE
 a uuid:=gen_random_uuid();
 b uuid:=gen_random_uuid();
 sid uuid:=gen_random_uuid();
 expired uuid:=gen_random_uuid();
 audit uuid:=gen_random_uuid();
 digest text:=repeat('a',64);
 claim uuid;
 n int;
BEGIN
 INSERT INTO university_challenge_sessions(id,candidate_id,resume_token_hash,resume_token_expires_at)
 VALUES(sid,a,digest,now()+interval '30 days'),(expired,a,digest,now()-interval '1 day'),(audit,a,digest,now()+interval '30 days');
 ASSERT NOT has_function_privilege('authenticated','public.check_mindproof_resume_link(uuid,uuid,text)','execute');
 ASSERT check_mindproof_resume_link(sid,a,digest)='ok';
 ASSERT check_mindproof_resume_link(sid,b,digest)='wrong_account';
 ASSERT check_mindproof_resume_link(sid,a,repeat('b',64))='bad_token';
 ASSERT check_mindproof_resume_link(expired,a,digest)='expired';
 FOR n IN 1..10 LOOP
   ASSERT check_mindproof_resume_link(audit,a,digest)='ok';
 END LOOP;
 ASSERT check_mindproof_resume_link(audit,a,digest)='rate_limited';
 UPDATE mindproof_identity.resume_link_attempts SET attempted_at=now()-interval '61 minutes' WHERE test_id=audit;
 ASSERT check_mindproof_resume_link(audit,a,digest)='ok';

 INSERT INTO mindproof_sitting_notices VALUES (sid,'recovery','queued',NULL,NULL,NULL,NULL,NULL,NULL);
 claim:=claim_mindproof_link_email(sid,a,digest);
 ASSERT claim IS NOT NULL;
 ASSERT claim_mindproof_link_email(sid,a,digest) IS NULL;
 UPDATE mindproof_sitting_notices SET state='failed',delivery_last_attempt=now()-interval '2 minutes' WHERE sitting_id=sid;
 ASSERT claim_mindproof_link_email(sid,b,digest) IS NULL;
 ASSERT claim_mindproof_link_email(sid,a,repeat('b',64)) IS NULL;
 ASSERT claim_mindproof_link_email(sid,a,digest) IS DISTINCT FROM claim;
 UPDATE mindproof_sitting_notices SET state='sent',provider_message_id='synthetic-message-id' WHERE sitting_id=sid;
 ASSERT claim_mindproof_link_email(sid,a,digest) IS NULL;

 UPDATE university_challenge_sessions SET submitted=true WHERE id=sid;
 INSERT INTO exam_payments VALUES(sid,a,'paid');
 INSERT INTO exam_results VALUES(sid,a,'valid',now());
 ASSERT (SELECT resume_token_revoked_at IS NOT NULL FROM university_challenge_sessions WHERE id=sid);
 ASSERT check_mindproof_resume_link(sid,a,digest)='certificate_issued';
 ASSERT check_mindproof_resume_link(sid,b,digest)='wrong_account';
 UPDATE exam_results SET certificate_status='revoked' WHERE session_id=sid;
 ASSERT check_mindproof_resume_link(sid,a,digest)='revoked';
 ASSERT (SELECT count(*)=2 FROM mindproof_identity.resume_link_attempts WHERE test_id=sid AND reason='wrong_account');
 ASSERT (SELECT count(*)=1 FROM mindproof_identity.resume_link_attempts WHERE test_id=sid AND reason='bad_token');
END
$$;
SELECT 'PASS owner, tamper, expiry, 10 per hour, certificate invalidation, email claim and retry bounds' AS evidence;
