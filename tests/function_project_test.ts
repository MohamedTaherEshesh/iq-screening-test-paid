
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { hkdfSync } from "node:crypto";

import { resolveFunctionProject } from "../supabase/functions/_shared/function-project.ts";
import { resolveVerificationSecret as assessmentSecret } from "../supabase/functions/university-challenge/_shared/email-verification.ts";
import { resolveVerificationSecret as paymentSecret } from "../supabase/functions/exam-payment/_shared/email-verification.ts";
import { resolveVerificationSecret as webhookSecret } from "../supabase/functions/exam-payment-webhook/_shared/email-verification.ts";
import { createPaymentTestIntention, paymentTestConfig as checkoutConfig } from "../supabase/functions/exam-payment/_shared/payment-test-contract.ts";
import { createPaymentTestIntention as webhookIntention, paymentTestConfig as webhookConfig } from "../supabase/functions/exam-payment-webhook/_shared/payment-test-contract.ts";

const existingProject = "cbklbucvidcutshhmwjy";
const devProject = "rluubfkzsjglbjalogar";
const supabaseUrl = (project: string) => "https://" + project + ".supabase.co";

Deno.test("only a configured project origin matching the current deployment is accepted", () => {
  Deno.env.delete("OMSAZE_ENVIRONMENT");
  Deno.env.set("SUPABASE_URL", supabaseUrl(devProject));
  Deno.env.set("DENO_DEPLOYMENT_ID", devProject + "_fixture_1");
  assert.throws(resolveFunctionProject, /environment configuration/);

  Deno.env.set("OMSAZE_ENVIRONMENT", "dev");
  Deno.env.delete("SUPABASE_URL");
  assert.throws(resolveFunctionProject, /environment configuration/);
  Deno.env.set("SUPABASE_URL", supabaseUrl(devProject) + "/functions");
  assert.throws(resolveFunctionProject, /environment configuration/);

  Deno.env.set("SUPABASE_URL", supabaseUrl(existingProject));
  assert.throws(resolveFunctionProject, /does not match/);
  Deno.env.set("SUPABASE_URL", supabaseUrl(devProject) + "/");
  assert.deepEqual(resolveFunctionProject(), { url: supabaseUrl(devProject), projectRef: devProject });
});

Deno.test("OTP key derivation preserves existing proofs and isolates DEV", async () => {
  const key = new Uint8Array(32).fill(42);
  const salt = (ref: string) =>
    Buffer.from(hkdfSync("sha256", key, ref, "omsaze/email-verification/subkey/v1", 32)).toString("hex");
  Deno.env.set("OMSAZE_EMAIL_HOOK_SECRET", "v1,whsec_" + btoa(String.fromCharCode(...key)));
  Deno.env.set("OMSAZE_EMAIL_VERIFICATION_KEY_MODE", "hook-hkdf-v1");
  Deno.env.delete("OMSAZE_EMAIL_VERIFICATION_SECRET");

  for (const [mode, ref] of [["staging", existingProject], ["production", existingProject], ["dev", devProject]]) {
    Deno.env.set("OMSAZE_ENVIRONMENT", mode);
    Deno.env.set("SUPABASE_URL", supabaseUrl(ref));
    Deno.env.set("DENO_DEPLOYMENT_ID", ref + "_fixture_1");
    for (const resolve of [assessmentSecret, paymentSecret, webhookSecret]) {
      assert.equal(await resolve(), salt(ref));
    }
  }
  assert.notEqual(salt(existingProject), salt(devProject));
});

Deno.test("checkout keeps the provider contract and sends the webhook to its own project", async () => {
  const config = {
    enabled: true, configured: true, secret: "sk_test_fixture", publicKey: "pk_test_fixture",
    integration: 123, hmac: "unused-test-value", origin: "https://dev.omsaze.com",
  };
  for (const [mode, ref] of [["production", existingProject], ["dev", devProject]]) {
    Deno.env.set("OMSAZE_ENVIRONMENT", mode);
    Deno.env.set("SUPABASE_URL", supabaseUrl(ref));
    Deno.env.set("DENO_DEPLOYMENT_ID", ref + "_fixture_1");

    const fetcher: typeof fetch = async (request, init) => {
      assert.equal(request, "https://accept.paymob.com/v1/intention/");
      const checkout = new Request(String(request), init as RequestInit);
      assert.equal(checkout.headers.get("authorization"), "Token sk_test_fixture");
      const body = await checkout.json();
      assert.equal(body.notification_url, supabaseUrl(ref) + "/functions/v1/exam-payment-webhook");
      assert.equal(body.redirection_url, config.origin + "/payment-return/");
      assert.equal(body.amount, 5000);
      assert.equal(body.currency, "EGP");
      return Response.json({
        intention_order_id: 11, client_secret: "csk_test_fixture",
        payment_methods: [{ integration_id: 123, live: false }],
      });
    };
    for (const create of [createPaymentTestIntention, webhookIntention]) {
      const result = await create("test-order", "synthetic@example.invalid", config, 5000,
        fetcher, "exam-payment-webhook", "/payment-return/");
      assert.equal(result.orderId, 11);
    }
  }
});

Deno.test("only isolated DEV enables the exact DEV verification origin for sandbox payments", () => {
  Deno.env.set("PAYMOB_SANDBOX_SECRET_KEY", "sk_test_fixture");
  Deno.env.set("PAYMOB_SANDBOX_PUBLIC_KEY", "pk_test_fixture");
  Deno.env.set("PAYMOB_SANDBOX_INTEGRATION_ID", "123");
  Deno.env.set("PAYMOB_SANDBOX_HMAC_SECRET", "synthetic-hmac-fixture");
  Deno.env.set("OMSAZE_PAYMENTS_MODE", "sandbox");
  Deno.env.set("OMSAZE_PAYMOB_TEST_ENABLED", "true");
  for (const { mode, ref, origin, expected } of [
    { mode: "dev", ref: devProject, origin: "https://dev.omsaze.com", expected: true },
    { mode: "dev", ref: devProject, origin: "https://dev.omsaze.com.example.invalid", expected: false },
    { mode: "dev", ref: devProject, origin: "https://staging.omsaze.com", expected: false },
    { mode: "staging", ref: existingProject, origin: "https://staging.omsaze.com", expected: true },
    { mode: "production", ref: existingProject, origin: "https://staging.omsaze.com", expected: true },
    { mode: "production", ref: existingProject, origin: "https://dev.omsaze.com", expected: false },
  ]) {
    Deno.env.set("OMSAZE_ENVIRONMENT", mode);
    Deno.env.set("SUPABASE_URL", supabaseUrl(ref));
    Deno.env.set("DENO_DEPLOYMENT_ID", ref + "_fixture_1");
    Deno.env.set("OMSAZE_EMAIL_VERIFICATION_ORIGIN", origin);
    for (const config of [checkoutConfig, webhookConfig]) {
      assert.equal(config().enabled, true);
      assert.equal(config().configured, expected, mode + ": " + origin);
    }
  }
});
