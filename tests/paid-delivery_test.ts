import assert from "node:assert/strict";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { paymobSignedMessage } from "../supabase/functions/exam-payment-webhook/_shared/paymob-sandbox-webhook.ts";

Deno.test("staged paid delivery renders two private files and accepts one email across retries", async () => {
  const root = "https://cbklbucvidcutshhmwjy.supabase.co";
  const secret = "synthetic-local-worker-secret-at-least-32";
  const hmacSecret = "synthetic-local-paymob-secret";
  const env = {
    SUPABASE_URL: root,
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    OMSAZE_ENVIRONMENT: "staging",
    OMSAZE_PAYMENTS_MODE: "sandbox",
    OMSAZE_PAYMOB_TEST_ENABLED: "true",
    PAYMOB_SANDBOX_SECRET_KEY: "sk_test_fixture",
    PAYMOB_SANDBOX_PUBLIC_KEY: "pk_test_fixture",
    PAYMOB_SANDBOX_INTEGRATION_ID: "123",
    PAYMOB_SANDBOX_HMAC_SECRET: hmacSecret,
    OMSAZE_VERIFICATION_PROVIDER: "resend",
    RESEND_API_KEY: "fixture",
    OMSAZE_VERIFICATION_FROM: "sender@example.test",
    OMSAZE_EMAIL_VERIFICATION_ORIGIN: "https://staging.omsaze.com",
    OMSAZE_EXAM_DELIVERY_WORKER_SECRET: secret,
  };
  const saved = Object.fromEntries(
    Object.keys(env).map((key) => [key, Deno.env.get(key)]),
  );
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  const candidate = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "fixture@example.test",
    email_confirmed_at: "2026-12-15T12:00:00Z",
  };
  const sittingId = "00000000-0000-4000-8000-000000000003";
  const payment = {
    id: "00000000-0000-4000-8000-000000000002",
    test_id: sittingId,
    candidate_id: candidate.id,
    state: "ready",
    report_emailed_at: null as string | null,
  };
  const session = {
    candidate_name: "Synthetic Candidate",
    submitted: true,
    result: { correct: 12, total: 60 },
    answer_key: Array(60).fill(1),
    answers: Array.from({ length: 60 }, (_, i) => i < 12 ? 1 : 0),
    domains: Array(60).fill("numerical"),
    language: Deno.env.get("OMS_FIXTURE_LANGUAGE") === "ar" ? "ar" : "en",
    exam_tag: "university-cognitive-skills",
    submitted_at: "2026-12-15T12:00:00Z",
  };
  const jobs: ((req: Request) => Response | Promise<Response>)[] = [];
  const background: Promise<unknown>[] = [];
  const objects = new Map<string, ArrayBuffer>();
  const messages = new Map<string, string>();
  let row: Record<string, unknown> | null = null;
  let providerCalls = 0;
  let loseFirstReceipt = false;
  const realFetch = globalThis.fetch;
  const realServe = Deno.serve;
  const previousRuntime = Object.getOwnPropertyDescriptor(
    globalThis,
    "EdgeRuntime",
  );
  Object.defineProperty(globalThis, "EdgeRuntime", {
    configurable: true,
    value: {
      waitUntil(promise: Promise<unknown>) {
        background.push(promise);
      },
    },
  });
  Deno.serve = ((fn: (req: Request) => Response | Promise<Response>) => {
    jobs.push(fn);
  }) as typeof Deno.serve;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init), url = new URL(req.url);
    const respond = (value: unknown) => Response.json(value);
    const record = (value: unknown) =>
      respond(
        req.headers.get("accept") === "application/vnd.pgrst.object+json"
          ? value
          : [value],
      );
    if (url.origin === "https://api.resend.com") {
      providerCalls++;
      const key = req.headers.get("idempotency-key")!;
      const payload = await req.text();
      if (messages.has(key)) assert.equal(messages.get(key), payload);
      else messages.set(key, payload);
      if (loseFirstReceipt) {
        loseFirstReceipt = false;
        throw new Error("Synthetic lost provider response after acceptance");
      }
      return respond({ id: "synthetic-provider-message" });
    }
    assert.equal(
      url.origin,
      root,
      "Fixture may only use mocked Staging services",
    );
    const endpoint = url.pathname.split("/").at(-1);
    if (endpoint === "exam-render") return jobs[0](req);
    if (endpoint === "exam-deliver") return jobs[1](req);
    if (url.pathname.startsWith("/auth/v1/")) return respond(candidate);
    if (url.pathname.includes("/object/list/")) {
      return respond(
        [...objects.keys()].map((key) => ({ name: key.split("/").at(-1) })),
      );
    }
    if (url.pathname.includes("/object/sign/")) {
      const body = await req.json();
      assert.equal(body.expiresIn, 604800);
      return respond(
        body.paths.map((path: string) => ({
          path,
          signedURL: "/object/sign/exam-deliverables/" + path + "?token=fake",
        })),
      );
    }
    if (url.pathname.includes("/object/exam-deliverables/")) {
      const key = url.pathname.split("/exam-deliverables/")[1];
      assert(!objects.has(key));
      objects.set(key, await req.arrayBuffer());
      return respond({ Key: "exam-deliverables/" + key });
    }
    if (endpoint === "record_exam_payment_and_enqueue") {
      payment.state = "paid";
      if (row) return respond({ state: "paid", sitting_id: null });
      row = {
        id: "job",
        sitting_id: sittingId,
        payment_id: payment.id,
        status: "pending",
      };
      return respond({ state: "paid", sitting_id: sittingId });
    }
    if (endpoint === "claim_exam_deliverable") {
      const body = await req.json();
      if (
        !row || row.lease || row.status === "sent" ||
        Boolean(row.report_path) !== (body.p_stage === "send")
      ) return respond([]);
      row.lease = "lease";
      if (body.p_stage === "send") row.status = "rendered";
      return respond([row]);
    }
    if (endpoint === "finish_exam_deliverable") {
      const body = await req.json();
      assert.equal(body.p_provider_id, "synthetic-provider-message");
      payment.report_emailed_at = new Date().toISOString();
      Object.assign(row!, {
        status: "sent",
        sent_at: payment.report_emailed_at,
        provider_message_id: body.p_provider_id,
        lease: null,
      });
      return respond(true);
    }
    if (endpoint === "exam_deliverables") {
      if (req.method === "PATCH") Object.assign(row!, await req.json());
      return respond(row ? [row] : []);
    }
    if (endpoint === "exam_payments") return record(payment);
    if (endpoint === "university_challenge_sessions") return record(session);
    if (endpoint === "exam_results") {
      return respond([{ verification_code: "MP-AAAA-BBBB-CCCC" }]);
    }
    throw new Error("Unexpected fixture request " + url.pathname);
  };
  try {
    await import("../supabase/functions/exam-render/index.ts");
    await import("../supabase/functions/exam-deliver/index.ts");
    await import("../supabase/functions/exam-payment-webhook/index.ts");
    await import("../supabase/functions/exam-payment/index.ts");
    const transaction = {
      id: 321,
      order: { id: 654 },
      amount_cents: 54258,
      currency: "EGP",
      is_live: false,
      integration_id: 123,
      pending: false,
      success: true,
      error_occured: false,
      is_refunded: false,
      is_voided: false,
    };
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(hmacSecret),
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(paymobSignedMessage(transaction)),
    );
    const mac = Array.from(
      new Uint8Array(signature),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    const post = (
      action: number,
      suffix: string,
      payload: unknown,
      headers: HeadersInit = {},
    ) =>
      jobs[action](
        new Request(root + suffix, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer fixture",
            origin: "https://staging.omsaze.com",
            ...headers,
          },
          body: JSON.stringify(payload),
        }),
      );
    const callback = () =>
      post(2, "/?hmac=" + mac, { type: "TRANSACTION", obj: transaction });
    const click = () => post(3, "/", { action: "email", testId: sittingId });
    const unauthorized = await post(1, "/", { sitting_id: sittingId });
    assert.equal(unauthorized.status, 403);
    await unauthorized.json();

    loseFirstReceipt = true;
    const paid = await callback();
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).state, "paid");
    await Promise.all(background);
    assert.equal(messages.size, 1);
    assert.equal(payment.report_emailed_at, null);
    assert.equal(objects.size, 2);
    assert.equal(
      (await PDFDocument.load(objects.get(sittingId + "/report.pdf")!))
        .getPageCount(),
      15,
    );
    assert.equal(
      (await PDFDocument.load(objects.get(sittingId + "/certificate.pdf")!))
        .getPageCount(),
      1,
    );

    // A sender retry must survive a provider acceptance followed by a lost response.
    const recovery = await click();
    assert.equal((await recovery.json()).sent, true);
    assert.equal(providerCalls, 2);
    assert.equal(messages.size, 1);
    assert(payment.report_emailed_at);
    for (const replay of [callback, click, click]) {
      const response = await replay();
      assert.equal(response.status, 200);
      await response.json();
      assert.equal(providerCalls, 2);
      assert.equal(messages.size, 1);
    }
  } finally {
    await Promise.allSettled(background);
    globalThis.fetch = realFetch;
    Deno.serve = realServe;
    if (previousRuntime) {
      Object.defineProperty(globalThis, "EdgeRuntime", previousRuntime);
    } else Reflect.deleteProperty(globalThis, "EdgeRuntime");
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
