// OMS-MND-261130: admin input checks and the CBE page reader. Run: deno test tests/commerce-admin-input.test.ts
import { parsePrice, parsePromotion, parseRate, parseScope } from '../supabase/functions/commerce-admin/validate.ts';
import { parseCbe, plausible } from '../supabase/functions/commerce-admin/cbe.ts';
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const okv = <T>(r: T | string) => { if (typeof r === 'string') throw new Error(r); return r; };
const bad = (r: unknown) => { if (typeof r !== 'string') throw new Error('accepted ' + JSON.stringify(r)); };

Deno.test('prices: three levels, three currencies, cents', () => {
  const p = okv(parsePrice({ type: 'individual', exam: 'university-iq-preparation', amount: 10, currency: 'usd' }));
  if (p.minor !== 1000 || p.currency !== 'USD') throw new Error(JSON.stringify(p));
  okv(parsePrice({ type: 'corporate', company: A, exam: 'university-iq-preparation', amount: '300.50', currency: 'EGP' }));
  okv(parsePrice({ type: 'corporate_default', exam: 'university-iq-preparation', amount: 9, currency: 'SAR' }));
  bad(parsePrice({ type: 'corporate', exam: 'university-iq-preparation', amount: 9 }));
  bad(parsePrice({ type: 'individual', exam: 'x', amount: 9 }));
  bad(parsePrice({ type: 'individual', exam: 'university-iq-preparation', amount: 9.999 }));
  bad(parsePrice({ type: 'individual', exam: 'university-iq-preparation', amount: 9, currency: 'BTC' }));
});
Deno.test('levels: independent count and time, distribution, dates', () => {
  const s = okv(parseScope({ exam: 'university-iq-preparation', scope: 'corporate', changes: { questionCount: 100, durationMinutes: 50 } }));
  if (s.changes.question_count !== 100 || s.changes.duration_seconds !== 3000) throw new Error(JSON.stringify(s));
  const c = okv(parseScope({ exam: 'university-iq-preparation', scope: 'company', company: A, changes: { effectiveFrom: '2026-12-01T00:00:00Z', sectionCounts: { numerical: 10 } } }));
  if (c.changes.effective_from !== '2026-12-01T00:00:00Z') throw new Error('date key');
  bad(parseScope({ exam: 'university-iq-preparation', scope: 'company', changes: { questionCount: 80 } }));
  bad(parseScope({ exam: 'university-iq-preparation', scope: 'corporate', changes: {} }));
  bad(parseScope({ exam: 'university-iq-preparation', scope: 'corporate', changes: { questionCount: 5 } }));
});
Deno.test('promotions: three types and their required fields', () => {
  okv(parsePromotion({ promotion: { name: 'First 50', segment: 'corporate', promoType: 'quantity', discountPercent: 50, maxQuantity: 50 } }));
  okv(parsePromotion({ promotion: { name: 'December', segment: 'all', promoType: 'date', discountPercent: 20, startsAt: '2026-12-01T00:00:00+02:00', endsAt: '2027-01-01T00:00:00+02:00' } }));
  okv(parsePromotion({ promotion: { name: 'Combo', segment: 'all', promoType: 'combined', discountPercent: 30, maxQuantity: 100, startsAt: '2026-12-01', endsAt: '2026-12-31' } }));
  okv(parsePromotion({ promotion: { id: 'PRM-0001', active: false } }));
  bad(parsePromotion({ promotion: { name: 'No max', segment: 'all', promoType: 'quantity', discountPercent: 50 } }));
  bad(parsePromotion({ promotion: { name: 'No dates', segment: 'all', promoType: 'date', discountPercent: 20 } }));
  bad(parsePromotion({ promotion: { name: 'Too much', segment: 'all', promoType: 'quantity', discountPercent: 150, maxQuantity: 5 } }));
  bad(parsePromotion({ promotion: { name: 'Mixed', segment: 'individual', promoType: 'quantity', discountPercent: 5, maxQuantity: 5, companyIds: [A] } }));
  bad(parsePromotion({ promotion: { name: 'Backwards', segment: 'all', promoType: 'date', discountPercent: 5, startsAt: '2026-12-31', endsAt: '2026-12-01' } }));
});
Deno.test('manual CBE rate entry', () => {
  const r = okv(parseRate({ base: 'usd', buy: 47.4, sell: 47.5, effectiveAt: '2026-11-29', url: 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates' }));
  if (r.base !== 'USD' || r.quote !== 'EGP') throw new Error('pair');
  bad(parseRate({ base: 'USD', sell: 47, buy: 48, effectiveAt: '2026-11-29' }));
  bad(parseRate({ base: 'USD', sell: 47, effectiveAt: '2099-01-01' }));
  bad(parseRate({ base: 'USD', sell: 47, effectiveAt: '2026-11-29', url: 'https://example.com/rates' }));
});
Deno.test('CBE page reader (synthetic page: the real page refused automated reads on 30 Nov)', () => {
  const html = '<html><body>' + 'x'.repeat(300) + '<p>Last updated 29/11/2026</p><table><tr><td>US Dollar</td><td>47.4000</td><td>47.5000</td></tr><tr><td>Saudi Riyal</td><td>12.6300</td><td>12.6600</td></tr></table></body></html>';
  const p = parseCbe(html);
  if (p.date !== '2026-11-29' || p.rates.find((x) => x.code === 'USD')?.sell !== 47.5 || p.rates.find((x) => x.code === 'SAR')?.buy !== 12.63) throw new Error(JSON.stringify(p));
  let refused = false; try { parseCbe('<html>Request Rejected</html>'); } catch { refused = true; }
  if (!refused) throw new Error('block page accepted');
  if (!plausible(47.5, 47.0) || plausible(60, 47) || plausible(0, null)) throw new Error('plausible');
});
Deno.test('OMS-MND-261130-07 cross-check: EUR-based rows give derived USD/EGP and SAR/EGP; gap in percent', async () => {
  const { parseMirror, crossCheckGap } = await import('../supabase/functions/commerce-admin/cbe.ts');
  // shape and values as served by api.frankfurter.dev/v2/providers/cbe/rates on 30 Nov 2026 (CBE table of 26 Nov)
  const rows = [{ date: '2026-11-26', base: 'EUR', quote: 'EGP', rate: 60.17075 }, { date: '2026-11-26', base: 'EUR', quote: 'USD', rate: 1.0972 },
    { date: '2026-11-26', base: 'EUR', quote: 'SAR', rate: 4.1156 }, { date: '2026-11-26', base: 'EUR', quote: 'EUR', rate: 1 }];
  const m = parseMirror(rows);
  if (m.date !== '2026-11-26' || Math.abs(m.usdEgp - 54.8403) > 0.001 || Math.abs((m.sarEgp ?? 0) - 14.6202) > 0.001) throw new Error(JSON.stringify(m));
  if (crossCheckGap(55.94, 54.84) !== 2.01 || crossCheckGap(54.84, 54.84) !== 0) throw new Error('gap');
  let bad = 0;
  for (const r of [{}, [], [{ date: '2026-11-26', base: 'EUR', quote: 'EGP', rate: 60 }], [{ date: 'x', base: 'EUR', quote: 'EGP', rate: 60 }, { date: 'x', base: 'EUR', quote: 'USD', rate: 1 }],
    [{ date: '2026-11-26', base: 'EUR', quote: 'EGP', rate: 60 }, { date: '2026-11-25', base: 'EUR', quote: 'USD', rate: 1 }]]) { try { parseMirror(r); } catch { bad++; } }
  if (bad !== 5) throw new Error('accepted a bad answer');
});
