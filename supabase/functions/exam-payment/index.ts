// Real pay-to-unlock gate for a finished exam session, using Paymob SANDBOX
// (test-mode) keys only -- no real money moves. Separate from paymob-test,
// which stays a standalone plumbing exercise that never unlocks anything.
import {requireVerifiedSession, EmailVerificationRequired} from './_shared/payment-session-gate.ts';
import {requireStaging, stagingDb} from './_shared/staging-db.ts';
import {isAllowedAssessmentOrigin} from './_shared/staging-origins.ts';
import {paymentTestConfig, paymentReturnConfig, createPaymentTestIntention} from './_shared/payment-test-contract.ts';
import {currentSignedPrice, verifyPriceQuote} from './_shared/usd-egp-price.ts';
import {isUuid, resolveVerificationSecret} from './_shared/email-verification.ts';
import {certificateVerification} from './_shared/certificate-verify.ts';
import {certificatePdfBytes} from './_shared/certificate.ts';
import {reportPdfBytes} from './_shared/report-mail.ts';
import {safeFileName, isoDateUtc} from './_shared/brand.ts';
import {readPaidReport, ReportUnavailable} from '../_shared/report-delivery.ts';
import {callDeliveryWorker, deliverablesBucket} from '../_shared/exam-deliverables.ts';
import {notifyOwner} from './_shared/owner-notify.ts';

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

