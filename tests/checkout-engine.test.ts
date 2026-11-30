// OMS-MND-261130-06: the exam page's view of an engine quote and what checkout accepts back. Run: deno test tests/checkout-engine.test.ts
import {quoteView, engineQuoteRef, engineEnabled, engineQuote, ENGINE_SCOPE} from '../supabase/functions/exam-payment/_shared/commerce-quote.ts';
const ID = '3193ff22-8474-452f-ac26-d962e1a338a4';
const row = {id: ID, status: 'open', exam_tag: 'university-iq-preparation', payment_currency: 'EGP', list_currency: 'USD', list_minor: 1500, net_minor: 750,
  discount_percent: 50, payable_minor: 35625, promotion_id: 'PRM-0001', expires_at: '2026-11-30T03:30:00Z',
  fx: {rate: 47.5, rate_kind: 'sell', status: 'fresh', source: 'CBE-manual', source_url: 'https://www.cbe.org.eg', effective_at: '2026-11-30T00:00:00Z'}};
const fail = (f: () => unknown, why: string) => { let t = false; try { f(); } catch { t = true; } if (!t) throw Error(why); };
const fakeDb = (res: Record<string, {data?: unknown; error?: unknown}>) => ({rpc: (fn: string) => Promise.resolve(res[fn] ?? {error: {message: 'missing'}})}) as any;

Deno.test('engine quote view: amounts come from the database row', () => {
  const v = quoteView(row);
  if (v.amountCents !== 35625 || v.usdCents !== 750 || v.discountPercent !== 50 || v.rate !== '47.5' || v.scope !== ENGINE_SCOPE || v.source !== 'CBE (CBE-manual)') throw Error(JSON.stringify(v));
  if (quoteView({...row, list_currency: 'EGP', fx: {status: 'same'}}).usdCents !== null) throw Error('EGP list');
  fail(() => quoteView({...row, status: 'confirmed'}), 'closed quote shown');
  fail(() => quoteView({...row, payment_currency: 'USD'}), 'non-EGP checkout');
  fail(() => quoteView({...row, payable_minor: -5}), 'negative');
  fail(() => quoteView({...row, id: 'x'}), 'bad id');
});
Deno.test('checkout takes only scope + quote id from the browser', () => {
  const r = engineQuoteRef({quote: {scope: ENGINE_SCOPE, quoteId: ID, amountCents: 1}});
  if (!r || Object.keys(r).join() !== 'scope,quoteId') throw Error(JSON.stringify(r));
  if (engineQuoteRef({quote: {scope: 'omsaze-exam-price-v2', quoteId: ID}}) !== null) throw Error('legacy accepted as engine');
  if (engineQuoteRef({quote: {scope: ENGINE_SCOPE, quoteId: "x' or 1=1"}}) !== null) throw Error('bad id accepted');
});
Deno.test('switch: engine only when policy says quotes; engine missing = old path', async () => {
  if (!await engineEnabled(fakeDb({commerce_policy_get: {data: 'quotes'}}))) throw Error('on');
  if (await engineEnabled(fakeDb({commerce_policy_get: {data: 'legacy'}}))) throw Error('legacy');
  if (await engineEnabled(fakeDb({}))) throw Error('not installed');
  const v = await engineQuote(fakeDb({price_quote_create: {data: row}}), 'university-iq-preparation', ID);
  if (v.quoteId !== ID) throw Error('quote');
  let msg = ''; try { await engineQuote(fakeDb({price_quote_create: {error: {message: 'ERROR: Exchange rate not usable: stale'}}}), 'x', ID); } catch (e) { msg = (e as Error).message; }
  if (!/^Exchange rate not usable/.test(msg)) throw Error(msg);
});
