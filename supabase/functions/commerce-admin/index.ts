// OMS-MND-261130-01..05: admin API for assessment levels, prices, currencies and CBE rates, promotions and policy.
// Same security as exam-settings: only the signed-in administrator's 30-minute token (issued by admin-analytics after
// the email code), DEV and Preview origins only. Every value is checked here and again in the database; the database
// does the arithmetic (prices, discounts, conversion) so the browser never computes or sends an amount to charge.
// Deploy: npx supabase functions deploy commerce-admin --project-ref cbklbucvidcutshhmwjy --no-verify-jwt
import { requireStaging, stagingDb, timingSafeEqual } from './_shared/staging-db.ts';
import { resolveVerificationSecret, verificationHash } from './_shared/email-verification.ts';
import { ADMIN_EMAIL, TOKEN_SCOPE } from './_shared/admin-identity.ts';
import { parsePrice, parsePromotion, parseRate, parseScope, POLICY_KEYS } from './validate.ts';
import { CBE_URL, fetchCbe, parseCbe, plausible, fetchMirror, crossCheckGap } from './cbe.ts';

const ALLOWED_ORIGINS = new Set(['https://dev.omsaze.com', 'https://preview.omsaze.com']);
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function tokenOk(raw: string | null, secret: string): Promise<boolean> {
  if (!raw || raw.length > 600) return false;
  const [encoded, sig, ...extra] = raw.split('.');
  if (extra.length || !encoded || !sig) return false;
  if (!timingSafeEqual(sig, await verificationHash(secret, TOKEN_SCOPE, encoded))) return false;
  try {
    const p = JSON.parse(unb64(encoded));
    return p?.v === 1 && p.scope === TOKEN_SCOPE && p.email === ADMIN_EMAIL && Number.isSafeInteger(p.exp) && p.exp * 1000 > Date.now();
  } catch { return false; }
}

