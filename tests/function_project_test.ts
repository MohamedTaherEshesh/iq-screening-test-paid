
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { hkdfSync } from "node:crypto";

import { resolveFunctionProject } from "../supabase/functions/_shared/function-project.ts";
import { resolveVerificationSecret as assessmentSecret } from "../supabase/functions/university-challenge/_shared/email-verification.ts";
import { resolveVerificationSecret as paymentSecret } from "../supabase/functions/exam-payment/_shared/email-verification.ts";
import { resolveVerificationSecret as webhookSecret } from "../supabase/functions/exam-payment-webhook/_shared/email-verification.ts";
import { checkoutForConfig, checkoutOrigin, createPaymobIntention, officialLifecycleEnabled, paymobConfig, paymobOutcome } from "../supabase/functions/_shared/paymob.ts";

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

const configuredFor = (mode: 'test' | 'live') => ({
  OMSAZE_PAYMENTS_MODE: mode,
  OMSAZE_PAYMENT_RETURN_ORIGIN: 'https://assessments.example.invalid',
  PAYMOB_SECRET_KEY: 'sk_' + mode + '_fixture',
  PAYMOB_PUBLIC_KEY: 'pk_' + mode + '_fixture',
  PAYMOB_INTEGRATION_ID: '123',
  PAYMOB_HMAC_SECRET: 'synthetic-hmac-fixture',
  PAYMOB_BILLING_PHONE: '+201234567890',
});

Deno.test('test and live checkout use their own integration and the configured callback origin', async () => {
  Deno.env.set('OMSAZE_ENVIRONMENT', 'dev');
  Deno.env.set('SUPABASE_URL', supabaseUrl(devProject));
  Deno.env.set('DENO_DEPLOYMENT_ID', devProject + '_fixture_1');
  for (const mode of ['test','live'] as const) {
    const env: Record<string,string> = configuredFor(mode);
    const config = paymobConfig(key => env[key]);
    assert.ok(config);
    const fetcher: typeof fetch = async (request, init) => {
      assert.equal(request, 'https://accept.paymob.com/v1/intention/');
      const checkout = new Request(String(request), init as RequestInit);
      assert.equal(checkout.headers.get('authorization'), 'Token sk_' + mode + '_fixture');
      const body = await checkout.json();
      assert.equal(body.notification_url, supabaseUrl(devProject) + '/functions/v1/exam-payment-webhook');
      assert.equal(body.redirection_url, config.origin + '/payment-return/');
      assert.equal(body.amount, 5000);
      assert.equal(body.currency, 'EGP');
      return Response.json({intention_order_id:11,client_secret:'csk_' + mode + '_fixture',
        payment_methods:[{integration_id:123,live:mode==='live'}]});
    };
    const result = await createPaymobIntention('fixture-order','fixture@example.invalid',config,5000,'/payment-return/',fetcher);
    assert.equal(result.orderId,11);
    assert.equal(checkoutForConfig(result.url,config),result.url);
    assert.equal(checkoutForConfig(result.url.replace('csk_'+mode, 'csk_other'),config),null);
    await assert.rejects(
      createPaymobIntention('fixture-order','fixture@example.invalid',config,5000,'//unexpected.example.invalid',fetcher),
      /Invalid checkout return URL/,
    );
    await assert.rejects(
      createPaymobIntention('fixture-order','fixture@example.invalid',config,5000,'/payment-return/',() =>
        Promise.resolve(Response.json({intention_order_id:11,client_secret:'csk_'+mode+'_fixture',
          payment_methods:[{integration_id:123,live:mode!=='live'}]}))),
      /did not confirm/,
    );
  }
});

Deno.test('credentials, origin, and callbacks fail closed across modes', () => {
  const env: Record<string,string> = configuredFor('live');
  const get = (key: string) => env[key];
  const config = paymobConfig(get);
  assert.ok(config);
  const transaction = {id:1,order:{id:11},integration_id:123,currency:'EGP',amount_cents:5000,is_live:true,
    pending:false,success:true,error_occured:false,is_refunded:false,is_voided:false};
  assert.equal(paymobOutcome(transaction,config).outcome,'paid');
  for (const change of [{is_live:false},{integration_id:124},{currency:'USD'},{amount_cents:0},{order:{id:0}}]) {
    assert.throws(()=>paymobOutcome({...transaction,...change},config),/Wrong payment data/);
  }
  env.PAYMOB_PUBLIC_KEY='pk_test_fixture';
  assert.equal(paymobConfig(get),null);
  env.PAYMOB_PUBLIC_KEY='pk_live_fixture';
  for (const origin of ['http://assessments.example.invalid','https://assessments.example.invalid/path',
    'https://assessments.example.invalid?next=https://elsewhere.example.invalid','https://user@assessments.example.invalid']) {
    env.OMSAZE_PAYMENT_RETURN_ORIGIN=origin;
    assert.equal(checkoutOrigin(get),null);
  }
  delete env.OMSAZE_OFFICIAL_ASSESSMENT_ENABLED;
  assert.equal(officialLifecycleEnabled(get), false);
  env.OMSAZE_OFFICIAL_ASSESSMENT_ENABLED='true';
  assert.equal(officialLifecycleEnabled(get), true);
});

Deno.test('existing test credentials remain usable without the retired test-enabled gate', () => {
  const env: Record<string,string> = {
    OMSAZE_PAYMENTS_MODE:'sandbox',OMSAZE_EMAIL_VERIFICATION_ORIGIN:'https://dev.omsaze.com',
    PAYMOB_SANDBOX_SECRET_KEY:'sk_test_fixture',PAYMOB_SANDBOX_PUBLIC_KEY:'pk_test_fixture',
    PAYMOB_SANDBOX_INTEGRATION_ID:'123',PAYMOB_SANDBOX_HMAC_SECRET:'synthetic-hmac-fixture',
  };
  const get = (key: string) => env[key];
  assert.equal(paymobConfig(get)?.mode,'test');
  env.PAYMOB_SECRET_KEY='sk_test_partial_config';
  assert.equal(paymobConfig(get),null);
  env.OMSAZE_PAYMOB_CREDENTIAL_PROFILE='legacy-test';
  assert.equal(paymobConfig(get)?.secret,'sk_test_fixture');
  env.OMSAZE_PAYMENTS_MODE='live';
  assert.equal(paymobConfig(get),null);
});
