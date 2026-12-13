import { stagingDb } from './staging-db.ts';
import { normalizeEmail, resolveVerificationSecret, verificationHash } from './email-verification.ts';
import { certificateVerification } from './certificate-verify.ts';
import { certificateEligible, certificatePdfBytes, sessionPassMark } from './certificate.ts';
import { computeDomainStats, deliverReportMail } from './report-mail.ts';

export class DocumentDeliveryError extends Error {
  constructor(message: string, readonly status: number, readonly reason = 'delivery_unconfirmed') { super(message); }
}

async function deliver(
  db: ReturnType<typeof stagingDb>, testId: string, candidateId: string, verifiedEmail: string,
) {
  const { data: payment, error: paymentError } = await db.from('exam_payments')
    .select('id,state,report_emailed_at').eq('test_id', testId).eq('candidate_id', candidateId).maybeSingle();
  if (paymentError) throw new DocumentDeliveryError('We could not send your documents.', 503);
  if (payment?.state !== 'paid') throw new DocumentDeliveryError('Payment has not been confirmed yet.', 403);
  const { data: session, error: sessionError } = await db.from('university_challenge_sessions')
    .select('id,candidate_name,candidate_name_ar,candidate_no,email_verification_id,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag,settings_version')
    .eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
  if (sessionError) throw new DocumentDeliveryError('We could not send your documents.', 503);
  if (!session?.submitted || !session.result) throw new DocumentDeliveryError('Exam result not found.', 404);

  // The sitting stores the verification ID and a hash, not the original address in plaintext.
  const email = normalizeEmail(verifiedEmail);
  const { data: flow, error: flowError } = await db.from('email_verification_flows')
    .select('email_hash,candidate_id,state,consumed_session').eq('id', session.email_verification_id ?? testId).maybeSingle();
  if (flowError || flow?.candidate_id !== candidateId ||
      flow.state !== 'verified' || (flow.consumed_session && flow.consumed_session !== testId) ||
      flow.email_hash !== await verificationHash(await resolveVerificationSecret(), 'email', email)) {
    throw new DocumentDeliveryError('We could not send your documents.', 503, 'sitting_email_unverified');
  }

  const correct = Number(session.result.correct);
  const answerKey = (session.answer_key ?? []) as number[];
  const total = answerKey.length;
  if (!Number.isInteger(correct) || correct < 0 || correct > total || total < 1) {
    throw new DocumentDeliveryError('We could not send your documents.', 503);
  }
  const certificateAttached = certificateEligible(correct, total, await sessionPassMark(db, session));
  const sentResponse = { sent: true, email, candidateNo: session.candidate_no, certificateAttached };
  if (payment.report_emailed_at) return sentResponse;

  const { data: claim, error: claimError } = await db.rpc('mindproof_claim_report_email', {
    p_payment: payment.id, p_candidate: candidateId, p_resend: false,
  });
  if (claimError) throw new DocumentDeliveryError('We could not send your documents.', 503);
  if (!claim) {
    const { data: latest, error } = await db.from('exam_payments').select('report_emailed_at')
      .eq('id', payment.id).eq('candidate_id', candidateId).single();
    if (error) throw new DocumentDeliveryError('We could not send your documents.', 503);
    return latest?.report_emailed_at ? sentResponse : { sent: false, processing: true };
  }

  let sent = false;
  let failure = 'pdf_generation_failed';
  try {
    const domainStats = computeDomainStats((session.answers ?? []) as (number|null)[],
      (session.domains ?? []) as string[], answerKey);
    const attempted = domainStats.reduce((sum, area) => sum + area.attempted, 0);
    const name = session.candidate_name || email;
    const lang = session.language === 'ar' ? 'ar' : 'en';
    const verification = await certificateVerification(db, testId, session);
    const certificateBytes = certificateAttached ? await certificatePdfBytes({
      name, candidateNo: session.candidate_no, nameAr: session.candidate_name_ar ?? undefined,
      date: verification.date, correct, total, pctl: 0, iq: 0, lang,
      verifyCode: verification.code, verifyUrl: verification.url, examTag: session.exam_tag,
    }) : null;
    failure = 'mail_provider_failed';
    await deliverReportMail({
      email, name, runId: testId, deliveryId: payment.id, correct, total, attempted, skipped: total - attempted,
      submittedAt: session.submitted_at || session.started_at || new Date().toISOString(),
      domainStats, lang, candidateNo: session.candidate_no, examTag: session.exam_tag,
      verifyCode: verification.code, verifyUrl: verification.url, certificateBytes,
    });
    sent = true;
  } catch (error) {
    console.error('Paid documents delivery failed', error instanceof Error ? error.name : 'unknown');
  }
  const { data: recorded, error: recordError } = await db.rpc('mindproof_finish_report_email', {
    p_payment: payment.id, p_claim: claim, p_sent: sent,
  });
  if (!sent) throw new DocumentDeliveryError('We could not send your documents.', 503, failure);
  if (recordError || !recorded) throw new DocumentDeliveryError('We could not send your documents.', 503, 'delivery_record_unconfirmed');
  return sentResponse;
}

export async function deliverPaidDocuments(
  db: ReturnType<typeof stagingDb>, testId: string, candidateId: string, verifiedEmail: string,
) {
  try {
    return await deliver(db, testId, candidateId, verifiedEmail);
  } catch (error) {
    if (!(error instanceof DocumentDeliveryError) || error.status >= 500) {
      const reason = error instanceof DocumentDeliveryError ? error.reason : 'unexpected_delivery_failure';
      const { error: recordError } = await db.from('exam_payments').update({report_delivery_failure: reason})
        .eq('test_id', testId).eq('candidate_id', candidateId).eq('state', 'paid').is('report_emailed_at', null);
      if (recordError) console.error('Could not record paid document delivery failure');
    }
    throw error;
  }
}