/** Database refusals written for people are passed on; anything else becomes a generic message. */
export function friendly(m: string): string {
  const clean = m.replace(/^.*?ERROR:\s*/, '');
  if (/must|required|Unknown|Not enough|cannot|not usable|not enabled|needs|Only|At least|Maximum|Discount|Rate kind|Checkout|Tax|Section|Category|Each section|not available/.test(clean)) return clean;
  return 'The change could not be saved.';
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  const allowed = ALLOWED_ORIGINS.has(origin);
  const cors: Record<string, string> = allowed ? {
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,x-omsaze-admin-token', 'access-control-max-age': '600',
  } : {};
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'origin', ...cors },
  });
  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (!allowed) return reply({ error: 'Origin not permitted' }, 403);
  try {
    requireStaging();
    const raw = await req.text();
    if (raw.length > 4096) return reply({ error: 'Request too large' }, 413);
    let b: Record<string, unknown>;
    try { b = raw ? JSON.parse(raw) : {}; } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({ error: 'Invalid request' }, 400);
    if (!await tokenOk(req.headers.get('x-omsaze-admin-token'), await resolveVerificationSecret())) return reply({ error: 'Sign-in required or expired.' }, 401);
    const sb = stagingDb();
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw Object.assign(new Error(String(error.message ?? '')), { user: true });
      return data;
    };

    switch (b.action) {
      case 'overview': {
        const ov = await sb.rpc('commerce_overview');
        if (ov.error) return reply({ available: false, error: 'Pricing engine not available yet (database change not applied).' }, 503);
        const [policy, cur, fx, logs, promos, quotes, audit, companies] = await Promise.all([
          sb.from('commerce_policy').select('key,value,changed_by,changed_at'),
          sb.from('commerce_currencies').select('code,name_en,name_ar,active'),
          sb.from('fx_rates').select('id,base,quote,rate,rate_kind,source,source_url,effective_at,recorded_at,recorded_by,verified').order('effective_at', { ascending: false }).limit(60),
          sb.from('fx_fetch_log').select('source,ok,detail,at').order('at', { ascending: false }).limit(10),
          sb.from('promotions').select('*').order('created_at', { ascending: false }).limit(200),
          sb.from('price_quotes').select('id,ref,exam_tag,segment,company_id,list_currency,list_minor,promotion_id,discount_percent,payment_currency,payable_minor,fx,status,created_at,confirmed_at').order('created_at', { ascending: false }).limit(100),
          sb.from('commerce_audit').select('area,object_id,action,old_values,new_values,changed_by,changed_at').order('changed_at', { ascending: false }).limit(150),
          sb.from('corporate_accounts').select('id,company_name,status').order('company_name').limit(500),
        ]);
        const pairs = await Promise.all(['USD', 'SAR'].map((c) => sb.rpc('fx_convert', { p_from: c, p_to: 'EGP' })));
        return reply({ available: true, rows: ov.data, policy: policy.data ?? [], currencies: cur.data ?? [], rates: fx.data ?? [],
          rateStatus: pairs.map((p) => p.data), fetchLog: logs.data ?? [], promotions: promos.data ?? [], quotes: quotes.data ?? [],
          audit: audit.data ?? [], companies: companies.data ?? [], serverNow: new Date().toISOString() });
      }
      case 'priceSet': {
        const c = parsePrice(b); if (typeof c === 'string') return reply({ error: c }, 400);
        return reply({ ok: true, result: await rpc('commerce_price_set', { p_type: c.type, p_company: c.company, p_exam_tag: c.exam, p_amount_minor: c.minor,
          p_currency: c.currency, p_changed_by: ADMIN_EMAIL, p_note: c.note, p_valid_from: c.validFrom }) });
      }
      case 'scopeSet': {
        const c = parseScope(b); if (typeof c === 'string') return reply({ error: c }, 400);
        return reply({ ok: true, result: await rpc('assessment_scope_set', { p_exam_tag: c.exam, p_scope: c.scope, p_company: c.company, p_changes: c.changes, p_changed_by: ADMIN_EMAIL, p_note: c.note }) });
      }
      case 'promotionSave': {
        const c = parsePromotion(b); if (typeof c === 'string') return reply({ error: c }, 400);
        return reply({ ok: true, result: await rpc('promotion_save', { p_values: c, p_by: ADMIN_EMAIL }) });
      }
      case 'rateRecord': {   // the admin types the rate the CBE published, with its date
        const c = parseRate(b); if (typeof c === 'string') return reply({ error: c }, 400);
        const out = [];
        const rec = (kind: string, v: number, note: string | null) => rpc('fx_rate_record', { p_base: c.base, p_quote: c.quote, p_rate: v, p_kind: kind,
          p_source: 'CBE-manual', p_source_url: c.url ?? CBE_URL, p_effective_at: c.effectiveAt, p_by: ADMIN_EMAIL, p_verified: true, p_note: note });
        if (c.buy !== null) out.push(await rec('buy', c.buy, c.note));
        if (c.sell !== null) out.push(await rec('sell', c.sell, c.note));
        if (c.buy !== null && c.sell !== null) out.push(await rec('mid', Math.round((c.buy + c.sell) / 2 * 1e6) / 1e6, 'mid of buy and sell'));
        return reply({ ok: true, result: out });
      }
      case 'rateRefresh': {   // "Refresh now": read the CBE page; record only plausible rows; log every attempt
        let detail = '', ok = false; const saved: unknown[] = [];
        try {
          const page = parseCbe(await fetchCbe());
          if (!page.date) throw new Error('CBE page date not found');
          const eff = page.date + 'T00:00:00+02:00';
          for (const x of page.rates) {
            if (!['USD', 'SAR'].includes(x.code)) continue;
            const last = await sb.rpc('fx_convert', { p_from: x.code, p_to: 'EGP' });
            const lastRate = last.data?.rate ? Number(last.data.rate) : null;
            for (const [kind, v] of [['buy', x.buy], ['sell', x.sell]] as const) {
              const trusted = plausible(v, lastRate);
              saved.push(await rpc('fx_rate_record', { p_base: x.code, p_quote: 'EGP', p_rate: v, p_kind: kind, p_source: 'CBE', p_source_url: CBE_URL,
                p_effective_at: eff, p_by: 'CBE automatic read', p_verified: trusted, p_note: trusted ? null : 'Not used: differs more than 10% from the last verified rate' }));
            }
          }
          ok = true; detail = `Read ${page.rates.length} currencies, CBE date ${page.date}`;
        } catch (e) { detail = e instanceof Error ? e.message : 'unknown'; }
        await sb.from('fx_fetch_log').insert({ source: 'CBE', ok, detail: detail.slice(0, 300) });
        // OMS-MND-261130-07: independent cross-check, logged only, never used for prices.
        let check: unknown = null;
        try {
          const m = await fetchMirror();
          const cur = await sb.rpc('fx_convert', { p_from: 'USD', p_to: 'EGP' });
          const used = cur.data?.usable ? Number(cur.data.rate) : null;
          const gap = used ? crossCheckGap(used, m.usdEgp) : null;
          check = { ...m, usedRate: used, gapPercent: gap, warn: gap !== null && Math.abs(gap) > 2 };
          await sb.from('fx_fetch_log').insert({ source: 'cross-check', ok: true, detail: (`${m.date}: USD/EGP ${m.usdEgp}` + (m.sarEgp ? `, SAR/EGP ${m.sarEgp}` : '') +
            (gap !== null ? `; rate in use ${used} (${gap > 0 ? '+' : ''}${gap}%)${Math.abs(gap) > 2 ? ' CHECK THE CBE PAGE' : ''}` : '; no CBE rate in use') + ' — not official, not used for prices').slice(0, 300) });
        } catch (e) {
          await sb.from('fx_fetch_log').insert({ source: 'cross-check', ok: false, detail: (e instanceof Error ? e.message : 'unknown').slice(0, 300) });
        }
        return reply({ ok, detail, saved, crossCheck: check }, ok ? 200 : 502);
      }
      case 'policySet': {
        const key = String(b.key ?? ''); if (!POLICY_KEYS.includes(key)) return reply({ error: 'Unknown setting.' }, 400);
        return reply({ ok: true, result: await rpc('commerce_policy_set', { p_key: key, p_value: b.value ?? null, p_by: ADMIN_EMAIL }) });
      }
      case 'quoteRefund': {
        const id = String(b.quote ?? ''); if (!/^[0-9a-f-]{36}$/.test(id)) return reply({ error: 'Unknown quote.' }, 400);
        return reply({ ok: true, result: await rpc('price_quote_refund', { p_quote: id, p_return_unit: b.returnUnit === true, p_by: ADMIN_EMAIL }) });
      }
      default: return reply({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    if (e instanceof Error && 'user' in e) return reply({ error: friendly(e.message) }, 400);
    console.error('commerce-admin error', e instanceof Error ? e.message : 'unknown');
    return reply({ error: 'Service unavailable' }, 503);
  }
});
