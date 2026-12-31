import { renderPaidCertificate, renderPaidReport } from '../_shared/report-worker-client.ts';
// Real pay-to-unlock gate for a finished exam session, using Paymob SANDBOX
// (test-mode) keys only -- no real money moves. Separate from paymob-test,
// which stays a standalone plumbing exercise that never unlocks anything.
import {requireVerifiedSession, EmailVerificationRequired} from './_shared/payment-session-gate.ts';
import {requireStaging, stagingDb} from './_shared/staging-db.ts';
import {isAllowedAssessmentOrigin} from './_shared/staging-origins.ts';
import { checkoutForConfig, checkoutOrigin, createPaymobIntention, officialLifecycleEnabled, paymobConfig } from '../_shared/paymob.ts';
import {currentSignedPrice, verifyPriceQuote} from './_shared/usd-egp-price.ts';
import {isUuid, resolveVerificationSecret} from './_shared/email-verification.ts';
import {certificateVerification} from './_shared/certificate-verify.ts';
import {certificatePdfBytes} from './_shared/certificate.ts';
import {deliverReportMail, computeDomainStats, reportPdfBytes} from './_shared/report-mail.ts';
import {domainStatsFromOfficialResult,reportEvidence} from './_shared/report-evidence.ts';
import {safeFileName, isoDateUtc} from './_shared/brand.ts';
import {notifyOwner} from './_shared/owner-notify.ts';
import {checkOfficialPaper} from '../_shared/official-paper.ts';

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const SITTING_FIELDS = 'candidate_no,submitted,answers,remaining_ms,expires_at,clock_checkpoint_at';
const REPORT_FIELDS = 'candidate_name,result,submitted,answers,domains,answer_key,submitted_at,started_at,language,exam_tag,settings_version,candidate_name_ar,candidate_no';
type SittingStatus = {candidate_no:string;submitted:boolean;answers:unknown;remaining_ms:number|null;
  expires_at:string;clock_checkpoint_at:string|null;lifecycle_state?:string;exam_tag?:string;language?:string;item_codes?:string[]};
type ReportSitting = {candidate_name:string;result:Record<string,unknown>;submitted:boolean;answers:(number|null)[];
  domains:string[];answer_key:number[];submitted_at:string;started_at:string;language:string;exam_tag:string;
  settings_version:number;candidate_name_ar:string|null;candidate_no:string;lifecycle_state?:string};

