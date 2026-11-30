// OMS-MND-261130-06: checkout price from the pricing engine (price_quotes), i.e. the price, promotion and CBE rate
// the administrator approved in the Admin Dashboard. The browser only receives a view of the quote and sends back
// its id; the database re-reads the quote when the payment is reserved, so no amount from the browser is trusted.
// While the policy 'checkout_engine' is not 'quotes' (or the engine is not installed) the old market-rate path is used.
import {stagingDb} from './staging-db.ts';

export const ENGINE_SCOPE = 'omsaze-commerce-quote-v1';
type Db = ReturnType<typeof stagingDb>;

export type EngineQuoteView = {
  scope: typeof ENGINE_SCOPE; quoteId: string; examTag: string;
  listCurrency: string; listMinor: number; discountPercent: number; netMinor: number;
  usdCents: number | null;            // net price in USD when the list price is in USD (pay button)
  amountCents: number; currency: 'EGP';
  rate: string | null; rateKind: string | null; asOf: string | null; source: string; sourceUrl: string | null;
  promotionId: string | null; expiresAt: string;
};

export async function engineEnabled(db: Db): Promise<boolean> {
  const {data, error} = await db.rpc('commerce_policy_get', {p_key: 'checkout_engine'});
  return !error && data === 'quotes';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Map a price_quotes row (price_quote_json) to what the exam page needs. Throws on anything unexpected. */
export function quoteView(q: Record<string, any>): EngineQuoteView {
  const int = (v: unknown) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid quote'); return n; };
  if (!q || typeof q.id !== 'string' || !UUID.test(q.id) || q.payment_currency !== 'EGP' || q.status !== 'open') throw Error('Invalid quote');
  const fx = (q.fx && typeof q.fx === 'object') ? q.fx : {};
  const amount = int(q.payable_minor);
  if (amount < 100 || amount > 100000000) throw Error('Invalid quote');
  const net = int(q.net_minor);
  return {
    scope: ENGINE_SCOPE, quoteId: q.id, examTag: String(q.exam_tag),
    listCurrency: String(q.list_currency), listMinor: int(q.list_minor), discountPercent: Number(q.discount_percent) || 0, netMinor: net,
    usdCents: q.list_currency === 'USD' ? net : null,
    amountCents: amount, currency: 'EGP',
    rate: fx.status === 'same' ? null : (fx.rate == null ? null : String(fx.rate)), rateKind: fx.rate_kind ?? null,
    asOf: fx.effective_at ?? null, source: fx.source ? `CBE (${fx.source})` : 'same currency', sourceUrl: fx.source_url ?? null,
    promotionId: q.promotion_id ?? null, expiresAt: String(q.expires_at),
  };
}

/** One quote per exam session (ref = test id); the same open quote comes back until it expires. */
export async function engineQuote(db: Db, examTag: string, testId: string): Promise<EngineQuoteView> {
  const {data, error} = await db.rpc('price_quote_create', {p_exam_tag: examTag, p_company: null, p_ref: testId, p_payment_currency: 'EGP'});
  if (error) throw Object.assign(Error(String(error.message ?? 'quote failed').replace(/^.*?ERROR:\s*/, '')), {engine: true});
  return quoteView(data as Record<string, any>);
}

/** What the browser sent back at checkout: only the scope and the quote id are used. */
export function engineQuoteRef(price: unknown): {scope: typeof ENGINE_SCOPE; quoteId: string} | null {
  const q = (price as any)?.quote;
  if (!q || q.scope !== ENGINE_SCOPE || typeof q.quoteId !== 'string' || !UUID.test(q.quoteId)) return null;
  return {scope: ENGINE_SCOPE, quoteId: q.quoteId};
}
