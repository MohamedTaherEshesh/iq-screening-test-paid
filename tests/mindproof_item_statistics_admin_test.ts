import { verificationHash } from '../supabase/functions/admin-analytics/_shared/email-verification.ts';

const scope = 'omsaze-admin-analytics';
const pin = 'https://abcdefghijabcdefghij.supabase.co';
const fixtureSecret = 'local-fixture-item-statistics-signing-secret';
const questionId = '10000000-0000-4000-8000-000000000001';

const same = (received: unknown, expected: unknown) => {
  if (JSON.stringify(received) !== JSON.stringify(expected)) {
    throw new Error('Fixture response did not match the expected result');
  }
};

Deno.test('Admin report requires a valid owner token, pins DEV and returns aggregate fields only', async () => {
  const entrypoint = new URL('../supabase/functions/admin-analytics/index.ts', import.meta.url);
  const source = await Deno.readTextFile(entrypoint);
  const owner = source.match(/const ADMIN_EMAIL = '([^']+)'/)?.[1];
  if (!owner) throw new Error('Could not identify the Admin owner fixture subject');
  const fixture = {
    SUPABASE_URL: pin,
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
    OMSAZE_ENVIRONMENT: 'dev',
    OMSAZE_MINDPROOF_DEV_SUPABASE_URL: pin,
    OMSAZE_EMAIL_VERIFICATION_SECRET: fixtureSecret,
    OMSAZE_ENABLE_ITEM_STATISTICS: 'true',
  };
  const previous = new Map(Object.keys(fixture).map((key) => [key, Deno.env.get(key)]));
  const serve = Object.getOwnPropertyDescriptor(Deno, 'serve');
  const fetch = globalThis.fetch;
  let handle: ((request: Request) => Promise<Response>) | undefined;
  let rpcCalls = 0;

  try {
    for (const [key, value] of Object.entries(fixture)) Deno.env.set(key, value);
    Object.defineProperty(Deno, 'serve', {
      configurable: true,
      value: (handler: typeof handle) => { handle = handler; },
    });
    globalThis.fetch = async (input, init) => {
      rpcCalls++;
      const request = new Request(input, init);
      same(request.url, pin + '/rest/v1/rpc/mindproof_item_statistics');
      same(await request.json(), {
        p_exam_tag: 'manager-reasoning-score', p_language: 'ar',
        p_after_question_id: questionId, p_limit: 51,
      });
      return new Response(JSON.stringify([{
        question_id: questionId, question_code: 'Q001', exam_tag: 'manager-reasoning-score',
        complexity_rank: 2, validation_status: 'reviewed_approved',
        administered_count: 3, answered_count: 2, correct_count: 1, omitted_count: 1, p_value: 0.5,
        answer_key: ['fixture-secret'], candidate_id: 'fixture-private', question_prompt: 'fixture-private',
      }]), { headers: { 'content-type': 'application/json' } });
    };
    await import(entrypoint.href);
    if (!handle) throw new Error('Admin handler was not registered');
    const handler = handle as ((request: Request) => Promise<Response>);
    const body = {
      action: 'item-statistics', examTag: 'manager-reasoning-score', language: 'ar', afterQuestionId: questionId,
    };
    const send = (
      headers: HeadersInit = {}, payload: Record<string, unknown> = body,
      origin = 'https://dev.omsaze.com',
    ) => handler(new Request(pin + '/functions/v1/admin-analytics', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, ...headers },
      body: JSON.stringify(payload),
    }));
    same((await send()).status, 401);
    same((await send({ 'x-omsaze-admin-token': 'fixture-invalid-token' })).status, 401);

    const claims = btoa(JSON.stringify({
      v: 1, scope, email: owner, exp: Math.floor(Date.now() / 1000) + 60,
    })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const token = claims + '.' + await verificationHash(fixtureSecret, scope, claims);
    const headers = { 'x-omsaze-admin-token': token };
    same((await send(headers, body, 'https://www.omsaze.com')).status, 403);
    same((await send(headers, { ...body, examTag: 'nonexistent-bank' })).status, 400);
    Deno.env.set('OMSAZE_ENABLE_ITEM_STATISTICS', 'false');
    same((await send(headers)).status, 404);
    Deno.env.set('OMSAZE_ENABLE_ITEM_STATISTICS', 'true');
    same(rpcCalls, 0);

    const response = await send(headers);
    same(response.status, 200);
    same(response.headers.get('cache-control'), 'no-store');
    same(await response.json(), {
      rows: [{
        question_id: questionId, question_code: 'Q001', exam_tag: 'manager-reasoning-score',
        complexity_rank: 2, validation_status: 'reviewed_approved',
        administered_count: 3, answered_count: 2, correct_count: 1, omitted_count: 1, p_value: 0.5,
      }],
      nextAfterQuestionId: null,
    });
    same(rpcCalls, 1);
  } finally {
    globalThis.fetch = fetch;
    if (serve) Object.defineProperty(Deno, 'serve', serve);
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
