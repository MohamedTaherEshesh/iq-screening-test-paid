// OMS-MND-261130-02: read the Central Bank of Egypt published exchange rates page.
// CBE has no public API; the page lists each currency with a Buy and a Sell rate (EGP per 1 unit).
// The parser is defensive: it only accepts a row whose currency name it knows and whose numbers are sane.
// NOTE (30 Nov 2026): automated reads of cbe.org.eg were refused ("Request Rejected") from our test network.
// If the edge function is refused too, the fetch is logged as failed and the admin records the rate by hand
// (source "CBE-manual", with the page link and the CBE date).
export const CBE_URL = 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates';
const NAMES: Record<string, string> = { 'US Dollar': 'USD', 'Saudi Riyal': 'SAR', 'Euro': 'EUR', 'Pound Sterling': 'GBP', 'UAE Dirham': 'AED' };
export type CbeRate = { code: string; buy: number; sell: number };

const strip = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

export function parseCbe(html: string): { rates: CbeRate[]; date: string | null } {
  if (!html || html.length < 200 || /Request Rejected/i.test(html)) throw new Error('CBE page refused or empty');
  const text = strip(html), rates: CbeRate[] = [];
  for (const [name, code] of Object.entries(NAMES)) {
    const m = text.match(new RegExp(name + '\\s+(\\d{1,4}(?:\\.\\d{1,6})?)\\s+(\\d{1,4}(?:\\.\\d{1,6})?)', 'i'));
    if (!m) continue;
    const buy = Number(m[1]), sell = Number(m[2]);
    if (buy > 0 && sell > 0 && sell >= buy && sell / buy < 1.05) rates.push({ code, buy, sell });
  }
  const d = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);  // dd/mm/yyyy as shown on the page
  const date = d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : null;
  if (!rates.some((r) => r.code === 'USD')) throw new Error('US Dollar row not found on the CBE page');
  return { rates, date };
}

/** A rate far from the last verified one is not trusted automatically (typo or page change). */
export function plausible(next: number, last: number | null): boolean {
  if (!(next > 1 && next < 1000)) return false;
  return last == null || Math.abs(next - last) / last <= 0.1;
}

/** Read the CBE page once (generic client name, no account details sent). */
export async function fetchCbe(): Promise<string> {
  const r = await fetch(CBE_URL, { headers: { accept: 'text/html', 'user-agent': 'OMSAZE-rates/1.0' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('CBE answered HTTP ' + r.status);
  return await r.text();
}

// OMS-MND-261130-07: independent cross-check (never used for prices).
// Frankfurter (open source, no key) republishes the CBE table, but rebased to EUR and without buy/sell, so its
// USD/EGP and SAR/EGP are derived cross rates, not the CBE official sell rate. It is NOT authorized by the CBE.
// Use: warn the admin when the rate typed from the CBE page differs from it by more than 2% (a likely typo or
// an outdated page), and show it when the CBE page itself refuses automated reads.
export const MIRROR_URL = 'https://api.frankfurter.dev/v2/providers/cbe/rates';
export type MirrorCheck = { date: string; usdEgp: number; sarEgp: number | null; source: string };

export function parseMirror(rows: unknown): MirrorCheck {
  if (!Array.isArray(rows)) throw new Error('Cross-check source answered in an unknown format');
  const pick = (code: string) => rows.find((r: any) => r && r.quote === code && typeof r.rate === 'number' && r.rate > 0) as any;
  const egp = pick('EGP'), usd = pick('USD'), sar = pick('SAR');
  if (!egp || !usd) throw new Error('Cross-check source has no EGP or USD row');
  if (egp.base !== usd.base || (sar && sar.base !== egp.base) || egp.date !== usd.date) throw new Error('Cross-check rows do not share one base and date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(egp.date))) throw new Error('Cross-check date missing');
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
  const usdEgp = r6(egp.rate / usd.rate), sarEgp = sar ? r6(egp.rate / sar.rate) : null;
  if (!(usdEgp > 1 && usdEgp < 1000)) throw new Error('Cross-check value out of range');
  return { date: String(egp.date), usdEgp, sarEgp, source: 'frankfurter.dev (CBE table, EUR-based cross rate, not official)' };
}

/** Difference of the admin's rate from the cross-check, in percent (positive = admin rate higher). */
export function crossCheckGap(adminRate: number, check: number): number {
  return Math.round((adminRate - check) / check * 10000) / 100;
}

export async function fetchMirror(): Promise<MirrorCheck> {
  const r = await fetch(MIRROR_URL, { headers: { accept: 'application/json', 'user-agent': 'OMSAZE-rates/1.0' }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Cross-check source answered HTTP ' + r.status);
  return parseMirror(await r.json());
}