function json(body: unknown, status: number, cors: Record<string,string>) {
  return new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json','cache-control':'no-store','vary':'origin',...cors}});
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const originAllowed = isAllowedAssessmentOrigin(origin);
  const cors: Record<string,string> = originAllowed ? {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,apikey',
  } : {};
  const reply = (body: unknown, status: number) => json(body, status, cors);
  if (req.method === 'OPTIONS') return new Response(null, {status: originAllowed?204:403, headers:{'cache-control':'no-store','vary':'origin',...cors}});
  if (req.method !== 'POST') return reply({error:'Method not allowed'}, 405);
  if (!originAllowed) return reply({error:'Staging origin not permitted'}, 403);

  try {
    requireStaging();
    const raw = await req.text();
    if (raw.length > 2048) return reply({error:'Request too large'}, 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return reply({error:'Invalid JSON'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({error:'Invalid request'}, 400);
    const b = body as Record<string, unknown>;

    let candidateId: string; let email: string;
    try {
      const verified = await requireVerifiedSession(req);
      candidateId = verified.candidateId; email = verified.email;
    } catch (e) {
      if (e instanceof EmailVerificationRequired) return reply({error: e.message}, 403);
      throw e;
    }

    const db = stagingDb();
    const recoveryCheckout = b.recovery === true && (origin === 'https://staging.omsaze.com' ||
      origin === 'https://dev.omsaze.com' ||
      (origin.startsWith('https://mindproof-staging-') && origin.endsWith('-distressed-units.vercel.app')));

    const payableRow = async (testId: string) => db.from('exam_payments')
      .select('id,state,checkout_url,paymob_order_id,transaction_id,created_at,amount_cents,fx_rate,fx_as_of,fx_source,report_emailed_at')
      .eq('test_id',testId).eq('candidate_id',candidateId).maybeSingle();
    const existingCheckout = (row: {id:string;state:string;amount_cents:number;checkout_url?:string|null}) =>
      reply({id:row.id,state:row.state,amountCents:row.amount_cents,currency:'EGP',
        checkoutUrl:['ready','pending'].includes(row.state) ? row.checkout_url ?? null : null, mode:'sandbox'},200);

    if (b.action === 'quote') {
      try { return reply({price: await currentSignedPrice(db)}, 200); }
      catch { return reply({error:'The live USD→EGP conversion quote is unavailable right now.'}, 503); }
    }

    if (b.action === 'status') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      if (!recoveryCheckout) {
        const {data,error} = await db.from('exam_payments')
          .select('id,state,paymob_order_id,transaction_id,created_at,amount_cents,usd_cents,fx_rate,fx_as_of,fx_source,report_emailed_at')
          .eq('test_id',b.testId).eq('candidate_id',candidateId).maybeSingle();
        return error ? reply({error:'Could not read payment status'},503) : reply({payment:data??null},200);
      }
      const {data,error} = await payableRow(b.testId);
      if (error) return reply({error:'Could not read payment status'},503);
      const payment = data ? {...data,currency:'EGP',
        checkout_url:['ready','pending'].includes(data.state) ? data.checkout_url : null} : null;
      return reply({payment},200);
    }

    if (b.action === 'create') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      if (recoveryCheckout) {
        const previous = await payableRow(b.testId);
        if (previous.error) return reply({error:'Could not read the existing payment.'},503);
        if (previous.data) return existingCheckout(previous.data);
      }
      const config = paymentTestConfig();
      if (!config.enabled || !config.configured) return reply({error:'Payment is not configured. No checkout was created.', code:'SANDBOX_NOT_CONFIGURED'}, 503);
      let quote; try { quote = await verifyPriceQuote(b.price, await resolveVerificationSecret()); }
      catch { return reply({error:'Refresh the conversion quote and try again.', code:'QUOTE_REFRESH_REQUIRED'}, 409); }

      const { data: reserved, error: reserveError } = await db.rpc('reserve_exam_payment', {p_test_id: b.testId, p_candidate: candidateId, p_quote: quote});
      if (reserveError || !reserved) return reply({error:'This exam session is not eligible for payment (not found, not yours, or not finished yet).'}, 409);
      if (reserved.existing) {
        if (recoveryCheckout) return existingCheckout(reserved);
        if (reserved.amount_cents !== quote.amountCents) {
          return reply({error:'This order has a different locked conversion. Refresh the quote to confirm the current price.',code:'LOCKED_PRICE'},409);
        }
        if (reserved.state === 'paid') return reply({id:reserved.id,state:'paid'},200);
        if (reserved.state === 'ready' && reserved.checkout_url) return reply({id:reserved.id,checkoutUrl:reserved.checkout_url,mode:'sandbox'},200);
        return reply({id:reserved.id,state:reserved.state,error:'This payment attempt already exists. Check its status.'},409);
      }
      try {
        const intention = await createPaymentTestIntention(reserved.id, email, paymentReturnConfig(config, origin), reserved.amount_cents, fetch, 'exam-payment-webhook', '/exam-payment/');
        const { data: attached, error } = await db.rpc('attach_exam_payment', {p_test_id: b.testId, p_candidate: candidateId, p_order: intention.orderId, p_integration: config.integration, p_checkout: intention.url});
        if (error || ['conflict','invalid'].includes(attached)) throw Error('Unable to attach payment order');
        const checkout = {id:reserved.id,checkoutUrl:intention.url,mode:'sandbox',amountCents:reserved.amount_cents};
        return reply(recoveryCheckout ? {...checkout,state:'ready',currency:'EGP'} : checkout,200);
      } catch {
        await db.from('exam_payments').update({state:'failed'}).eq('test_id', b.testId).eq('candidate_id', candidateId).eq('state','creating');
        return reply({error:'Paymob checkout could not be confirmed. The report remains locked.'}, 503);
      }
    }

    if (b.action === 'certificate') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const { data: payment } = await db.from('exam_payments').select('state').eq('test_id', b.testId).eq('candidate_id', candidateId).maybeSingle();
      if (!payment || payment.state !== 'paid') return reply({error:'Payment has not been confirmed yet. The certificate is not available.'}, 403);
      const stored = await deliveryDownload(db, b.testId, 'certificate', cors);
      if (stored) return stored;
      const { data: session } = await db.from('university_challenge_sessions').select('candidate_name,result,submitted,language,submitted_at,started_at,exam_tag,answer_key,item_codes,settings_version,candidate_name_ar,candidate_no').eq('id', b.testId).eq('candidate_id', candidateId).maybeSingle();
      if (!session || !session.submitted || !session.result) return reply({error:'Exam result not found.'}, 404);
      const r = session.result as Record<string, unknown>;
      const correct = Number(r.correct);
      const total = (session.answer_key as number[] | null)?.length ||
        (session.item_codes as string[] | null)?.length || Number(r.total) || 70;
      if (!Number.isInteger(correct) || correct < 0 || correct > total) return reply({error:'Score unavailable for certificate.'}, 500);
      const name = (session.candidate_name as string) || email;
      const lang = session.language === 'ar' ? 'ar' as const : 'en' as const;
      let bytes: Uint8Array;
      try {
        const verification = await certificateVerification(db, String(b.testId), session);
        bytes = await certificatePdfBytes({name, candidateNo: session.candidate_no, nameAr: session.candidate_name_ar ?? undefined, date: verification.date, correct, total, pctl: 0, iq: 0, lang,
          verifyCode: verification.code, verifyUrl: verification.url, examTag: session.exam_tag as string});
      } catch { return reply({error:'Could not generate certificate.'}, 500); }
      const filename = `OMSAZE-${safeFileName(name)}-${isoDateUtc()}-Certificate.pdf`;
      return new Response(new Uint8Array(bytes), {status:200, headers:{'content-type':'application/pdf','content-disposition':`attachment; filename="${filename.replace(/"/g,'')}"`,'cache-control':'no-store','vary':'origin',...cors}});
    }

    if (b.action === 'email' || b.action === 'report') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const { data: payment } = await db.from('exam_payments').select('id,state,report_emailed_at').eq('test_id', b.testId).eq('candidate_id', candidateId).maybeSingle();
      if (!payment || payment.state !== 'paid') return reply({error:'Payment has not been confirmed yet. The report cannot be emailed.'}, 403);
      if (b.action === 'email') {
        if (payment.report_emailed_at) return reply({sent: true, alreadySent: true}, 200);
        try {
          const response = await callDeliveryWorker('exam-deliver', b.testId, 20000);
          if (!response.ok) return reply({error:'Could not send the email right now. Try again shortly.'}, 503);
          const delivery = await response.json();
          return reply({sent: delivery.sent === true, processing: delivery.sent !== true}, 200);
        } catch {
          return reply({error:'Could not send the email right now. Try again shortly.'}, 503);
        }
      }
      const stored = await deliveryDownload(db, b.testId, 'report', cors);
      if (stored) return stored;
      try {
        const {report} = await readPaidReport(db, String(b.testId), candidateId, email);
        const bytes = await reportPdfBytes(report);
        return new Response(new Uint8Array(bytes), {status:200, headers:{
          'content-type':'application/pdf','content-disposition':'attachment; filename="mindproof-report.pdf"',
          'cache-control':'no-store','vary':'origin',...cors,
        }});
      } catch (error) {
        if (error instanceof ReportUnavailable) return reply({error: error.message}, error.status);
        return reply({error:'Could not generate report.'}, 500);
      }
    }

    if (b.action === 'notify-missing') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const { data: payment } = await db.from('exam_payments').select('id,state,report_emailed_at').eq('test_id', b.testId).eq('candidate_id', candidateId).maybeSingle();
      if (!payment || payment.state !== 'paid') return reply({error:'Payment has not been confirmed yet.'}, 403);
      try {
        await notifyOwner('OMSAZE staging — candidate reports missing report email',
          `<p>Candidate <b>${esc(email)}</b> says they did not receive their report &amp; certificate email.</p>` +
          `<p>Test: ${esc(b.testId)}<br>Payment: ${esc(payment.id)} (state: ${esc(payment.state)})<br>` +
          `Previously emailed at: ${esc(payment.report_emailed_at ?? 'never')}<br>Reported at: ${esc(new Date().toISOString())}</p>`);
      } catch (e) {
        console.error('owner notify failed', e instanceof Error ? e.message : 'unknown');
        return reply({error:'Could not notify the team right now. Try again shortly.'}, 503);
      }
      return reply({notified: true}, 200);
    }

    return reply({error:'Unknown action'}, 400);
  } catch (err) {
    if (err instanceof EmailVerificationRequired) return reply({error: err.message}, 403);
    console.error('exam-payment error', err instanceof Error ? err.message : 'unknown');
    return reply({error:'Payment service unavailable'}, 503);
  }
});

async function deliveryDownload(db: ReturnType<typeof stagingDb>, sittingId: string, kind: 'report' | 'certificate', cors: HeadersInit) {
  const row = await db.from('exam_deliverables').select('report_path,certificate_path')
    .eq('sitting_id', sittingId).maybeSingle();
  const path = kind === 'report' ? row.data?.report_path : row.data?.certificate_path;
  if (!row.error && !row.data) return null; // Preserve downloads for older paid sittings.
  const file = path ? await db.storage.from(deliverablesBucket).download(path) : null;
  if (!file?.data || file.error) {
    return Response.json({error: 'Your documents are being prepared.'}, {status: 503, headers: {'cache-control': 'no-store', ...cors}});
  }
  return new Response(file.data, {status: 200, headers: {
    'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="mindproof-' + kind + '.pdf"',
    'cache-control': 'no-store', 'vary': 'origin', ...cors,
  }});
}