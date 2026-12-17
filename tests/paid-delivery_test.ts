import assert from 'node:assert/strict';
import {paymobSignedMessage} from '../supabase/functions/exam-payment-webhook/_shared/paymob-sandbox-webhook.ts';

Deno.test('paid callback sends once; provider failure releases the claim; 20% certificate is downloadable', async () => {
  const signingSecret = 'synthetic-local-callback-key';
  const env = {
    SUPABASE_URL: 'https://cbklbucvidcutshhmwjy.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture',
    OMSAZE_ENVIRONMENT: 'staging', OMSAZE_PAYMENTS_MODE: 'sandbox', OMSAZE_PAYMOB_TEST_ENABLED: 'true',
    PAYMOB_SANDBOX_SECRET_KEY: 'sk_test_fixture', PAYMOB_SANDBOX_PUBLIC_KEY: 'pk_test_fixture',
    PAYMOB_SANDBOX_INTEGRATION_ID: '123', PAYMOB_SANDBOX_HMAC_SECRET: signingSecret,
    OMSAZE_VERIFICATION_PROVIDER: 'resend', RESEND_API_KEY: 'fixture',
    OMSAZE_VERIFICATION_FROM: 'fixture@example.test', OMSAZE_EMAIL_VERIFICATION_ORIGIN: 'https://staging.omsaze.com',
  };
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  const candidate = {id: '00000000-0000-4000-8000-000000000001', email: 'fixture@example.test', email_confirmed_at: '2026-12-15T12:00:00Z'};
  const payment = {id: '00000000-0000-4000-8000-000000000002', test_id: '00000000-0000-4000-8000-000000000003',
    candidate_id: candidate.id, report_emailed_at: null as string|null, state: 'ready'};
  const session = {
    candidate_name: 'Synthetic Candidate', submitted: true, result: {correct: 12, total: 60}, answer_key: Array(60).fill(1),
    answers: Array.from({length:60}, (_, i) => i < 12 ? 1 : 0), domains: Array(60).fill('numerical'),
    language: 'en', exam_tag: 'university-cognitive-skills', submitted_at: '2026-12-15T12:00:00Z',
  };
  const mail: {to: string[]; attachments: {filename: string; content: string}[]}[] = [];
  let transitions = 0;
  const realFetch = globalThis.fetch;
  const realServe = Deno.serve;
  const servers: Deno.HttpServer[] = [];
  const allowed = new Set([env.SUPABASE_URL, 'https://api.resend.com']);
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    assert(allowed.has(url.origin), 'The fixture does not call external services');
    const reply = (value: unknown) => Response.json(value);
    if (url.origin === 'https://api.resend.com') {
      const envelope = await req.json();
      if (envelope.to.includes(candidate.email)) mail.push(envelope);
      return reply({id: 'synthetic-provider-message'});
    }
    if (url.pathname === '/functions/v1/exam-report-render') {
      assert.equal(req.headers.get('authorization'), 'Bearer fixture');
      const port = (servers[2].addr as Deno.NetAddr).port;
      return realFetch('http://127.0.0.1:' + port, {
        method:'POST', headers:req.headers, body:await req.text(),
      });
    }
    if (url.pathname.startsWith('/auth/v1/')) return reply(candidate);
    const table = url.pathname.split('/').at(-1);
    if (table === 'record_exam_payment_event') {
      if (payment.state !== 'paid') {
        payment.state = 'paid';
        transitions++;
      }
      return reply('paid');
    }
    if (table === 'university_challenge_sessions') return reply([session]);
    if (table === 'exam_results') return reply([{verification_code:'MP-AAAA-BBBB-CCCC'}]);
    if (table === 'exam_payments') {
      if (url.searchParams.has('state') && url.searchParams.get('state') !== 'eq.' + payment.state) return reply([]);
      if (req.method === 'PATCH') {
        const gate = url.searchParams.get('report_emailed_at');
        if (gate === 'is.null' ? payment.report_emailed_at !== null : gate !== 'eq.' + payment.report_emailed_at) {
          return reply([]);
        }
        Object.assign(payment, await req.json());
      }
      return reply([payment]);
    }
    throw new Error('Unexpected fixture request');
  };
  Deno.serve = ((handler: Deno.ServeHandler) => {
    const server = realServe({hostname:'127.0.0.1', port:0, onListen: () => {}}, handler);
    servers.push(server);
    return server;
  }) as typeof Deno.serve;

  try {
    await import('../supabase/functions/exam-payment-webhook/index.ts');
    await import('../supabase/functions/exam-payment/index.ts');
    await import('../supabase/functions/exam-report-render/index.ts');
    const rendererPort = (servers[2].addr as Deno.NetAddr).port;
    const unauthorized = await realFetch('http://127.0.0.1:' + rendererPort, {method:'POST',body:'{}'});
    assert.equal(unauthorized.status,401);
    await unauthorized.text();
    const obj = {id: 321, order: {id: 654}, amount_cents: 54258, currency: 'EGP', is_live: false, integration_id:123,
      pending:false, success:true, error_occured:false, is_refunded:false, is_voided:false};
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(signingSecret), {name:'HMAC',hash:'SHA-512'}, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(paymobSignedMessage(obj))));
    const hmac = [...sig].map(byte => byte.toString(16).padStart(2,'0')).join('');
    const post = (port: number, path: string, payload: unknown) => realFetch('http://127.0.0.1:' + port + path, {
      method:'POST', headers:{'content-type':'application/json',authorization:'Bearer fixture',origin:'https://staging.omsaze.com'},
      body:JSON.stringify(payload),
    });
    const callback = () => post((servers[0].addr as Deno.NetAddr).port, '/?hmac=' + hmac, {type:'TRANSACTION',obj});
    const first = await callback();
    assert.equal(first.status, 200);
    const firstStamp = payment.report_emailed_at;
    assert(firstStamp);
    assert.equal(mail.length, 1);
    assert.equal(mail[0].attachments.length, 2);
    assert(mail[0].attachments.every(a => atob(a.content).startsWith('%PDF')));
    console.log(JSON.stringify({scenario:'first paid callback',http:first.status,state:payment.state,stamp:firstStamp,acceptedByStub:mail.length}));
    const second = await callback();
    assert.equal(second.status, 200);
    assert.equal(payment.report_emailed_at, firstStamp);
    assert.equal(mail.length, 1);
    assert.equal(transitions, 1);
    console.log(JSON.stringify({scenario:'duplicate',http:second.status,state:payment.state,stamp:payment.report_emailed_at,acceptedByStub:mail.length}));
    const certificate = await post((servers[1].addr as Deno.NetAddr).port, '/', {action:'certificate',testId:payment.test_id});
    assert.equal(certificate.status, 200);
    assert.equal(certificate.headers.get('content-type'), 'application/pdf');
    const pdf = new Uint8Array(await certificate.arrayBuffer());
    assert.equal(new TextDecoder().decode(pdf.subarray(0,4)), '%PDF');
    const pdfPath = Deno.env.get('OMSAZE_FIXTURE_PDF');
    if (pdfPath) await Deno.writeFile(pdfPath, pdf);
    console.log(JSON.stringify({scenario:'12 of 60 certificate',http:certificate.status,bytes:pdf.length}));
    const resend = await post((servers[1].addr as Deno.NetAddr).port, '/', {action:'email',testId:payment.test_id});
    assert.equal(resend.status, 200);
    assert.equal(mail.length, 2);
    assert.equal(payment.report_emailed_at, firstStamp);
    payment.report_emailed_at = null;  // A different paid/unsent fixture for the failure scenario.
    Deno.env.delete('RESEND_API_KEY');
    const broken = await callback();
    assert.equal(broken.status, 200);
    assert.equal(payment.state, 'paid');
    assert.equal(payment.report_emailed_at, null);
    assert.equal(mail.length, 2);
    console.log(JSON.stringify({scenario:'provider key missing',http:broken.status,state:payment.state,stamp:payment.report_emailed_at}));
  } finally {
    await Promise.all(servers.map(server => server.shutdown()));
    Deno.serve = realServe;
    globalThis.fetch = realFetch;
  }
});
