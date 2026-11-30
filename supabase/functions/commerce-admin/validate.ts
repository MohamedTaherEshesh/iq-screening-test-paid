// OMS-MND-261130: admin input checks for the commerce API (the database checks every value again).
export const CURRENCIES = ['USD', 'EGP', 'SAR'] as const;
const EXAM = /^[a-z0-9-]{3,80}$/, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iso = (v: unknown) => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
type Out<T> = T | string;

export function parsePrice(b: Record<string, unknown>): Out<{ type: string; company: string | null; exam: string; minor: number | null; currency: string; validFrom: string | null; note: string | null }> {
  const type = String(b.type ?? ''); if (!['individual', 'corporate', 'corporate_default'].includes(type)) return 'Choose Individual, Corporate default or Company.';
  const company = b.company == null || b.company === '' ? null : String(b.company);
  if ((type === 'corporate') !== (company !== null) || (company && !UUID.test(company))) return 'Company prices need a company.';
  const exam = String(b.exam ?? ''); if (!EXAM.test(exam)) return 'Unknown exam.';
  const currency = String(b.currency ?? 'USD').toUpperCase(); if (!(CURRENCIES as readonly string[]).includes(currency)) return 'Currency must be USD, EGP or SAR.';
  let minor: number | null = null;
  if (b.amount !== null && b.amount !== undefined && b.amount !== '') {
    const a = Number(b.amount); minor = Math.round(a * 100);
    if (!Number.isFinite(a) || a < 1 || a > 100000 || Math.abs(a * 100 - minor) > 1e-6) return 'Price must be 1 to 100000 with at most 2 decimals.';
  }
  const validFrom = b.validFrom ? String(b.validFrom) : null; if (validFrom && !iso(validFrom)) return 'Invalid start date.';
  return { type, company, exam, minor, currency, validFrom, note: typeof b.note === 'string' ? b.note.slice(0, 300) : null };
}

export function parseScope(b: Record<string, unknown>): Out<{ exam: string; scope: string; company: string | null; changes: Record<string, unknown>; note: string | null }> {
  const exam = String(b.exam ?? ''); if (!EXAM.test(exam)) return 'Unknown exam.';
  const scope = String(b.scope ?? ''); if (!['individual', 'corporate', 'company'].includes(scope)) return 'Choose Individual, Corporate default or Company.';
  const company = b.company ? String(b.company) : null;
  if ((scope === 'company') !== (company !== null) || (company && !UUID.test(company))) return 'Company settings need a company.';
  const c: Record<string, unknown> = {}, s = (b.changes ?? {}) as Record<string, unknown>;
  if (s.questionCount !== undefined && s.questionCount !== null && s.questionCount !== '') {
    const n = Number(s.questionCount); if (!Number.isInteger(n) || n < 10 || n > 300) return 'Number of questions must be 10 to 300.'; c.question_count = n;
  }
  if (s.durationMinutes !== undefined && s.durationMinutes !== null && s.durationMinutes !== '') {
    const m = Number(s.durationMinutes); if (!Number.isFinite(m) || m < 1 || m > 360 || Math.round(m * 60) !== m * 60) return 'Duration must be 1 to 360 minutes.'; c.duration_seconds = m * 60;
  }
  if (typeof s.active === 'boolean') c.active = s.active;
  for (const k of ['availableFrom', 'availableTo', 'effectiveFrom'] as const) {
    if (s[k]) { if (!iso(s[k])) return 'Invalid date.'; c[k.replace(/[A-Z]/g, (x) => '_' + x.toLowerCase())] = s[k]; }
  }
  for (const k of ['nameEn', 'nameAr'] as const) if (typeof s[k] === 'string' && s[k]) c[k === 'nameEn' ? 'name_en' : 'name_ar'] = String(s[k]).trim().slice(0, 120);
  if (s.sectionCounts && typeof s.sectionCounts === 'object') {
    const sc: Record<string, number> = {};
    for (const [d, v] of Object.entries(s.sectionCounts as Record<string, unknown>)) {
      if (!/^[a-z]{3,20}$/.test(d) || !Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 300) return 'Each section needs a whole number of questions.'; sc[d] = Number(v);
    }
    c.section_counts = sc;
  }
  if (!Object.keys(c).length) return 'Nothing to change.';
  return { exam, scope, company, changes: c, note: typeof b.note === 'string' ? b.note.slice(0, 300) : null };
}

