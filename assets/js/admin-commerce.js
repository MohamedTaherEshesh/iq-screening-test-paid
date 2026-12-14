/* OMS-MND-261130-01..05: Pricing, currency and promotions (admin only, English / Arabic).
   Everything is read from and written to the Supabase edge function "commerce-admin", which accepts only the
   signed-in administrator's token. The database does all arithmetic: list price, contract price, promotion,
   CBE conversion to EGP, tax and fees. This page only shows results and sends the admin's choices. */
(function () {
  'use strict';
  var API = 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/admin-analytics';
  var S = { el: null, token: null, data: null, tab: 'assess', lang: 'en', msg: null, preview: false };
  try { S.lang = localStorage.getItem('omsaze-language') === 'ar' ? 'ar' : 'en'; } catch (e) { /* private mode */ }
  /* Layout preview (Dec 6 2026): on a local render with ?demo the module
     shows the tab shapes with sample values instead of calling the
     commerce-admin function, which is not deployed. No fetch, no writes.
     Same localhost + ?demo test as admin.js DEMO. */
  var PREVIEW = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') && /[?&]demo\b/.test(location.search);

  var L = {
    tabs: { assess: ['Assessments', 'الاختبارات'], prices: ['Prices', 'الأسعار'], fx: ['Currency & CBE rates', 'العملات وأسعار البنك المركزي'],
      promos: ['Promotions', 'العروض والخصومات'], money: ['Transactions', 'المعاملات المالية'], policy: ['Rules', 'القواعد'], audit: ['Audit log', 'سجل التغييرات'] },
    level: { individual: ['Individual', 'أفراد'], corporate: ['Corporate default', 'الشركات (افتراضي)'], company: ['Company', 'شركة'] },
    cols: ['Assessment', 'Level', 'Company', 'Questions', 'Time', 'Standard price', 'EGP equivalent', 'Promotion', 'Discount', 'Final price', 'Final EGP', 'Promotion dates', 'Max / used / reserved / left', 'Promotion status', 'Active'],
    colsAr: ['الاختبار', 'المستوى', 'الشركة', 'الأسئلة', 'المدة', 'السعر القياسي', 'المعادل بالجنيه', 'العرض', 'الخصم', 'السعر النهائي', 'النهائي بالجنيه', 'تواريخ العرض', 'الحد / المستخدم / المحجوز / المتبقي', 'حالة العرض', 'مفعل'],
    loading: ['Loading…', 'جار التحميل…'], na: ['Not available yet. It appears once the database change and the commerce-admin function are deployed.', 'غير متاح بعد. يظهر بعد تطبيق تغيير قاعدة البيانات ونشر وظيفة commerce-admin.'],
    session: ['Your session ended. Please sign in again.', 'انتهت جلستك. سجل الدخول مرة أخرى.'], saved: ['Saved.', 'تم الحفظ.'], save: ['Save', 'حفظ'],
    /* Layout preview strings (Dec 6 2026). */
    previewBanner: ['Layout preview: sample values, not your data. The commerce-admin function is not deployed.', 'معاينة للتخطيط: القيم المعروضة تجريبية وليست بياناتك. وظيفة commerce-admin غير منشورة بعد.'],
    exampleValues: ['Example values under review, not approved settings.', 'قيم تجريبية قيد المراجعة، وليست إعدادات معتمدة.'],
    sample: ['Sample', 'عيّنة'],
    disabledReason: ['Not available in the layout preview: the commerce-admin function is not deployed.', 'غير متاح في معاينة التخطيط: وظيفة commerce-admin غير منشورة بعد.'],
    notInPreview: ['This tab is not part of the layout preview.', 'هذا التبويب ليس جزءًا من معاينة التخطيط.']
  };
  /* ---- Layout preview data: sample values, never real data ----
     Prices ($25.00 individual, $20.00 corporate, 20% off) and the
     promotion dates/limits are placeholder samples for the layout only.
     Nothing here is a default. */
  var PREVIEW_DATA = {
    available: true,
    rows: [
      { exam_tag: 'university-iq-preparation', name_en: 'MindProof Reasoning Score (MRS) — Tertiary Education', name_ar: 'MindProof Reasoning Score (MRS) — Tertiary Education', level: 'individual', company: null, question_count: 50, duration_seconds: 3840, price: { amount_minor: 2500, currency: 'USD', contract: false }, standard_payment_minor: null, payment_currency: 'USD', fx: null, promotion: null, final_minor: 2500, final_payment_minor: null, available_now: true },
      { exam_tag: 'university-iq-preparation', name_en: 'MindProof Reasoning Score (MRS) — Tertiary Education', name_ar: 'MindProof Reasoning Score (MRS) — Tertiary Education', level: 'corporate', company: null, question_count: 80, duration_seconds: 5940, price: { amount_minor: 2000, currency: 'USD', contract: false }, standard_payment_minor: null, payment_currency: 'USD', fx: null, promotion: { id: 'SAMPLE-20', name: 'Sample promotion', discount_percent: 20, starts_at: '2026-12-01T00:00:00+02:00', ends_at: '2027-01-31T23:59:59+02:00', max_quantity: 100, used_qty: 12, reserved_qty: 3, remaining: 85, status: 'running' }, final_minor: 1600, final_payment_minor: null, available_now: true }
    ],
    promotions: [
      { id: 'SAMPLE-20', name: 'Sample promotion', description: null, segment: 'corporate', company_ids: null, exam_tags: ['university-iq-preparation'], exam_groups: [], promo_type: 'date', discount_percent: 20, max_quantity: 100, used_qty: 12, reserved_qty: 3, starts_at: '2026-12-01T00:00:00+02:00', ends_at: '2027-01-31T23:59:59+02:00', priority: 100, active: true }
    ],
    companies: [], rateStatus: [], rates: [], fetchLog: [], quotes: [], audit: [], policy: []
  };
  function t(k) { var v = L[k]; return Array.isArray(v) ? v[S.lang === 'ar' ? 1 : 0] : k; }
  function tt(en, ar) { return S.lang === 'ar' ? ar : en; }
  /* Raw codes shown to the admin: English keeps the code, Arabic shows the mapped word. Unknown codes stay as-is. */
  var FX_STATUS_AR = { fresh: 'حديث', stale: 'قديم', expired: 'منتهي', missing: 'غير موجود', same: 'نفس العملة' };
  var PROMO_STATUS_AR = { inactive: 'غير مفعّل', scheduled: 'مجدول', expired: 'منتهي', exhausted: 'مستنفد', running: 'جارٍ' };
  var PROMO_TYPE_AR = { quantity: 'عدد', date: 'تواريخ', combined: 'عدد وتواريخ' };
  var PROMO_SEGMENT_AR = { corporate: 'الشركات', individual: 'الأفراد', all: 'الجميع' };
  var QUOTE_STATUS_AR = { confirmed: 'مؤكد' };
  function codeAr(map, code) { return S.lang === 'ar' ? (map[code] || code) : code; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(minor, cur) { if (minor == null || minor === '') return '—'; return (Number(minor) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (cur || ''); }
  function when(iso) { if (!iso) return '—'; try { return new Date(iso).toLocaleString(S.lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso; } }
  function day(iso) { if (!iso) return '—'; try { return new Date(iso).toLocaleDateString(S.lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }); } catch (e) { return iso; } }
  function examName(tag, row) { return (row && (S.lang === 'ar' ? row.name_ar : row.name_en)) || String(tag).replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function companyName(id) { var c = (S.data.companies || []).filter(function (x) { return x.id === id; })[0]; return c ? c.company_name : id; }
  function exams() { var m = {}; (S.data.rows || []).forEach(function (r) { m[r.exam_tag] = r; }); return Object.keys(m).sort(); }

  function call(body) {
    var tok = S.token && S.token();
    if (!tok) return Promise.reject(Object.assign(new Error(t('session')), { status: 401 }));
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-omsaze-admin-token': tok }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || j.detail || tt('Request failed', 'تعذّر الطلب')); e.status = r.status; e.body = j; throw e; } return j; }); });
  }
  function load(keepMsg) {
    if (!keepMsg) S.msg = null;
    return call({ action: 'overview' }).then(function (d) { S.data = d; render(); })
      .catch(function (e) { S.data = { available: false, err: e.status === 401 ? t('session') : t('na') }; render(); });
  }
  function act(body, okText) {
    S.msg = { text: tt('Saving…', 'جار الحفظ…'), kind: '' }; paintMsg();
    return call(body).then(function () { S.msg = { text: okText || t('saved'), kind: 'ok' }; return load(true); })
      .catch(function (e) { S.msg = { text: e.status === 401 ? t('session') : e.message, kind: 'err' }; paintMsg(); });
  }
  function paintMsg() { var m = S.el && S.el.querySelector('#cmMsg'); if (m && S.msg) { m.textContent = S.msg.text; m.className = 'login-msg ' + (S.msg.kind || ''); } }

  /* ---------- tabs ---------- */
  function promoCell(r) { return r.promotion ? esc(r.promotion.name) + ' <code>' + esc(r.promotion.id) + '</code>' : '—'; }
  function fxText(fx) {
    if (!fx) return '—';
    if (fx.status === 'same') return tt('same currency', 'نفس العملة');
    if (!fx.usable) return '<span class="pill rejected">' + esc(fx.status === 'missing' ? tt('no CBE rate', 'لا يوجد سعر') : tt('rate expired', 'السعر منتهي')) + '</span>';
    return esc(Number(fx.rate).toFixed(4)) + ' · ' + esc(fx.source) + ' ' + esc(day(fx.effective_at)) + (fx.status === 'stale' ? ' <span class="pill pending">' + tt('stale', 'قديم') + '</span>' : '');
  }
  function tabAssess() {
    var rows = S.data.rows || [], cols = S.lang === 'ar' ? L.colsAr : L.cols;
    var stag = S.preview ? ' <span class="sample-tag">' + esc(t('sample')) + '</span>' : '';
    var h = '<div class="table-wrap"><table class="txn cm-wide"><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
    h += rows.map(function (r) {
      var p = r.promotion, pr = r.price;
      return '<tr><td>' + esc(examName(r.exam_tag, r)) + '<br><code>' + esc(r.exam_tag) + '</code></td><td>' + esc(L.level[r.level][S.lang === 'ar' ? 1 : 0]) + '</td><td>' + esc(r.company || '—') + '</td>' +
        '<td>' + esc(r.question_count) + stag + '</td><td>' + esc(Math.round(r.duration_seconds / 6) / 10) + ' ' + tt('min', 'د') + stag + '</td>' +
        '<td>' + (pr ? money(pr.amount_minor, pr.currency) + stag + (pr.contract ? ' <span class="pill paid">' + tt('contract', 'تعاقدي') + '</span>' : '') : '<span class="pill rejected">' + tt('no price', 'بلا سعر') + '</span>') + '</td>' +
        '<td>' + (r.standard_payment_minor != null ? money(r.standard_payment_minor, r.payment_currency) : '—') + '<br><small>' + fxText(r.fx) + '</small></td>' +
        '<td>' + promoCell(r) + (p ? stag : '') + '</td><td>' + (p ? esc(p.discount_percent) + '%' + stag : '—') + '</td>' +
        '<td>' + (pr ? money(r.final_minor, pr.currency) + stag : '—') + '</td><td>' + (r.final_payment_minor != null ? money(r.final_payment_minor, r.payment_currency) : '—') + '</td>' +
        '<td>' + (p ? esc(day(p.starts_at)) + ' → ' + esc(day(p.ends_at)) + stag : '—') + '</td>' +
        '<td>' + (p ? esc(p.max_quantity == null ? '∞' : p.max_quantity) + ' / ' + esc(p.used_qty) + ' / ' + esc(p.reserved_qty) + ' / ' + esc(p.remaining == null ? '∞' : p.remaining) + stag : '—') + '</td>' +
        '<td>' + (p ? esc(codeAr(PROMO_STATUS_AR, p.status)) : '—') + '</td><td>' + (r.available_now ? '<span class="pill paid">' + tt('Yes', 'نعم') + '</span>' : '<span class="pill rejected">' + tt('No', 'لا') + '</span>') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    h += '<h3 class="cm-h">' + tt('Change questions, time, dates or category distribution', 'تغيير عدد الأسئلة أو المدة أو التواريخ أو توزيع الفئات') + '</h3>' +
      '<p class="muted">' + tt('Empty fields keep the value from the level below (Company → Corporate default → Individual). Changes apply to new exams only, from the effective date. The question bank is checked before saving.',
        'الحقول الفارغة تأخذ قيمة المستوى الأعلى (الشركة ← الشركات ← الأفراد). التغيير يطبق على الاختبارات الجديدة فقط من تاريخ السريان. يتم فحص بنك الأسئلة قبل الحفظ.') + '</p>' +
      '<form id="cmScope" class="cm-form">' + examSel('exam') + levelSel('scope', true) + companySel('company') +
      fld('questionCount', tt('Questions', 'عدد الأسئلة'), 'number', 'min="10" max="300" step="1"') +
      fld('durationMinutes', tt('Total minutes', 'المدة بالدقائق'), 'number', 'min="1" max="360" step="0.5"') +
      '<label>' + tt('Active', 'مفعل') + ' <select name="active"><option value="">' + tt('inherit', 'كما هو') + '</option><option value="true">' + tt('Yes', 'نعم') + '</option><option value="false">' + tt('No', 'لا') + '</option></select></label>' +
      fld('availableFrom', tt('Available from', 'متاح من'), 'datetime-local') + fld('availableTo', tt('Available until', 'متاح حتى'), 'datetime-local') +
      fld('effectiveFrom', tt('Effective from', 'يسري من'), 'datetime-local') + fld('nameEn', tt('Name (English)', 'الاسم بالإنجليزية'), 'text', 'maxlength="120"') +
      fld('nameAr', tt('Name (Arabic)', 'الاسم بالعربية'), 'text', 'maxlength="120" dir="rtl"') +
      fld('sections', tt('Questions per category, e.g. numerical=12, logical=10', 'الأسئلة لكل فئة، مثال numerical=12, logical=10'), 'text', 'class="cm-long"') +
      fld('note', tt('Reason', 'السبب'), 'text', 'maxlength="300" class="cm-long"') +
      '<button type="submit" class="btn btn-navy btn-sm">' + t('save') + '</button></form>';
    return h;
  }
  function fld(name, label, type, extra) { return '<label>' + esc(label) + ' <input name="' + name + '" type="' + type + '" ' + (extra || '') + '></label>'; }
  function examSel(name) { return '<label>' + tt('Assessment', 'الاختبار') + ' <select name="' + name + '" required>' + exams().map(function (e) { return '<option value="' + esc(e) + '">' + esc(examName(e)) + '</option>'; }).join('') + '</select></label>'; }
  function levelSel(name, scopeNames) {
    var v = scopeNames ? [['individual', 'individual'], ['corporate', 'corporate'], ['company', 'company']] : [['individual', 'individual'], ['corporate_default', 'corporate'], ['corporate', 'company']];
    return '<label>' + tt('Level', 'المستوى') + ' <select name="' + name + '">' + v.map(function (x) { return '<option value="' + x[0] + '">' + esc(L.level[x[1]][S.lang === 'ar' ? 1 : 0]) + '</option>'; }).join('') + '</select></label>';
  }
  function companySel(name, multiple) {
    return '<label>' + tt('Company', 'الشركة') + ' <select name="' + name + '"' + (multiple ? ' multiple size="4"' : '') + '>' + (multiple ? '' : '<option value="">—</option>') +
      (S.data.companies || []).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.company_name) + '</option>'; }).join('') + '</select></label>';
  }
  function tabPrices() {
    return '<p class="muted">' + tt('Individual prices stay in USD until checkout uses the new pricing engine (Rules tab). Corporate default and company prices can be USD, EGP or SAR. A price can start now or on a date; the old price closes at that moment and stays in the history.',
      'أسعار الأفراد بالدولار حتى يستخدم الدفع محرك التسعير الجديد (تبويب القواعد). أسعار الشركات يمكن أن تكون بالدولار أو الجنيه أو الريال. يبدأ السعر الآن أو من تاريخ، ويغلق السعر السابق في نفس اللحظة ويبقى في السجل.') + '</p>' +
      '<form id="cmPrice" class="cm-form">' + examSel('exam') + levelSel('type', false) + companySel('company') +
      fld('amount', tt('Price', 'السعر'), 'number', 'min="1" max="100000" step="0.01" required') +
      '<label>' + tt('Currency', 'العملة') + ' <select name="currency"><option>USD</option><option>EGP</option><option>SAR</option></select></label>' +
      fld('validFrom', tt('Start (empty = now)', 'البداية (فارغ = الآن)'), 'datetime-local') + fld('note', tt('Reason', 'السبب'), 'text', 'maxlength="300" class="cm-long"') +
      '<label class="act"><input type="checkbox" name="confirm"> ' + tt('Confirm the new price', 'أؤكد السعر الجديد') + '</label>' +
      '<button type="submit" class="btn btn-navy btn-sm">' + t('save') + '</button></form>';
  }
  function tabFx() {
    var st = S.data.rateStatus || [];
    var h = '<div class="cm-cards">' + st.map(function (s) {
      if (!s) return '';
      var cls = s.status === 'fresh' ? 'paid' : s.status === 'stale' ? 'pending' : 'rejected';
      return '<div class="cm-card"><b>' + esc(s.from) + ' → ' + esc(s.to) + '</b><div class="cm-big">' + (s.rate ? esc(Number(s.rate).toFixed(4)) : '—') + '</div>' +
        '<span class="pill ' + cls + '">' + esc(codeAr(FX_STATUS_AR, s.status)) + '</span><p class="muted">' + tt('Rate used: CBE ', 'السعر المستخدم: البنك المركزي ') + esc(s.rate_kind || '') + '<br>' +
        tt('Source', 'المصدر') + ': ' + (s.source_url ? '<a href="' + esc(s.source_url) + '" target="_blank" rel="noopener">' + esc(s.source || '') + '</a>' : esc(s.source || '—')) + '<br>' +
        tt('CBE date', 'تاريخ البنك') + ': ' + esc(day(s.effective_at)) + (s.age_hours != null ? ' (' + esc(Math.round(s.age_hours)) + ' h)' : '') + (s.message ? '<br><b>' + esc(s.message) + '</b>' : '') + '</p></div>';
    }).join('') + '</div>';
    h += '<p class="muted">' + tt('This is the Central Bank of Egypt published rate, updated when the CBE publishes (business days), not a live market price. Paymob may settle at its own rate; the payment record keeps both the CBE rate used for the price and the amount Paymob confirmed.',
      'هذا سعر البنك المركزي المصري المنشور، ويتحدث عند نشره (أيام العمل) وليس سعر سوق لحظي. قد تسوي Paymob بسعرها الخاص؛ ويحفظ سجل الدفع سعر البنك المستخدم والمبلغ الذي أكدته Paymob.') + '</p>';
    h += '<form id="cmRate" class="cm-form"><label>' + tt('Currency', 'العملة') + ' <select name="base"><option>USD</option><option>SAR</option></select></label>' +
      fld('buy', tt('CBE buy (EGP)', 'شراء (جنيه)'), 'number', 'step="0.0001" min="0"') + fld('sell', tt('CBE sell (EGP)', 'بيع (جنيه)'), 'number', 'step="0.0001" min="0"') +
      fld('effectiveAt', tt('CBE date', 'تاريخ النشر'), 'date', 'required') + fld('url', tt('CBE page link', 'رابط صفحة البنك'), 'url', 'class="cm-long" value="https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates"') +
      '<button type="submit" class="btn btn-navy btn-sm">' + tt('Record CBE rate', 'تسجيل سعر البنك') + '</button> <button type="button" id="cmRefresh" class="btn btn-line btn-sm">' + tt('Refresh from CBE now', 'تحديث من البنك الآن') + '</button></form>';
    h += '<h3 class="cm-h">' + tt('Automatic reads', 'القراءات التلقائية') + '</h3><ul class="cm-log">' + (S.data.fetchLog || []).map(function (l) {
      var cc = l.source === 'cross-check';  /* OMS-MND-261130-07: independent check, never used for prices */
      return '<li' + (cc && /CHECK THE CBE PAGE/.test(l.detail || '') ? ' class="cm-warn"' : '') + '>' + esc(when(l.at)) + ' · <b>' + (cc ? tt('Cross-check', 'مراجعة مستقلة') : 'CBE') + '</b> ' + (l.ok ? '✓' : '✗') + ' ' + esc(l.detail) + '</li>'; }).join('') + '</ul>' +
      '<p class="muted">' + tt('Cross-check: the CBE table as republished by frankfurter.dev (EUR-based, no buy/sell, not authorized by the CBE). It is only compared with the rate in use and never used for prices; a gap above 2% is flagged.',
        'المراجعة المستقلة: جدول البنك المركزي كما يعيد نشره موقع frankfurter.dev (محسوب عبر اليورو، بدون شراء وبيع، وغير معتمد من البنك المركزي). يُقارن فقط بالسعر المستخدم ولا يُستخدم في الأسعار؛ ويُنبَّه إذا زاد الفرق عن 2%.') + '</p>';
    h += '<details class="xs-hist"><summary>' + tt('Rate history', 'سجل الأسعار') + ' (' + (S.data.rates || []).length + ')</summary><div class="table-wrap"><table class="txn"><thead><tr><th>' +
      [tt('CBE date', 'التاريخ'), tt('Pair', 'الزوج'), tt('Kind', 'النوع'), tt('Rate', 'السعر'), tt('Source', 'المصدر'), tt('Recorded', 'سجل في'), tt('By', 'بواسطة'), tt('Used', 'معتمد')].join('</th><th>') + '</th></tr></thead><tbody>' +
      (S.data.rates || []).map(function (r) { return '<tr><td>' + esc(day(r.effective_at)) + '</td><td>' + esc(r.base + '/' + r.quote) + '</td><td>' + esc(r.rate_kind) + '</td><td>' + esc(Number(r.rate).toFixed(4)) + '</td><td>' + esc(r.source) + '</td><td>' + esc(when(r.recorded_at)) + '</td><td>' + esc(r.recorded_by) + '</td><td>' + (r.verified ? '✓' : '✗') + '</td></tr>'; }).join('') +
      '</tbody></table></div></details>';
    return h;
  }
  function tabPromos() {
    var list = S.data.promotions || [];
    var stag = S.preview ? ' <span class="sample-tag">' + esc(t('sample')) + '</span>' : '';
    /* Dec 6 2026 (layout preview follow-up): cm-promos lets headers and cells
       wrap so the table fits its card at 1600/1440 with no clipped header. */
    var h = '<div class="table-wrap"><table class="txn cm-promos"><thead><tr><th>' + ['ID', tt('Name', 'الاسم'), tt('For', 'لمن'), tt('Assessments', 'الاختبارات'), tt('Type', 'النوع'), tt('Discount', 'الخصم'), tt('Dates', 'التواريخ'),
      tt('Max / used / reserved / left', 'الحد / المستخدم / المحجوز / المتبقي'), tt('Priority', 'الأولوية'), tt('Status', 'الحالة'), ''].join('</th><th>') + '</th></tr></thead><tbody>' +
      list.map(function (p) {
        var left = p.max_quantity == null ? '∞' : p.max_quantity - p.used_qty - p.reserved_qty;
        var status = !p.active ? 'inactive' : p.starts_at && new Date(p.starts_at) > new Date() ? 'scheduled' : p.ends_at && new Date(p.ends_at) <= new Date() ? 'expired' : p.max_quantity != null && p.used_qty >= p.max_quantity ? 'exhausted' : 'running';
        return '<tr><td><code>' + esc(p.id) + '</code></td><td>' + esc(p.name) + (p.description ? '<br><small>' + esc(p.description) + '</small>' : '') + '</td><td>' + esc(codeAr(PROMO_SEGMENT_AR, p.segment)) +
          (p.company_ids ? '<br><small>' + esc(p.company_ids.map(companyName).join(', ')) + '</small>' : '') + '</td><td>' + esc((p.exam_tags || []).concat((p.exam_groups || []).map(function (g) { return g + '-*'; })).join(', ') || tt('all', 'الكل')) + '</td>' +
          '<td>' + esc(codeAr(PROMO_TYPE_AR, p.promo_type)) + '</td><td>' + esc(p.discount_percent) + '%' + stag + '</td><td>' + esc(day(p.starts_at)) + ' → ' + esc(day(p.ends_at)) + stag + '</td>' +
          '<td>' + esc(p.max_quantity == null ? '∞' : p.max_quantity) + ' / ' + esc(p.used_qty) + ' / ' + esc(p.reserved_qty) + ' / ' + esc(left) + stag + '</td><td>' + esc(p.priority) + '</td><td>' + esc(codeAr(PROMO_STATUS_AR, status)) + '</td>' +
          '<td>' + (p.active ? '<button type="button" class="linkbtn" data-pend="' + esc(p.id) + '">' + tt('Stop', 'إيقاف') + '</button>' : '<button type="button" class="linkbtn" data-pon="' + esc(p.id) + '">' + tt('Activate', 'تفعيل') + '</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    h += '<h3 class="cm-h">' + tt('New promotion', 'عرض جديد') + '</h3><form id="cmPromo" class="cm-form">' + fld('name', tt('Name', 'الاسم'), 'text', 'required maxlength="120"') +
      fld('description', tt('Description', 'الوصف'), 'text', 'maxlength="500" class="cm-long"') +
      '<label>' + tt('For', 'لمن') + ' <select name="segment"><option value="corporate">' + tt('Companies', 'الشركات') + '</option><option value="individual">' + tt('Individuals', 'الأفراد') + '</option><option value="all">' + tt('Everyone', 'الجميع') + '</option></select></label>' +
      companySel('companyIds', true) +
      '<label>' + tt('Assessments (none = all)', 'الاختبارات (لا شيء = الكل)') + ' <select name="examTags" multiple size="4">' + exams().map(function (e) { return '<option value="' + esc(e) + '">' + esc(examName(e)) + '</option>'; }).join('') + '</select></label>' +
      fld('examGroups', tt('Groups, e.g. university', 'مجموعات، مثال university'), 'text') +
      '<label>' + tt('Type', 'النوع') + ' <select name="promoType"><option value="quantity">' + tt('Quantity (first N exams)', 'عدد (أول N اختبار)') + '</option><option value="date">' + tt('Dates', 'تواريخ') + '</option><option value="combined">' + tt('Quantity and dates', 'عدد وتواريخ') + '</option></select></label>' +
      fld('discountPercent', tt('Discount %', 'الخصم %'), 'number', 'min="0.01" max="100" step="0.01" required') + fld('maxQuantity', tt('Maximum exams', 'أقصى عدد اختبارات'), 'number', 'min="1" step="1"') +
      fld('startsAt', tt('Start', 'البداية'), 'datetime-local') + fld('endsAt', tt('End', 'النهاية'), 'datetime-local') + fld('priority', tt('Priority', 'الأولوية'), 'number', 'min="0" max="1000" value="100"') +
      '<button type="submit" class="btn btn-navy btn-sm">' + tt('Create promotion', 'إنشاء العرض') + '</button></form>' +
      '<p class="muted">' + tt('One promotion per exam (no stacking): the highest priority wins, then the highest discount. A unit is reserved at checkout, used on payment, and returned if the payment fails or the checkout window ends.',
        'عرض واحد لكل اختبار (بدون تجميع): الأعلى أولوية ثم الأعلى خصما. تحجز الوحدة عند الدفع وتستهلك عند نجاحه وتعود إذا فشل الدفع أو انتهت مهلته.') + '</p>';
    return h;
  }
  function tabMoney() {
    return '<div class="table-wrap"><table class="txn"><thead><tr><th>' + [tt('Created', 'التاريخ'), tt('Reference', 'المرجع'), tt('Assessment', 'الاختبار'), tt('Customer', 'العميل'), tt('List price', 'سعر القائمة'),
      tt('Promotion', 'العرض'), tt('Rate', 'سعر الصرف'), tt('Payable', 'المستحق'), tt('Status', 'الحالة'), ''].join('</th><th>') + '</th></tr></thead><tbody>' +
      (S.data.quotes || []).map(function (q) {
        return '<tr><td>' + esc(when(q.created_at)) + '</td><td><code>' + esc(q.ref) + '</code></td><td>' + esc(q.exam_tag) + '</td><td>' + esc(q.company_id ? companyName(q.company_id) : tt('Individual', 'فرد')) + '</td>' +
          '<td>' + money(q.list_minor, q.list_currency) + '</td><td>' + (q.promotion_id ? esc(q.promotion_id) + ' (' + esc(q.discount_percent) + '%)' : '—') + '</td>' +
          '<td>' + esc(q.fx && q.fx.rate ? Number(q.fx.rate).toFixed(4) + ' ' + (q.fx.source || '') : '—') + '</td><td>' + money(q.payable_minor, q.payment_currency) + '</td><td>' + esc(codeAr(QUOTE_STATUS_AR, q.status)) + '</td>' +
          '<td>' + (q.status === 'confirmed' ? '<button type="button" class="linkbtn" data-refund="' + esc(q.id) + '">' + tt('Refund: return promotion unit', 'استرداد: إعادة وحدة العرض') + '</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted">' + tt('Every row is a locked price snapshot: later price, promotion or rate changes never recalculate it.', 'كل صف لقطة سعر مقفلة: تغييرات الأسعار أو العروض أو الصرف لاحقا لا تعيد حسابه.') + '</p>';
  }
  function tabPolicy() {
    var pol = {}; (S.data.policy || []).forEach(function (p) { pol[p.key] = p; });
    var rows = [['fx_rate_kind', tt('CBE rate used for prices (buy, sell, mid)', 'سعر البنك المستخدم (شراء، بيع، متوسط)')], ['fx_fresh_hours', tt('Rate is fresh for (hours)', 'السعر حديث لمدة (ساعة)')],
      ['fx_max_age_hours', tt('Rate expires after (hours)', 'ينتهي السعر بعد (ساعة)')], ['fx_allowed_sources', tt('Allowed rate sources', 'مصادر الأسعار المسموحة')], ['quote_ttl_minutes', tt('Checkout locks price and rate for (minutes)', 'مدة تثبيت السعر عند الدفع (دقيقة)')],
      ['tax_percent', tt('Tax %', 'الضريبة %')], ['fee_minor', tt('Fixed fee (piasters)', 'رسوم ثابتة (قرش)')], ['payment_currency', tt('Payment currency', 'عملة الدفع')],
      ['non_usd_individual_prices', tt('Allow EGP/SAR individual prices (only after checkout uses the engine)', 'السماح بأسعار أفراد بالجنيه/الريال (بعد ربط الدفع بالمحرك فقط)')]];
    return '<form id="cmPolicy" class="cm-form cm-col">' + rows.map(function (r) {
      var v = pol[r[0]] ? JSON.stringify(pol[r[0]].value) : '';
      return '<label>' + esc(r[1]) + ' <input name="' + r[0] + '" value="' + esc(v) + '" data-old="' + esc(v) + '"> <small class="muted">' + (pol[r[0]] ? esc(pol[r[0]].changed_by) + ', ' + esc(when(pol[r[0]].changed_at)) : '') + '</small></label>';
    }).join('') + '<button type="submit" class="btn btn-navy btn-sm">' + tt('Save changed rules', 'حفظ القواعد المعدلة') + '</button></form>' +
      '<p class="muted">' + tt('Values are JSON: text in quotes ("sell"), numbers plain (96), lists in brackets (["CBE","CBE-manual"]).', 'القيم بصيغة JSON: النص بين علامات تنصيص، والأرقام كما هي، والقوائم بين أقواس.') + '</p>';
  }
  function tabAudit() {
    return '<div class="table-wrap"><table class="txn"><thead><tr><th>' + [tt('When', 'متى'), tt('Area', 'المجال'), tt('Object', 'العنصر'), tt('Action', 'الإجراء'), tt('By', 'بواسطة'), tt('Old → new', 'القديم ← الجديد')].join('</th><th>') + '</th></tr></thead><tbody>' +
      (S.data.audit || []).map(function (a) {
        return '<tr><td>' + esc(when(a.changed_at)) + '</td><td>' + esc(a.area) + '</td><td><code>' + esc(a.object_id) + '</code></td><td>' + esc(a.action) + '</td><td>' + esc(a.changed_by) + '</td>' +
          '<td><details><summary>' + tt('show', 'عرض') + '</summary><pre class="cm-pre">' + esc(JSON.stringify({ old: a.old_values, new: a.new_values }, null, 1)) + '</pre></details></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function render() {
    var el = S.el; if (!el) return;
    el.dir = S.lang === 'ar' ? 'rtl' : 'ltr'; el.lang = S.lang;
    el.classList.toggle('cm-preview', !!S.preview);
    if (!S.data) { el.innerHTML = '<p class="empty">' + t('loading') + '</p>'; return; }
    if (!S.data.available) { el.innerHTML = '<p class="empty">' + esc(S.data.err || t('na')) + '</p>'; return; }
    var tabs = Object.keys(L.tabs).filter(function (k) { return !S.only || S.only.indexOf(k) >= 0; });
    var body = (S.preview && ['assess', 'prices', 'promos'].indexOf(S.tab) < 0)
      ? '<p class="empty">' + esc(t('notInPreview')) + '</p>'
      : { assess: tabAssess, prices: tabPrices, fx: tabFx, promos: tabPromos, money: tabMoney, policy: tabPolicy, audit: tabAudit }[S.tab]();
    el.innerHTML = (S.preview ? '<div class="layout-preview-banner" role="note">' + esc(t('previewBanner')) + '</div><p class="muted">' + esc(t('exampleValues')) + '</p>' : '') +
      '<div class="cm-top"' + (S.only && tabs.length < 2 ? ' hidden' : '') + '><div class="cm-tabs" role="tablist">' + tabs.map(function (k) {
      return '<button type="button" role="tab" aria-selected="' + (k === S.tab) + '" data-tab="' + k + '" class="' + (k === S.tab ? 'on' : '') + '">' + esc(L.tabs[k][S.lang === 'ar' ? 1 : 0]) + '</button>';
    }).join('') + '</div><button type="button" class="btn btn-line btn-sm" id="cmLang"' + (S.only ? ' hidden' : '') + '>' + (S.lang === 'ar' ? 'English' : 'العربية') + '</button></div>' +
      '<div class="cm-body">' + body + '</div><p class="login-msg" id="cmMsg" role="status" aria-live="polite"></p>';
    paintMsg();
    Array.prototype.forEach.call(el.querySelectorAll('[data-tab]'), function (b) { b.onclick = function () { S.tab = b.dataset.tab; S.msg = null; render(); }; });
    el.querySelector('#cmLang').onclick = function () { S.lang = S.lang === 'ar' ? 'en' : 'ar'; try { localStorage.setItem('omsaze-language', S.lang); } catch (e) { /* ignore */ } render(); };
    if (S.preview) disablePreviewControls(el); else bindForms(el);
  }
  /* Layout preview: every write control disabled, with the reason on hover.
     Tab switching and the language button stay enabled: viewing, not writing. */
  function disablePreviewControls(el) {
    var reason = t('disabledReason');
    Array.prototype.forEach.call(el.querySelectorAll('form input, form select, form textarea, form button, [data-pend], [data-pon], [data-refund], #cmRefresh'), function (c) {
      c.disabled = true; c.title = reason;
    });
  }
  function iso(v) { return v ? new Date(v).toISOString() : undefined; }
  function bindForms(el) {
    var f;
    if ((f = el.querySelector('#cmScope'))) f.onsubmit = function (e) {
      e.preventDefault();
      var ch = {}; if (f.questionCount.value) ch.questionCount = Number(f.questionCount.value); if (f.durationMinutes.value) ch.durationMinutes = Number(f.durationMinutes.value);
      if (f.active.value) ch.active = f.active.value === 'true';
      ['availableFrom', 'availableTo', 'effectiveFrom'].forEach(function (k) { if (f[k].value) ch[k] = iso(f[k].value); });
      if (f.nameEn.value) ch.nameEn = f.nameEn.value; if (f.nameAr.value) ch.nameAr = f.nameAr.value;
      if (f.sections.value.trim()) { ch.sectionCounts = {}; f.sections.value.split(',').forEach(function (p) { var kv = p.split('='); if (kv.length === 2) ch.sectionCounts[kv[0].trim()] = Number(kv[1]); }); }
      act({ action: 'scopeSet', exam: f.exam.value, scope: f.scope.value, company: f.scope.value === 'company' ? f.company.value : null, changes: ch, note: f.note.value });
    };
    if ((f = el.querySelector('#cmPrice'))) f.onsubmit = function (e) {
      e.preventDefault();
      if (!f.confirm.checked) { S.msg = { text: tt('Tick the box to confirm the new price.', 'ضع علامة لتأكيد السعر الجديد.'), kind: 'err' }; paintMsg(); return; }
      act({ action: 'priceSet', exam: f.exam.value, type: f.type.value, company: f.type.value === 'corporate' ? f.company.value : null, amount: f.amount.value, currency: f.currency.value, validFrom: iso(f.validFrom.value), note: f.note.value });
    };
    if ((f = el.querySelector('#cmRate'))) {
      f.onsubmit = function (e) { e.preventDefault(); act({ action: 'rateRecord', base: f.base.value, quote: 'EGP', buy: f.buy.value, sell: f.sell.value, effectiveAt: f.effectiveAt.value + 'T00:00:00+02:00', url: f.url.value }); };
      el.querySelector('#cmRefresh').onclick = function () {
        S.msg = { text: tt('Reading the CBE page…', 'جار قراءة صفحة البنك…'), kind: '' }; paintMsg();
        call({ action: 'rateRefresh' }).then(function (r) { S.msg = { text: r.detail, kind: 'ok' }; return load(true); })
          .catch(function (e2) { S.msg = { text: tt('CBE read failed: ', 'تعذرت قراءة البنك: ') + e2.message + tt('. Record the published rate by hand.', '. سجل السعر المنشور يدويا.'), kind: 'err' }; load(true); });
      };
    }
    if ((f = el.querySelector('#cmPromo'))) f.onsubmit = function (e) {
      e.preventDefault();
      var sel = function (s) { return Array.prototype.filter.call(s.options, function (o) { return o.selected && o.value; }).map(function (o) { return o.value; }); };
      act({ action: 'promotionSave', promotion: { name: f.name.value, description: f.description.value, segment: f.segment.value, companyIds: sel(f.companyIds), examTags: sel(f.examTags),
        examGroups: f.examGroups.value ? f.examGroups.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [], promoType: f.promoType.value,
        discountPercent: Number(f.discountPercent.value), maxQuantity: f.maxQuantity.value ? Number(f.maxQuantity.value) : null, startsAt: iso(f.startsAt.value), endsAt: iso(f.endsAt.value), priority: Number(f.priority.value || 100) } });
    };
    Array.prototype.forEach.call(el.querySelectorAll('[data-pend]'), function (b) { b.onclick = function () { act({ action: 'promotionSave', promotion: { id: b.dataset.pend, active: false } }); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-pon]'), function (b) { b.onclick = function () { act({ action: 'promotionSave', promotion: { id: b.dataset.pon, active: true } }); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-refund]'), function (b) { b.onclick = function () { act({ action: 'quoteRefund', quote: b.dataset.refund, returnUnit: true }); }; });
    if ((f = el.querySelector('#cmPolicy'))) f.onsubmit = function (e) {
      e.preventDefault();
      var jobs = Array.prototype.filter.call(f.querySelectorAll('input[name]'), function (i) { return i.value !== i.dataset.old; });
      if (!jobs.length) { S.msg = { text: tt('Nothing changed.', 'لا يوجد تغيير.'), kind: '' }; paintMsg(); return; }
      var chain = Promise.resolve();
      jobs.forEach(function (i) {
        chain = chain.then(function () { var v; try { v = JSON.parse(i.value); } catch (x) { throw new Error(i.name + ': ' + tt('not valid JSON', 'ليست JSON صحيحة')); } return call({ action: 'policySet', key: i.name, value: v }); });
      });
      chain.then(function () { S.msg = { text: t('saved'), kind: 'ok' }; return load(true); }).catch(function (x) { S.msg = { text: x.message, kind: 'err' }; paintMsg(); });
    };
  }

  window.OmsCommerce = {
    /* OMS-MND-261130-38: opts.tabs shows only those tabs (admin sub-tab), opts.lang follows the admin language */
    mount: function (el, tokenFn, opts) {
      if (!el) return; opts = opts || {}; S.el = el; S.token = tokenFn; S.only = opts.tabs || null;
      if (opts.lang) S.lang = opts.lang === 'ar' ? 'ar' : 'en';
      if (S.only && S.only.indexOf(S.tab) < 0) S.tab = S.only[0];
      if (PREVIEW) { S.preview = true; S.data = PREVIEW_DATA; render(); return; } /* sample layout only: never calls the function */
      S.preview = false;
      if (S.data === PREVIEW_DATA) S.data = null;
      if (!S.data) { render(); load(); } else render();
    },
    setLang: function (l) { S.lang = l === 'ar' ? 'ar' : 'en'; if (S.el && document.body.contains(S.el)) render(); }
  };
})();
