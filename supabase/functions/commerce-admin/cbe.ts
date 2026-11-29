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
