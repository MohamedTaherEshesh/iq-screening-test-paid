// OMS-MND-261130-37: the external ERP interface v1 (prepared, not in use) matches what the worker and the database produce.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { deliverErp, hmacHex, type Settings } from '../supabase/functions/corporate-q2c/delivery.ts';

const spec = JSON.parse(await Deno.readTextFile(new URL('../CMC/interfaces/omsaze-erp-v1.schema.json', import.meta.url)));
const migrations = ['202611300010_corporate_quote_to_cash.sql', '202611300022_q2c_reconciliation.sql']
  .map((f) => Deno.readTextFileSync(new URL('../supabase/migrations/' + f, import.meta.url))).join('\n');

Deno.test('every payload schema in the spec is built by the database with exactly its fields', () => {
  for (const [schema, fields] of Object.entries(spec.payloads) as [string, string[]][]) {
    const at = migrations.indexOf(`'schema', '${schema}'`);
    assert(at > 0, `${schema} is produced by a migration`);
    const block = migrations.slice(at, at + 1800);
    for (const f of fields) assert(f === 'schema' || block.includes(`'${f}'`), `${schema}: field ${f} present`);
  }
});

Deno.test('webhook envelope, headers and HMAC signature are as documented', async () => {
  const s: Settings = { email_enabled: true, email_reply_to: null, email_bcc: null, erp_mode: 'webhook', erp_url: 'https://erp.example.test/omsaze',
    erp_auth: 'hmac_sha256', erp_secret_name: 'Q2C_ERP_SECRET', erp_timeout_ms: 5000 };
  const secret = 's'.repeat(40);
  let seen: { url: string; init: RequestInit } | null = null;
  const row = { id: 7, kind: 'payment', doc_no: 'INV-2026-000001/3', attempts: 1, payload: { schema: 'omsaze-erp-payment-v1', invoice_no: 'INV-2026-000001' } };
  const rpc = async (fn: string) => fn === 'q2c_erp_claim' ? [row] : { status: 'sent' };
  const out = await deliverErp({ rpc, env: (n) => n === 'Q2C_ERP_SECRET' ? secret : undefined, now: () => 1_764_500_000_000, pdf: async () => { throw new Error(); },
    fetch: (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{"erp_ref":"ERP-9"}', { status: 200 }); }) as typeof fetch }, s);
  assertEquals(out.sent, 1);
  const h = seen!.init.headers as Record<string, string>, body = String(seen!.init.body);
  assertEquals(Object.keys(JSON.parse(body)), spec.envelope);
  for (const k of spec.headers) assert(k in h, `header ${k}`);
  assertEquals(h['idempotency-key'], 'omsaze-erp-payment-INV-2026-000001/3');
  assertEquals(h['x-omsaze-signature'], 'sha256=' + await hmacHex(secret, `${h['x-omsaze-timestamp']}.${body}`));
  assertEquals(seen!.init.redirect, 'error');
});
