// OMS-DEV-095 (OMS-MND-261130-36): corporate invoice payment with Paymob. SANDBOX ONLY: the configuration is accepted only with
// Paymob TEST keys (sk_test / pk_test / csk_test) and a TEST integration (live=false); a live key or a live transaction is refused.
// The database (corporate_invoice_checkout_start / q2c_checkout_event) decides amounts, duplicates and booking.
import { verifyPaymobSandboxHmac } from './_shared/paymob-sandbox-webhook.ts';

export interface PaymobConfig { enabled: boolean; configured: boolean; secret: string; publicKey: string; integration: number; hmac: string }

export function corporatePaymobConfig(env: (n: string) => string | undefined): PaymobConfig {
  const secret = env('PAYMOB_SANDBOX_SECRET_KEY') ?? '', publicKey = env('PAYMOB_SANDBOX_PUBLIC_KEY') ?? '';
  const integration = Number(env('PAYMOB_SANDBOX_INTEGRATION_ID')), hmac = env('PAYMOB_SANDBOX_HMAC_SECRET') ?? '';
  const configured = /^(?:[a-z]{3}_)?sk_test_[A-Za-z0-9_-]+$/.test(secret) && /^(?:[a-z]{3}_)?pk_test_[A-Za-z0-9_-]+$/.test(publicKey)
    && Number.isSafeInteger(integration) && integration > 0 && hmac.length >= 16;
  // separate switch from the exam checkout, so corporate online payment can be turned off on its own
  const enabled = env('OMSAZE_PAYMENTS_MODE') === 'sandbox' && env('OMSAZE_CORPORATE_PAYMOB_ENABLED') === 'true';
  return { enabled, configured, secret, publicKey, integration, hmac };
}

export const NOTIFY_URL = 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/corporate-q2c?paymob=callback';
const ALLOWED_RETURN = new Set(['https://dev.omsaze.com', 'https://preview.omsaze.com']);

export async function createInvoiceIntention(c: PaymobConfig, s: { checkout_id: string; amount_egp_cents: number; invoice_no: string; email?: string; company?: string },
  returnOrigin: string, fetcher: typeof fetch = fetch): Promise<{ orderId: number; url: string }> {
  if (!c.enabled || !c.configured) throw new Error('Online payment is not enabled');
  if (!ALLOWED_RETURN.has(returnOrigin)) throw new Error('Origin not permitted');
  const amount = s.amount_egp_cents;
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 100000000) throw new Error('Amount is out of the online payment range');
  const email = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s.email ?? '') ? s.email! : 'billing@omsaze.com';
  const res = await fetcher('https://accept.paymob.com/v1/intention/', {
    method: 'POST', headers: { Authorization: 'Token ' + c.secret, 'content-type': 'application/json' },
    body: JSON.stringify({
      amount, currency: 'EGP', payment_methods: [c.integration],
      items: [{ name: `OMSAZE invoice ${s.invoice_no} (SANDBOX test)`, amount, quantity: 1 }],
      billing_data: { first_name: (s.company ?? 'OMSAZE').slice(0, 50) || 'OMSAZE', last_name: 'Company', email, phone_number: '+201000000000', country: 'EG',
        city: 'Cairo', street: 'NA', building: 'NA', floor: 'NA', apartment: 'NA', state: 'NA', postal_code: 'NA' },
      special_reference: s.checkout_id, expiration: 1800, notification_url: NOTIFY_URL,
      redirection_url: `${returnOrigin}/services.html?paid=${encodeURIComponent(s.invoice_no)}`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('Paymob refused the payment request');
  const d = await res.json();
  if (!Number.isSafeInteger(d?.intention_order_id) || d.intention_order_id <= 0 || typeof d.client_secret !== 'string'
    || !/^(?:[a-z]{3}_)?csk_test_[A-Za-z0-9_-]+$/.test(d.client_secret) || !Array.isArray(d.payment_methods)
    || !d.payment_methods.some((m: Record<string, unknown>) => Number(m.integration_id) === c.integration && m.live === false)) {
    throw new Error('Paymob did not confirm a TEST integration');
  }
  const url = new URL('https://accept.paymob.com/unifiedcheckout/');
  url.searchParams.set('publicKey', c.publicKey); url.searchParams.set('clientSecret', d.client_secret);
  return { orderId: d.intention_order_id, url: url.href };
}

/** A signed Paymob TRANSACTION callback -> the event the database books. Throws on anything that is not a valid TEST transaction. */
export async function callbackEvent(c: PaymobConfig, raw: string, hmac: string | null) {
  if (raw.length > 80000) throw Object.assign(new Error('Payload too large'), { status: 413 });
  let data: any; try { data = JSON.parse(raw); } catch { throw Object.assign(new Error('Invalid payload'), { status: 400 }); }
  if (data?.type !== 'TRANSACTION' || !data.obj || typeof data.obj !== 'object' || Array.isArray(data.obj)) throw Object.assign(new Error('Transaction required'), { status: 400 });
  if (!await verifyPaymobSandboxHmac(data.obj, hmac, c.hmac)) throw Object.assign(new Error('Invalid signature'), { status: 401 });
  const o = data.obj, order = o.order;
  if (Number(o.integration_id) !== c.integration || o.is_live !== false || o.currency !== 'EGP' || !Number.isSafeInteger(o.amount_cents) || o.amount_cents <= 0
    || o.amount_cents > 100000000 || !Number.isSafeInteger(o.id) || o.id <= 0 || !Number.isSafeInteger(order?.id) || order.id <= 0) {
    throw Object.assign(new Error('Wrong test transaction'), { status: 422 });
  }
  for (const f of ['pending', 'success', 'error_occured', 'is_refunded', 'is_voided']) if (typeof o[f] !== 'boolean') throw Object.assign(new Error('Invalid transaction flag'), { status: 422 });
  const outcome = o.is_refunded ? 'refunded' : o.is_voided ? 'voided' : o.pending ? 'pending' : o.success === true && o.error_occured === false ? 'paid' : 'failed';
  return { p_txn: o.id as number, p_order: order.id as number, p_integration: c.integration, p_amount: o.amount_cents as number, p_currency: 'EGP', p_outcome: outcome };
}
