import { resolveFunctionProject } from './function-project.ts';

type ReadEnv = (name: string) => string | undefined;
const runtimeEnv: ReadEnv = name => Deno.env.get(name);

export function checkoutOrigin(env: ReadEnv = runtimeEnv): string | null {
  const value = env('OMSAZE_PAYMENT_RETURN_ORIGIN') ?? env('OMSAZE_EMAIL_VERIFICATION_ORIGIN');
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && value === url.origin ? url.origin : null;
  } catch {
    return null;
  }
}

export function officialLifecycleEnabled(env: ReadEnv = runtimeEnv): boolean {
  return env('OMSAZE_OFFICIAL_ASSESSMENT_ENABLED') === 'true';
}

function keyMatches(value: string, prefix: string, mode: 'test' | 'live'): boolean {
  return new RegExp(`^(?:[a-z]{3}_)?${prefix}_${mode}_[A-Za-z0-9_-]+$`).test(value);
}

export function paymobConfig(env: ReadEnv = runtimeEnv) {
  const requested = env('OMSAZE_PAYMENTS_MODE');
  if (requested !== 'test' && requested !== 'sandbox' && requested !== 'live') return null;
  const mode: 'live' | 'test' = requested === 'live' ? 'live' : 'test';
  const names = ['SECRET_KEY', 'PUBLIC_KEY', 'INTEGRATION_ID', 'HMAC_SECRET'] as const;
  const current = names.map(name => env('PAYMOB_' + name));
  const profile = env('OMSAZE_PAYMOB_CREDENTIAL_PROFILE');
  if (profile !== undefined && (profile !== 'legacy-test' || mode !== 'test')) return null;
  const legacy = mode === 'test' && (profile === 'legacy-test' || current.every(value => value === undefined));
  const [secret = '', publicKey = '', integrationId = '', hmac = ''] =
    legacy ? names.map(name => env('PAYMOB_SANDBOX_' + name)) : current;
  const integration = Number(integrationId);
  const origin = checkoutOrigin(env);
  const billingPhone = env('PAYMOB_BILLING_PHONE') ?? (mode === 'test' ? '+201000000000' : '');
  if (!origin || !keyMatches(secret, 'sk', mode) || !keyMatches(publicKey, 'pk', mode) ||
      !/^\d+$/.test(integrationId) || !Number.isSafeInteger(integration) || integration < 1 ||
      hmac.length < 16 || !/^\+[1-9]\d{7,14}$/.test(billingPhone)) return null;
  return { mode, secret, publicKey, integration, hmac, origin, billingPhone };
}

type PaymobConfig = NonNullable<ReturnType<typeof paymobConfig>>;
const region = 'https://accept.paymob.com';

export function checkoutForConfig(value: unknown, config: PaymobConfig | null): string | null {
  if (typeof value !== 'string' || !config) return null;
  try {
    const url = new URL(value);
    const clientSecret = url.searchParams.get('clientSecret');
    return url.origin === region && url.pathname === '/unifiedcheckout/' &&
        url.searchParams.get('publicKey') === config.publicKey && clientSecret &&
        keyMatches(clientSecret, 'csk', config.mode) ? url.href : null;
  } catch {
    return null;
  }
}

export async function createPaymobIntention(
  id: string, email: string, config: PaymobConfig, amountCents: number, returnPath: string,
  fetcher: typeof fetch = fetch,
) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 100000000) {
    throw Error('Invalid checkout amount');
  }
  const redirect = new URL(returnPath, config.origin);
  if (redirect.origin !== config.origin) throw Error('Invalid checkout return URL');
  const { url } = resolveFunctionProject();
  const response = await fetcher(region + '/v1/intention/', {
    method:'POST',
    headers:{Authorization:'Token ' + config.secret,'content-type':'application/json'},
    body:JSON.stringify({
      amount:amountCents,currency:'EGP',payment_methods:[config.integration],
      items:[{name:'OMSAZE MindProof assessment',amount:amountCents,quantity:1}],
      billing_data:{first_name:'OMSAZE',last_name:'Candidate',email,phone_number:config.billingPhone,
        country:'EG',city:'Cairo',street:'NA',building:'NA',floor:'NA',state:'NA',apartment:'NA'},
      special_reference:id,expiration:1800,
      notification_url:url+'/functions/v1/exam-payment-webhook',redirection_url:redirect.href,
    }),
    signal:AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('Paymob rejected the checkout');
  const data = await response.json();
  if (!Number.isSafeInteger(data.intention_order_id) || data.intention_order_id < 1 ||
      typeof data.client_secret !== 'string' || !keyMatches(data.client_secret, 'csk', config.mode) ||
      !Array.isArray(data.payment_methods) ||
      !data.payment_methods.some((method: Record<string, unknown>) => method &&
        Number(method.integration_id) === config.integration && method.live === (config.mode === 'live'))) {
    throw Error('Paymob did not confirm the configured integration');
  }
  const checkout = new URL('/unifiedcheckout/', region);
  checkout.searchParams.set('publicKey', config.publicKey);
  checkout.searchParams.set('clientSecret', data.client_secret);
  return { orderId:data.intention_order_id as number,url:checkout.href };
}

export function paymobOutcome(transaction: Record<string, unknown>, config: PaymobConfig) {
  const order = transaction.order as Record<string, unknown> | undefined;
  const amount = transaction.amount_cents;
  if (Number(transaction.integration_id) !== config.integration ||
      transaction.is_live !== (config.mode === 'live') || transaction.currency !== 'EGP' ||
      !Number.isSafeInteger(amount) || Number(amount) < 1 || Number(amount) > 100000000 ||
      !Number.isSafeInteger(transaction.id) || Number(transaction.id) < 1 ||
      !Number.isSafeInteger(order?.id) || Number(order?.id) < 1) throw Error('Wrong payment data');
  for (const flag of ['pending','success','error_occured','is_refunded','is_voided']) {
    if (typeof transaction[flag] !== 'boolean') throw Error('Invalid transaction status');
  }
  const outcome = transaction.is_refunded ? 'refunded' : transaction.is_voided ? 'voided'
    : transaction.pending ? 'pending' : transaction.success && !transaction.error_occured ? 'paid' : 'failed';
  return { transaction:transaction.id as number,order:order!.id as number,outcome,amount:amount as number };
}