export function parsePromotion(b: Record<string, unknown>): Out<Record<string, unknown>> {
  const p = (b.promotion ?? {}) as Record<string, unknown>, out: Record<string, unknown> = {};
  if (p.id !== undefined) { if (!/^PRM-\d{4,}$/.test(String(p.id))) return 'Unknown promotion.'; out.id = String(p.id); }
  const isNew = out.id === undefined;
  if (isNew || p.name !== undefined) { const n = String(p.name ?? '').trim(); if (n.length < 2 || n.length > 120) return 'Promotion name: 2 to 120 characters.'; out.name = n; }
  if (p.description !== undefined) out.description = String(p.description).slice(0, 500);
  if (isNew) {
    if (!['individual', 'corporate', 'all'].includes(String(p.segment))) return 'Choose who gets the promotion.'; out.segment = p.segment;
    if (!['quantity', 'date', 'combined'].includes(String(p.promoType))) return 'Choose quantity, date or combined.'; out.promo_type = p.promoType;
    for (const [k, key] of [['companyIds', 'company_ids'], ['examTags', 'exam_tags'], ['examGroups', 'exam_groups']] as const) {
      if (Array.isArray(p[k]) && (p[k] as unknown[]).length) {
        const arr = (p[k] as unknown[]).map(String);
        if (k === 'companyIds' && arr.some((x) => !UUID.test(x))) return 'Unknown company.';
        if (k !== 'companyIds' && arr.some((x) => !EXAM.test(x))) return 'Unknown assessment.';
        out[key] = arr;
      }
    }
    if (out.segment === 'individual' && out.company_ids) return 'Individual promotions cannot name companies.';
  }
  if (isNew || p.discountPercent !== undefined) { const d = Number(p.discountPercent); if (!Number.isFinite(d) || d <= 0 || d > 100) return 'Discount must be more than 0 and at most 100 percent.'; out.discount_percent = d; }
  for (const [k, key] of [['startsAt', 'starts_at'], ['endsAt', 'ends_at']] as const) if (p[k]) { if (!iso(p[k])) return 'Invalid date.'; out[key] = p[k]; }
  if (p.maxQuantity !== undefined && p.maxQuantity !== null && p.maxQuantity !== '') { const q = Number(p.maxQuantity); if (!Number.isInteger(q) || q < 1 || q > 1000000) return 'Maximum exams must be a whole number.'; out.max_quantity = q; }
  if (p.priority !== undefined && p.priority !== '') { const q = Number(p.priority); if (!Number.isInteger(q) || q < 0 || q > 1000) return 'Priority 0 to 1000.'; out.priority = q; }
  if (typeof p.active === 'boolean') out.active = p.active;
  if (isNew) {
    if ((out.promo_type === 'quantity' || out.promo_type === 'combined') && !out.max_quantity) return 'Quantity promotions need a maximum number of exams.';
    if ((out.promo_type === 'date' || out.promo_type === 'combined') && (!out.starts_at || !out.ends_at)) return 'Date promotions need a start and an end.';
  }
  if (out.starts_at && out.ends_at && Date.parse(String(out.ends_at)) <= Date.parse(String(out.starts_at))) return 'End must be after start.';
  return out;
}

export function parseRate(b: Record<string, unknown>): Out<{ base: string; quote: string; buy: number | null; sell: number | null; effectiveAt: string; url: string | null; note: string | null }> {
  const base = String(b.base ?? '').toUpperCase(), quote = String(b.quote ?? 'EGP').toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(base) || !(CURRENCIES as readonly string[]).includes(quote) || base === quote) return 'Choose two different currencies.';
  const n = (v: unknown) => (v === '' || v == null ? null : Number(v));
  const buy = n(b.buy), sell = n(b.sell);
  if (buy === null && sell === null) return 'Enter the published buy and/or sell rate.';
  for (const r of [buy, sell]) if (r !== null && (!Number.isFinite(r) || r <= 0 || r >= 1000000)) return 'Rates must be positive numbers.';
  if (buy !== null && sell !== null && sell < buy) return 'Sell rate is normally not below the buy rate; check the numbers.';
  if (!iso(b.effectiveAt) || Date.parse(String(b.effectiveAt)) > Date.now() + 86400000) return 'Enter the date the CBE published the rate.';
  const url = b.url ? String(b.url) : null; if (url && !/^https:\/\/(www\.)?cbe\.org\.eg\//.test(url)) return 'Source link must be a cbe.org.eg page.';
  return { base, quote, buy, sell, effectiveAt: String(b.effectiveAt), url, note: typeof b.note === 'string' ? b.note.slice(0, 300) : null };
}

export const POLICY_KEYS = ['fx_rate_kind', 'fx_allowed_sources', 'fx_fresh_hours', 'fx_max_age_hours', 'quote_ttl_minutes', 'tax_percent', 'fee_minor', 'payment_currency', 'non_usd_individual_prices', 'checkout_engine'];
