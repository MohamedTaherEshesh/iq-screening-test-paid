import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { verificationHash } from '../supabase/functions/exam-payment/_shared/email-verification.ts';
import { deliverPaidDocuments, DocumentDeliveryError } from '../supabase/functions/exam-payment/_shared/paid-document-delivery.ts';

function check(ok: unknown, message: string) {
  if (!ok) throw new Error(message);
}
const testId = '20000000-0000-4000-8000-000000000001';
const candidate = '20000000-0000-4000-8000-000000000002';
const email = 'fixture@example.invalid';
const secret = 'synthetic-verification-test-secret-0123456789';

Deno.test('Paid document fulfillment honors eligibility, delivery status and the sitting address', async () => {
  const settings = {
    SUPABASE_URL: 'https://cbklbucvidcutshhmwjy.supabase.co',
    OMSAZE_ENVIRONMENT: 'staging', OMSAZE_EMAIL_VERIFICATION_SECRET: secret,
    OMSAZE_VERIFICATION_PROVIDER: 'resend', RESEND_API_KEY: 'fixture', OMSAZE_VERIFICATION_FROM: 'sender@example.invalid',
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value);
  const originalFetch = globalThis.fetch;
  const messages: { to: string[]; attachments: { content: string; filename: string }[] }[] = [];
  let rejectMail = false;
  globalThis.fetch = (_input, init) => {
    check(String(_input) === 'https://api.resend.com/emails', 'unexpected outbound endpoint');
    messages.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response('{}', { status: rejectMail ? 503 : 200 }));
  };
  try {
    const storedHash = await verificationHash(secret, 'email', email);
    function fixture(score: number, lang: string, paid = true) {
      let delivered: string | null = null;
      let claimed = false;
      const rows: Record<string, () => unknown> = {
        exam_payments: () => ({ id: 'fixture-payment', state: paid ? 'paid' : 'ready', report_emailed_at: delivered }),
        university_challenge_sessions: () => ({ id: testId, submitted: true, result: { correct: score }, candidate_no: 'MP-2026-000015',
          email_verification_id: 'fixture-verification', candidate_name: 'Synthetic Candidate', language: lang, settings_version: 1,
          exam_tag: 'university-iq-preparation', submitted_at: '2026-12-13T00:00:00Z',
          answer_key: Array(80).fill(0), answers: Array.from({ length:80 }, (_, n) => n < score ? 0 : 1), domains: Array(80).fill('logical') }),
        email_verification_flows: () => ({ email_hash:storedHash, candidate_id:candidate, state:'verified', consumed_session:null }),
        exam_results: () => ({ verification_code:'MP-ABCD-EFGH-IJKL' }),
        exam_settings: () => ({ passing_percent:50 }),
      };
      return {
        from(table: string) {
          const response = () => Promise.resolve({ data: rows[table](), error:null });
          const query = { select:()=>query, update:()=>query, eq:()=>query, order:()=>query, limit:()=>query, maybeSingle:response, single:response, is:()=>Promise.resolve({error:null}) };
          return query;
        },
        rpc(name: string, params: { p_sent?: boolean }) {
          if (name === 'mindproof_claim_report_email') {
            if (claimed || delivered) return Promise.resolve({ data:null, error:null });
            claimed=true;
            return Promise.resolve({ data:'claim', error:null });
          }
          check(name === 'mindproof_finish_report_email', 'unexpected RPC');
          if (params.p_sent) delivered='2026-12-13T00:00:00Z';
          claimed=false;
          return Promise.resolve({ data:true, error:null });
        },
      } as unknown as Parameters<typeof deliverPaidDocuments>[0];
    }
    const passing = fixture(60, 'en');
    await Promise.all([deliverPaidDocuments(passing,testId,candidate,email),deliverPaidDocuments(passing,testId,candidate,email)]);
    check(messages.length === 1, 'concurrent requests sent twice');
    check(messages[0].to[0] === email && messages[0].attachments.length === 2, 'passing candidate must receive two PDFs');
    const pages = async (content: string) => (await PDFDocument.load(Uint8Array.from(atob(content), c=>c.charCodeAt(0)))).getPageCount();
    check(await pages(messages[0].attachments[0].content) === 15, 'report must be 15 pages');
    check(await pages(messages[0].attachments[1].content) === 1, 'certificate must be one page');
    await deliverPaidDocuments(passing,testId,candidate,email);
    check(Number(messages.length) === 1, 'reload retried a completed delivery');
    await deliverPaidDocuments(fixture(20,'ar'),testId,candidate,email);
    check(messages[1].attachments.length === 1 && await pages(messages[1].attachments[0].content) === 15, 'below-pass Arabic report is incorrect');
    const failure = fixture(60,'en');
    rejectMail=true;
    await deliverPaidDocuments(failure,testId,candidate,email).then(()=>{throw Error('provider rejection was reported as success');}, error=>check(error instanceof DocumentDeliveryError && error.status===503,'provider error not surfaced'));
    rejectMail=false;
    await deliverPaidDocuments(failure,testId,candidate,email);
    const sent = messages.length;
    for (const [db,to] of [[fixture(60,'en',false),email],[fixture(60,'en'),'changed@example.invalid']] as const) {
      await deliverPaidDocuments(db,testId,candidate,to).then(()=>{throw Error('unauthorized delivery accepted');},error=>check(error instanceof DocumentDeliveryError,'unexpected validation error'));
    }
    check(messages.length === sent,'a mismatched address or unpaid sitting reached the provider');
  } finally {
    globalThis.fetch=originalFetch;
    for (const [key,value] of Object.entries(previous)) if(value===undefined)Deno.env.delete(key);else Deno.env.set(key,value);
  }
});
