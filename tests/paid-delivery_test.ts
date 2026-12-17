import assert from 'node:assert/strict';
import {paymobSignedMessage} from '../supabase/functions/exam-payment-webhook/_shared/paymob-sandbox-webhook.ts';

Deno.test('paid callback only enqueues; scheduled workers deliver once and rate-limit resend', async () => {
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
  let job: Record<string, unknown> | null = null;
  let failMail = false;
  let renderCalls = 0;
  const cronToken = 'a'.repeat(64);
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
      if (failMail) return new Response(null, {status: 503});
      const envelope = await req.json();
      if (envelope.to.includes(candidate.email)) mail.push(envelope);
      return reply({id: 'synthetic-provider-message'});
    }
    if (url.pathname === '/functions/v1/exam-report-render') {
      ++renderCalls;
      assert.equal(req.headers.get('authorization'), 'Bearer fixture');
      const port = (servers[2].addr as Deno.NetAddr).port;
      return realFetch('http://127.0.0.1:' + port, {
        method:'POST', headers:req.headers, body:await req.text(),
      });
    }
    if (url.pathname.startsWith('/auth/v1/')) return reply(candidate);
    const table = url.pathname.split('/').at(-1);
    if (table === 'record_exam_payment_and_enqueue') {
      if (payment.state !== 'paid') {
        payment.state = 'paid';
        transitions++;
      }
      job ??= {sitting_id: payment.test_id, payment_id: payment.id, status: 'pending', attempts: 0};
      return reply('paid');
    }
    if (table === 'claim_exam_deliverable') {
      const {p_phase, p_token} = await req.json();
      assert.equal(p_token, cronToken);
      if (!job || job.lease_id || Number(job.attempts) >= 3) return reply([]);
      const render = p_phase === 'render' && !job.rendered_at && ['pending','failed'].includes(String(job.status));
      const deliver = p_phase === 'deliver' && ((job.rendered_at && ['rendered','failed'].includes(String(job.status))) ||
        (job.status === 'sent' && job.resend_requested_at && !job.resend_completed_at));
      if (!render && !deliver) return reply([]);
      job.lease_id = crypto.randomUUID();
      job.attempts = Number(job.attempts) + 1;
      return reply([job]);
    }
    if (table === 'exam_deliverables') {
      assert(job);
      if (req.method === 'PATCH') Object.assign(job, await req.json());
      return reply([job]);
    }
    if (table === 'finish_exam_mail') {
      assert(job);
      const {p_message_id,p_lease} = await req.json();
      assert.equal(p_lease, job.lease_id);
      if (job.status === 'sent') job.resend_completed_at = new Date().toISOString();
      else {
        job.sent_at = payment.report_emailed_at = new Date().toISOString();
        job.provider_message_id = p_message_id;
      }
      job.status = 'sent';
      job.lease_id = null;
      job.attempts = 0;
      return reply(true);
    }
    if (table === 'queue_exam_resend') {
      assert(job);
      if (job.status !== 'sent' || job.resend_requested_at) return reply(false);
      job.resend_requested_at = new Date().toISOString();
      return reply(true);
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
    await import('../supabase/functions/exam-render/index.ts');
    await import('../supabase/functions/exam-deliver/index.ts');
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
    const post = (port: number, path: string, payload: unknown, token = 'fixture') => realFetch('http://127.0.0.1:' + port + path, {
      method:'POST', headers:{'content-type':'application/json',authorization:'Bearer '+token,origin:'https://staging.omsaze.com'},
      body:JSON.stringify(payload),
    });
    const callback = () => post((servers[0].addr as Deno.NetAddr).port, '/?hmac=' + hmac, {type:'TRANSACTION',obj});
    const tick = (worker: number) => post((servers[worker].addr as Deno.NetAddr).port, '/', {sittingId:payment.test_id}, cronToken);
    const api = (action: string) => post((servers[1].addr as Deno.NetAddr).port, '/', {action,testId:payment.test_id});
    const first = await callback();
    assert.equal(first.status, 200);
    assert.equal(renderCalls, 0);
    assert.equal(mail.length, 0);
    assert.equal((await api('resend')).status, 409);
    assert.equal((await callback()).status, 200);
    assert.equal(transitions, 1);
    assert.equal((await tick(3)).status, 204);
    assert.equal(renderCalls, 1);
    assert.equal(mail.length, 0);

    failMail = true;
    assert.equal((await tick(4)).status, 503);
    assert.equal(payment.state, 'paid');
    assert.equal(payment.report_emailed_at, null);
    failMail = false;
    assert.equal((await tick(4)).status, 204);
    const firstStamp = payment.report_emailed_at;
    assert(firstStamp);
    assert.equal(mail.length, 1);
    assert.equal(mail[0].attachments.length, 2);
    assert(mail[0].attachments.every(a => atob(a.content).startsWith('%PDF')));
    assert.equal((await callback()).status, 200);
    assert.equal((await api('status')).status, 200);
    assert.equal((await tick(4)).status, 204);
    assert.equal(mail.length, 1);
    assert.equal(payment.report_emailed_at, firstStamp);

    const certificate = await api('certificate');
    assert.equal(certificate.status, 200);
    assert.equal(certificate.headers.get('content-type'), 'application/pdf');
    assert.equal(new TextDecoder().decode((new Uint8Array(await certificate.arrayBuffer())).subarray(0,4)), '%PDF');

    assert.equal((await api('email')).status, 409);
    assert.equal((await api('resend')).status, 202);
    assert.equal((await api('resend')).status, 409);
    assert.equal(mail.length, 1);
    assert.equal((await tick(4)).status, 204);
    assert.deepEqual(mail[1],mail[0]);
    assert.equal((await api('resend')).status, 409);
    assert.equal((await tick(4)).status, 204);
    assert.equal(mail.length, 2);
    assert.equal(payment.report_emailed_at, firstStamp);
    assert.equal(renderCalls, 1);
  } finally {
    await Promise.all(servers.map(server => server.shutdown()));
    Deno.serve = realServe;
    globalThis.fetch = realFetch;
  }
});