function json(body: unknown, status: number, cors: Record<string,string>) {
  return new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json','cache-control':'no-store','vary':'origin',...cors}});
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const configuredOrigin = checkoutOrigin();
  const originAllowed = origin === configuredOrigin || isAllowedAssessmentOrigin(origin);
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
    const payFirst = officialLifecycleEnabled();
    if (payFirst && origin===configuredOrigin && b.action==='disclosure') {
      try {
        const disclosure = await currentSignedPrice(stagingDb());
        return reply({amountCents:disclosure.quote.amountCents,currency:disclosure.quote.currency},200);
      } catch {
        return reply({error:'The assessment price is currently unavailable.'},503);
      }
    }

    let candidateId: string; let email: string;
    try {
      const verified = await requireVerifiedSession(req);
      candidateId = verified.candidateId; email = verified.email;
    } catch (e) {
      if (e instanceof EmailVerificationRequired) return reply({error: e.message}, 403);
      throw e;
    }

    const db = stagingDb();
    const config = paymobConfig();
    const recoveryCheckout = b.recovery === true && (origin === configuredOrigin || origin === 'https://staging.omsaze.com' ||
      (origin.startsWith('https://mindproof-staging-') && origin.endsWith('-distressed-units.vercel.app')));

    const payableRow = async (testId: string) => db.from('exam_payments')
      .select('id,state,checkout_url,paymob_order_id,transaction_id,created_at,amount_cents,fx_rate,fx_as_of,fx_source,report_emailed_at')
      .eq('test_id',testId).eq('candidate_id',candidateId).maybeSingle();
    const existingCheckout = (row: {id:string;state:string;amount_cents:number;checkout_url?:string|null}) =>
      reply({id:row.id,state:row.state,amountCents:row.amount_cents,currency:'EGP',
        checkoutUrl:['ready','pending'].includes(row.state) ? checkoutForConfig(row.checkout_url,config) : null,
        mode:config?.mode},200);

    const readSitting = (testId: string) => db.from('university_challenge_sessions')
      .select(SITTING_FIELDS+(payFirst?',lifecycle_state,exam_tag,language,item_codes':''))
      .eq('id',testId).eq('candidate_id',candidateId).maybeSingle().overrideTypes<SittingStatus|null,{merge:false}>();
    const hasAnswers = (answers: unknown) => Array.isArray(answers) && answers.some(a => Number.isInteger(a));
    const notPayable = () => reply({error:'This sitting cannot accept a payment.'},409);
    const payable = (s: SittingStatus | null) => s?.lifecycle_state ? s.lifecycle_state==='REGISTERED' : s?.submitted && hasAnswers(s.answers);
    const checkBeforeCheckout = async (s: SittingStatus) => {
      if(s.lifecycle_state!=='REGISTERED')return null;
      const paper=await checkOfficialPaper(db,s.item_codes,s.language);
      if(paper==='ok')return null;
      const ar=s.language==='ar';
      if(paper==='unavailable')return reply({error:ar?'تعذّر التحقق من أسئلة الاختبار حاليًا.':'Assessment questions could not be verified right now.'},503);
      return reply({error:ar
        ? 'أسئلة هذه الجلسة غير مكتملة. الدفع غير متاح لهذه الجلسة.'
        : 'This sitting has incomplete assessment questions. Checkout is unavailable for this sitting.',
        code:'PAPER_INCOMPLETE'},409);
    };

    if (b.action === 'quote') {
      if (b.testId !== undefined) {
        if (!isUuid(b.testId)) return reply({error:'Invalid test reference'},400);
        const {data,error} = await readSitting(b.testId);
        if (error) return reply({error:'Could not verify sitting'},503);
        if (!data || (!data.lifecycle_state && !payable(data))) return notPayable();
        const paperError=await checkBeforeCheckout(data);
        if(paperError)return paperError;
      }
      try { return reply({price: await currentSignedPrice(db)}, 200); }
      catch { return reply({error:'The live USD→EGP conversion quote is unavailable right now.'}, 503); }
    }

    if (b.action === 'status') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const {data:sitting,error:sittingError} = await readSitting(b.testId);
      if (sittingError) return reply({error:'Could not verify sitting'},503);
      if (!sitting) return reply({error:'Sitting not found'},404);
      const identity = {candidate_no:sitting.candidate_no, testId:b.testId};
      if (sitting.lifecycle_state) {
        const paperError=await checkBeforeCheckout(sitting);
        if(paperError)return paperError;
        const {data,error} = await payableRow(b.testId);
        if (error) return reply({error:'Could not read payment status'},503);
        return reply({...identity,state:sitting.lifecycle_state,payment:data ? {...data,currency:'EGP',
          checkout_url:sitting.lifecycle_state==='REGISTERED' && ['ready','pending'].includes(data.state)
            ? checkoutForConfig(data.checkout_url,config) : null} : null},200);
      }
      if (!hasAnswers(sitting.answers)) {
        const remaining = sitting.remaining_ms ?? Date.parse(sitting.expires_at) - Date.now();
        const running = sitting.clock_checkpoint_at ? Math.max(0, Date.now() - Date.parse(sitting.clock_checkpoint_at)) : 0;
        return reply({payment:null, ...identity, abandoned:sitting.submitted || remaining <= running},200);
      }
      if (!recoveryCheckout) {
        const {data,error} = await db.from('exam_payments')
          .select('id,state,paymob_order_id,transaction_id,created_at,amount_cents,usd_cents,fx_rate,fx_as_of,fx_source,report_emailed_at')
          .eq('test_id',b.testId).eq('candidate_id',candidateId).maybeSingle();
        return error ? reply({error:'Could not read payment status'},503) : reply({payment:data??null,...identity},200);
      }
      const {data,error} = await payableRow(b.testId);
      if (error) return reply({error:'Could not read payment status'},503);
      const payment = data ? {...data,currency:'EGP',
        checkout_url:['ready','pending'].includes(data.state) ? checkoutForConfig(data.checkout_url,config) : null} : null;
      return reply({payment,...identity},200);
    }

    if (b.action === 'create') {
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const {data:sitting,error:sittingError} = await readSitting(b.testId);
      if (sittingError) return reply({error:'Could not verify sitting'},503);
      if (!sitting) return notPayable();
      const paperError=await checkBeforeCheckout(sitting);
      if(paperError)return paperError;
      if (recoveryCheckout) {
        const previous = await payableRow(b.testId);
        if (previous.error) return reply({error:'Could not read the existing payment.'},503);
        if (previous.data) return existingCheckout(previous.data);
      }
      if (!payable(sitting)) return notPayable();
      if (!config) return reply({error:'Payment is not configured. No checkout was created.', code:'PAYMENTS_NOT_CONFIGURED'}, 503);
      let quote; try { quote = await verifyPriceQuote(b.price, await resolveVerificationSecret()); }
      catch { return reply({error:'Refresh the conversion quote and try again.', code:'QUOTE_REFRESH_REQUIRED'}, 409); }

      const { data: reserved, error: reserveError } = await db.rpc('reserve_exam_payment', {p_test_id: b.testId, p_candidate: candidateId, p_quote: quote});
      if (reserveError || !reserved) return reply({error:'This exam session is not eligible for payment.'}, 409);
      if (reserved.existing) {
        if (recoveryCheckout) return existingCheckout(reserved);
        if (reserved.amount_cents !== quote.amountCents) {
          return reply({error:'This order has a different locked conversion. Refresh the quote to confirm the current price.',code:'LOCKED_PRICE'},409);
        }
        if (reserved.state === 'paid') return reply({id:reserved.id,state:'paid'},200);
        const checkoutUrl=checkoutForConfig(reserved.checkout_url,config);
        if (reserved.state === 'ready' && checkoutUrl) return reply({id:reserved.id,checkoutUrl,mode:config.mode},200);
        return reply({id:reserved.id,state:reserved.state,error:'This payment attempt already exists. Check its status.'},409);
      }
      try {
        const returnPath = sitting.lifecycle_state
          ? '/mindproof/?' + new URLSearchParams({sitting:b.testId,exam:sitting.exam_tag??'',lang:sitting.language??'en',pay:'1'})
          : '/exam-payment/';
        const intention = await createPaymobIntention(reserved.id,email,config,reserved.amount_cents,returnPath);
        const { data: attached, error } = await db.rpc('attach_exam_payment', {p_test_id: b.testId, p_candidate: candidateId, p_order: intention.orderId, p_integration: config.integration, p_checkout: intention.url});
        if (error || ['conflict','invalid'].includes(attached)) throw Error('Unable to attach payment order');
        const checkout = {id:reserved.id,checkoutUrl:intention.url,mode:config.mode,amountCents:reserved.amount_cents};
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
      const render = payFirst ? renderPaidReport : reportPdfBytes;
      const renderCertificate = payFirst ? renderPaidCertificate : certificatePdfBytes;
      if (!isUuid(b.testId)) return reply({error:'Invalid test reference'}, 400);
      const { data: payment } = await db.from('exam_payments').select('id,state').eq('test_id', b.testId).eq('candidate_id', candidateId).maybeSingle();
      if (!payment || payment.state !== 'paid') return reply({error:'Payment has not been confirmed yet. The report cannot be emailed.'}, 403);
      const { data: session } = await db.from('university_challenge_sessions')
        .select(REPORT_FIELDS+(payFirst?',lifecycle_state':''))
        .eq('id', b.testId).eq('candidate_id', candidateId).maybeSingle().overrideTypes<ReportSitting|null,{merge:false}>();
      if (!session || !session.submitted || !session.result) return reply({error:'Exam result not found.'}, 404);
      const r = session.result as Record<string, unknown>;
      const answerKey = (session.answer_key ?? []) as number[];
      const answersArr = (session.answers ?? []) as (number|null)[];
      const domainsArr = (session.domains ?? []) as string[];
      const domainStats = session.lifecycle_state ? domainStatsFromOfficialResult(r) : computeDomainStats(answersArr,domainsArr,answerKey);
      const {correct,total,attempted,skipped} = reportEvidence(domainStats).totals;
      if (total<1) return reply({error:'Score unavailable.'},500);
      const name = (session.candidate_name as string) || email;
      const lang = session.language === 'ar' ? 'ar' as const : 'en' as const;
      const verification = await certificateVerification(db, String(b.testId), session);
      const report = {
        email, name, runId: String(b.testId), correct, total, attempted, skipped,
        submittedAt: (session.submitted_at as string) || (session.started_at as string) || new Date().toISOString(),
        domainStats, lang, candidateNo: session.candidate_no, examTag: session.exam_tag as string,
        verifyCode: verification.code, verifyUrl: verification.url,
      };
      if (b.action === 'report') {
        try {
          const bytes = await render(report);
          return new Response(new Uint8Array(bytes), {status:200, headers:{
            'content-type':'application/pdf','content-disposition':'attachment; filename="mindproof-report.pdf"',
            'cache-control':'no-store','vary':'origin',...cors,
          }});
        } catch { return reply({error:'Could not generate report.'}, 500); }
      }
      let certBytes: Uint8Array;
      try {
        certBytes = await renderCertificate({name, candidateNo: session.candidate_no, nameAr: session.candidate_name_ar ?? undefined, date: verification.date, correct, total, pctl: 0, iq: 0, lang,
          verifyCode: verification.code, verifyUrl: verification.url, examTag: session.exam_tag as string});
      } catch { return reply({error:'Could not generate certificate.'}, 500); }
      try {
        await deliverReportMail({...report, certificateBytes: certBytes}, render);
      } catch (e) {
        console.error('report email failed', e instanceof Error ? e.message : 'unknown');
        return reply({error:'Could not send the email right now. Try again shortly.'}, 503);
      }
      await db.from('exam_payments').update({report_emailed_at: new Date().toISOString()}).eq('id', payment.id);
      return reply({sent: true}, 200);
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
