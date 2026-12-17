import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { paymobSignedMessage } from "../supabase/functions/exam-payment-webhook/_shared/paymob-sandbox-webhook.ts";

Deno.test("candidate results stay private and zero-score paid sittings receive completion documents", async () => {
  const origin = "https://staging.omsaze.com";
  const backend = "https://cbklbucvidcutshhmwjy.supabase.co";
  const secret = "synthetic-paymob-signature";
  const env = {
    SUPABASE_URL: backend,
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    OMSAZE_ENVIRONMENT: "staging",
    OMSAZE_EMAIL_VERIFICATION_ORIGIN: origin,
    OMSAZE_VERIFICATION_PROVIDER: "resend",
    RESEND_API_KEY: "fixture",
    OMSAZE_VERIFICATION_FROM: "from@example.test",
    OMSAZE_PAYMENTS_MODE: "sandbox",
    OMSAZE_PAYMOB_TEST_ENABLED: "true",
    PAYMOB_SANDBOX_SECRET_KEY: "sk_test_fixture",
    PAYMOB_SANDBOX_PUBLIC_KEY: "pk_test_fixture",
    PAYMOB_SANDBOX_INTEGRATION_ID: "123",
    PAYMOB_SANDBOX_HMAC_SECRET: secret,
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
  const testId = "00000000-0000-4000-8000-000000000003";
  const payment = {
    id: "00000000-0000-4000-8000-000000000002",
    test_id: testId,
    candidate_id: candidate.id,
    state: "paid",
    report_emailed_at: null,
  };
  const codes = Array.from({ length: 10 }, (_, i) => "fixture-" + i);
  const original = {
    correct: 0,
    percentCorrect: 0,
    unanswered: 2,
    timedOut: false,
    perDomain: { numerical: { correct: 0 } },
  };
  const session = {
    id: testId,
    candidate_id: candidate.id,
    candidate_name: "Synthetic Candidate",
    candidate_no: "MP-2026-000001",
    exam_tag: "university-iq-preparation",
    language: "en",
    submitted: true,
    item_codes: codes,
    result: original,
    answers: [0, 0, 0, 0, 0, 0, 0, 0, null, null],
    answer_key: Array(10).fill(1),
    domains: Array(10).fill("numerical"),
    expires_at: "2099-01-01T00:00:00Z",
    submitted_at: "2026-12-15T12:00:00Z",
  };
  const handlers: ((request: Request) => Response | Promise<Response>)[] = [];
  const sent: {
    subject: string;
    html: string;
    attachments: { filename: string; content: string }[];
  }[] = [];
  const realFetch = globalThis.fetch, realServe = Deno.serve;
  Deno.serve =
    ((handler: (request: Request) => Response | Promise<Response>) => {
      handlers.push(handler);
    }) as typeof Deno.serve;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init), url = new URL(req.url);
    const response = (value: unknown) => Response.json(value);
    if (url.origin === "https://api.resend.com") {
      sent.push(await req.json());
      return response({ id: "fixture-provider" });
    }
    assert.equal(url.origin, backend);
    const endpoint = url.pathname.split("/").at(-1);
    if (url.pathname.startsWith("/auth/v1/")) return response(candidate);
    if (endpoint === "record_exam_payment_event") return response("paid");
    if (endpoint === "mindproof_sitting_clock") {
      return response({
        status: "submitted",
        result: original,
        total: 10,
        candidate_no: session.candidate_no,
        correct: 0,
      });
    }
    if (endpoint === "exam_payments") return response([payment]);
    if (endpoint === "university_challenge_sessions") {
      return response([session]);
    }
    if (endpoint === "exam_results") {
      return response([{ verification_code: "MP-AAAA-BBBB-CCCC" }]);
    }
    if (endpoint === "question_bank") {
      return response(codes.map((legacy_id) => ({
        legacy_id,
        domain: "numerical",
        correct_index: 1,
        options_en: ["one", "two", "three", "four"],
        prompt_en: "Synthetic prompt",
      })));
    }
    throw new Error("Unexpected fixture request " + url.pathname);
  };
  try {
    await import("../supabase/functions/university-challenge/index.ts");
    await import("../supabase/functions/exam-payment/index.ts");
    await import("../supabase/functions/exam-payment-webhook/index.ts");
    const post = (index: number, body: unknown, query = "") =>
      handlers[index](
        new Request(backend + "/" + query, {
          method: "POST",
          headers: {
            origin,
            authorization: "Bearer synthetic",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        }),
      );
    const expected = { locked: false, submitted: true, total: 10 };
    for (const action of ["result", "finish", "resume"]) {
      const lease = action === "finish"
        ? { lease: "00000000-0000-4000-8000-000000000004" }
        : {};
      const response = await post(0, {
        action,
        testId,
        examTag: session.exam_tag,
        ...lease,
      });
      assert.equal(response.status, 200, action);
      const body = await response.json();
      assert.deepEqual(body.result, expected, action);
      assert(!("correct" in body), action);
      if (action === "resume") {
        assert.equal(body.questions.length, codes.length);
        assert(
          body.questions.every((question: Record<string, unknown>) =>
            !("domain" in question)
          ),
        );
      }
    }
    assert.deepEqual(session.result, original);
    const download = await post(1, { action: "certificate", testId });
    assert.equal(download.status, 200);
    assert.equal(
      (await PDFDocument.load(await download.arrayBuffer())).getPageCount(),
      1,
    );
    const manual = await post(1, { action: "email", testId });
    assert.equal(manual.status, 200);
    assert.equal((await manual.json()).sent, true);

    const obj = {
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
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(paymobSignedMessage(obj)),
    );
    const mac = Array.from(
      new Uint8Array(signature),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    const automatic = await post(
      2,
      { type: "TRANSACTION", obj },
      "?hmac=" + mac,
    );
    assert.equal(automatic.status, 200);
    assert.equal((await automatic.json()).state, "paid");
    assert.equal(
      sent.length,
      2,
      "One email from each distinct fixture entry point",
    );
    for (const message of sent) {
      assert.match(message.subject, /report and certificate/);
      assert.doesNotMatch(message.html, /did not reach the pass mark/);
      assert.equal(message.attachments.length, 2);
      for (const attachment of message.attachments) {
        const pdf = await PDFDocument.load(
          Buffer.from(attachment.content, "base64"),
        );
        assert.equal(
          pdf.getPageCount(),
          /certificate/i.test(attachment.filename) ? 1 : 15,
        );
      }
    }
  } finally {
    globalThis.fetch = realFetch;
    Deno.serve = realServe;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
