/* OMS-DEV-084..094, 099, 100: corporate quotation-to-cash, owner page.
   Talks only to the edge function corporate-q2c with the admin token from admin.html's sign-in (same 30-minute token).
   The browser never computes an amount to charge: totals, conversions and locks come from the database. */
(function () {
  'use strict';
  var API = 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/corporate-q2c';
  var TOKEN_KEY = 'omsaze-admin-analytics';
  var app = document.getElementById('q2cAdmin'), dlg = document.getElementById('q2cDialog'), dform = document.getElementById('q2cDlgForm');
  var EMBED = !!document.getElementById('sectionNav');   // OMS-MND-261130-38: inside admin.html the admin tabs mount it (window.OmsQ2C.mount)
  var D = null, OPEN = {};
  var HANDLERS = [];
  function on(type, fn, cap) { HANDLERS.push([type, fn, !!cap]); if (app) app.addEventListener(type, fn, !!cap); }
  var PARTS = null;   // OMS-MND-261130-38: null = whole page; else the parts an admin sub-tab shows (kpis, requests, collections, delivery, erp, recon, audit)
  /* Dec 5 2026: admin-q2c follows the same saved language as the public site
     and admin.html (omsaze-language). Words only: the static page chrome
     (skip-link, back-link, badge, heading) and the sign-in gate use the
     owner-given pairs below; the quotation-to-cash workspace itself stays
     English (the owner supplies its Arabic separately). No change to logic,
     fields, ids, endpoints, storage or validation. */
  var Q2C_LANG = 'en';
  try { Q2C_LANG = localStorage.getItem('omsaze-language') === 'ar' ? 'ar' : 'en'; } catch (e) { /* private mode */ }
// Q2C_TR — static whole-node strings for the admin-q2c walker (Dec 5 2026 bank
// batch). Keys are TRIMMED English text-node strings (or whole aria-label /
// title / placeholder values). The walker translates them in Arabic mode and
// restores the WeakMap originals in English mode. Product names stay Latin
// (MindProof, Digital Labs, SAP, OMSAZE, MRS, Paymob, CBE, EGP/USD/SAR).
// Dynamic/composite strings are NOT here: they use qt() templates at the
// call site (kpis, quotation line, recon summary, dialog titles, notes with
// numbers, error messages). Server text, names, references, amounts, dates
// and status codes from the server stay as-is.
var Q2C_TR = {
  // Standalone page chrome (already owner-given) + intro + loading
  'Skip to content': 'انتقل إلى المحتوى',
  '← Admin dashboard': '← لوحة الإدارة',
  'Admin': 'الإدارة',
  'Quotation to cash': 'من عرض السعر إلى التحصيل',
  'Clarify the request, quote, negotiate, lock the agreed price, approve the purchase order, invoice, collect. Every step is kept and audited.': 'توضيح الطلب، عرض السعر، التفاوض، تثبيت السعر المتفق عليه، اعتماد أمر الشراء، الفاتورة والتحصيل. كل خطوة محفوظة ومُسجَّلة.',
  'Loading…': 'جارٍ التحميل…',
  // Section headings
  'Requests': 'الطلبات',
  'Collections': 'التحصيل',
  'Delivery: emails and ERP': 'التسليم: البريد وERP',
  'Email and ERP delivery settings': 'إعدادات تسليم البريد وERP',
  'ERP messages': 'رسائل ERP',
  'Reconciliation': 'التسوية',
  'Audit': 'التدقيق',
  'Clarification and negotiation': 'الاستيضاح والتفاوض',
  'Quotation': 'عرض السعر',
  'Purchase orders': 'أوامر الشراء',
  'Invoice and payments': 'الفاتورة والمدفوعات',
  'Bank statement lines': 'بنود كشف البنك',
  'Signed-off periods': 'الفترات المعتمدة',
  'Emails (quotations, invoices, request acknowledgments, payment confirmations)': 'البريد (عروض الأسعار، الفواتير، إشعارات الطلب، تأكيدات الدفع)',
  // Buttons
  'Ask the company a question': 'اسأل الشركة سؤالًا',
  'Create quotation': 'إنشاء عرض سعر',
  'Quotation PDF': 'عرض السعر PDF',
  'Send to company': 'إرسال إلى الشركة',
  'New revision': 'مراجعة جديدة',
  'Accept counteroffer (new revision)': 'قبول العرض المضاد (مراجعة جديدة)',
  'Reject counteroffer': 'رفض العرض المضاد',
  'Withdraw': 'سحب',
  'Open file': 'فتح الملف',
  'Approve': 'اعتماد',
  'Reject': 'رفض',
  'Issue invoice': 'إصدار فاتورة',
  'Record payment': 'تسجيل دفعة',
  'Void': 'إلغاء',
  'Invoice PDF': 'الفاتورة PDF',
  'Add note': 'إضافة ملاحظة',
  'Change settings': 'تغيير الإعدادات',
  'Send due items now': 'إرسال العناصر المستحقة الآن',
  'Retry': 'إعادة المحاولة',
  'Send again': 'إرسال مجددًا',
  'Match': 'مطابقة',
  'Ignore': 'تجاهل',
  'Undo': 'تراجع',
  'Export (ERP v1 JSON)': 'تصدير (ERP v1 JSON)',
  'Add bank statement lines': 'إضافة بنود كشف بنكي',
  'Check period': 'فحص الفترة',
  'Sign off period': 'اعتماد الفترة',
  'Confirm': 'تأكيد',
  'Cancel': 'إلغاء',
  'all passed': 'كل الفحوصات ناجحة',
  // Empty states
  'No service requests yet.': 'لا توجد طلبات خدمة بعد.',
  'No messages.': 'لا توجد رسائل.',
  'No quotation.': 'لا يوجد عرض سعر.',
  'Quotation can be created after the company answers.': 'يمكن إنشاء عرض السعر بعد رد الشركة.',
  'Waiting for the company to upload its purchase order.': 'بانتظار رفع الشركة لأمر الشراء.',
  'No emails yet. Sending a quotation or issuing an invoice queues one.': 'لا توجد رسائل بريد بعد. إرسال عرض سعر أو إصدار فاتورة يضيف واحدًا إلى القائمة.',
  'No ERP messages yet. Issuing an invoice or recording a payment queues one.': 'لا توجد رسائل ERP بعد. إصدار فاتورة أو تسجيل دفعة يضيف واحدًا إلى القائمة.',
  'Nothing outstanding.': 'لا يوجد مستحق.',
  'No bank statement lines yet.': 'لا توجد بنود كشف بنكي بعد.',
  'No period signed off yet.': 'لم تُعتمد أي فترة بعد.',
  'No exceptions in this period': 'لا توجد استثناءات في هذه الفترة',
  'Reconciliation is not available yet (database change 202611300022 not applied).': 'التسوية غير متاحة بعد (لم يُطبَّق تغيير قاعدة البيانات 202611300022).',
  'Email and ERP delivery is not available yet (database change 202611300012 not applied).': 'تسليم البريد وERP غير متاح بعد (لم يُطبَّق تغيير قاعدة البيانات 202611300012).',
  'Your admin session ended. Sign in again on the admin page.': 'انتهت جلسة الإدارة. سجّل الدخول مجددًا من صفحة الإدارة.',
  // Whole static success notes (shown via render(note); the walker translates them)
  'Question sent. The request waits for the company answer.': 'أُرسل السؤال. الطلب بانتظار رد الشركة.',
  'New draft revision at the proposed prices.': 'مسودة مراجعة جديدة بالأسعار المقترحة.',
  'Counteroffer rejected; the sent quotation stands.': 'رُفض العرض المضاد؛ ويبقى عرض السعر المُرسَل ساريًا.',
  'Purchase order approved. You can issue the invoice.': 'تم اعتماد أمر الشراء. يمكنك إصدار الفاتورة.',
  'Purchase order rejected.': 'رُفض أمر الشراء.',
  'Note saved.': 'حُفظت الملاحظة.',
  'Email queued. Press "Send due items now" or wait up to 15 minutes.': 'أُضيف البريد إلى القائمة. اضغط «إرسال العناصر المستحقة الآن» أو انتظر حتى 15 دقيقة.',
  'ERP message queued again.': 'أُعيدت رسالة ERP إلى القائمة.',
  'Delivery settings saved.': 'حُفظت إعدادات التسليم.',
  'Matched.': 'تمت المطابقة.',
  'Bank line ignored.': 'تم تجاهل البند البنكي.',
  'Match undone.': 'تم التراجع عن المطابقة.',
  'This payment reference was already recorded: nothing changed.': 'مرجع الدفعة هذا مسجَّل بالفعل: لم يتغير شيء.',
  // Table headers
  'When': 'متى', 'What': 'ماذا', 'Action': 'الإجراء', 'By': 'بواسطة',
  'Item': 'البند', 'Qty': 'الكمية', 'List': 'السعر المعلن', 'Unit': 'سعر الوحدة', 'Disc.': 'الخصم %', 'Amount': 'المبلغ',
  'PO': 'أمر الشراء', 'Date': 'التاريخ', 'Checks': 'الفحوصات', 'Status': 'الحالة',
  'Invoice': 'الفاتورة', 'Due': 'الاستحقاق', 'Total': 'الإجمالي', 'Paid': 'مدفوع',
  'Document': 'المستند', 'To': 'إلى', 'Tries': 'المحاولات', 'Next try / sent': 'المحاولة التالية / أُرسل', 'Last error': 'آخر خطأ',
  'Message': 'الرسالة', 'Destination': 'الوجهة', 'ERP reference': 'مرجع ERP',
  'Company': 'الشركة', 'Age': 'العمر', 'Outstanding': 'المستحق', 'Last reminder': 'آخر تذكير', 'Last note': 'آخر ملاحظة',
  'Check': 'الفحص', 'Detail': 'التفاصيل', 'What to do': 'ما يجب فعله', 'Reference': 'المرجع', 'Rule / note': 'القاعدة / الملاحظة',
  'Period': 'الفترة', 'Exceptions': 'الاستثناءات', 'By / when': 'بواسطة / متى', 'Note': 'ملاحظة',
  'From': 'من', 'To': 'إلى',
  // Dialog field labels and notes
  'Question': 'السؤال', 'Currency': 'العملة', 'Valid for (days)': 'صالح لمدة (أيام)', 'Payment terms (days)': 'شروط الدفع (أيام)', 'Notes': 'ملاحظات',
  'Lines are taken from the request at list price; adjust them with a revision before sending if needed.': 'تُؤخذ البنود من الطلب بسعر القائمة؛ عدّلها بمراجعة قبل الإرسال عند الحاجة.',
  'Reason for the revision': 'سبب المراجعة', 'Message to the company': 'رسالة إلى الشركة',
  'Creates a draft revision at the proposed prices. Send it to let the company accept.': 'يُنشئ مسودة مراجعة بالأسعار المقترحة. أرسلها لتوافق الشركة.',
  'Some automatic checks failed. Approving needs an override and a note.': 'فشلت بعض الفحوصات التلقائية. الاعتماد يحتاج إلى تجاوز وملاحظة.',
  'Override the failed checks': 'تجاوز الفحوصات الفاشلة',
  'No approved PO. Why is none required?': 'لا يوجد أمر شراء معتمد. لماذا لا يلزم واحد؟',
  'Method': 'الطريقة', 'Bank transfer': 'تحويل بنكي', 'Cheque': 'شيك', 'Cash': 'نقدًا', 'Other': 'أخرى',
  'Bank or payment reference': 'مرجع البنك أو الدفعة', 'Received on': 'تاريخ الاستلام',
  'Reason': 'السبب', 'Promised payment date': 'تاريخ الدفع الموعود', 'Send to': 'إرسال إلى',
  'Use this after the ERP problem in the last error is fixed.': 'استخدم هذا بعد إصلاح مشكلة ERP الواردة في آخر خطأ.',
  'Send quotation and invoice emails': 'إرسال رسائل عروض الأسعار والفواتير',
  'Reply-to address (optional)': 'عنوان الرد (اختياري)', 'Copy every email to (optional)': 'نسخ كل رسالة إلى (اختياري)',
  'ERP destination': 'وجهة ERP', 'Internal OMSAZE records': 'سجلات OMSAZE الداخلية',
  'External ERP (https)': 'ERP خارجي (https)', 'Off (hold messages)': 'متوقف (حجز الرسائل)',
  'External ERP address (https)': 'عنوان ERP الخارجي (https)', 'ERP sign-in': 'تسجيل دخول ERP',
  'HMAC signature (recommended)': 'توقيع HMAC (مُوصى به)', 'Bearer token': 'رمز Bearer',
  'Name of the Supabase secret holding the ERP key': 'اسم سر Supabase الذي يحمل مفتاح ERP',
  'The key itself is never typed here. It is set once with CMC/deploy/OMS-Q2C-secrets.ps1.': 'المفتاح نفسه لا يُكتب هنا أبدًا. يُضبط مرة واحدة عبر CMC/deploy/OMS-Q2C-secrets.ps1.',
  'Credits only, one per line: date, amount, currency, reference, description. Example: 2026-11-30, 870.00, USD, NBE-12345, Nile Co': 'أرصدة دائنة فقط، سطر لكل منها: التاريخ، المبلغ، العملة، المرجع، الوصف. مثال: 2026-11-30, 870.00, USD, NBE-12345, Nile Co',
  'Lines': 'البنود', 'Why it is not a customer payment': 'لماذا ليس دفعة عميل',
  // Whole static dialog titles (the walker translates the <h2> in #q2cDialog)
  'Approve purchase order': 'اعتماد أمر الشراء',
  'Reject purchase order': 'رفض أمر الشراء',
  'Delivery settings': 'إعدادات التسليم',
  'Match bank line to a payment': 'مطابقة البند البنكي مع دفعة',
  'Ignore this bank credit': 'تجاهل هذا القيد البنكي الدائن',
  'Undo the match': 'التراجع عن المطابقة',
  'Send this email again': 'إرسال هذا البريد مجددًا',
  'Send this ERP message again?': 'إرسال رسالة ERP هذه مجددًا؟',
  // Delivery settings line fragments (whole <strong> / text nodes)
  'Emails:': 'البريد:', 'on': 'مفعّل', 'off (held)': 'متوقف (محجوز)',
  '· reply-to': '· الرد إلى', '· copy to': '· نسخة إلى',
  'ERP destination:': 'وجهة ERP:',
  'Off: ERP messages are held': 'متوقف: رسائل ERP محجوزة',
  'Internal: posted to the OMSAZE customer, request and seat records': 'داخلي: تُرحَّل إلى سجلات العميل والطلب والمقاعد في OMSAZE'
};
// Status-code maps (rendered through pill()/helpers, not the walker)
var REQ_AR = { 'new': 'جديد', in_process: 'قيد المعالجة', clarification: 'بانتظار رد الشركة', quoted: 'عرض السعر لدى الشركة', approved: 'مقبول، بانتظار أمر الشراء / الفاتورة', paid: 'مدفوع، الرصيد مفتوح', rejected: 'مرفوض', cancelled: 'ملغى' };
var QST_AR = { draft: 'مسودة', sent: 'أُرسل', countered: 'وصل عرض مضاد', superseded: 'أُلغي بمراجعة أحدث', accepted: 'مقبول (السعر مثبَّت)', declined: 'مرفوض', withdrawn: 'مسحوب', expired: 'منتهي' };
var DSTAT_AR = { queued: 'في الانتظار', sending: 'جارٍ الإرسال', sent: 'أُرسل', failed: 'سيُعاد', dead: 'توقّف', cancelled: 'ملغى', pending: 'قيد الانتظار' };
var INV_ST_AR = { issued: 'مفتوح', partially_paid: 'مدفوع جزئيًا', paid: 'مدفوع', void: 'ملغى' };
var RCODE_AR = { R1: 'المبلغ المدفوع يختلف عن المدفوعات', R2: 'الحالة لا تتبع المبالغ', R3: 'الدفعة ليست في ERP', R4: 'الفاتورة ليست في ERP', R5: 'التحويل ليس في كشف البنك', R6: 'القيد البنكي الدائن غير مرتبط', R7: 'يلزم استرداد Paymob', R8: 'Paymob مدفوع، غير مُرحَّل', R9: 'مدفوع، الرصيد غير مفتوح' };
var B_AR = { current: 'غير مستحق', '1_30': '1-30 يومًا', '31_60': '31-60 يومًا', '61_90': '61-90 يومًا', '90_plus': 'أكثر من 90 يومًا' };
var KIND_AR = { question: 'سؤال', answer: 'إجابة', counteroffer: 'عرض مضاد', counter_reply: 'رد', note: 'ملاحظة' };
  function qt(en, ar) { return Q2C_LANG === 'ar' ? ar : en; }
  function qst(k) { return Q2C_LANG === 'ar' ? (QST_AR[k] || QST[k] || k) : (QST[k] || k); }
  function invSt(k) { var m = { issued: 'Open', partially_paid: 'Partly paid', paid: 'Paid', void: 'Void' }; return Q2C_LANG === 'ar' ? (INV_ST_AR[k] || m[k] || k) : (m[k] || k); }
  function rcode(k) { return Q2C_LANG === 'ar' ? (RCODE_AR[k] || RCODE[k] || '') : (RCODE[k] || ''); }
  /* Dec 5 2026 (bank batch): workspace walker — the same pattern as admin.js.
     Translates text nodes + aria-label/title/placeholder inside the Q2C mount
     container and the dialog, through Q2C_TR, in Arabic mode; restores the
     WeakMap originals in English mode. Skipped: <code> contents, <script>,
     <style>, [data-no-translate], and option values (only option text). */
  var q2cWsOriginals = new WeakMap();
  var q2cWsAttrOriginals = new WeakMap();
  function q2cWsText(node) {
    var original = q2cWsOriginals.has(node) ? q2cWsOriginals.get(node) : node.textContent;
    if (!q2cWsOriginals.has(node)) q2cWsOriginals.set(node, original);
    var clean = original.trim();
    if (!clean) return;
    var mapped = Q2C_TR[clean];
    if (Q2C_LANG === 'ar' && mapped) {
      var prefix = original.match(/^\s*/)[0], suffix = original.match(/\s*$/)[0];
      node.textContent = prefix + mapped + suffix;
    } else node.textContent = original;
  }
  function q2cWsAttrs(el) {
    ['aria-label', 'title', 'placeholder'].forEach(function (attr) {
      if (!el.hasAttribute(attr)) return;
      var saved = q2cWsAttrOriginals.get(el);
      if (!saved) { saved = {}; q2cWsAttrOriginals.set(el, saved); }
      if (!(attr in saved)) saved[attr] = el.getAttribute(attr);
      var original = saved[attr], mapped = Q2C_TR[original.trim()];
      if (Q2C_LANG === 'ar' && mapped) el.setAttribute(attr, mapped);
      else el.setAttribute(attr, original);
    });
  }
  function q2cWsSkip(el) { return !el || el.closest('code,script,style,[data-no-translate]'); }
  function applyQ2cWorkspace(root) {
    root = root || app;
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node, nodes = [];
    while ((node = walker.nextNode())) nodes.push(node);
    nodes.forEach(function (n) { var pe = n.parentElement; if (!pe || q2cWsSkip(pe)) return; q2cWsText(n); });
    root.querySelectorAll('[aria-label],[title],[placeholder]').forEach(function (el) { if (!q2cWsSkip(el)) q2cWsAttrs(el); });
  }
  var q2cObserver = null;
  function startQ2cObserver() {
    if (typeof MutationObserver === 'undefined') return;
    if (q2cObserver) q2cObserver.disconnect();
    q2cObserver = new MutationObserver(function (mutations) {
      mutations.forEach(function (mut) {
        mut.addedNodes.forEach(function (n) {
          if (n.nodeType === 3) { var pe = n.parentElement; if (pe && !q2cWsSkip(pe)) q2cWsText(n); return; }
          if (n.nodeType !== 1) return;
          if (q2cWsSkip(n)) return;
          var walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
          var node, nodes = [];
          while ((node = walker.nextNode())) nodes.push(node);
          nodes.forEach(function (x) { var p2 = x.parentElement; if (p2 && !q2cWsSkip(p2)) q2cWsText(x); });
          if (n.hasAttribute && (n.hasAttribute('aria-label') || n.hasAttribute('title') || n.hasAttribute('placeholder'))) q2cWsAttrs(n);
          n.querySelectorAll('[aria-label],[title],[placeholder]').forEach(function (el) { if (!q2cWsSkip(el)) q2cWsAttrs(el); });
        });
      });
    });
    if (app) q2cObserver.observe(app, { childList: true, subtree: true });
    if (dlg) q2cObserver.observe(dlg, { childList: true, subtree: true });
  }

  var q2cOriginals = new WeakMap(), GATE = false;
  var q2cAttrOriginals = new WeakMap();
  /* Dec 5 2026 (bank batch): document.title in Arabic on the standalone page
     (in embedded mode admin.html owns the title), brand alt from data-alt-ar,
     and aria-label/title/placeholder attributes on the chrome. */
  function applyQ2cLang() {
    document.documentElement.lang = Q2C_LANG;
    document.documentElement.dir = Q2C_LANG === 'ar' ? 'rtl' : 'ltr';
    if (EMBED) return;   /* the admin dashboard owns the chrome in embedded mode */
    document.title = Q2C_LANG === 'ar' ? 'من عرض السعر إلى التحصيل | إدارة OMSAZE' : 'Quotation to cash | OMSAZE Admin';
    document.querySelectorAll('.skip-link,.admin-header,main.q2c-wrap').forEach(function (root) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), node;
      while ((node = walker.nextNode())) {
        var pe = node.parentElement;
        if (!pe || pe.closest('#q2cAdmin')) continue;   /* workspace: the walker below */
        var original = q2cOriginals.has(node) ? q2cOriginals.get(node) : node.textContent;
        if (!q2cOriginals.has(node)) q2cOriginals.set(node, original);
        var clean = original.trim();
        if (!clean || !Q2C_TR[clean]) { node.textContent = original; continue; }
        var prefix = original.match(/^\s*/)[0], suffix = original.match(/\s*$/)[0];
        node.textContent = Q2C_LANG === 'ar' ? prefix + Q2C_TR[clean] + suffix : original;
      }
      root.querySelectorAll('[aria-label],[title],[placeholder],img[data-alt-ar]').forEach(function (el) {
        if (el.tagName === 'IMG' && el.hasAttribute('data-alt-ar')) {
          var saved = q2cAttrOriginals.get(el);
          if (!saved) { saved = {}; q2cAttrOriginals.set(el, saved); }
          if (!('alt' in saved)) saved.alt = el.getAttribute('alt');
          el.setAttribute('alt', Q2C_LANG === 'ar' ? el.getAttribute('data-alt-ar') : saved.alt);
          return;
        }
        ['aria-label', 'title', 'placeholder'].forEach(function (attr) {
          if (!el.hasAttribute(attr)) return;
          var saved2 = q2cAttrOriginals.get(el);
          if (!saved2) { saved2 = {}; q2cAttrOriginals.set(el, saved2); }
          if (!(attr in saved2)) saved2[attr] = el.getAttribute(attr);
          var original = saved2[attr], mapped = Q2C_TR[original.trim()];
          if (Q2C_LANG === 'ar' && mapped) el.setAttribute(attr, mapped);
          else el.setAttribute(attr, original);
        });
      });
    });
  }
  function gateHtml() {
    return Q2C_LANG === 'ar'
      ? '<p class="empty">يرجى <a href="admin.html">تسجيل الدخول من صفحة الإدارة</a> أولًا ثم العودة إلى هنا.</p>'
      : '<p class="empty">Please <a href="admin.html">sign in on the admin page</a> first, then come back here.</p>';
  }
  function has(x) { return !PARTS || PARTS.indexOf(x) >= 0; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function token() { try { var t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); return t && t.exp > Date.now() ? t.token : null; } catch (e) { return null; } }
  function money(m, c) { var n = Math.round(Number(m || 0)), s = n < 0 ? '-' : ''; n = Math.abs(n); return s + (c || '') + ' ' + Math.floor(n / 100).toLocaleString('en-US') + '.' + String(n % 100).padStart(2, '0'); }
  function day(d) { return d ? String(d).slice(0, 10) : '-'; }
  function call(body) {
    return fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-omsaze-admin-token': token() || '' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' })
      .then(function (r) {
        if (body.action === 'pdf' && r.ok) return r.blob();
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || qt('Request failed', 'تعذّر الطلب')); e.status = r.status; throw e; } return j; });
      });
  }
  var REQ = { 'new': ['New', ''], in_process: ['In process', ''], clarification: ['Waiting for company answer', 'warn'], quoted: ['Quotation with company', 'warn'],
    approved: ['Accepted, awaiting PO / invoice', 'ok'], paid: ['Paid, balance open', 'ok'], rejected: ['Rejected', 'bad'], cancelled: ['Cancelled', 'bad'] };
  var QST = { draft: 'Draft', sent: 'Sent', countered: 'Counteroffer received', superseded: 'Superseded', accepted: 'Accepted (price locked)', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Expired' };
  function pill(map, k, mapAr) { var v = map[k] || [k, '']; var label = Q2C_LANG === 'ar' && mapAr && mapAr[k] ? mapAr[k] : v[0]; return '<span class="q2c-pill ' + v[1] + '">' + esc(label) + '</span>'; }

  function load(note) {
    if (!token()) { GATE = true; app.innerHTML = gateHtml(); return; }
    GATE = false;
    call({ action: 'overview' }).then(function (d) {
      D = d;
      // delivery (emails, ERP) needs 202611300012; without it the rest of the page still works
      return call({ action: 'delivery' }).then(function (x) { D.delivery = x; }, function () { D.delivery = null; });
    }).then(function () {
      // OMS-DEV-098 reconciliation needs 202611300022; without it the rest of the page still works
      return call({ action: 'reconciliation', from: RFROM, to: RTO }).then(function (x) { D.recon = x; }, function () { D.recon = null; });
    }).then(function () { render(note); })
      .catch(function (e) { app.innerHTML = '<p class="empty">' + esc(e.status === 401 ? 'Your admin session ended. Sign in again on the admin page.' : (e.message === 'Request failed' ? qt('Request failed', 'تعذّر الطلب') : e.message)) + '</p>'; });
  }
  function kpis() {
    var t = (D.collections && D.collections.totals) || {}, h = '';
    Object.keys(t).forEach(function (c) {
      var x = t[c], b = x.buckets || {};
      h += '<div class="q2c-kpi"><b>' + money(x.outstanding_minor, c) + '</b><span>' + qt('Outstanding (', 'المستحق (') + x.invoices + qt(' invoices)', ' فواتير)') + '</span></div>' +
        '<div class="q2c-kpi"><b>' + money(x.overdue_minor || 0, c) + '</b><span>' + qt('Overdue · 1-30: ', 'متأخر · 1-30: ') + money(b['1_30'], '') + ' · 31-60: ' + money(b['31_60'], '') + ' · 61-90: ' + money(b['61_90'], '') + ' · 90+: ' + money(b['90_plus'], '') + '</span></div>';
    });
    var e = D.erp || {}, r = D.reminders || {};
    h += '<div class="q2c-kpi"><b>' + (e.pending || 0) + ' / ' + (e.failed || 0) + '</b><span>' + qt('ERP outbox pending / failed · sent ', 'صندوق صادر ERP معلّق / فاشل · أُرسل ') + (e.sent || 0) + '</span></div>';
    h += '<div class="q2c-kpi"><b>' + (r.sent || 0) + '</b><span>' + qt('Reminders sent · queued ', 'تذكيرات أُرسلت · في الانتظار ') + (r.queued || 0) + qt(' · failed ', ' · فاشلة ') + (r.failed || 0) + '</span></div>';
    return '<div class="q2c-kpis">' + h + '</div>';
  }
  function render(note) {
    var rs = D.requests || [];
    var h = (has('kpis') ? kpis() : '') + (note ? '<p class="form-status ok" role="status">' + esc(note) + '</p>' : '');
    if (has('requests')) { h += '<h2>Requests</h2>' + (rs.length ? '' : '<p class="empty">No service requests yet.</p>'); rs.forEach(function (r) { h += reqBlock(r); }); }
    if (has('collections')) h += '<h2>Collections</h2>' + collections();
    if (!PARTS) h += '<h2>Delivery: emails and ERP</h2>' + delivery();
    else if (has('delivery')) h += '<h2>Email and ERP delivery settings</h2>' + delivery('emails');
    else if (has('erp')) h += '<h2>ERP messages</h2>' + delivery('erp');
    if (has('recon')) h += '<h2>Reconciliation</h2>' + recon();
    if (has('audit')) h += '<h2>Audit</h2><div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>When</th><th>What</th><th>Action</th><th>By</th></tr></thead><tbody>' +
      (D.audit || []).slice(0, 40).map(function (a) { return '<tr><td>' + esc(String(a.changed_at).slice(0, 16).replace('T', ' ')) + '</td><td>' + esc(a.entity + ' ' + a.entity_no) + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.changed_by) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    app.innerHTML = h;
    applyQ2cWorkspace();
  }
  function reqBlock(r) {
    var q = r.quotation, h = '<details class="q2c-req"' + (OPEN[r.reference] ? ' open' : '') + ' data-ref="' + esc(r.reference) + '"><summary><code>' + esc(r.reference) + '</code> <strong>' + esc(r.company) + '</strong> ' +
      pill(REQ, r.status, REQ_AR) + (r.open_questions ? ' <span class="q2c-pill warn">' + (Q2C_LANG === 'ar' ? (r.open_questions === 1 ? 'سؤال مفتوح واحد' : r.open_questions === 2 ? 'سؤالان مفتوحان' : r.open_questions + ' أسئلة مفتوحة') : r.open_questions + ' open question(s)') + '</span>' : '') +
      (q ? ' <span class="q2c-pill">' + esc(q.label) + ' · ' + esc(qst(q.status)) + ' · ' + money(q.total_minor, q.currency) + '</span>' : '') + '</summary><div class="q2c-body">';
    // 084 messages and clarification
    var msgs = r.messages || [];
    h += '<div class="q2c-section"><h3>Clarification and negotiation</h3>' + (msgs.length ? '<ul class="q2c-msgs">' + msgs.map(function (m) {
      var who = m.side === 'company' ? qt('Company', 'الشركة') : 'OMSAZE', kind = Q2C_LANG === 'ar' ? (KIND_AR[m.kind] || m.kind) : ({ question: 'question', answer: 'answer', counteroffer: 'counteroffer', counter_reply: 'reply', note: 'note' }[m.kind] || m.kind);
      var prop = m.proposal ? '<br>' + qt('Proposed (rev ', 'المقترح (مراجعة ') + m.proposal.revision + qt('): ', '): ') + Object.keys(m.proposal.lines || {}).map(function (k) { return esc(k) + ' ' + money(m.proposal.lines[k], m.proposal.currency); }).join(', ') : '';
      return '<li class="' + m.side + '"><small>' + who + ' ' + kind + ' · ' + esc(String(m.created_at).slice(0, 16).replace('T', ' ')) + '</small>' + esc(m.body) + prop + '</li>';
    }).join('') + '</ul>' : '<p class="q2c-note">No messages.</p>');
    var can = ['new', 'in_process', 'clarification'].indexOf(r.status) >= 0;
    h += '<div class="q2c-actions">' + (can ? '<button class="btn btn-line btn-sm" data-act="ask">Ask the company a question</button>' : '') + '</div></div>';
    // 085/087/088 quotation
    h += '<div class="q2c-section"><h3>Quotation</h3>';
    if (!q) h += can && !r.open_questions ? '<div class="q2c-actions"><button class="btn btn-navy btn-sm" data-act="create">Create quotation</button></div>' : '<p class="q2c-note">' + (r.open_questions ? 'Quotation can be created after the company answers.' : 'No quotation.') + '</p>';
    else {
      h += '<p><strong>' + esc(q.label) + '</strong> · ' + esc(qst(q.status)) + qt(' · valid until ', ' · صالح حتى ') + day(q.valid_until) + qt(' · terms ', ' · شروط ') + q.payment_terms_days + qt(' days', ' أيام') + (q.fx ? ' · CBE ' + esc(q.fx.rate_kind) + ' ' + esc(q.fx.rate) + ' (' + day(q.fx.effective_at) + ')' : '') + '</p>' +
        '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">List</th><th class="r">Unit</th><th class="r">Disc.</th><th class="r">Amount</th></tr></thead><tbody>' +
        q.lines.map(function (l) { return '<tr><td>' + esc(l.name_en) + '</td><td class="r">' + l.quantity + '</td><td class="r">' + (l.list_unit_minor != null ? money(l.list_unit_minor, l.list_currency) : '-') + '</td><td class="r">' + money(l.unit_minor, q.currency) + '</td><td class="r">' + (Number(l.discount_percent) ? l.discount_percent + '%' : '-') + '</td><td class="r">' + money(l.line_total_minor, q.currency) + '</td></tr>'; }).join('') +
        '</tbody><tfoot><tr><th colspan="5" class="r">' + qt('Total (tax ', 'الإجمالي (ضريبة ') + q.tax_percent + qt('%)', '%)') + '</th><th class="r">' + money(q.total_minor, q.currency) + '</th></tr></tfoot></table></div><div class="q2c-actions">' +
        '<button class="btn btn-line btn-sm" data-act="pdfq" data-no="' + esc(q.quote_no) + '" data-rev="' + q.revision + '">Quotation PDF</button>' +
        (q.status === 'draft' ? '<button class="btn btn-navy btn-sm" data-act="send">Send to company</button>' : '') +
        (['draft', 'sent', 'countered', 'declined', 'expired', 'withdrawn'].indexOf(q.status) >= 0 && r.status !== 'approved' ? '<button class="btn btn-line btn-sm" data-act="revise">New revision</button>' : '') +
        (q.status === 'countered' ? '<button class="btn btn-navy btn-sm" data-act="counterAccept">Accept counteroffer (new revision)</button><button class="btn btn-line btn-sm" data-act="counterReject">Reject counteroffer</button>' : '') +
        (['draft', 'sent', 'countered'].indexOf(q.status) >= 0 ? '<button class="btn btn-line btn-sm" data-act="withdraw">Withdraw</button>' : '') + '</div>';
    }
    h += '</div>';
    // 091/092 POs
    var pos = r.purchase_orders || [];
    if (q && q.status === 'accepted') {
      h += '<div class="q2c-section"><h3>Purchase orders</h3>' + (pos.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>PO</th><th>Date</th><th class="r">Amount</th><th>Checks</th><th>Status</th><th></th></tr></thead><tbody>' + pos.map(function (p) {
        var fails = Object.keys(p.checks || {}).filter(function (k) { return p.checks[k] === false; });
        return '<tr><td>' + esc(p.po_number) + '</td><td>' + day(p.po_date) + '</td><td class="r">' + money(p.amount_minor, p.currency) + '</td><td>' + (fails.length ? '<span class="q2c-pill bad">' + esc(fails.join(', ')) + '</span>' : '<span class="q2c-pill ok">all passed</span>') + '</td><td>' + esc(p.status) + (p.review_note ? '<br><small>' + esc(p.review_note) + '</small>' : '') + '</td><td><div class="q2c-actions"><button class="btn btn-line btn-sm" data-act="poFile" data-po="' + p.id + '">Open file</button>' +
          (p.status === 'submitted' ? '<button class="btn btn-navy btn-sm" data-act="poApprove" data-po="' + p.id + '" data-fails="' + fails.length + '">Approve</button><button class="btn btn-line btn-sm" data-act="poReject" data-po="' + p.id + '">Reject</button>' : '') + '</div></td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="q2c-note">Waiting for the company to upload its purchase order.</p>') + '</div>';
    }
    // 093/094 invoices + payments
    var invs = r.invoices || [];
    if (q && q.status === 'accepted') {
      h += '<div class="q2c-section"><h3>Invoice and payments</h3>' + (invs.filter(function (i) { return i.status !== 'void'; }).length ? '' : '<div class="q2c-actions"><button class="btn btn-navy btn-sm" data-act="invoice" data-haspo="' + (pos.some(function (p) { return p.status === 'approved'; }) ? 1 : 0) + '">Issue invoice</button></div>') +
        (invs.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Invoice</th><th>Due</th><th class="r">Total</th><th class="r">Paid</th><th>Status</th><th></th></tr></thead><tbody>' + invs.map(function (i) {
          return '<tr><td>' + esc(i.invoice_no) + '</td><td>' + day(i.due_date) + '</td><td class="r">' + money(i.total_minor, i.currency) + '</td><td class="r">' + money(i.paid_minor, i.currency) + '</td><td>' + esc(invSt(i.status)) + '</td><td><div class="q2c-actions"><button class="btn btn-line btn-sm" data-act="pdfi" data-no="' + esc(i.invoice_no) + '">Invoice PDF</button>' +
            (i.status === 'issued' || i.status === 'partially_paid' ? '<button class="btn btn-navy btn-sm" data-act="pay" data-no="' + esc(i.invoice_no) + '" data-cur="' + esc(i.currency) + '" data-due="' + (i.total_minor - i.paid_minor) + '">Record payment</button>' : '') +
            (i.status === 'issued' ? '<button class="btn btn-line btn-sm" data-act="void" data-no="' + esc(i.invoice_no) + '">Void</button>' : '') + '</div></td></tr>';
        }).join('') + '</tbody></table></div>' : '') + '</div>';
    }
    return h + '</div></details>';
  }
  var DSTAT = { queued: ['Queued', ''], sending: ['Sending', ''], sent: ['Sent', 'ok'], failed: ['Will retry', 'warn'], dead: ['Gave up', 'bad'], cancelled: ['Cancelled', ''], pending: ['Pending', ''] };
  // ---- OMS-DEV-098 reconciliation: bank statement lines, checks R1..R9, sign-off, export for an external ERP
  var RTO = new Date().toISOString().slice(0, 10), RFROM = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  var RCODE = { R1: 'Paid amount differs from payments', R2: 'Status does not follow amounts', R3: 'Payment not in the ERP', R4: 'Invoice not in the ERP',
    R5: 'Transfer not on the bank statement', R6: 'Bank credit not linked', R7: 'Paymob refund needed', R8: 'Paymob paid, not booked', R9: 'Paid, balance not opened' };
  function recon() {
    var x = D.recon;
    if (!x) return '<p class="empty">Reconciliation is not available yet (database change 202611300022 not applied).</p>';
    var rep = x.report || {}, sum = rep.summary || {}, ov = x.overview || {}, ex = rep.exceptions || [];
    var h = '<div class="q2c-section"><form class="q2c-actions" id="reconPeriod"><label>From <input type="date" name="f" value="' + esc(RFROM) + '"></label><label>To <input type="date" name="t" value="' + esc(RTO) + '"></label>' +
      '<button class="btn btn-line btn-sm">Check period</button><button type="button" class="btn btn-line btn-sm" data-act="bankAdd">Add bank statement lines</button>' +
      '<button type="button" class="btn btn-navy btn-sm" data-act="signOff">Sign off period</button></form>' +
      '<p>' + qt('ERP destination: ', 'وجهة ERP: ') + '<strong>' + esc(Q2C_LANG === 'ar' ? (sum.erp_mode === 'webhook' ? 'ERP خارجي' : sum.erp_mode === 'off' ? 'متوقف' : 'سجلات OMSAZE الداخلية') : (sum.erp_mode === 'webhook' ? 'external ERP' : sum.erp_mode === 'off' ? 'off' : 'internal OMSAZE records')) + '</strong>' + qt(' · Bank lines matched ', ' · بنود بنكية مطابقة ') + ((sum.bank_lines || {}).matched || 0) + qt(', unmatched ', '، غير مطابقة ') + ((sum.bank_lines || {}).unmatched || 0) + qt(', ignored ', '، متجاهَلة ') + ((sum.bank_lines || {}).ignored || 0) + qt(' · Paymob paid ', ' · Paymob مدفوع ') + ((sum.paymob || {}).paid || 0) + qt(', to refund ', '، يلزم استرداده ') + ((sum.paymob || {}).needs_refund || 0) + '</p></div>';
    h += '<h3>' + (ex.length ? (Q2C_LANG === 'ar' ? (ex.length === 1 ? 'استثناء واحد يجب حله' : ex.length + ' استثناءات يجب حلها') : ex.length + ' exception' + (ex.length > 1 ? 's' : '') + ' to resolve') : qt('No exceptions in this period', 'لا توجد استثناءات في هذه الفترة')) + '</h3>' + (ex.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Check</th><th>Document</th><th>Detail</th><th>What to do</th><th></th></tr></thead><tbody>' + ex.map(function (e) {
      var bank = /^BANK-(\d+)$/.exec(e.doc || '');
      return '<tr><td><span class="q2c-pill warn">' + esc(e.code) + '</span> ' + esc(rcode(e.code)) + '</td><td>' + esc(e.doc) + '</td><td>' + esc(e.detail) + '</td><td>' + esc(e.action) + '</td><td>' +
        (bank ? '<button class="linkbtn" data-act="bankMatch" data-line="' + bank[1] + '">Match</button> · <button class="linkbtn" data-act="bankIgnore" data-line="' + bank[1] + '">Ignore</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '');
    var bl = ov.bank_lines || [];
    h += '<h3>Bank statement lines</h3>' + (bl.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Date</th><th>Reference</th><th class="r">Amount</th><th>Status</th><th>Rule / note</th><th></th></tr></thead><tbody>' + bl.slice(0, 60).map(function (l) {
      return '<tr><td>' + day(l.value_date) + '</td><td>' + esc(l.bank_ref) + (l.description ? '<br><small>' + esc(l.description) + '</small>' : '') + '</td><td class="r">' + money(l.amount_minor, l.currency) + '</td><td>' + esc(l.status) +
        '</td><td>' + esc(l.match_rule || l.note || '') + '</td><td>' + (l.status !== 'unmatched' ? '<button class="linkbtn" data-act="bankUnmatch" data-line="' + l.id + '">Undo</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="empty">No bank statement lines yet.</p>');
    var runs = ov.runs || [];
    h += '<h3>Signed-off periods</h3>' + (runs.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Period</th><th class="r">Exceptions</th><th>By / when</th><th>Note</th><th></th></tr></thead><tbody>' + runs.map(function (r) {
      return '<tr><td>' + day(r.from) + qt(' to ', ' إلى ') + day(r.to) + '</td><td class="r">' + r.exceptions + '</td><td>' + esc(r.by) + '<br><small>' + esc(String(r.at).slice(0, 16).replace('T', ' ')) + '</small></td><td>' + esc(r.note || '') +
        '</td><td><button class="linkbtn" data-act="reconExport" data-run="' + r.id + '">Export (ERP v1 JSON)</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="empty">No period signed off yet.</p>');
    return h;
  }
  function parseLines(txt) {   // one line per credit: date, amount, currency, reference, description (comma or tab separated)
    return String(txt || '').split(/\r?\n/).map(function (r) { return r.trim(); }).filter(Boolean).map(function (r, i) {
      var c = r.split(/\t|,/).map(function (x) { return x.trim(); });
      if (c.length < 4) throw new Error(qt('Line ', 'السطر ') + (i + 1) + qt(': date, amount, currency, reference are required', ': التاريخ والمبلغ والعملة والمرجع مطلوبة'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c[0])) throw new Error(qt('Line ', 'السطر ') + (i + 1) + qt(': date must be YYYY-MM-DD', ': يجب أن يكون التاريخ بصيغة YYYY-MM-DD'));
      return { value_date: c[0], amount_minor: String(toMinor(c[1])), currency: c[2].toUpperCase(), bank_ref: c[3], description: c.slice(4).join(', ') || undefined };
    });
  }
  on('submit', function (e) {
    if (e.target.id !== 'reconPeriod') return;
    e.preventDefault(); RFROM = e.target.elements.f.value; RTO = e.target.elements.t.value; load();
  });
  on('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b || !D || !D.recon) return;
    var a = b.dataset.act, ov = D.recon.overview || {};
    if (a === 'bankAdd') ask('Add bank statement lines', '<p class="muted">Credits only, one per line: date, amount, currency, reference, description. Example: 2026-11-30, 870.00, USD, NBE-12345, Nile Co</p><label>Lines<textarea name="l" rows="6" required></textarea></label>',
      function (fd) { return call({ action: 'bankImport', lines: parseLines(fd.get('l')) }).then(function (x) { return x.added + qt(' line(s) added, ', ' سطر أُضيف، ') + x.duplicates_skipped + qt(' duplicate(s) skipped, ', ' مكرر تم تخطيه، ') + x.auto_matched + qt(' matched automatically.', ' طابق تلقائيًا.'); }); });
    if (a === 'bankMatch') ask('Match bank line to a payment', '<label>Bank transfer<select name="p" required>' + (ov.open_bank_transfers || []).map(function (p) { return '<option value="' + p.payment_id + '">' + esc(p.invoice_no + ' · ' + money(p.amount_minor, p.currency) + ' · ' + p.payment_ref + ' · ' + day(p.received_at)) + '</option>'; }).join('') + '</select></label>',
      function (fd) { return call({ action: 'bankMatch', line: Number(b.dataset.line), payment: Number(fd.get('p')) }).then(function () { return 'Matched.'; }); });
    if (a === 'bankIgnore') ask('Ignore this bank credit', '<label>Why it is not a customer payment<input name="n" minlength="5" maxlength="300" required></label>', function (fd) { return call({ action: 'bankIgnore', line: Number(b.dataset.line), note: fd.get('n') }).then(function () { return 'Bank line ignored.'; }); });
    if (a === 'bankUnmatch') ask('Undo the match', '<label>Reason<input name="n" minlength="5" maxlength="300" required></label>', function (fd) { return call({ action: 'bankUnmatch', line: Number(b.dataset.line), note: fd.get('n') }).then(function () { return 'Match undone.'; }); });
    if (a === 'signOff') ask(qt('Sign off ', 'اعتماد الفترة ') + RFROM + qt(' to ', ' إلى ') + RTO, '<p>' + ((D.recon.report || {}).exception_count || 0) + qt(' exception(s) open. With open exceptions a note of 10+ characters is required.', ' استثناء(ات) مفتوحة. مع وجود استثناءات مفتوحة يلزم ملاحظة من 10 أحرف فأكثر.') + '</p><label>Note<textarea name="n" rows="3" maxlength="1000"></textarea></label>',
      function (fd) { return call({ action: 'reconSignOff', from: RFROM, to: RTO, note: fd.get('n') || undefined }).then(function (x) { return qt('Period signed off (run ', 'تم اعتماد الفترة (تشغيل ') + x.run_id + qt(').', ').'); }); });
    if (a === 'reconExport') call({ action: 'reconExport', run: Number(b.dataset.run) }).then(function (x) {
      var u = URL.createObjectURL(new Blob([JSON.stringify(x, null, 2)], { type: 'application/json' })), l = document.createElement('a'); l.href = u; l.download = 'OMSAZE-reconciliation-' + b.dataset.run + '.json'; l.click(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
    }).catch(function (er) { alertMsg(er); });
  });
  function delivery(only) {   // only: undefined = all, 'emails' = settings + emails, 'erp' = ERP destination + ERP messages
    var x = D.delivery;
    if (!x) return '<p class="empty">Email and ERP delivery is not available yet (database change 202611300012 not applied).</p>';
    var s = x.settings || {}, when = function (t) { return t ? esc(String(t).slice(0, 16).replace('T', ' ')) : '-'; };
    var erp = s.erp_mode === 'webhook' ? qt('External ERP at ', 'ERP خارجي على ') + esc(s.erp_url) + ' (' + (s.erp_auth === 'bearer' ? qt('bearer token', 'رمز Bearer') : qt('HMAC signature', 'توقيع HMAC')) + qt(', secret ', '، السر ') + esc(s.erp_secret_name) + ')' : s.erp_mode === 'off' ? qt('Off: ERP messages are held', 'متوقف: رسائل ERP محجوزة') : qt('Internal: posted to the OMSAZE customer, request and seat records', 'داخلي: تُرحَّل إلى سجلات العميل والطلب والمقاعد في OMSAZE');
    var h = '<div class="q2c-section"><p>Emails: <strong>' + (s.email_enabled ? 'on' : 'off (held)') + '</strong>' + (s.email_reply_to ? ' · reply-to ' + esc(s.email_reply_to) : '') +
      (s.email_bcc ? ' · copy to ' + esc(s.email_bcc) : '') + '<br>ERP destination: <strong>' + erp + '</strong></p>' +
      '<div class="q2c-actions"><button class="btn btn-line btn-sm" data-act="settings">Change settings</button><button class="btn btn-navy btn-sm" data-act="deliverNow">Send due items now</button></div></div>';
    var em = x.email_items || [], er = x.erp_items || [];
    if (only === 'erp') h = '<div class="q2c-section"><p>ERP destination: <strong>' + erp + '</strong></p><div class="q2c-actions"><button class="btn btn-navy btn-sm" data-act="deliverNow">Send due items now</button> <a href="#settings/delivery">Change settings</a></div></div>';
    if (only !== 'erp') h += '<h3>Emails (quotations, invoices, request acknowledgments, payment confirmations)</h3>' + (em.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Document</th><th>To</th><th>Status</th><th class="r">Tries</th><th>Next try / sent</th><th>Last error</th><th></th></tr></thead><tbody>' + em.map(function (e) {
      return '<tr><td>' + esc(e.doc_no) + '</td><td>' + esc(e.to_email) + '</td><td>' + pill(DSTAT, e.status, DSTAT_AR) + '</td><td class="r">' + e.attempts + '</td><td>' + (e.status === 'sent' ? when(e.sent_at) : e.status === 'failed' ? when(e.next_attempt_at) : '-') +
        '</td><td>' + esc(e.last_error || '') + '</td><td>' + (['dead', 'failed', 'sent', 'cancelled'].indexOf(e.status) >= 0 ? '<button class="linkbtn" data-act="emailRequeue" data-id="' + e.id + '" data-to="' + esc(e.to_email) + '">' + (e.status === 'sent' ? 'Send again' : 'Retry') + '</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="empty">No emails yet. Sending a quotation or issuing an invoice queues one.</p>');
    if (only !== 'emails') h += '<h3>ERP messages</h3>' + (er.length ? '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Message</th><th>Destination</th><th>Status</th><th class="r">Tries</th><th>ERP reference</th><th>Last error</th><th></th></tr></thead><tbody>' + er.map(function (e) {
      return '<tr><td>' + esc(e.kind + ' ' + e.doc_no) + '</td><td>' + esc(e.destination || '-') + '</td><td>' + pill(DSTAT, e.status, DSTAT_AR) + '</td><td class="r">' + e.attempts + '</td><td>' + esc(e.erp_ref || '-') + '</td><td>' + esc(e.last_error || '') +
        '</td><td>' + (['dead', 'failed'].indexOf(e.status) >= 0 ? '<button class="linkbtn" data-act="erpRequeue" data-id="' + e.id + '">Retry</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="empty">No ERP messages yet. Issuing an invoice or recording a payment queues one.</p>');
    return h;
  }
  function collections() {
    var inv = (D.collections && D.collections.invoices) || [];
    if (!inv.length) return '<p class="empty">Nothing outstanding.</p>';
    var B = { current: 'Not due', '1_30': '1-30 days', '31_60': '31-60 days', '61_90': '61-90 days', '90_plus': '90+ days' };
    return '<div class="q2c-tablewrap"><table class="q2c-table"><thead><tr><th>Invoice</th><th>Company</th><th>Due</th><th>Age</th><th class="r">Outstanding</th><th>Last reminder</th><th>Last note</th><th></th></tr></thead><tbody>' + inv.map(function (i) {
      return '<tr><td>' + esc(i.invoice_no) + '</td><td>' + esc(i.company_name) + '</td><td>' + day(i.due_date) + '</td><td><span class="q2c-pill ' + (i.days_overdue > 30 ? 'bad' : i.days_overdue > 0 ? 'warn' : '') + '">' + (Q2C_LANG === 'ar' ? (B_AR[i.bucket] || B[i.bucket]) : B[i.bucket]) + '</span></td><td class="r">' + money(i.outstanding_minor, i.currency) + '</td><td>' + day(i.last_reminder_at) + '</td><td>' + (i.last_note ? esc(i.last_note.note) + (i.last_note.promised_date ? '<br><small>' + qt('promised ', 'وعد ') + day(i.last_note.promised_date) + '</small>' : '') : '-') + '</td><td><button class="btn btn-line btn-sm" data-act="note" data-no="' + esc(i.invoice_no) + '">Add note</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  // ---------- dialogs
  function ask(title, fields, submit) {
    dform.innerHTML = '<h2 id="q2cDlgTitle">' + esc(title) + '</h2>' + fields + '<p class="form-status" id="q2cDlgMsg" role="status"></p><div class="q2c-actions"><button class="btn btn-navy btn-sm" value="ok">Confirm</button><button class="btn btn-line btn-sm" value="cancel" formnovalidate>Cancel</button></div>';
    dlg.showModal();
    dform.onsubmit = function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      var m = document.getElementById('q2cDlgMsg'); m.textContent = qt('Working…', 'جارٍ العمل…'); m.className = 'form-status';
      Promise.resolve().then(function () { return submit(new FormData(dform)); }).then(function (note) { dlg.close(); load(note); })
        .catch(function (er) { m.textContent = er.message; m.className = 'form-status err'; });
    };
  }
  function toMinor(v) { var s = String(v || '').trim(); if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(qt('Enter an amount like 870 or 870.50', 'أدخل مبلغًا مثل 870 أو 870.50')); var p = s.split('.'); return Number(p[0]) * 100 + Number(((p[1] || '') + '00').slice(0, 2)); }
  function lineEditor(r, q) {
    var lines = q ? q.lines : null;
    return '<p class="q2c-note">' + qt('Leave unit price empty to use the list price in force for this company, converted at the CBE sell rate. Prices in ', 'اترك سعر الوحدة فارغًا لاستخدام سعر القائمة الساري لهذه الشركة، محوَّلًا بسعر بيع البنك المركزي. الأسعار بـ') + (q ? q.currency : qt('the quotation currency', 'عملة عرض السعر')) + '.</p><table class="q2c-table"><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Disc. %</th></tr></thead><tbody>' +
      (lines || []).map(function (l) { return '<tr><td>' + esc(l.name_en) + '</td><td><input name="qty_' + l.item_code + '" type="number" min="0" value="' + l.quantity + '"></td><td><input name="unit_' + l.item_code + '" inputmode="decimal" value="' + (l.unit_minor / 100).toFixed(2) + '"></td><td><input name="disc_' + l.item_code + '" type="number" min="0" max="100" step="0.01" value="' + Number(l.discount_percent) + '"></td></tr>'; }).join('') + '</tbody></table>';
  }
  function linesFrom(fd, q) {
    var out = {};
    (q ? q.lines : []).forEach(function (l) {
      var o = {}, qty = fd.get('qty_' + l.item_code), u = fd.get('unit_' + l.item_code), d = fd.get('disc_' + l.item_code);
      if (qty !== null && qty !== '') o.quantity = Number(qty);
      if (u !== null && String(u).trim() !== '') o.unit_minor = toMinor(u); else o.reprice = true;
      if (d !== null && d !== '') o.discount_percent = Number(d);
      out[l.item_code] = o;
    });
    return out;
  }
  function pdf(body) {
    return call(body).then(function (blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'OMSAZE-' + body.no + (body.revision ? '-R' + body.revision : '') + '.pdf'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); });
  }
  on('toggle', function (e) { var d = e.target; if (d.dataset && d.dataset.ref) OPEN[d.dataset.ref] = d.open; }, true);
  on('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var box = b.closest('[data-ref]'), ref = box && box.dataset.ref, r = (D.requests || []).filter(function (x) { return x.reference === ref; })[0], q = r && r.quotation, a = b.dataset.act;
    if (a === 'ask') ask(qt('Ask ', 'اسأل ') + r.company, '<label>Question<textarea name="q" rows="4" maxlength="4000" required></textarea></label>', function (fd) { return call({ action: 'ask', reference: ref, question: fd.get('q') }).then(function () { return 'Question sent. The request waits for the company answer.'; }); });
    if (a === 'create') ask(qt('Quotation for ', 'عرض سعر لـ ') + ref, '<label>Currency<select name="cur"><option>USD</option><option>EGP</option><option>SAR</option></select></label><label>Valid for (days)<input name="vd" type="number" min="1" max="180" value="30"></label><label>Payment terms (days)<input name="pt" type="number" min="0" max="180" value="30"></label><label>Notes<textarea name="n" rows="2" maxlength="2000"></textarea></label><p class="q2c-note">Lines are taken from the request at list price; adjust them with a revision before sending if needed.</p>',
      function (fd) { return call({ action: 'quoteCreate', reference: ref, currency: fd.get('cur'), valid_days: Number(fd.get('vd')), payment_terms_days: Number(fd.get('pt')), notes: fd.get('n') || undefined }).then(function (x) { return qt('Draft ', 'مسودة ') + x.label + qt(' created: ', ' أُنشئت: ') + money(x.total_minor, x.currency) + qt('. Review, then send.', '. راجعها، ثم أرسلها.'); }); });
    if (a === 'revise') ask(qt('New revision of ', 'مراجعة جديدة لـ ') + q.quote_no, lineEditor(r, q) + '<label>Reason for the revision<input name="why" maxlength="500" required></label><label>Valid for (days)<input name="vd" type="number" min="1" max="180" value="30"></label>',
      function (fd) { return call({ action: 'quoteRevise', quote_no: q.quote_no, reason: fd.get('why'), valid_days: Number(fd.get('vd')), lines: linesFrom(fd, q), reopen: ['declined', 'expired', 'withdrawn'].indexOf(q.status) >= 0 || undefined }).then(function (x) { return qt('Draft ', 'مسودة ') + x.label + qt(': ', ': ') + money(x.total_minor, x.currency) + '.'; }); });
    if (a === 'send') ask(qt('Send ', 'أرسل ') + q.label + qt(' to ', ' إلى ') + r.company + qt('?', '؟'), '<p>Total <strong>' + money(q.total_minor, q.currency) + '</strong>. After sending, this revision cannot be changed (a new revision is needed).</p>', function () { return call({ action: 'quoteSend', quote_no: q.quote_no }).then(function () { return q.label + qt(' sent.', ' أُرسل.'); }); });
    if (a === 'withdraw') ask(qt('Withdraw ', 'اسحب ') + q.label + qt('?', '؟'), '<label>Note<input name="n" maxlength="500"></label>', function (fd) { return call({ action: 'quoteWithdraw', quote_no: q.quote_no, note: fd.get('n') }).then(function () { return q.label + qt(' withdrawn.', ' سُحب.'); }); });
    if (a === 'counterAccept' || a === 'counterReject') ask((a === 'counterAccept' ? qt('Accept', 'اقبل') : qt('Reject', 'ارفض')) + qt(' the counteroffer on ', ' العرض المضاد على ') + q.label, '<label>Message to the company<textarea name="n" rows="2" maxlength="1000"></textarea></label>' + (a === 'counterAccept' ? '<p class="q2c-note">Creates a draft revision at the proposed prices. Send it to let the company accept.</p>' : ''),
      function (fd) { return call({ action: 'counterRespond', quote_no: q.quote_no, decision: a === 'counterAccept' ? 'accept' : 'reject', note: fd.get('n') }).then(function () { return a === 'counterAccept' ? 'New draft revision at the proposed prices.' : 'Counteroffer rejected; the sent quotation stands.'; }); });
    if (a === 'pdfq') pdf({ action: 'pdf', kind: 'quotation', no: b.dataset.no, revision: Number(b.dataset.rev) }).catch(function (er) { alertMsg(er); });
    if (a === 'pdfi') pdf({ action: 'pdf', kind: 'invoice', no: b.dataset.no }).catch(function (er) { alertMsg(er); });
    if (a === 'poFile') call({ action: 'poFile', po_id: Number(b.dataset.po) }).then(function (x) { window.open(x.url, '_blank', 'noopener'); }).catch(function (er) { alertMsg(er); });
    if (a === 'poApprove') ask('Approve purchase order', (Number(b.dataset.fails) ? '<p class="form-status err">Some automatic checks failed. Approving needs an override and a note.</p><label><span><input type="checkbox" name="ov"> Override the failed checks</span></label>' : '') + '<label>Note<input name="n" maxlength="1000"' + (Number(b.dataset.fails) ? ' required' : '') + '></label>',
      function (fd) { return call({ action: 'poReview', po_id: Number(b.dataset.po), decision: 'approve', note: fd.get('n'), override: fd.get('ov') === 'on' }).then(function () { return 'Purchase order approved. You can issue the invoice.'; }); });
    if (a === 'poReject') ask('Reject purchase order', '<label>Reason (sent to the company)<input name="n" maxlength="1000" required></label>', function (fd) { return call({ action: 'poReview', po_id: Number(b.dataset.po), decision: 'reject', note: fd.get('n') }).then(function () { return 'Purchase order rejected.'; }); });
    if (a === 'invoice') ask(qt('Issue invoice for ', 'إصدار فاتورة لـ ') + q.label, '<p>Amount: <strong>' + money(q.total_minor, q.currency) + '</strong> (the agreed, locked price). Due in ' + q.payment_terms_days + ' days.</p>' + (b.dataset.haspo === '1' ? '' : '<label>No approved PO. Why is none required?<input name="w" maxlength="500" required></label>'),
      function (fd) { return call({ action: 'invoiceIssue', quote_no: q.quote_no, po_waiver_note: fd.get('w') || undefined }).then(function (x) { return qt('Invoice ', 'الفاتورة ') + x.invoice_no + qt(' issued and queued for ERP.', ' أُصدرت وأُضيفت إلى قائمة ERP.'); }); });
    if (a === 'pay') ask(qt('Record payment on ', 'تسجيل دفعة على ') + b.dataset.no, '<p>Outstanding ' + money(b.dataset.due, b.dataset.cur) + '</p><label>' + qt('Amount (', 'المبلغ (') + esc(b.dataset.cur) + ')<input name="amt" inputmode="decimal" required value="' + (Number(b.dataset.due) / 100).toFixed(2) + '"></label><label>Method<select name="m"><option value="bank_transfer">Bank transfer</option><option value="paymob">Paymob</option><option value="cheque">Cheque</option><option value="cash">Cash</option><option value="other">Other</option></select></label><label>Bank or payment reference<input name="ref" maxlength="120" required></label><label>Received on<input name="at" type="date" required value="' + new Date().toISOString().slice(0, 10) + '"></label>',
      function (fd) { return call({ action: 'paymentRecord', invoice_no: b.dataset.no, amount_minor: toMinor(fd.get('amt')), method: fd.get('m'), payment_ref: fd.get('ref'), received_at: fd.get('at') + 'T12:00:00Z' }).then(function (x) { return x.duplicate ? qt('This payment reference was already recorded: nothing changed.', 'مرجع الدفعة هذا مسجَّل بالفعل: لم يتغير شيء.') : qt('Payment recorded. Invoice is ', 'تم تسجيل الدفعة. الفاتورة ') + x.status.replace('_', ' ') + (x.balance_opened ? qt('; the seat balance is open.', '؛ الرصيد مفتوح.') : '.'); }); });
    if (a === 'void') ask(qt('Void ', 'إلغاء ') + b.dataset.no, '<label>Reason<input name="r" maxlength="500" required></label>', function (fd) { return call({ action: 'invoiceVoid', invoice_no: b.dataset.no, reason: fd.get('r') }).then(function () { return b.dataset.no + qt(' voided.', ' أُلغيت.'); }); });
    if (a === 'note') ask(qt('Collection note on ', 'ملاحظة تحصيل على ') + b.dataset.no, '<label>Note<textarea name="n" rows="3" maxlength="2000" required></textarea></label><label>Promised payment date<input type="date" name="d"></label>', function (fd) { return call({ action: 'collectionNote', invoice_no: b.dataset.no, note: fd.get('n'), promised_date: fd.get('d') || undefined }).then(function () { return 'Note saved.'; }); });
  });
  on('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b || !D || !D.delivery) return;
    var a = b.dataset.act, s = D.delivery.settings || {};
    if (a === 'deliverNow') { b.disabled = true; call({ action: 'deliverNow' }).then(function (x) { load(qt('Emails: ', 'البريد: ') + x.email.sent + qt(' sent, ', ' أُرسل، ') + x.email.retry + qt(' will retry, ', ' سيُعاد، ') + x.email.dead + qt(' gave up. ERP (', ' توقّف. ERP (') + x.erp.mode + qt('): ', '): ') + x.erp.sent + qt(' delivered, ', ' تم تسليمه، ') + x.erp.retry + qt(' will retry, ', ' سيُعاد، ') + x.erp.dead + qt(' gave up.', ' توقّف.')); }).catch(function (er) { b.disabled = false; alertMsg(er); }); }
    if (a === 'emailRequeue') ask('Send this email again', '<label>Send to<input name="to" type="email" maxlength="200" value="' + esc(b.dataset.to) + '" required></label>', function (fd) { return call({ action: 'emailRequeue', id: Number(b.dataset.id), to_email: fd.get('to') }).then(function () { return 'Email queued. Press "Send due items now" or wait up to 15 minutes.'; }); });
    if (a === 'erpRequeue') ask('Send this ERP message again?', '<p>Use this after the ERP problem in the last error is fixed.</p>', function () { return call({ action: 'erpRequeue', id: Number(b.dataset.id) }).then(function () { return 'ERP message queued again.'; }); });
    if (a === 'settings') ask('Delivery settings',
      '<label><input type="checkbox" name="em"' + (s.email_enabled ? ' checked' : '') + '> Send quotation and invoice emails</label>' +
      '<label>Reply-to address (optional)<input type="email" name="rt" maxlength="200" value="' + esc(s.email_reply_to || '') + '"></label>' +
      '<label>Copy every email to (optional)<input type="email" name="bcc" maxlength="200" value="' + esc(s.email_bcc || '') + '"></label>' +
      '<label>ERP destination<select name="mode"><option value="internal"' + (s.erp_mode === 'internal' ? ' selected' : '') + '>Internal OMSAZE records</option><option value="webhook"' + (s.erp_mode === 'webhook' ? ' selected' : '') + '>External ERP (https)</option><option value="off"' + (s.erp_mode === 'off' ? ' selected' : '') + '>Off (hold messages)</option></select></label>' +
      '<label>External ERP address (https)<input name="url" maxlength="300" placeholder="https://erp.example.com/omsaze" value="' + esc(s.erp_url || '') + '"></label>' +
      '<label>ERP sign-in<select name="auth"><option value="hmac_sha256"' + (s.erp_auth !== 'bearer' ? ' selected' : '') + '>HMAC signature (recommended)</option><option value="bearer"' + (s.erp_auth === 'bearer' ? ' selected' : '') + '>Bearer token</option></select></label>' +
      '<label>Name of the Supabase secret holding the ERP key<input name="sec" maxlength="44" pattern="Q2C_[A-Z0-9_]{2,40}" value="' + esc(s.erp_secret_name || 'Q2C_ERP_SECRET') + '"></label>' +
      '<p class="muted">The key itself is never typed here. It is set once with CMC/deploy/OMS-Q2C-secrets.ps1.</p>',
      function (fd) { return call({ action: 'settingsSet', settings: { email_enabled: fd.get('em') === 'on', email_reply_to: fd.get('rt') || '', email_bcc: fd.get('bcc') || '',
        erp_mode: fd.get('mode'), erp_url: fd.get('url') || '', erp_auth: fd.get('auth'), erp_secret_name: fd.get('sec') } }).then(function () { return 'Delivery settings saved.'; }); });
  });
  function alertMsg(er) { var p = document.createElement('p'); p.className = 'form-status err'; p.textContent = er.message; app.prepend(p); }
  window.OmsQ2C = {
    mount: function (el, parts) {   // OMS-MND-261130-38: show only these parts in an admin sub-tab
      if (!el) return; app = el; PARTS = parts || null; startQ2cObserver();
      HANDLERS.forEach(function (h) { el.addEventListener(h[0], h[1], h[2]); });
      if (D) render(); load();
    },
    /* Dec 5 2026: called by admin.html's language switch (and by nothing else
       on the standalone page, which reads the saved setting at load). */
    setLang: function (l) {
      Q2C_LANG = l === 'ar' ? 'ar' : 'en';
      applyQ2cLang();
      if (GATE && app) { app.innerHTML = gateHtml(); return; }   /* re-render the gate only */
      if (D) render();
      applyQ2cWorkspace();
    }
  };
  if (app && !EMBED) { applyQ2cLang(); startQ2cObserver(); load(); }
})();
