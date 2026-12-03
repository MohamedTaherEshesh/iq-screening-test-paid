(function () {
  'use strict';
  var API = 'https://cbklbucvidcutshhmwjy.supabase.co/rest/v1/rpc/';
  var KEY = 'sb_publishable_Xg48L8YEyp6wLSgDo4_7ww_ljIgB3H_';
  var T = {
    title: ['Verify a document', 'التحقق من مستند'],
    lead: ['Enter the code printed on your certificate or report, or scan its QR code.', 'أدخل الرمز المطبوع على شهادتك أو تقريرك، أو امسح رمز التحقق بالهاتف.'],
    go: ['Verify', 'تحقق'], lang: ['العربية', 'English'], checking: ['Checking…', 'جار التحقق…'],
    privacy: ['Public verification shows only the document status.', 'يعرض التحقق العام حالة المستند فقط.'],
    valid: ['✓ Valid document', '✓ مستند صالح'], expired: ['Expired document', 'مستند منتهي الصلاحية'],
    revoked: ['✕ Revoked document', '✕ مستند ملغى'], not_found: ['✕ No document with this code', '✕ لا يوجد مستند بهذا الرمز'],
    revokedText: ['OMSAZE revoked this document. It is no longer valid.', 'ألغت OMSAZE هذا المستند ولم يعد صالحًا.'],
    notFoundText: ['Check the code printed on your document and try again.', 'تأكد من الرمز المطبوع على المستند وحاول مرة أخرى.'],
    error: ['The verification service is not reachable right now. Please try again in a minute.', 'خدمة التحقق غير متاحة الآن. حاول مرة أخرى بعد دقيقة.']
  };
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var ar = params.get('lang') === 'ar' || (!params.get('lang') && /^ar\b/i.test(navigator.language || ''));
  var last = null;
  function t(k) { return T[k][ar ? 1 : 0]; }
  function paint() {
    document.documentElement.lang = ar ? 'ar' : 'en'; document.documentElement.dir = ar ? 'rtl' : 'ltr';
    ['title', 'lead', 'privacy'].forEach(function (k) { $(k).textContent = t(k); });
    $('go').textContent = t('go'); $('lang').textContent = t('lang');
    $('code').setAttribute('aria-label', ar ? 'رمز التحقق' : 'Verification code');
    if (last) show(last);
  }
  function show(status) {
    last = ['valid', 'expired', 'revoked'].includes(status) ? status : 'not_found';
    var message = last === 'revoked' ? t('revokedText') : last === 'not_found' ? t('notFoundText') : '';
    $('out').innerHTML = '<div class="card"><span class="status ' + last + '">' + t(last) + '</span>' +
      (message ? '<p>' + message + '</p>' : '') + '</div>';
  }
  function check(code) {
    code = String(code || '').trim();
    if (!code) return;
    $('out').innerHTML = '<div class="card"><p>' + t('checking') + '</p></div>'; last = null;
    var rpc = /^RP-/i.test(code) ? 'verify_report' : 'verify_certificate';
    fetch(API + rpc, { method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY }, body: JSON.stringify({ p_code: code }), cache: 'no-store', referrerPolicy: 'no-referrer' })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); })
      .then(function (data) { show(data && data.status); })
      .catch(function () { last = null; $('out').innerHTML = '<div class="card"><p>' + t('error') + '</p></div>'; });
  }
  $('lang').addEventListener('click', function () { ar = !ar; paint(); });
  $('f').addEventListener('submit', function (e) { e.preventDefault(); check($('code').value); });
  paint();
  var c = params.get('c');
  if (params.has('c')) {
    params.delete('c');
    var query = params.toString();
    try { history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash); } catch (e) {}
  }
  if (c) { $('code').value = c; check(c); }
})();
