/* OMS-MND-261125-06: OMSAZE admin analytics (owner only).
   Data comes from the Supabase edge function "admin-analytics" after a server-side sign-in
   (owner email + one-time code + passcode). Nothing is shown before the server accepts the sign-in. */
(function () {
  'use strict';
  var API = 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/admin-analytics';
  var TOKEN_KEY = 'omsaze-admin-analytics';
  var DEMO = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') && /[?&]demo\b/.test(location.search);

  var SECTIONS = [  /* service lines, kept for CRM > Service lines (OMS-MND-261130-38) */
    { id: 'overview', name: 'Overview' },
    { id: 'assessment', name: 'Assessment', live: true },
    { id: 'erp', name: 'SAP & ERP', page: 'sap-erp.html', interest: 'erp' },
    { id: 'managed', name: 'Managed Services', page: 'erp-support.html', interest: 'managed' },
    { id: 'advisory', name: 'Advisory', page: 'consulting.html', interest: 'advisory' },
    { id: 'academy', name: 'Academy', page: 'academy.html', interest: 'academy' },
    { id: 'labs', name: 'Digital Labs', page: 'digital-labs.html', interest: 'labs' },
    { id: 'engineering', name: 'Engineering', page: 'engineering.html', interest: 'engineering' },
    { id: 'insights', name: 'Insights', page: 'insights.html' },
    { id: 'enquiries', name: 'Contact enquiries', page: 'contact.html' }
  ];

  /* OMS-MND-261130-38 (ADMIN-112): admin organised into tabs and sub-tabs, English / Arabic.
     Every card, permission and server call is the same as before; only where it is shown changed. */
  var NAV = [
    { id: 'dashboards', en: 'Dashboards', ar: 'لوحات المتابعة', subs: [['overview', 'Overview', 'نظرة عامة'], ['analytics', 'Payments analytics', 'تحليل المدفوعات']] },
    { id: 'assessment', en: 'Assessment', ar: 'التقييمات', subs: [['questions', 'Question banks', 'بنوك الأسئلة'], ['settings', 'Exam settings', 'إعدادات الاختبار'], ['pricing', 'Pricing', 'التسعير'],
      ['promotions', 'Promotions', 'العروض'], ['payments', 'Payments', 'المدفوعات'], ['reports', 'Reports', 'التقارير'], ['certificates', 'Certificates', 'الشهادات']] },
    { id: 'crm', en: 'CRM', ar: 'إدارة العملاء', subs: [['enquiries', 'Contact enquiries', 'استفسارات التواصل'], ['lines', 'Service lines', 'خطوط الخدمات']] },
    { id: 'erp', en: 'ERP', ar: 'نظام ERP', subs: [['delivery', 'Delivery to ERP', 'الإرسال إلى ERP'], ['interface', 'External ERP interface', 'واجهة ERP الخارجية']] },
    { id: 'corporate', en: 'Corporate management', ar: 'إدارة الشركات', subs: [['companies', 'Companies', 'الشركات'], ['requests', 'Service requests', 'طلبات الخدمة'], ['q2c', 'Quotation to cash', 'من عرض السعر إلى التحصيل']] },
    { id: 'finance', en: 'Finance', ar: 'المالية', subs: [['collections', 'Collections', 'التحصيل'], ['reconciliation', 'Reconciliation', 'التسوية'], ['fx', 'Currency & CBE rates', 'العملات وأسعار البنك المركزي'], ['locks', 'Price locks', 'الأسعار المثبتة']] },
    { id: 'settings', en: 'System settings', ar: 'إعدادات النظام', subs: [['rules', 'Pricing rules', 'قواعد التسعير'], ['delivery', 'Email & ERP delivery', 'البريد والإرسال'], ['audit', 'Audit logs', 'سجلات التغييرات'], ['access', 'Access & language', 'الدخول واللغة']] }
  ];
  /* old links keep working */
  var LEGACY = { overview: 'dashboards/overview', assessment: 'dashboards/analytics', managed: 'crm/lines', advisory: 'crm/lines', academy: 'crm/lines', labs: 'crm/lines', engineering: 'crm/lines', insights: 'crm/lines', enquiries: 'crm/enquiries',
    'requests': 'corporate/requests', 'requests/all': 'corporate/requests', 'requests/q2c': 'corporate/q2c' };
  var INFO = {
    'dashboards/overview': ['One card per area. Click a card to open it.', 'بطاقة لكل مجال. اضغط على البطاقة لفتحه.'],
    'dashboards/analytics': ['Exam payments by period, status, country and age. Click any row, bar or slice to drill into its transactions.', 'مدفوعات الاختبارات حسب الفترة والحالة والدولة والعمر. اضغط على أي صف أو عمود لعرض معاملاته.'],
    'assessment/questions': ['The question banks behind each assessment.', 'بنوك الأسئلة الخاصة بكل اختبار.'],
    'assessment/settings': ['Candidate lengths and per-exam overrides. Nothing is saved until the exam-settings function is deployed.', 'أطوال مرشحة وتجاوزات خاصة بكل اختبار. لا يُحفظ شيء حتى تُنشر وظيفة exam-settings.'],
    'assessment/pricing': ['Individual, Corporate default and company prices with start dates, and the assessment price list in USD, EGP and SAR.', 'أسعار الأفراد والشركات (افتراضي) وكل شركة مع تاريخ البدء، وقائمة أسعار الاختبارات بالدولار والجنيه والريال.'],
    'assessment/promotions': ['Promotions with dates, limits and live balances.', 'العروض مع التواريخ والحدود والرصيد المتبقي.'],
    'assessment/payments': ['Every exam payment, with the period summary. Click a period to filter.', 'كل مدفوعات الاختبارات مع ملخص الفترات. اضغط على فترة للتصفية.'],
    'assessment/reports': ['One permanent record per submitted exam, for accreditation and university reports.', 'سجل دائم لكل اختبار مُسلَّم، لتقارير الاعتماد والجامعات.'],
    'assessment/certificates': ['Certificate status per result: valid (paid, verifiable by QR), revoked or not issued.', 'حالة الشهادة لكل نتيجة: سارية (مدفوعة ويمكن التحقق منها بالرمز)، ملغاة أو غير صادرة.'],
    'crm/enquiries': ['Contact form enquiries by service, month, budget and timeline.', 'استفسارات نموذج التواصل حسب الخدمة والشهر والميزانية والمدة.'],
    'crm/lines': ['What each service line will show once its data source exists.', 'ما سيظهر لكل خط خدمة عند توفر مصدر بياناته.'],
    'erp/delivery': ['Documents and payments sent to the ERP (internal OMSAZE records today), with retries and errors.', 'المستندات والمدفوعات المرسلة إلى نظام ERP (سجلات OMSAZE الداخلية حاليًا) مع إعادة المحاولة والأخطاء.'],
    'erp/interface': ['Prepared for a future external ERP. Not a dependency today.', 'مُعدة لنظام ERP خارجي مستقبلًا. ليست اعتمادًا حاليًا.'],
    'corporate/companies': ['Companies registered from the Corporate page: approve, set company prices, add seats, manage company admins.', 'الشركات المسجلة من صفحة الشركات: الاعتماد، أسعار الشركة، إضافة مقاعد، مديرو الشركة.'],
    'finance/collections': ['Outstanding corporate invoices by age, with collection notes and reminders.', 'فواتير الشركات المستحقة حسب العمر مع ملاحظات التحصيل والتذكيرات.'],
    'finance/reconciliation': ['Match bank statement lines and Paymob payments to invoices, resolve exceptions, sign off a period and export it.', 'مطابقة كشف البنك ومدفوعات Paymob مع الفواتير، حل الاستثناءات، اعتماد الفترة وتصديرها.'],
    'finance/fx': ['Official CBE exchange rates used for EGP conversion.', 'أسعار الصرف الرسمية من البنك المركزي المستخدمة في التحويل إلى الجنيه.'],
    'finance/locks': ['Prices locked at checkout or quotation, with their conversion evidence.', 'الأسعار المثبتة عند الدفع أو عرض السعر مع دليل التحويل.'],
    'corporate/requests': ['Every service request from every company: status, payment and balances.', 'كل طلبات الخدمة من كل الشركات: الحالة والدفع والأرصدة.'],
    'corporate/q2c': ['Clarify, quote, negotiate, lock the price, approve the PO, invoice and collect.', 'الاستيضاح، عرض السعر، التفاوض، تثبيت السعر، اعتماد أمر الشراء، الفاتورة والتحصيل.'],
    'settings/rules': ['Pricing and promotion rules.', 'قواعد التسعير والعروض.'],
    'settings/delivery': ['Email sending and ERP destination for quotations, invoices, acknowledgments and payment confirmations.', 'إرسال البريد ووجهة ERP لعروض الأسعار والفواتير والإشعارات وتأكيدات الدفع.'],
    'settings/audit': ['Audit logs for pricing and for quotation to cash.', 'سجلات التغييرات للتسعير ومن عرض السعر إلى التحصيل.'],
    'settings/access': ['Owner-only sign-in (email code and passcode, 30-minute session) and the admin language.', 'دخول المالك فقط (رمز بالبريد وكلمة مرور، جلسة 30 دقيقة) ولغة لوحة الإدارة.']
  };
  var LANG = 'en';
  try { LANG = localStorage.getItem('omsaze-language') === 'ar' ? 'ar' : 'en'; } catch (e) { /* private mode */ }
  function tr(en, ar) { return LANG === 'ar' ? ar : en; }
  /* Dec 5 2026: login-screen and admin-chrome Arabic (owner-given, words
     only). Applied by applyLoginLang() to the static header, login card,
     admin nav links and transaction dialog — the same dictionary + walker
     pattern as the public site (site.js translate), with originals kept
     in WeakMaps so English mode restores exactly. The dashboard itself
     keeps its own tr() pairs; dynamic login messages are not in this
     list (the owner supplies their Arabic separately). */
  var LOGIN_TR = {
    'Skip to content': 'انتقل إلى المحتوى',
    '← Back to website': '← العودة إلى الموقع',
    'Admin': 'الإدارة',
    'Sign out': 'تسجيل الخروج',
    'Owner area': 'منطقة المالك',
    'Admin sign-in': 'تسجيل دخول الإدارة',
    'Two quick steps. Only the owner can open this page.': 'خطوتان سريعتان. المالك وحده يستطيع فتح هذه الصفحة.',
    'Sign-in steps': 'خطوات تسجيل الدخول',
    'Email': 'البريد الإلكتروني',
    'Code and passcode': 'الرمز ورمز المرور',
    'Step 1 of 2: enter your owner email': 'الخطوة 1 من 2: أدخل بريد المالك الإلكتروني',
    'Owner email': 'بريد المالك الإلكتروني',
    'Send code': 'إرسال الرمز',
    'Step 2 of 2: enter the code from the email': 'الخطوة 2 من 2: أدخل الرمز الذي وصلك بالبريد',
    'and your passcode': 'ورمز المرور',
    'Code from the email': 'الرمز الوارد في البريد',
    'Passcode': 'رمز المرور',
    'Sign in': 'تسجيل الدخول',
    'Send a new code': 'إرسال رمز جديد',
    'Use another email': 'استخدام بريد آخر',
    'Sections': 'الأقسام',
    'Admin sections': 'أقسام الإدارة',
    'Quotation to cash (full page) →': 'من عرض السعر إلى التحصيل (صفحة كاملة) ←',
    'Transaction': 'المعاملة',
    'Close': 'إغلاق'
  };
// ADMIN_TR — workspace dictionary for the admin.js walker (dec 5 2026 bank batch).
// Keys are TRIMMED English text-node strings (or whole aria-label/title/placeholder
// values). The walker looks up the trimmed node text, replaces it in Arabic mode,
// and restores the WeakMap original in English mode, preserving the node's own
// leading/trailing whitespace. Product names stay Latin (MindProof, Digital Labs,
// SAP Activate, SAP FI/CO, OMSAZE, MRS, Paymob, CBE, EGP/USD/SAR, exam names).
// LOGIN_TR (login chrome) is consulted by the same walker as a fallback.
var ADMIN_TR = {
  // Service-line names (SECTIONS[].name, overview cards + placeholders)
  'Overview': 'نظرة عامة',
  'Assessment': 'التقييم',
  'Managed Services': 'الخدمات المدارة',
  'Advisory': 'الاستشارات',
  'Academy': 'الأكاديمية',
  'Engineering': 'الهندسة',
  'Insights': 'الرؤى',
  'Contact enquiries': 'استفسارات التواصل',
  // Bank-readiness nav entry under the Assessment group (also rendered via tr() in route())
  'Question-bank readiness': 'جاهزية بنك الأسئلة',
  // PLANNED (what each service line will show)
  'Enquiries for SAP & ERP from the contact form, by month, country, budget and timeline': 'استفسارات SAP وERP من نموذج التواصل، حسب الشهر والبلد والميزانية والمدة',
  'Page visits and where visitors come from': 'زيارات الصفحة ومصدر الزوار',
  'Enquiry to proposal to signed project pipeline': 'مسار الاستفسار إلى العرض إلى المشروع الموقّع',
  'Managed Services enquiries by month, budget and timeline': 'استفسارات الخدمات المدارة حسب الشهر والميزانية والمدة',
  'Support plan sign-ups and renewals once support is sold online': 'اشتراكات خطط الدعم وتجديداتها عند بيع الدعم عبر الإنترنت',
  'Page visits': 'زيارات الصفحة',
  'Advisory enquiries by month, budget and timeline': 'استفسارات الاستشارات حسب الشهر والميزانية والمدة',
  'Page visits and most read insight articles that lead to an enquiry': 'زيارات الصفحة والمقالات الأكثر قراءة التي تؤدي إلى استفسار',
  'Academy enquiries and course interest': 'استفسارات الأكاديمية والاهتمام بالدورات',
  'Enrolments, seats and course payments once the Academy takes bookings online': 'التسجيلات والمقاعد ومدفوعات الدورات عند بدء الحجز عبر الإنترنت',
  'Digital Labs enquiries by company size, business process and preferred method': 'استفسارات Digital Labs حسب حجم الشركة والعملية التجارية والطريقة المفضلة',
  'Engineering enquiries by month, budget and timeline': 'استفسارات الهندسة حسب الشهر والميزانية والمدة',
  'Reads per article, time on page and country': 'قراءات كل مقال والوقت في الصفحة والبلد',
  'Articles that lead to a contact enquiry': 'المقالات التي تؤدي إلى استفسار تواصل',
  'All contact form enquiries by service (Advisory, SAP & ERP, Managed Services, Academy, Digital Labs, Engineering, Assessment, General)': 'كل استفسارات نموذج التواصل حسب الخدمة (الاستشارات، SAP وERP، الخدمات المدارة، الأكاديمية، Digital Labs، الهندسة، التقييم، عام)',
  'By month, budget band and timeline': 'حسب الشهر وشريحة الميزانية والمدة',
  'Reply time against the 2 working days promise': 'وقت الرد مقابل وعد يومَي العمل',
  // NEEDS
  'Needs privacy-friendly page visit tracking on the corporate site (a separate change, with a privacy notice update).': 'يحتاج إلى تتبع زيارات الصفحات مع احترام الخصوصية في موقع الشركة (تغيير منفصل، مع تحديث إشعار الخصوصية).',
  'Needs the contact form to save each enquiry in the database as well as emailing it (a separate change). Today enquiries only go to email, so there is nothing to count yet.': 'يحتاج إلى حفظ كل استفسار في قاعدة البيانات إضافة إلى إرساله بالبريد (تغيير منفصل). حاليًا تصل الاستفسارات بالبريد فقط، فلا يوجد ما يُحصى بعد.',
  // STATUS + STATUS_HELP (whole-node sites: pills, legend, headers)
  'Paid': 'مدفوع',
  'Refunded': 'مسترد',
  'Rejected': 'مرفوض',
  'Not completed': 'غير مكتمل',
  // Age bands / weekdays / months / periods
  'Under 18': 'أقل من 18',
  'Unknown': 'غير معروف',
  'Sun': 'الأحد', 'Mon': 'الاثنين', 'Tue': 'الثلاثاء', 'Wed': 'الأربعاء', 'Thu': 'الخميس', 'Fri': 'الجمعة', 'Sat': 'السبت',
  'Jan': 'يناير', 'Feb': 'فبراير', 'Mar': 'مارس', 'Apr': 'أبريل', 'May': 'مايو', 'Jun': 'يونيو',
  'Jul': 'يوليو', 'Aug': 'أغسطس', 'Sep': 'سبتمبر', 'Oct': 'أكتوبر', 'Nov': 'نوفمبر', 'Dec': 'ديسمبر',
  'Today': 'اليوم', 'This week': 'هذا الأسبوع', 'This month': 'هذا الشهر',
  'Year to date': 'منذ بداية السنة', 'Since launch': 'منذ الإطلاق',
  // DIM_NAMES (whole-node sites: COLS headers, dt labels)
  'Status': 'الحالة', 'Country': 'البلد', 'Age': 'العمر', 'Exam': 'الاختبار',
  'Hour': 'الساعة', 'Day': 'اليوم', 'Date': 'التاريخ', 'Language': 'اللغة',
  // measureName
  'Paid revenue': 'الإيرادات المدفوعة',
  'Paid payments': 'المدفوعات',
  'All transactions': 'كل المعاملات',
  'Arabic': 'العربية', 'English': 'الإنجليزية',
  // envNote / placeholders
  'Test data.': 'بيانات تجريبية.',
  'What this section will show': 'ما الذي سيعرضه هذا القسم',
  'What it needs': 'ما الذي يحتاجه',
  'Ready, no data yet': 'جاهز، لا توجد بيانات بعد',
  // Assessment filters
  'Measure': 'المقياس', 'Currency': 'العملة', 'Time zone': 'المنطقة الزمنية',
  // KPI labels / subs
  'Average ticket': 'متوسط قيمة الدفعة',
  'Checkout success': 'نجاح الدفع',
  'Per paid payment': 'لكل دفعة مدفوعة',
  'Declined, failed or voided': 'مرفوض أو فاشل أو ملغى',
  'Since the first payment': 'منذ أول دفعة',
  'New vs previous period': 'جديد مقارنة بالفترة السابقة',
  'Same as previous period': 'كما في الفترة السابقة',
  // Card titles / subs
  'Period summary': 'ملخص الفترات',
  'Click a period to see its transactions': 'اضغط على فترة لعرض معاملاتها',
  'By status': 'حسب الحالة',
  'All transactions in the period': 'كل المعاملات في الفترة',
  'By country': 'حسب البلد',
  'By age': 'حسب العمر',
  'By exam': 'حسب الاختبار',
  'Checkout funnel': 'مسار الدفع',
  'Exams started to payment in the period': 'من بدء الاختبار إلى الدفع في الفترة',
  'Hour of day': 'ساعة اليوم',
  'Day of week': 'يوم الأسبوع',
  'Worked out from the data in view': 'مستخلصة من البيانات المعروضة',
  'Visitors by country': 'الزوار حسب البلد',
  'MindProof site visits in the period': 'زيارات موقع MindProof في الفترة',
  'Transactions': 'المعاملات',
  'Every transaction behind the numbers above': 'كل معاملة وراء الأرقام أعلاه',
  'Prices': 'الأسعار',
  'One table for Individual and Corporate prices. Type a new price, tick Activate, optionally pick a start date, and Apply: the new price starts then, the old price closes at the same moment and stays in the history.': 'جدول واحد لأسعار الأفراد والشركات. اكتب سعرًا جديدًا، وعلّم «تفعيل»، واختر تاريخ بدء إن أردت، ثم اضغط «تطبيق»: يبدأ السعر الجديد حينها، ويُغلق السعر القديم في اللحظة نفسها ويبقى في السجل.',
  'Exam settings': 'إعدادات الاختبار',
  'Candidate lengths and per-exam overrides. Nothing is saved until the exam-settings function is deployed.': 'أطوال مرشحة وتجاوزات خاصة بكل اختبار. لا يُحفظ شيء حتى تُنشر وظيفة exam-settings.',
  'Corporate accounts': 'حسابات الشركات',
  'Companies registered from the Corporate page. Approve a company, set its own price per exam and add seats to its balance.': 'الشركات المسجلة من صفحة الشركات. اعتمد الشركة، وحدد سعرها لكل اختبار، وأضف مقاعد إلى رصيدها.',
  'Service requests': 'طلبات الخدمة',
  'Every service request from every company: follow its status, payment and balances. Hover a balance to see what it means. Click a request to open its page.': 'كل طلبات الخدمة من كل الشركات: تابع حالتها ودفعها وأرصدتها. مرّر فوق الرصيد لمعرفة معناه. اضغط على طلب لفتح صفحته.',
  'Certificates': 'الشهادات',
  'Results register': 'سجل النتائج',
  'Certificate column: valid (paid, QR verifiable, with its code), revoked or not issued. Search by certificate code.': 'عمود الشهادة: سارية (مدفوعة ويمكن التحقق منها بالرمز مع رمزها) أو ملغاة أو غير صادرة. ابحث برمز الشهادة.',
  'One permanent record per submitted exam, for accreditation and university reports. Follows the period above.': 'سجل دائم لكل اختبار مُسلَّم، لتقارير الاعتماد والجامعات. يتبع الفترة أعلاه.',
  // chips / period table / status block / funnel
  'Active drill-down filters': 'مرشحات التنقيب النشطة',
  'Clear all': 'مسح الكل',
  'Period': 'الفترة',
  'Paid amount': 'المبلغ المدفوع',
  'Avg ticket': 'متوسط الدفعة',
  'All': 'الكل',
  'View transactions ›': 'عرض المعاملات ‹',
  'No transactions in this period.': 'لا توجد معاملات في هذه الفترة.',
  'Status split': 'تقسيم الحالات',
  'Exams started': 'الاختبارات التي بدأت',
  'Exams submitted': 'الاختبارات المُسلَّمة',
  'Checkouts opened': 'عمليات الدفع المفتوحة',
  'Exams are counted when started; payments when the checkout opened. One exam can lead to more than one checkout attempt.': 'تُحصى الاختبارات عند بدئها؛ والمدفوعات عند فتح صفحة الدفع. قد يؤدي اختبار واحد إلى أكثر من محاولة دفع.',
  // insights (whole-sentence sites)
  'No transactions in this period yet. Try a longer period, such as Since launch.': 'لا توجد معاملات في هذه الفترة بعد. جرّب فترة أطول، مثل «منذ الإطلاق».',
  'No refunds in this period.': 'لا توجد استردادات في هذه الفترة.',
  // charts
  'No data for this view.': 'لا توجد بيانات لهذا العرض.',
  'Nothing in this period yet.': 'لا شيء في هذه الفترة بعد.',
  'Today by hour': 'اليوم حسب الساعة',
  'Year to date by month': 'منذ بداية السنة حسب الشهر',
  'This week by day': 'هذا الأسبوع حسب اليوم',
  'This month by day': 'هذا الشهر حسب اليوم',
  'By hour of day': 'حسب ساعة اليوم',
  // transactions
  'Search name, email, country, order number': 'ابحث بالاسم أو البريد أو البلد أو رقم الطلب',
  'Search transactions': 'بحث في المعاملات',
  'Download CSV': 'تنزيل CSV',
  'Show more': 'عرض المزيد',
  'No transactions match this view.': 'لا توجد معاملات تطابق هذا العرض.',
  'When': 'متى',
  'Amount': 'المبلغ',
  'Name': 'الاسم',
  'Order': 'الطلب',
  // openTxn field labels
  'Amount (EGP)': 'المبلغ (بالجنيه)',
  'Amount (USD)': 'المبلغ (بالدولار)',
  'FX rate': 'سعر الصرف',
  'Status date': 'تاريخ الحالة',
  'Checkout opened': 'فُتحت صفحة الدفع',
  'Candidate': 'المرشح',
  'City': 'المدينة',
  'Age at payment': 'العمر عند الدفع',
  'Exam language': 'لغة الاختبار',
  'Exam submitted': 'تم تسليم الاختبار',
  'Yes': 'نعم', 'No': 'لا',
  'Report emailed': 'أُرسل التقرير بالبريد',
  'Not recorded': 'غير مسجل',
  'Paymob order': 'طلب Paymob',
  'Paymob transaction': 'معاملة Paymob',
  'Payment ID': 'معرّف الدفعة',
  'Source': 'المصدر',
  // prices
  'Prices are not available yet. They appear once the database change and the admin-analytics update are deployed.': 'الأسعار غير متاحة بعد. تظهر بعد تطبيق تغيير قاعدة البيانات وتحديث admin-analytics.',
  'Type': 'النوع',
  'Company': 'الشركة',
  'Individual': 'أفراد',
  'Corporate': 'شركات',
  'All companies (only those with a company price)': 'كل الشركات (التي لها سعر خاص فقط)',
  'No companies yet': 'لا توجد شركات بعد',
  'Pick a company to see or set its price for every exam. A company without its own price pays the Individual price. Exams not ready yet show $0.00 (display only; they cannot be bought).': 'اختر شركة لعرض سعرها أو تحديده لكل اختبار. الشركة التي ليس لها سعر خاص تدفع سعر الأفراد. الاختبارات غير الجاهزة بعد تظهر $0.00 (للعرض فقط؛ ولا يمكن شراؤها).',
  'Variable': 'المتغير',
  'Current price': 'السعر الحالي',
  'Price': 'السعر',
  'Since': 'منذ',
  'New price (USD)': 'السعر الجديد (بالدولار)',
  'Activate': 'تفعيل',
  'Uses Individual price': 'يستخدم سعر الأفراد',
  'No prices for this filter. Pick a company to set its prices.': 'لا توجد أسعار لهذا المرشح. اختر شركة لتحديد أسعارها.',
  'Apply': 'تطبيق',
  'Set price': 'تحديد السعر',
  'Use Individual price': 'استخدام سعر الأفراد',
  'Valid from': 'سارٍ من',
  'Valid to': 'سارٍ إلى',
  'Changed by': 'غيّره',
  'Note': 'ملاحظة',
  'Cancelled': 'ملغى',
  'Scheduled': 'مجدول',
  'Current': 'الحالي',
  'Activate from now': 'التفعيل من الآن',
  'e.g. 10.00': 'مثال: 10.00',
  'Company price': 'سعر الشركة',
  'Individual price': 'سعر الأفراد',
  // corporate
  'Companies': 'الشركات',
  'Waiting for approval': 'بانتظار الاعتماد',
  'Active': 'نشط',
  'Suspended': 'موقوف',
  'Seats available': 'المقاعد المتاحة',
  'Registered': 'تاريخ التسجيل',
  'Reference': 'المرجع',
  'Contact': 'جهة الاتصال',
  'Exams requested': 'الاختبارات المطلوبة',
  'Registered from the Corporate page': 'مسجلة من صفحة الشركات',
  'New registrations': 'تسجيلات جديدة',
  'Can receive seats': 'يمكنها استقبال مقاعد',
  'Balance across all companies': 'الرصيد في كل الشركات',
  'Search company, reference, contact, email': 'ابحث بالشركة أو المرجع أو جهة الاتصال أو البريد',
  'Search companies': 'بحث في الشركات',
  'All statuses': 'كل الحالات',
  'No companies yet.': 'لا توجد شركات بعد.',
  // corpDetail
  'Commercial registration': 'السجل التجاري',
  'Tax number': 'الرقم الضريبي',
  'Sector': 'القطاع',
  'Employees': 'الموظفون',
  'Employees taking exams': 'الموظفون الذين يؤدون الاختبارات',
  'Work email': 'بريد العمل',
  'Phone': 'الهاتف',
  'Address': 'العنوان',
  'Website': 'الموقع الإلكتروني',
  'Billing email': 'بريد الفوترة',
  'Notes': 'ملاحظات',
  'Company admins': 'مديرو الشركة',
  'Company code': 'رمز الشركة',
  '. Only these emails can sign in for this company. Change the registered email or add more admins when the company asks (for example the admin left). Removed or changed admins are signed out at once.': '. يمكن لهذه البريدات فقط تسجيل الدخول لهذه الشركة. غيّر البريد المسجل أو أضف مديرين آخرين عندما تطلب الشركة (مثلًا عند مغادرة المدير). يُسجَّل خروج المديرين المحذوفين أو المبدَّلين فورًا.',
  '(registered)': '(مسجل)',
  'Remove': 'إزالة',
  'Add admin': 'إضافة مدير',
  'Replace registered email': 'استبدال البريد المسجل',
  'Admin email': 'بريد المدير',
  'Reason': 'السبب',
  'Reason, e.g. request by email': 'السبب، مثال: طلب بالبريد',
  'No requests yet.': 'لا توجد طلبات بعد.',
  'New request, In process, Approved, then Mark paid (payment in advance).': 'طلب جديد، ثم قيد المعالجة، ثم معتمد، ثم «تعليم كمدفوع» (الدفع مقدمًا).',
  'Paid requests get a balance per item that is used one seat per exam, oldest first, until fully used or expired.': 'تحصل الطلبات المدفوعة على رصيد لكل بند يُستخدم مقعدًا لكل اختبار، الأقدم أولًا، حتى يُستنفد بالكامل أو تنتهي صلاحيته.',
  'Company prices are in the one Prices table (Type = Corporate), next to the Individual prices.': 'أسعار الشركة في جدول الأسعار الواحد (النوع = شركات)، بجانب أسعار الأفراد.',
  'Company prices': 'أسعار الشركة',
  'Open this company in the Prices table': 'فتح هذه الشركة في جدول الأسعار',
  'Seat balance': 'رصيد المقاعد',
  'Add seats after the company pays. Each entry keeps the unit price in force at that moment. Use a negative number to correct.': 'أضف المقاعد بعد أن تدفع الشركة. يحتفظ كل إدخال بسعر الوحدة الساري في تلك اللحظة. استخدم رقمًا سالبًا للتصحيح.',
  'Activate the company before adding seats.': 'فعّل الشركة قبل إضافة المقاعد.',
  'Requested': 'المطلوب',
  'Added': 'المضاف',
  'Used': 'المستخدم',
  'Available': 'المتاح',
  'Add seats': 'إضافة مقاعد',
  'Note, e.g. invoice no.': 'ملاحظة، مثال: رقم الفاتورة',
  'Add': 'إضافة',
  'No company prices. The global prices apply.': 'لا توجد أسعار للشركة. تطبق الأسعار العامة.',
  'No seats added yet.': 'لم تُضف مقاعد بعد.',
  'Not ready yet': 'غير جاهز بعد',
  'Valid for months': 'صالح لعدد أشهر',
  'USD paid': 'المبلغ المدفوع بالدولار',
  'Amount paid in USD': 'المبلغ المدفوع بالدولار',
  'Invoice or payment ref': 'مرجع الفاتورة أو الدفعة',
  'Payment reference': 'مرجع الدفعة',
  'Mark paid': 'تعليم كمدفوع',
  'Available balance ⓘ': 'الرصيد المتاح ⓘ',
  'Actual balance ⓘ': 'الرصيد الفعلي ⓘ',
  'Available balance: seats the company can still book. Paid seats minus seats used minus seats booked for exams that are not taken or finished yet.': 'الرصيد المتاح: المقاعد التي ما زالت الشركة تستطيع حجزها. المقاعد المدفوعة ناقص المستخدمة ناقص المحجوزة لاختبارات لم تُؤدَّ أو تُستكمل بعد.',
  'Actual balance: paid seats not used yet. A seat leaves it only when the exam is actually taken. Booked but not taken exams are still in it.': 'الرصيد الفعلي: المقاعد المدفوعة غير المستخدمة بعد. لا يغادر المقعد هذا الرصيد إلا عند أداء الاختبار فعلًا. والاختبارات المحجوزة غير المؤداة ما زالت فيه.',
  'Requested items and balances': 'البنود المطلوبة والأرصدة',
  'Exam and category': 'الاختبار والفئة',
  'Booked': 'المحجوز',
  'State': 'الحالة',
  'Not paid yet': 'لم يُدفع بعد',
  'available': 'المتاح',
  'actual': 'الفعلي',
  // service requests
  'Requests': 'الطلبات',
  'New': 'جديد',
  'In process / approved': 'قيد المعالجة / معتمد',
  'All companies': 'كل الشركات',
  'Not handled yet': 'لم تُعالج بعد',
  'Waiting for payment': 'بانتظار الدفع',
  'With a balance': 'لها رصيد',
  'Search company, reference, service': 'ابحث بالشركة أو المرجع أو الخدمة',
  'Search requests': 'بحث في الطلبات',
  'Service': 'الخدمة',
  'Total': 'المجموع',
  'No service requests yet.': 'لا توجد طلبات خدمة بعد.',
  'Company admin': 'مدير الشركة',
  'Sent': 'أُرسل',
  'Year': 'السنة',
  'Total seats requested': 'إجمالي المقاعد المطلوبة',
  'Valid until': 'صالح حتى',
  'Last status change': 'آخر تغيير للحالة',
  // results register
  'Results': 'النتائج',
  'Average score': 'متوسط النتيجة',
  'Median time': 'الوقت الوسيط',
  'Valid certificates': 'الشهادات السارية',
  'Submitted exams in the period': 'الاختبارات المُسلَّمة في الفترة',
  'Correct answers': 'الإجابات الصحيحة',
  'Paid and verifiable by QR': 'مدفوعة ويمكن التحقق منها بالرمز',
  'Search name, email, country, exam, certificate code': 'ابحث بالاسم أو البريد أو البلد أو الاختبار أو رمز الشهادة',
  'Search results': 'بحث في النتائج',
  'Submitted': 'تاريخ التسليم',
  'Lang': 'اللغة',
  'Gender': 'الجنس',
  'Score': 'النتيجة',
  'Time taken': 'الوقت المستغرق',
  'Certificate': 'الشهادة',
  'Male': 'ذكر',
  'Female': 'أنثى',
  'Valid': 'صالح',
  'Revoked': 'ملغى',
  'Not issued (unpaid)': 'لم يصدر (غير مدفوع)',
  'No results in this period.': 'لا توجد نتائج في هذه الفترة.',
  '(time up)': '(انتهى الوقت)',
  'n/a': 'غير متاح',
  // ORG_TYPE (whole <dd> values)
  'Non-profit organization': 'منظمة غير ربحية',
  'Government authority': 'جهة حكومية',
  'University or school': 'جامعة أو مدرسة',
  'Private & Commercial Sector: Enterprise / Large Corporation': 'القطاع الخاص والتجاري: مؤسسة كبيرة',
  'Private & Commercial Sector: Holding Company / Conglomerate': 'القطاع الخاص والتجاري: شركة قابضة / مجموعة',
  'Private & Commercial Sector: Small & Medium Enterprise (SME)': 'القطاع الخاص والتجاري: مؤسسة صغيرة ومتوسطة',
  'Private & Commercial Sector: Startup': 'القطاع الخاص والتجاري: شركة ناشئة',
  'Private & Commercial Sector: Consulting / Professional Services Firm': 'القطاع الخاص والتجاري: شركة استشارات / خدمات مهنية',
  'Private & Commercial Sector: System Integrator / Technology Partner': 'القطاع الخاص والتجاري: مختص بتكامل الأنظمة / شريك تقني',
  'Public & Semi-Government Sector: Government Ministry / Department': 'القطاع العام وشبه الحكومي: وزارة / إدارة حكومية',
  'Public & Semi-Government Sector: Government Authority / Regulatory Body': 'القطاع العام وشبه الحكومي: جهة حكومية / هيئة تنظيمية',
  'Public & Semi-Government Sector: Municipality / Local Government': 'القطاع العام وشبه الحكومي: بلدية / حكومة محلية',
  'Public & Semi-Government Sector: State-Owned Enterprise (SOE) / Semi-Government': 'القطاع العام وشبه الحكومي: مؤسسة مملوكة للدولة / شبه حكومية',
  'Education & Research: University / College': 'التعليم والبحث: جامعة / كلية',
  'Education & Research: School (K–12)': 'التعليم والبحث: مدرسة (K–12)',
  'Education & Research: Training Center / Vocational Academy': 'التعليم والبحث: مركز تدريب / أكاديمية مهنية',
  'Education & Research: Research & Development Institute': 'التعليم والبحث: معهد بحث وتطوير',
  'Non-Profit & International: Non-Profit Organization (NGO)': 'غير الربحية والدولية: منظمة غير ربحية',
  'Non-Profit & International: Charity / Foundation': 'غير الربحية والدولية: جمعية خيرية / مؤسسة',
  'Non-Profit & International: Industry Association / Chamber of Commerce': 'غير الربحية والدولية: جمعية صناعية / غرفة تجارة',
  'Non-Profit & International: International / Multilateral Organization (e.g., UN, World Bank)': 'غير الربحية والدولية: منظمة دولية / متعددة الأطراف (مثال: الأمم المتحدة، البنك الدولي)',
  'Healthcare & Specialized: Hospital / Healthcare Network': 'الرعاية الصحية والمتخصصة: مستشفى / شبكة رعاية صحية',
  'Healthcare & Specialized: Financial Institution / Bank': 'الرعاية الصحية والمتخصصة: مؤسسة مالية / بنك',
  'Other: Individual / Freelancer': 'أخرى: فرد / مستقل',
  'Other: Other': 'أخرى: أخرى',
  // SVC_NAME / SVC_LEVEL / SVC_ITEM (whole <td> values)
  'Training': 'التدريب',
  'Junior': 'مبتدئ',
  'Universities': 'الجامعات',
  'Manager': 'مدير',
  'Senior Manager': 'مدير أول',
  'C-Level': 'الإدارة العليا',
  'MindProof Junior': 'MindProof مبتدئ',
  'MindProof Universities': 'MindProof الجامعات',
  'MindProof Manager': 'MindProof مدير',
  'MindProof Senior Manager': 'MindProof مدير أول',
  'MindProof C-Level': 'MindProof الإدارة العليا',
  'Cognitive Junior': 'Cognitive مبتدئ',
  'Cognitive Universities': 'Cognitive الجامعات',
  'Cognitive Manager': 'Cognitive مدير',
  'Cognitive Senior Manager': 'Cognitive مدير أول',
  'Cognitive C-Level': 'Cognitive الإدارة العليا',
  // BAL_STATE / SVC_STATUS (pills + options)
  'Fully used': 'مستنفد بالكامل',
  'Expired': 'منتهي',
  'New request': 'طلب جديد',
  'In process': 'قيد المعالجة',
  'Approved': 'معتمد',
  // SVC_DESC (whole <p> values)
  'MindProof Reasoning Score (MRS) and Cognitive Assessment exam seats, per category (Junior, Tertiary Education, Manager, Senior Manager, C-Level).': 'مقاعد اختبارات MindProof Reasoning Score (MRS) والتقييم المعرفي، حسب الفئة (مبتدئ، التعليم الجامعي وما بعد الجامعي، مدير، مدير أول، الإدارة العليا).',
  'Training programs.': 'برامج تدريبية.',
  'Academy courses.': 'دورات الأكاديمية.',
  'Digital Labs projects.': 'مشاريع Digital Labs.',
  'AI automation projects.': 'مشاريع AI Automation.',
  'Other': 'أخرى',
  // Found by the HTML text-node coverage check (whole nodes the second list missed)
  'Activate company': 'تفعيل الشركة',
  'Suspend': 'إيقاف',
  'Reject': 'رفض',
  'Corporate accounts are not available yet. They appear once the database change and the admin-analytics update are deployed.': 'حسابات الشركات غير متاحة بعد. تظهر بعد تطبيق تغيير قاعدة البيانات وتحديث admin-analytics.',
  'Service requests appear once the database changes OMS-MND-261127-04/-06/-07 and the admin-analytics update are deployed.': 'تظهر طلبات الخدمة بعد تطبيق تغييرات قاعدة البيانات OMS-MND-261127-04/-06/-07 وتحديث admin-analytics.',
  'The results register is not available yet. It appears once the database change and the admin-analytics update are deployed.': 'سجل النتائج غير متاح بعد. يظهر بعد تطبيق تغيير قاعدة البيانات وتحديث admin-analytics.',
  'Quantities': 'الكميات',
  'Price used': 'السعر المستخدم',
  'Unit price': 'سعر الوحدة',
  'Seats': 'المقاعد',
  'from': 'من',
  // Exam settings static labels (admin-exam-settings.js, STATIC-LABELS.md).
  // 'Version history (N)' / 'Audit log (last N changes)' are NOT here: the
  // module builds them with tr() templates (counts inside the text node).
  // 'Active' is NOT here either: ADMIN_TR keeps 'نشط' (company status);
  // inside #examSettings the walker uses EXAM_ACTIVE_AR ('مفعّل') instead.
  'Version': 'الإصدار',
  'changed': 'تم التغيير في',
  'by': 'بواسطة',
  'Questions': 'الأسئلة',
  'Total time': 'المدة الإجمالية',
  'Per question (average)': 'لكل سؤال (متوسط)',
  'Sections': 'الأقسام',
  'Passing score': 'درجة النجاح',
  'Not active': 'غير مفعّل',
  'Sections:': 'الأقسام:',
  'Number of questions': 'عدد الأسئلة',
  'Total time (minutes)': 'المدة الإجمالية (بالدقائق)',
  'Passing score %': 'درجة النجاح %',
  'Active (open for new exams)': 'مفعّل (مفتوح للاختبارات الجديدة)',
  'Reason for the change': 'سبب التغيير',
  'e.g. Tertiary Education pilot: 80 questions in 40 minutes': 'مثال: تجربة التعليم الجامعي وما بعد الجامعي: 80 سؤالًا في 40 دقيقة',
  'I understand this applies to new exams only. Exams already started keep their questions and time.': 'أدرك أن هذا ينطبق على الاختبارات الجديدة فقط. الاختبارات التي بدأت بالفعل تحتفظ بأسئلتها ومدتها.',
  'Save as new version': 'حفظ كإصدار جديد',
  'Time': 'الوقت',
  'Passing': 'النجاح',
  'Changed': 'تاريخ التغيير',
  'By': 'بواسطة',
  'current': 'الحالي',
  'Restore': 'استعادة',
  'Action': 'الإجراء',
  'What changed': 'ما الذي تغيّر',
  'Scores are compared only between exams taken with the same version. Each result keeps its version number.': 'تُقارن النتائج فقط بين الاختبارات التي أُجريت بنفس الإصدار. ويحتفظ كل نتيجة برقم إصدارها.',
  // Layout preview (Dec 6 2026, admin-exam-settings.js): sample values, not real data.
  'Layout preview: sample values, not your data. The exam-settings function is not deployed.': 'معاينة للتخطيط: القيم المعروضة تجريبية وليست بياناتك. وظيفة exam-settings غير منشورة بعد.',
  'Example values under review, not approved settings.': 'قيم تجريبية قيد المراجعة، وليست إعدادات معتمدة.',
  'Sample': 'عيّنة',
  'Not available in the layout preview: the exam-settings function is not deployed.': 'غير متاح في معاينة التخطيط: وظيفة exam-settings غير منشورة بعد.',
  // Exam settings, real page (Dec 6 2026, owner correction 15:58): four
  // proposal lengths, per-exam overrides, promotion plan. 'Apply' already
  // exists above; 'Number of questions' / 'Total time (minutes)' too.
  'Candidate lengths': 'الأطوال المرشحة',
  'Override for this exam': 'تجاوز لهذا الاختبار',
  'Reset override': 'إعادة تعيين التجاوز',
  'Save': 'حفظ',
  'Promotion plan': 'خطة الترويج',
  'Plan name': 'اسم الخطة',
  'Applies to': 'تنطبق على',
  'All exams': 'كل الاختبارات',
  'Discount type': 'نوع الخصم',
  'Discount value': 'قيمة الخصم',
  'Percentage': 'نسبة مئوية',
  'Fixed amount': 'مبلغ ثابت',
  'Start date': 'تاريخ البدء',
  'End date': 'تاريخ الانتهاء',
  'Proposal': 'مقترح',
  'Override': 'تجاوز',
  'Unset': 'غير محدَّد',
};

// Arabic maps for dynamic/composite strings (call-site tr() templates). These mirror
// ADMIN_TR values for the same English words; they are used where the English is
// only a fragment of a larger text node (chips, data-tips, sentences, messages),
// so the walker cannot match it. Keep the two in agreement.
var STATUS_AR = { paid: 'مدفوع', refunded: 'مسترد', rejected: 'مرفوض', pending: 'غير مكتمل' };
var STATUS_HELP_AR = { paid: 'تم تحصيل الدفعة', refunded: 'دُفع ثم استُرد', rejected: 'رفضتها البوابة أو فشلت أو أُلغيت', pending: 'فُتحت صفحة الدفع ولم تُستكمل' };
var DIM_NAMES_AR = { status: 'الحالة', country: 'البلد', age: 'العمر', exam: 'الاختبار', hour: 'الساعة', weekday: 'اليوم', day: 'التاريخ', lang: 'اللغة' };
var AGE_BANDS_AR = { 'Under 18': 'أقل من 18', '18-24': '18-24', '25-34': '25-34', '35-44': '35-44', '45-54': '45-54', '55+': '55+', 'Unknown': 'غير معروف' };
var WEEKDAYS_AR = { Sun: 'الأحد', Mon: 'الاثنين', Tue: 'الثلاثاء', Wed: 'الأربعاء', Thu: 'الخميس', Fri: 'الجمعة', Sat: 'السبت' };
var MONTHS_AR = { Jan: 'يناير', Feb: 'فبراير', Mar: 'مارس', Apr: 'أبريل', May: 'مايو', Jun: 'يونيو', Jul: 'يوليو', Aug: 'أغسطس', Sep: 'سبتمبر', Oct: 'أكتوبر', Nov: 'نوفمبر', Dec: 'ديسمبر' };
var SVC_LEVEL_AR = { junior: 'مبتدئ', university: 'التعليم الجامعي وما بعد الجامعي', manager: 'مدير', senior_manager: 'مدير أول', c_level: 'الإدارة العليا' };
function svcItemAr(k) { if (LANG !== 'ar') return SVC_ITEM[k] || k; var m = /^((?:mindproof|cognitive))_(.+)$/.exec(k || ''); if (!m) return k; return (m[1] === 'mindproof' ? 'MindProof ' : 'Cognitive ') + (SVC_LEVEL_AR[m[2]] || m[2]); }
var BAL_STATE_AR = { active: 'نشط', fully_used: 'مستنفد بالكامل', expired: 'منتهي' };
var SVC_STATUS_AR = { 'new': 'طلب جديد', in_process: 'قيد المعالجة', approved: 'معتمد', rejected: 'مرفوض', cancelled: 'ملغى' };
var CORP_STATUS_AR = { pending: 'بانتظار الاعتماد', active: 'نشط', suspended: 'موقوف', rejected: 'مرفوض' };
var CERT_AR = { valid: 'صالح', revoked: 'ملغى', not_issued: 'لم يصدر (غير مدفوع)' };
function dimLabel(dim, k) {
  if (LANG !== 'ar') return k;
  if (dim === 'age') return AGE_BANDS_AR[k] || k;
  if (dim === 'weekday') return WEEKDAYS_AR[k] || k;
  if (dim === 'status') return STATUS_AR[k] || k;
  if (dim === 'lang') return k === 'Arabic' ? 'العربية' : k === 'English' ? 'الإنجليزية' : k;
  return k;
}
function chipValue(k, v) {
  if (LANG !== 'ar') return v;
  if (k === 'status') return STATUS_AR[v] || v;
  if (k === 'age') return AGE_BANDS_AR[v] || v;
  if (k === 'weekday') return WEEKDAYS_AR[v] || v;
  if (k === 'lang') return v === 'Arabic' ? 'العربية' : v === 'English' ? 'الإنجليزية' : v;
  return v;
}
function txnWord(n) { return LANG === 'ar' ? (n === 1 ? 'معاملة واحدة' : n + ' معاملات') : n + ' transaction' + (n === 1 ? '' : 's'); }
function errText(e) { return e && e.message === 'Request failed' ? tr('Request failed', 'تعذّر الطلب') : (e && e.message) || ''; }

  /* Words only: translates the static admin chrome (header, login card,
     admin nav, transaction dialog). Skipped: the dynamic login messages
     (#loginMsg, #sentTo) and the buttons whose labels are set
     imperatively by syncLoginButtons() / route(). Leading/trailing
     whitespace of each text node is preserved (so the " and your
     passcode" span keeps its leading space in Arabic). */
  /* Dec 5 2026 (bank batch): unified workspace walker + observer.
     One merged dictionary (LOGIN_TR first, then ADMIN_TR), one set of
     WeakMap originals — two walkers over overlapping roots with separate
     WeakMaps would corrupt restores. Translates text nodes + aria-label /
     title / placeholder attributes (+ img[data-alt-ar] alt swap) inside
     the admin chrome and the workspace, in Arabic mode; restores the
     WeakMap originals in English mode. Skipped: <code>, <script>,
     <style>, [data-no-translate], and the #q2cAdmin / #commerce mounts
     (they have their own i18n). Never translates option VALUES, emails,
     numbers, dates or server error text. */
  var EXAM_ACTIVE_AR = { 'Active': 'مفعّل' };   /* inside #examSettings only */
  function wsLookup(clean, inExamSettings) {
    if (inExamSettings && EXAM_ACTIVE_AR[clean]) return EXAM_ACTIVE_AR[clean];
    if (LOGIN_TR[clean]) return LOGIN_TR[clean];
    return ADMIN_TR[clean];
  }
  var wsOriginals = new WeakMap();
  var wsAttrOriginals = new WeakMap();
  function wsSkip(el) { return !el || el.closest('code,script,style,[data-no-translate],#q2cAdmin,#commerce'); }
  function wsText(node) {
    var original = wsOriginals.has(node) ? wsOriginals.get(node) : node.textContent;
    if (!wsOriginals.has(node)) wsOriginals.set(node, original);
    var clean = original.trim();
    if (!clean) return;
    var pe = node.parentElement;
    var inExam = pe && pe.closest('#examSettings');
    var mapped = wsLookup(clean, inExam);
    if (LANG === 'ar' && mapped) {
      var prefix = original.match(/^\s*/)[0], suffix = original.match(/\s*$/)[0];
      node.textContent = prefix + mapped + suffix;
    } else node.textContent = original;
  }
  function wsAttrs(el) {
    if (el.tagName === 'IMG' && el.hasAttribute('data-alt-ar')) {
      var savedImg = wsAttrOriginals.get(el);
      if (!savedImg) { savedImg = {}; wsAttrOriginals.set(el, savedImg); }
      if (!('alt' in savedImg)) savedImg.alt = el.getAttribute('alt');
      el.setAttribute('alt', LANG === 'ar' ? el.getAttribute('data-alt-ar') : savedImg.alt);
      return;
    }
    ['aria-label', 'title', 'placeholder'].forEach(function (attr) {
      if (!el.hasAttribute(attr)) return;
      var saved = wsAttrOriginals.get(el);
      if (!saved) { saved = {}; wsAttrOriginals.set(el, saved); }
      if (!(attr in saved)) saved[attr] = el.getAttribute(attr);
      var original = saved[attr], mapped = wsLookup(original.trim(), el.closest('#examSettings'));
      if (LANG === 'ar' && mapped) el.setAttribute(attr, mapped);
      else el.setAttribute(attr, original);
    });
  }
  function applyWsLang(root) {
    if (!root || wsSkip(root)) return;
    if (!wsSkip(root)) wsAttrs(root);   /* the root's OWN attributes (e.g. .admin-nav aria-label) */
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node, nodes = [];
    while ((node = walker.nextNode())) nodes.push(node);
    nodes.forEach(function (n) { var pe = n.parentElement; if (!pe || wsSkip(pe)) return; wsText(n); });
    root.querySelectorAll('[aria-label],[title],[placeholder],img[data-alt-ar]').forEach(function (el) { if (!wsSkip(el)) wsAttrs(el); });
  }
  var wsObserver = null, wsObserverStarted = false;
  function startWsObserver() {
    if (wsObserverStarted || typeof MutationObserver === 'undefined') return;
    wsObserverStarted = true;
    wsObserver = new MutationObserver(function (mutations) {
      mutations.forEach(function (mut) {
        mut.addedNodes.forEach(function (n) {
          if (n.nodeType === 3) { var pe = n.parentElement; if (pe && !wsSkip(pe)) wsText(n); return; }
          if (n.nodeType !== 1) return;
          applyWsLang(n);
        });
      });
    });
    var view = $('view'), dlg = $('txnDialog');
    if (view) wsObserver.observe(view, { childList: true, subtree: true });
    if (dlg) wsObserver.observe(dlg, { childList: true, subtree: true });
  }
  /* Words only: translates the static admin chrome (header, login card,
     admin nav, transaction dialog) and the workspace. The dynamic login
     messages (#loginMsg, #sentTo) and the buttons whose labels are set
     imperatively by syncLoginButtons() / route() are skipped here and
     handled at their call sites. Leading/trailing whitespace of each
     text node is preserved. */
  function applyLoginLang() {
    document.documentElement.lang = LANG;
    document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
    document.title = LANG === 'ar' ? 'الإدارة | OMSAZE' : 'Admin | OMSAZE';
    document.querySelectorAll('.skip-link,.admin-header,#login,.admin-nav,#txnDialog').forEach(function (root) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var node, nodes = [];
      while ((node = walker.nextNode())) nodes.push(node);
      nodes.forEach(function (n) {
        var pe = n.parentElement;
        if (!pe || pe.closest('#loginMsg,#sentTo,#sendBtn,#loginBtn,#langBtn,#loginLangBtn')) return;
        if (wsSkip(pe)) return;
        wsText(n);
      });
      if (!wsSkip(root)) wsAttrs(root);
      root.querySelectorAll('[aria-label],[title],[placeholder],img[data-alt-ar]').forEach(function (el) {
        if (el.closest('#loginMsg,#sentTo,#sendBtn,#loginBtn,#langBtn,#loginLangBtn')) return;
        if (!wsSkip(el)) wsAttrs(el);
      });
    });
    applyWsLang($('view'));
    syncLoginButtons();
    startWsObserver();
  }
  /* The two login buttons have their labels reassigned by the send /
     sign-in handlers, so the walker skips them and this sets their
     labels from the current language instead. */
  function syncLoginButtons() {
    var sendBtn = $('sendBtn'), loginBtn = $('loginBtn'), loginLangBtn = $('loginLangBtn');
    if (sendBtn) sendBtn.textContent = tr('Send code', 'إرسال الرمز');
    if (loginBtn) loginBtn.textContent = tr('Sign in', 'تسجيل الدخول');
    if (loginLangBtn) loginLangBtn.textContent = LANG === 'ar' ? 'English' : 'العربية';
  }
  var CUR = { sec: 'dashboards', sub: 'overview' };
  var PLANNED = {
    erp: ['Enquiries for SAP & ERP from the contact form, by month, country, budget and timeline', 'Page visits and where visitors come from', 'Enquiry to proposal to signed project pipeline'],
    managed: ['Managed Services enquiries by month, budget and timeline', 'Support plan sign-ups and renewals once support is sold online', 'Page visits'],
    advisory: ['Advisory enquiries by month, budget and timeline', 'Page visits and most read insight articles that lead to an enquiry'],
    academy: ['Academy enquiries and course interest', 'Enrolments, seats and course payments once the Academy takes bookings online', 'Page visits'],
    labs: ['Digital Labs enquiries by company size, business process and preferred method', 'Page visits'],
    engineering: ['Engineering enquiries by month, budget and timeline', 'Page visits'],
    insights: ['Reads per article, time on page and country', 'Articles that lead to a contact enquiry'],
    enquiries: ['All contact form enquiries by service (Advisory, SAP & ERP, Managed Services, Academy, Digital Labs, Engineering, Assessment, General)', 'By month, budget band and timeline', 'Reply time against the 2 working days promise']
  };
  var NEEDS = {
    insights: 'Needs privacy-friendly page visit tracking on the corporate site (a separate change, with a privacy notice update).',
    _default: 'Needs the contact form to save each enquiry in the database as well as emailing it (a separate change). Today enquiries only go to email, so there is nothing to count yet.'
  };
  var STATUS = { paid: 'Paid', refunded: 'Refunded', rejected: 'Rejected', pending: 'Not completed' };
  var STATUS_HELP = { paid: 'Payment captured', refunded: 'Paid, then refunded', rejected: 'Declined, failed or voided by the gateway', pending: 'Checkout opened but not finished' };
  // OMS-MND-261127-09: all 10 MindProof exams (5 levels x 2 types). The two university IDs are the original live ones.
  var EXAMS = { 'junior-reasoning-score': 'MindProof Reasoning Score (MRS) for Junior', 'junior-cognitive-assessment': 'Cognitive Assessment for Junior',
    'university-iq-preparation': 'MindProof Reasoning Score (MRS) — Tertiary Education', 'university-cognitive-skills': 'Cognitive Assessment — Tertiary Education',
    'manager-reasoning-score': 'MindProof Reasoning Score (MRS) for Manager', 'manager-cognitive-assessment': 'Cognitive Assessment for Manager',
    'senior-manager-reasoning-score': 'MindProof Reasoning Score (MRS) for Senior Manager', 'senior-manager-cognitive-assessment': 'Cognitive Assessment for Senior Manager',
    'c-level-reasoning-score': 'MindProof Reasoning Score (MRS) for C-Level', 'c-level-cognitive-assessment': 'Cognitive Assessment for C-Level' };
  // Price variable shown for an exam: never shows the old internal 'IQ' wording.
  function priceVar(exam, v) {
    if (v && !/IQ/i.test(v)) return v;
    if (exam === 'university-iq-preparation') return 'Price_University_MindProof_Reasoning_Score';
    if (exam === 'university-cognitive-skills') return 'Price_University_Cognitive_Skills';
    var n = EXAMS[exam];
    if (!n) return v || '-';
    var m = n.replace(" (MRS)", "").match(/^(MindProof Reasoning Score|Cognitive Assessment) for (.+)$/);
    return 'Price_' + m[2].replace(/[^A-Za-z]+/g, '_') + '_' + m[1].replace(/ /g, '_');
  }
  var AGE_BANDS = ['Under 18', '18-24', '25-34', '35-44', '45-54', '55+', 'Unknown'];
  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function monthShort(i) { return LANG === 'ar' ? MONTHS_AR[i] : MONTHS[i]; }
  var PERIODS = [
    { id: 'today', name: 'Today' }, { id: 'week', name: 'This week' }, { id: 'month', name: 'This month' },
    { id: 'ytd', name: 'Year to date' }, { id: 'itd', name: 'Since launch' }
  ];
  var DIM_NAMES = { status: 'Status', country: 'Country', age: 'Age', exam: 'Exam', hour: 'Hour', weekday: 'Day', day: 'Date', lang: 'Language' };

  var S = { period: 'itd', tz: 'Africa/Cairo', cur: 'EGP', measure: 'revenue', f: {}, q: '', sort: { key: 'at', dir: -1 }, shown: 25 };
  try { var saved = JSON.parse(localStorage.getItem('omsaze-admin-prefs') || '{}'); if (saved.tz) S.tz = saved.tz; if (saved.cur) S.cur = saved.cur; } catch (e) {}
  var DATA = null;

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- API and sign-in ---------- */
  function token() { try { var t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); return t && t.exp > Date.now() ? t.token : null; } catch (e) { return null; } }
  function call(body, tok) {
    var h = { 'Content-Type': 'application/json' };
    if (tok) h['x-omsaze-admin-token'] = tok;
    return fetch(API, { method: 'POST', headers: h, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; throw e; } return j; }); });
  }
  function msg(text, kind) { var m = $('loginMsg'); m.textContent = text; m.className = 'login-msg ' + (kind || ''); }
  var passRequired = false, challenge = '';
  function showStep(n) {
    $('stepEmail').hidden = n !== 1; $('stepCode').hidden = n !== 2;
    $('st1').className = n === 1 ? 'is-current' : 'is-done'; $('st2').className = n === 2 ? 'is-current' : '';
    (n === 1 ? $('email') : $('code')).focus();
  }
  function maskEmail(e) { var p = e.split('@'); return p.length === 2 ? p[0].slice(0, 2) + '***@' + p[1] : e; }
  function sendCode() {
    var email = $('email').value.trim(), btn = $('sendBtn');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg(tr('Please enter a valid email address.', 'يرجى إدخال بريد إلكتروني صالح.'), 'err'); $('email').focus(); return; }
    btn.disabled = true; btn.textContent = tr('Sending...', 'جارٍ الإرسال...');
    call({ action: 'requestAccess', email: email }).then(function (r) {
      challenge = r.challenge || '';
      $('sentTo').textContent = tr('We sent a code to ', 'أرسلنا رمزًا إلى ') + maskEmail(email) + tr(' if it is the owner email. It can take a minute; check spam too.', ' إن كان بريد المالك. قد يستغرق دقيقة؛ تحقق من البريد غير المرغوب فيه أيضًا.');
      $('code').value = ''; showStep(2); msg('', '');
    }).catch(function (e) { msg(e.message, 'err'); }).then(function () { btn.disabled = false; btn.textContent = tr('Send code', 'إرسال الرمز'); });
  }
  function initLogin() {
    if (DEMO) return;
    call({ action: 'config' }).then(function (c) { passRequired = !!c.passcodeRequired; $('passWrap').hidden = !passRequired; $('passTitle').hidden = !passRequired; }).catch(function () {
      msg(tr('The admin service is not reachable yet. If it was just set up, deploy the admin-analytics function first.', 'خدمة الإدارة غير متاحة بعد. إذا كانت قد أُعدّت للتو، فانشر دالة admin-analytics أولًا.'), 'err');
    });
    $('stepEmail').addEventListener('submit', function (ev) { ev.preventDefault(); sendCode(); });
    $('resend').addEventListener('click', function () { msg('', ''); sendCode(); });
    $('changeEmail').addEventListener('click', function () { msg('', ''); showStep(1); });
    $('stepCode').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = $('code').value.trim(), btn = $('loginBtn');
      if (!/^\d{6}$/.test(code)) { msg(tr('Enter the 6-digit code from the email.', 'أدخل الرمز المكون من 6 أرقام من البريد.'), 'err'); $('code').focus(); return; }
      if (passRequired && !$('passcode').value) { msg(tr('Enter your passcode.', 'أدخل رمز المرور.'), 'err'); $('passcode').focus(); return; }
      btn.disabled = true; btn.textContent = tr('Signing in...', 'جارٍ تسجيل الدخول...');
      call({ action: 'verifyAccess', email: $('email').value.trim(), code: code, challenge: challenge, passcode: $('passcode').value }).then(function (r) {
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.adminToken, exp: Date.now() + r.expiresInSeconds * 1000 }));
        $('passcode').value = ''; $('code').value = ''; msg('', '');
        load();
      }).catch(function (e) {
        msg(e.status === 401 ? tr('That code or passcode is not right, or the code expired. Each code works once: press "Send a new code" and try again.', 'هذا الرمز أو رمز المرور غير صحيح، أو انتهت صلاحية الرمز. كل رمز يعمل مرة واحدة: اضغط «إرسال رمز جديد» وحاول مجددًا.') : e.message, 'err');
        $('code').value = '';
      }).then(function () { btn.disabled = false; btn.textContent = tr('Sign in', 'تسجيل الدخول'); });
    });
  }
  function signOut() { sessionStorage.removeItem(TOKEN_KEY); location.hash = ''; location.reload(); }
  function load() {
    var p = DEMO ? fetch('__admin-demo.json').then(function (r) { return r.json(); }) : call({ action: 'data' }, token());
    p.then(function (d) {
      DATA = prepare(d);
      $('login').hidden = true; $('app').hidden = false; $('signOut').hidden = DEMO;
      route(); applyWsLang($('view'));
    }).catch(function (e) {
      sessionStorage.removeItem(TOKEN_KEY);
      $('login').hidden = false; $('app').hidden = true;
      msg(e.status === 401 ? tr('Your session ended. Please sign in again.', 'انتهت الجلسة. يرجى تسجيل الدخول مجددًا.') : tr('Could not load the data: ', 'تعذّر تحميل البيانات: ') + e.message, 'err');
    });
  }

  /* ---------- Data preparation ---------- */
  function group(state) { return state === 'paid' ? 'paid' : state === 'refunded' ? 'refunded' : (state === 'failed' || state === 'voided') ? 'rejected' : 'pending'; }
  function ageBand(a) { if (a == null) return 'Unknown'; return a < 18 ? 'Under 18' : a < 25 ? '18-24' : a < 35 ? '25-34' : a < 45 ? '35-44' : a < 55 ? '45-54' : '55+'; }
  function titleCase(s) { s = String(s || '').trim(); if (!s) return null; return s.toLowerCase().replace(/(^|[\s-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  var REGION = (typeof Intl !== 'undefined' && Intl.DisplayNames) ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  function countryName(c) {
    c = String(c || '').trim(); if (!c) return null;
    if (/^[A-Za-z]{2}$/.test(c)) {
      /* Dec 7 2026 (Arabic pass): country names follow the page language. */
      if (LANG === 'ar') { try { return new Intl.DisplayNames(['ar'], { type: 'region' }).of(c.toUpperCase()) || c.toUpperCase(); } catch (e) {} }
      if (REGION) { try { return REGION.of(c.toUpperCase()) || c.toUpperCase(); } catch (e) {} }
    }
    return titleCase(c);
  }
  function remapCountryNames() {
    if (!DATA) return;
    ['payments', 'visits', 'results'].forEach(function (k) {
      (DATA[k] || []).forEach(function (r) { if (r.countryCode) r.country = countryName(r.countryCode) || 'Unknown'; });
    });
  }
  function examName(t) { return t ? (EXAMS[t] || titleCase(String(t).replace(/-/g, ' '))) : 'Unknown'; }
  function prepare(d) {
    (d.payments || []).forEach(function (p) {
      p.status = group(p.state); p.countryCode = p.country; p.country = countryName(p.country) || 'Unknown'; p.ageBand = ageBand(p.age);
      p.examName = examName(p.exam); p.langName = p.lang === 'ar' ? 'Arabic' : p.lang === 'en' ? 'English' : 'Unknown';
    });
    (d.visits || []).forEach(function (v) { v.countryCode = v.country; v.country = countryName(v.country) || 'Unknown'; });
    var dk = {};
    (d.results || []).forEach(function (x) { x.countryCode = x.country; x.country = countryName(x.country) || 'Unknown'; x.examName = examName(x.exam); Object.keys(x.domains || {}).forEach(function (k) { dk[k] = 1; }); });
    DOMAIN_KEYS = Object.keys(dk).sort();
    d.results = d.results || []; d.prices = d.prices || [];
    d.corporate = (d.corporate || []).map(function (c) { c.countryName = countryName(c.country) || 'Unknown'; c.requests = c.requests || []; c.balances = c.balances || []; c.prices = c.prices || []; c.ledger = c.ledger || []; return c; });
    return d;
  }
  function parts(iso) {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: S.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });
    var o = {}; f.formatToParts(new Date(iso)).forEach(function (x) { o[x.type] = x.value; });
    return { day: o.year + '-' + o.month + '-' + o.day, month: o.year + '-' + o.month, year: o.year, hour: Number(o.hour) % 24, wd: WEEKDAYS.indexOf(o.weekday) };
  }
  function addDays(key, n) { var d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function ranges() {
    var t = parts(new Date().toISOString()).day, y = t.slice(0, 4), m = t.slice(0, 7);
    var wd = new Date(t + 'T00:00:00Z').getUTCDay();
    return {
      today: [t, t], week: [addDays(t, -wd), t], month: [m + '-01', t], ytd: [y + '-01-01', t], itd: ['0000-00-00', t], _today: t
    };
  }
  function prevRange(p) {
    var r = ranges(), cur = r[p]; if (!cur || p === 'itd') return null;
    if (p === 'today') return [addDays(cur[0], -1), addDays(cur[0], -1)];
    if (p === 'week') return [addDays(cur[0], -7), addDays(cur[1], -7)];
    if (p === 'month') { var d = new Date(cur[0] + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); var s = d.toISOString().slice(0, 10); var len = (Date.parse(cur[1]) - Date.parse(cur[0])) / 864e5; return [s, addDays(s, len)]; }
    if (p === 'ytd') { return [(Number(cur[0].slice(0, 4)) - 1) + cur[0].slice(4), (Number(cur[1].slice(0, 4)) - 1) + cur[1].slice(4)]; }
    return null;
  }
  function inRange(row, r) { var k = parts(row.at).day; return k >= r[0] && k <= r[1]; }
  function dimValue(p, k) {
    if (k === 'status') return p.status; if (k === 'country') return p.country; if (k === 'age') return p.ageBand; if (k === 'exam') return p.examName;
    if (k === 'lang') return p.langName; var x = parts(p.at);
    if (k === 'hour') return String(x.hour); if (k === 'weekday') return WEEKDAYS[x.wd]; if (k === 'day') return x.day; if (k === 'month') return x.month;
    return null;
  }
  function rows(opts) {
    opts = opts || {}; var r = opts.range || ranges()[S.period], skip = opts.skip;
    return DATA.payments.filter(function (p) {
      if (!inRange(p, r)) return false;
      for (var k in S.f) if (k !== skip && String(dimValue(p, k)) !== String(S.f[k])) return false;
      return true;
    });
  }
  function amount(p) { if (S.cur === 'USD') return p.usd != null ? p.usd : (p.fx ? p.egp / p.fx : 0); return p.egp || 0; }
  function money(v, compact) {
    /* Dec 7 2026 (owner: "See numbers in payment out of square"): Intl puts a
       non-breaking space between the currency and the figure, so a long figure
       could only break inside the digits. A normal space lets it wrap after the
       currency and keeps the number whole. */
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: S.cur, maximumFractionDigits: compact && Math.abs(v) >= 1000 ? 0 : 2, minimumFractionDigits: compact && Math.abs(v) >= 1000 ? 0 : 2 }).format(v || 0).replace(/\u00A0/g, ' ');
  }
  function num(v) { return new Intl.NumberFormat('en-US').format(v || 0); }
  function pct(a, b) { return b ? Math.round(a / b * 1000) / 10 + '%' : 'n/a'; }
  function sum(list) { var s = { n: 0, paid: 0, paidAmt: 0, refunded: 0, refAmt: 0, rejected: 0, pending: 0, pendAmt: 0 }; list.forEach(function (p) { s.n++; if (p.status === 'paid') { s.paid++; s.paidAmt += amount(p); } else if (p.status === 'refunded') { s.refunded++; s.refAmt += amount(p); } else if (p.status === 'rejected') s.rejected++; else { s.pending++; s.pendAmt += amount(p); } }); return s; }
  function measureOf(list) { if (S.measure === 'revenue') return list.reduce(function (a, p) { return a + (p.status === 'paid' ? amount(p) : 0); }, 0); if (S.measure === 'count') return list.filter(function (p) { return p.status === 'paid'; }).length; return list.length; }
  function fmtMeasure(v) { return S.measure === 'revenue' ? money(v, true) : num(v); }
  function measureName() { return S.measure === 'revenue' ? tr('Paid revenue', 'الإيرادات المدفوعة') : S.measure === 'count' ? tr('Paid payments', 'المدفوعات') : tr('All transactions', 'كل المعاملات'); }
  function by(list, key) { var m = {}; list.forEach(function (p) { var v = dimValue(p, key); (m[v] = m[v] || []).push(p); }); return m; }

  /* ---------- Routing and nav ---------- */
  function parseHash() {
    var h = (location.hash || '').slice(1); if (LEGACY[h]) h = LEGACY[h];
    var p = h.split('/'), sec = NAV.filter(function (n) { return n.id === p[0]; })[0] || NAV[0];
    var sub = sec.subs.filter(function (x) { return x[0] === p[1]; })[0] || sec.subs[0];
    return { sec: sec.id, sub: sub[0], node: sec, subNode: sub };
  }
  function route() {
    var c = parseHash(); CUR = c;
    var shell = $('app'); shell.dir = LANG === 'ar' ? 'rtl' : 'ltr'; shell.lang = LANG;
    $('sectionNav').innerHTML = NAV.map(function (n) {
      var item = '<li><a href="#' + n.id + '/' + n.subs[0][0] + '"' + (n.id === c.sec ? ' aria-current="page"' : '') + '>' + esc(tr(n.en, n.ar)) + '</a>';
      /* Dec 6 2026 (structural fix, owner): the "Question-bank readiness"
         sidebar entry is removed -- it was a plain link to the public
         bank-readiness.html page and threw the owner out of the admin.
         Everything lives under Assessment > Question banks on this page.
         The public page itself is untouched. */
      return item + '</li>';
    }).join('');
    var t = $('navTitle'); if (t) t.textContent = tr('Sections', 'الأقسام');
    var lb = $('langBtn'); if (lb) lb.textContent = LANG === 'ar' ? 'English' : 'العربية';
    var key = c.sec + '/' + c.sub, info = INFO[key] || ['', ''];
    var head = '<div class="view-head"><div><p class="eyebrow">' + esc(tr(c.node.en, c.node.ar)) + '</p><h1>' + esc(tr(c.subNode[1], c.subNode[2])) + '</h1><p>' + esc(tr(info[0], info[1])) + '</p>' +
      '</div></div>' +
      '<nav class="admin-subtabs" aria-label="' + esc(tr(c.node.en, c.node.ar)) + '"><ul role="list">' + c.node.subs.map(function (x) {
        return '<li><a href="#' + c.sec + '/' + x[0] + '"' + (x[0] === c.sub ? ' aria-current="page"' : '') + '>' + esc(tr(x[1], x[2])) + '</a></li>';
      }).join('') + '</ul></nav>';
    renderPart(key, head);
  }
  var PART = { 'dashboards/analytics': 'analytics', 'assessment/settings': 'settings', 'assessment/pricing': 'pricing', 'assessment/promotions': 'promotions',
    'assessment/payments': 'payments', 'assessment/reports': 'reports', 'assessment/certificates': 'certificates', 'corporate/companies': 'corporate',
    'corporate/requests': 'requests', 'finance/fx': 'fx', 'finance/locks': 'locks', 'settings/rules': 'rules', 'settings/audit': 'audit' };
  var Q2C_PART = { 'corporate/q2c': ['kpis', 'requests'], 'finance/collections': ['kpis', 'collections'], 'finance/reconciliation': ['recon'], 'erp/delivery': ['erp'], 'settings/delivery': ['delivery'] };
  var HEAD = '';
  function renderPart(key, head) {
    HEAD = head;
    if (PART[key]) return renderAssessment(PART[key]);
    if (key === 'dashboards/overview') return renderOverview();
    if (key === 'assessment/questions') return renderQuestions();
    if (key === 'crm/enquiries') return renderPlaceholder('enquiries');
    if (key === 'crm/lines') return renderLines();
    if (key === 'erp/interface') return renderErpInterface();
    if (key === 'settings/access') return renderAccess();
    if (Q2C_PART[key]) {
      $('view').innerHTML = HEAD + '<div class="card wide q2c-embed"><div id="q2cAdmin" aria-live="polite"><p class="empty">' + esc(tr('Loading…', 'جار التحميل…')) + '</p></div></div>';
      if (window.OmsQ2C) window.OmsQ2C.mount($('q2cAdmin'), Q2C_PART[key]);
      return;
    }
  }

  function renderOverview() {
    var all = DATA.payments, s = sum(all), r = ranges(), m = sum(all.filter(function (p) { return inRange(p, r.month); }));
    var corp = DATA.corporate || [], pend = corp.filter(function (c) { return c.status === 'pending'; }).length;
    var cards = [
      '<a class="ov live" href="#dashboards/analytics"><h3>' + tr('Assessment payments', 'مدفوعات الاختبارات') + '</h3><b>' + money(s.paidAmt, true) + '</b><small>' + num(s.paid) + ' ' + tr('paid since launch', 'مدفوعة منذ الإطلاق') + ', ' + money(m.paidAmt, true) + ' ' + tr('this month', 'هذا الشهر') + '</small></a>',
      '<a class="ov live" href="#assessment/reports"><h3>' + tr('Results', 'النتائج') + '</h3><b>' + num((DATA.results || []).length) + '</b><small>' + tr('Submitted exams', 'اختبارات مُسلَّمة') + '</small></a>',
      '<a class="ov live" href="#corporate/companies"><h3>' + tr('Companies', 'الشركات') + '</h3><b>' + num(corp.length) + '</b><small>' + num(pend) + ' ' + tr('waiting for approval', 'بانتظار الاعتماد') + '</small></a>',
      '<a class="ov live" href="#corporate/requests"><h3>' + tr('Service requests', 'طلبات الخدمة') + '</h3><b>' + num(svcAll().length) + '</b><small>' + tr('All companies', 'كل الشركات') + '</small></a>',
      '<a class="ov live" href="#finance/collections"><h3>' + tr('Finance', 'المالية') + '</h3><small>' + tr('Collections, reconciliation, CBE rates', 'التحصيل، التسوية، أسعار البنك المركزي') + '</small></a>',
      '<a class="ov live" href="#erp/delivery"><h3>ERP</h3><small>' + tr('Delivery to the internal OMSAZE ERP records', 'الإرسال إلى سجلات OMSAZE الداخلية') + '</small></a>'
    ].concat(SECTIONS.filter(function (x) { return x.id !== 'overview' && !x.live; }).map(function (x) {
      var href = x.id === 'enquiries' ? '#crm/enquiries' : '#crm/lines';
      return '<a class="ov" href="' + href + '"><h3>' + esc(x.name) + '</h3><small>' + tr('No data source yet', 'لا يوجد مصدر بيانات بعد') + '</small></a>';
    })).join('');
    $('view').innerHTML = HEAD + envNote() + '<div class="overview-cards">' + cards + '</div>';
  }
  function envNote() { return '<p class="env-note"><b>' + tr('Test data.', 'بيانات تجريبية.') + '</b> ' + esc((DATA.notes && DATA.notes.environment) || '') + tr(' Times shown in ', ' الأوقات بتوقيت ') + esc(S.tz.replace('_', ' ')) + '.</p>'; }

  function phBlock(id, withName) {
    var s = SECTIONS.filter(function (x) { return x.id === id; })[0];
    var intro = withName ? '<h2>' + esc(s.name) + (s.page ? ' <small>(<a href="' + s.page + '">' + s.page + '</a>)</small>' : '') + '</h2>' : '';
    if (!withName && s.page) intro = '<p><a href="' + s.page + '">' + esc(tr('Open the contact form', 'فتح نموذج التواصل')) + '</a></p>';
    return '<div class="ph">' + intro +
      '<span class="status">Ready, no data yet</span><div><h3>What this section will show</h3><ul>' + (PLANNED[id] || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' +
      '<div><h3>What it needs</h3><p>' + esc(NEEDS[id] || NEEDS._default) + '</p></div></div>';
  }
  function renderPlaceholder(id) { $('view').innerHTML = HEAD + phBlock(id, false); }
  function renderLines() {
    $('view').innerHTML = HEAD + '<div class="ph-list">' + SECTIONS.filter(function (x) { return x.id !== 'overview' && !x.live && x.id !== 'enquiries'; }).map(function (x) { return phBlock(x.id, true); }).join('') + '</div>';
  }
  /* ---------- Question banks readiness (OMS-MND-261206-01, Dec 6 2026) ----------
     Dashboard under Assessment > Question banks. Data: the published
     snapshot data/bank-readiness.json (schema 1.0), tried live first via
     admin-analytics action "bankReadiness" with the same
     x-omsaze-admin-token header the page already uses; if that call fails
     or the action is not supported, the file is used and the snapshot
     label stays visible. Mapping (owner, Dec 6 2026, final): file codes
     MRS-U / UCS-U map to the admin exam keys university-iq-preparation /
     university-cognitive-skills; the other eight exams have no entry and
     show their proposed-blueprint area lists at zero, never a bare
     "no bank data yet". Valid = machine_checked
     (counts up as items pass the automated gates); Not validated =
     ready - machine_checked (counts down to zero); Approved =
     human_reviewed, Native = native_language_reviewed (both 0 today,
     shown as 0, never hidden). In-bank = ready, EN = english,
     AR = arabic. Nothing here invents a number: a missing field renders
     as an em dash, and no delete endpoint is ever called. "View an item"
     (Dec 6 2026) opens a read-only panel for the two university banks:
     the live bankItems action first, else the static sample in
     data/bank-samples.json with its fallback label. Dec 6 2026 fix
     round: the distribution moved out of the table into a full-width
     second row per exam (area names never truncate); the Actions column
     stacks the Generate row, View an item and Delete an item; the delete Confirm looks
     disabled until an item is shown. Dec 6 2026 pagination: one exam per
     page (voice note 2:55 PM, supersedes fixed Generate 5); Generate
     takes a typed number; View an item is on every exam page. */
  var QB_CODE_TO_KEY = { 'MRS-U': 'university-iq-preparation', 'UCS-U': 'university-cognitive-skills' };
  var QB_AREA_AR = { 'Numerical reasoning': 'التفكير العددي', 'Analytical reasoning': 'التفكير التحليلي', 'Logical reasoning': 'التفكير المنطقي', 'Verbal reasoning': 'التفكير اللفظي', 'Visual and spatial reasoning': 'التفكير البصري والمكاني', 'Abstract reasoning': 'التفكير المجرَّد', 'Imagination': 'التخيّل', 'Creative reasoning': 'التفكير الإبداعي', 'Critical thinking': 'التفكير الناقد', 'Information processing': 'معالجة المعلومات', 'Problem-solving': 'حل المشكلات', 'Attention': 'الانتباه', 'Decision-making': 'اتخاذ القرار', 'Working memory': 'الذاكرة العاملة', 'Cognitive flexibility': 'المرونة المعرفية', 'Planning': 'التخطيط' };
  /* Dec 6 2026 (exam areas): every exam row shows its own area list.
     The eight exams with no bank entry use the instrument's proposed
     blueprint areas (owner-supplied lists, from
     OMSAZE_University_Blueprints_v1.3.csv -- that file is NOT in this
     repo; the lists below are the owner's exact lists). Arabic labels
     come from QB_AREA_AR above, the same map the two university rows
     already use. */
  var QB_MRS_AREAS = ['Numerical reasoning', 'Analytical reasoning', 'Logical reasoning', 'Visual and spatial reasoning', 'Verbal reasoning', 'Abstract reasoning', 'Imagination', 'Creative reasoning'];
  var QB_COG_AREAS = ['Critical thinking', 'Problem-solving', 'Decision-making', 'Information processing', 'Attention', 'Working memory', 'Cognitive flexibility', 'Planning'];
  function qbEmptyAreas(key) { return /cognitive-assessment/.test(key) ? QB_COG_AREAS : QB_MRS_AREAS; }
  var QB_GEN = 0;
  /* Dec 6 2026 (pagination, owner voice note 2:55 PM -- supersedes the
     fixed Generate 5 and the earlier pagination note): one exam per
     page, ten pages. The table is gone: nothing lists all ten exams at
     once any more. */
  var QB_PAGE = 1;
  var QB_EXAM_KEYS = Object.keys(EXAMS);
  var QB_STATE = { data: null, src: null, genState: {} };
  var QB_DEL_DLG = null;
  var QB_VIEW_DLG = null;
  var QB_SAMPLES_CACHE = null;
  /* Dec 6 2026, item view: the read-only sample lives in
     data/bank-samples.json (one real pilot item per university bank,
     owner-supplied, machine-checked only, NO answer keys). That file is
     the clearly-labelled fallback slot: the panel tries the live
     bankItems action first; only if that action is unavailable (or
     returns no item) is the static sample shown, with the fallback
     label, and never as if it were live data. No answer key is ever
     read or shown: the file deliberately has none, and keys stay
     server-side. */
  var QB_SAMPLES_URL = 'data/bank-samples.json';
  function qbFinite(v) { return typeof v === 'number' && isFinite(v); }
  function qbNum(v) { return qbFinite(v) ? num(v) : '—'; }
  function qbAreaName(name) { return LANG === 'ar' ? (QB_AREA_AR[name] || name) : name; }
  /* Dec 6 2026 (mapping blocks): Arabic rendering of the data file's
     mapping decision, keyed by the exact English decision text -- copied
     from the public readiness page (its DECISION_AR). If the decision in
     the data file changes, the key no longer matches and the English
     decision is shown instead, so a stale translation is never shown. */
  var QB_DECISION_AR = { 'Apply proposed UCS-U area mapping: 5 Critical thinking, 15 Information processing. Mapping approval is not item quality approval.': 'تطبيق ربط المجالات المقترح لعناصر UCS-U: 5 في التفكير الناقد، 15 في معالجة المعلومات. الموافقة على الربط ليست موافقة على جودة العناصر.' };
  /* Date only, like the public readiness page ("5 December 2026" /
     "5 ديسمبر 2026"). The admin's fmtDate() is a full datetime formatter
     and is not used here. */
  function qbFmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    var monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var monthsAr = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var mo = parseInt(m[2], 10) - 1;
    if (mo < 0 || mo > 11) return String(iso);
    var day = parseInt(m[3], 10);
    if (LANG === 'ar') return day + ' ' + monthsAr[mo] + ' ' + m[1];
    return day + ' ' + monthsEn[mo] + ' ' + m[1];
  }
  function qbExamData(key) {
    var d = QB_STATE.data; if (!d) return null;
    var code = null;
    Object.keys(QB_CODE_TO_KEY).forEach(function (c) { if (QB_CODE_TO_KEY[c] === key) code = c; });
    return code ? (d.exams[code] || null) : null;
  }
  function qbNormalize(d) {
    if (!d || typeof d !== 'object') return null;
    if (d.data && typeof d.data === 'object' && Array.isArray(d.data.exams)) d = d.data;
    if (!Array.isArray(d.exams)) return null;
    var exams = {}, ok = false;
    d.exams.forEach(function (e) {
      if (!e || typeof e.exam !== 'string' || !e.exam) return;
      var t = e.total || {};
      if (!qbFinite(t.ready) || !qbFinite(t.machine_checked)) return;
      var areas = (Array.isArray(e.areas) ? e.areas : []).map(function (a) {
        if (!a || typeof a.area !== 'string' || !a.area) return null;
        if (!qbFinite(a.ready) || !qbFinite(a.machine_checked)) return null;
        return { name: a.area, ready: a.ready, valid: a.machine_checked,
          en: qbFinite(a.english) ? a.english : a.ready, ar: qbFinite(a.arabic) ? a.arabic : a.ready };
      }).filter(function (a) { return !!a; });
      exams[e.exam] = {
        code: e.exam,
        total: { ready: t.ready, valid: t.machine_checked,
          human: qbFinite(t.human_reviewed) ? t.human_reviewed : null,
          native: qbFinite(t.native_language_reviewed) ? t.native_language_reviewed : null,
          en: qbFinite(t.english) ? t.english : t.ready, ar: qbFinite(t.arabic) ? t.arabic : t.ready },
        areas: areas
      };
      ok = true;
    });
    if (!ok) return null;
    var g = d.grand_total || null, grand = null;
    if (g && qbFinite(g.ready) && qbFinite(g.machine_checked)) {
      grand = { ready: g.ready, valid: g.machine_checked,
        human: qbFinite(g.human_reviewed) ? g.human_reviewed : null,
        native: qbFinite(g.native_language_reviewed) ? g.native_language_reviewed : null,
        en: qbFinite(g.english) ? g.english : g.ready, ar: qbFinite(g.arabic) ? g.arabic : g.ready };
    } else {
      var r = 0, v = 0, h = 0, n = 0, en = 0, ar = 0, hn = false, nn = false;
      Object.keys(exams).forEach(function (k) { var t = exams[k].total; r += t.ready; v += t.valid; en += t.en; ar += t.ar; if (t.human != null) { h += t.human; hn = true; } if (t.native != null) { n += t.native; nn = true; } });
      grand = { ready: r, valid: v, human: hn ? h : null, native: nn ? n : null, en: en, ar: ar };
    }
    /* Dec 6 2026 (exam areas): the mapping decision and unmapped
       sections under the table read from the same file. */
    var mapping = (d.approved_ucs_u_mapping && typeof d.approved_ucs_u_mapping === 'object') ? d.approved_ucs_u_mapping : null;
    var unmapped = (d.unmapped_ucs_u && typeof d.unmapped_ucs_u === 'object') ? d.unmapped_ucs_u : null;
    return { exams: exams, grand: grand, generated_at: (typeof d.generated_at === 'string' ? d.generated_at : ''), mapping: mapping, unmapped: unmapped };
  }
  function qbLoad(gen) {
    call({ action: 'bankReadiness' }, token()).then(function (res) {
      var d = qbNormalize(res);
      if (gen !== QB_GEN) return;
      if (d) { QB_STATE.data = d; QB_STATE.src = 'live'; qbRenderBody(gen); }
      else qbLoadFile(gen);
    }).catch(function () { if (gen === QB_GEN) qbLoadFile(gen); });
  }
  function qbLoadFile(gen) {
    fetch('data/bank-readiness.json').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      if (gen !== QB_GEN) return;
      var d = qbNormalize(j);
      if (d) { QB_STATE.data = d; QB_STATE.src = 'file'; }
      else QB_STATE.src = 'error';
      qbRenderBody(gen);
    }).catch(function () { if (gen !== QB_GEN) return; QB_STATE.src = 'error'; qbRenderBody(gen); });
  }
  function qbRetry() {
    var gen = ++QB_GEN;
    var body = $('qbBody');
    if (body) body.innerHTML = '<p class="empty">' + esc(tr('Loading…', 'جارٍ التحميل…')) + '</p>';
    qbLoad(gen);
  }
  function renderQuestions() {
    var gen = ++QB_GEN;
    $('view').innerHTML = HEAD + '<div data-no-translate id="qbWrap"><div id="qbBody" aria-live="polite"><p class="empty">' + esc(tr('Loading…', 'جارٍ التحميل…')) + '</p></div></div>';
    if (QB_STATE.data) qbRenderBody(gen);
    else qbLoad(gen);
  }
  function qbRenderBody(gen) {
    if (gen !== QB_GEN) return;
    var body = $('qbBody'); if (!body) return;
    if (!QB_STATE.data) {
      body.innerHTML = '<p class="empty">' + esc(tr('Could not load the bank data.', 'تعذّر تحميل بيانات البنك.')) + '</p>' +
        '<button type="button" class="btn btn-line btn-sm" data-qbretry="1">' + esc(tr('Retry', 'إعادة المحاولة')) + '</button>';
      return;
    }
    body.innerHTML = qbHeadingHtml() + qbSourceHtml() + qbKpisHtml() + qbHonestyHtml() + qbPagerHtml() + qbMapDecHtml() + qbUnmappedHtml();
  }
  function qbSourceHtml() {
    var d = QB_STATE.data;
    var label = QB_STATE.src === 'live' ? tr('Live data', 'بيانات مباشرة') : tr('Published snapshot', 'لقطة منشورة');
    var gen = d.generated_at ? ' · ' + esc(tr('Generated', 'تاريخ الإنشاء')) + ' ' + esc(d.generated_at) : '';
    return '<p class="env-note">' + esc(label) + gen + '</p>';
  }
  function qbHonestyHtml() {
    var g = QB_STATE.data.grand;
    var hon3;
    if (g.human == null || g.native == null) hon3 = tr('Human and native-language review figures are not in this snapshot.', 'لا تتضمن هذه اللقطة أرقام المراجعة البشرية ومراجعة اللغة الأم.');
    else hon3 = tr('Human review: ', 'المراجعة البشرية: ') + qbNum(g.human) + ' · ' + tr('Native-language review: ', 'مراجعة اللغة الأم: ') + qbNum(g.native) + tr(' — neither has happened yet.', ' — ولم تحدث أيٌّ منهما بعد.');
    return '<p class="empty"><b>' + esc(tr('Inventory is not validated readiness', 'الجرد ليس جاهزية مُتحقَّقًا منها')) + '.</b> ' + esc(hon3) + '</p>';
  }
  function qbKpisHtml() {
    var g = QB_STATE.data.grand;
    var pct = g.ready > 0 ? Math.round(g.valid / g.ready * 100) : 0;
    return '<div class="kpis">' +
      kpi(esc(tr('In bank', 'في البنك')), num(g.ready), '<small>' + esc(tr('EN ', 'الإنجليزية ')) + num(g.en) + ' · ' + esc(tr('AR ', 'العربية ')) + num(g.ar) + '</small>') +
      kpi(esc(tr('Valid', 'الصالح')), num(g.valid), '<small>' + num(pct) + esc(tr('% of the bank', '٪ من البنك')) + '</small>', 'gold') +
      kpi(esc(tr('Not validated', 'غير المُتحقَّق منه')), num(g.ready - g.valid), '<small>' + esc(tr('Ready minus valid', 'الجاهز ناقص الصالح')) + '</small>') +
      kpi(esc(tr('Approved', 'المعتمَد')), qbNum(g.human), '<small>' + esc(tr('Native ', 'اللغة الأم ')) + qbNum(g.native) + '</small>') +
      '</div>';
  }
  function qbHeadingHtml() {
    return '<h2 class="qb-title">' + esc(tr('Question bank readiness', 'جاهزية بنك الأسئلة')) + '</h2>';
  }
  /* Dec 6 2026 (pagination, owner voice note 2:55 PM): one exam per
     page, ten pages, numbered 1 to 10 with Previous / Next and a clear
     end on page 10. The KPI totals stay visible above the pager and the
     mapping + unmapped blocks stay under it. Nothing lists all ten
     exams at once any more. */
  function qbPagerHtml() {
    var n = QB_EXAM_KEYS.length;
    var nums = '';
    for (var i = 1; i <= n; i++) {
      var cur = i === QB_PAGE;
      nums += '<button type="button" class="btn btn-sm' + (cur ? ' btn-navy' : ' btn-line') + '" data-qbpage="' + i + '"' + (cur ? ' aria-current="page"' : '') + '>' + num(i) + '</button>';
    }
    var prevDis = QB_PAGE <= 1 ? ' disabled' : '';
    var nextDis = QB_PAGE >= n ? ' disabled' : '';
    /* On the last page the Next control shows it is the end: disabled
       with an end label, not a dead click. */
    var nextLabel = QB_PAGE >= n ? tr('End', 'النهاية') : tr('Next', 'التالي');
    var nav = '<nav class="qb-pager" aria-label="' + esc(tr('Question bank pages', 'صفحات بنك الأسئلة')) + '">' +
      '<button type="button" class="btn btn-line btn-sm" data-qbprev="1"' + prevDis + '>' + esc(tr('Previous', 'السابق')) + '</button>' +
      '<span class="qb-pages" dir="ltr">' + nums + '</span>' +
      '<button type="button" class="btn btn-line btn-sm" data-qbnext="1"' + nextDis + '>' + esc(nextLabel) + '</button>' +
      '<span class="qb-pagelabel">' + esc(tr('Exam {n} of 10', 'الاختبار {n} من 10').replace('{n}', num(QB_PAGE))) + '</span>' +
      '</nav>';
    return nav + '<div class="qb-page-scroll" id="qbPageScroll">' + qbExamPageHtml(QB_EXAM_KEYS[QB_PAGE - 1]) + '</div>';
  }
  function qbGoPage(n) {
    if (!QB_STATE.data) return;
    n = Math.max(1, Math.min(QB_EXAM_KEYS.length, n | 0));
    if (n === QB_PAGE) return;
    QB_PAGE = n;
    qbRenderBody(QB_GEN);
  }
  function qbExamPageHtml(key) {
    var name = esc(examName(key));
    var ex = qbExamData(key);
    var head = '<div class="qb-exam-head"><h3>' + name + '</h3>' + (ex ? '<br><small class="lat">' + esc(ex.code) + '</small>' : '') + '</div>';
    return '<section class="qb-exam-page" aria-label="' + name + '">' + head + qbExamStatsHtml(ex) + (ex ? qbDistHtml(ex) : qbEmptyDistHtml(key)) + '<div class="qb-exam-actions">' + qbActionsHtml(key) + '</div></section>';
  }
  function qbExamStatsHtml(ex) {
    var t = ex ? ex.total : null;
    var notVal = t ? t.ready - t.valid : 0;
    var pct = (t && t.ready > 0) ? Math.round(t.valid / t.ready * 100) : 0;
    function stat(label, big, sub) {
      return '<div class="qb-stat"><span>' + label + '</span><b>' + big + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    }
    return '<div class="qb-stats">' +
      stat(esc(tr('In bank', 'في البنك')), num(t ? t.ready : 0), esc(tr('EN ', 'الإنجليزية ')) + num(t ? t.en : 0) + ' · ' + esc(tr('AR ', 'العربية ')) + num(t ? t.ar : 0)) +
      stat(esc(tr('Valid', 'الصالح')), num(t ? t.valid : 0), num(pct) + esc(tr('% of the bank', '٪ من البنك'))) +
      stat(esc(tr('Not validated', 'غير المُتحقَّق منه')), num(notVal), esc(tr('Ready minus valid', 'الجاهز ناقص الصالح'))) +
      stat(esc(tr('Approved', 'المعتمَد')), t ? qbNum(t.human) : num(0), esc(tr('Native ', 'اللغة الأم ')) + (t ? qbNum(t.native) : num(0))) +
      '</div>';
  }
  function qbDistHtml(ex) {
    if (!ex.areas.length) return '<span class="empty">' + esc(tr('No area breakdown', 'لا يوجد توزيع حسب المجال')) + '</span>';
    var rad = LANG === 'ar' ? '4px 0 0 4px' : '0 4px 4px 0';
    /* Dec 6 2026 (owner: "I need numbering yellow"): every area row carries
       its number 1..8 before the name, so areas can be referred to by
       number. The number lives inside the label cell -- no column, order,
       bar or count changes. */
    return '<div class="hbars qb-hbars">' + ex.areas.map(function (a, i) {
      var pct = a.ready > 0 ? Math.round(a.valid / a.ready * 100) : 0;
      var tip = esc(tr('EN ', 'الإنجليزية ')) + num(a.en) + ' · ' + esc(tr('AR ', 'العربية ')) + num(a.ar);
      var label = esc(qbAreaName(a.name));
      return '<div class="hbar" data-tip="' + tip + '"><span class="hb-label" title="' + label + '"><span class="hb-num">' + num(i + 1) + '</span>' + label + '</span>' +
        '<span class="hb-track"><span class="hb-fill" style="width:' + pct + '%;border-radius:' + rad + '"></span></span>' +
        '<span class="hb-val">' + num(a.valid) + ' / ' + num(a.ready) + '</span></div>';
    }).join('') + '</div>';
  }
  function qbEmptyDistHtml(key) {
    var rad = LANG === 'ar' ? '4px 0 0 4px' : '0 4px 4px 0';
    var bars = '<div class="hbars qb-hbars">' + qbEmptyAreas(key).map(function (n) {
      return '<div class="hbar"><span class="hb-label">' + esc(qbAreaName(n)) + '</span>' +
        '<span class="hb-track"><span class="hb-fill" style="width:0%;border-radius:' + rad + '"></span></span>' +
        '<span class="hb-val">0 <span class="qb-notbanked">' + esc(tr('not yet banked', 'لم تُودَع بعد')) + '</span></span></div>';
    }).join('') + '</div>';
    return bars + '<p class="empty qb-proposed">' + esc(tr("Areas from the instrument's proposed blueprint. No blueprint approved and no items banked for this exam yet.", 'المجالات مأخوذة من المخطط المقترح للأداة. لا يوجد مخطط معتمَد ولا عناصر مودعة لهذا الاختبار بعد.')) + '</p>';
  }
  /* Dec 6 2026 (exam areas): the two blocks that exist only on the
     public readiness page, mirrored here under the table, read-only,
     from the same data file fields. Wording and structure follow that
     page (its STRINGS, DECISION_AR and renderUnmapped); the public page
     itself is untouched. */
  function qbMapDecHtml() {
    var d = QB_STATE.data, m = d && d.mapping;
    if (!m || !m.approved_on) return '';
    var text = tr('Approved on {date}: the 20 formerly unmapped UCS-U items are mapped (5 Critical thinking, 15 Information processing). Mapping approval is not item quality approval.', 'تمت الموافقة بتاريخ {date}: رُبطت عناصر UCS-U العشرون التي كانت غير مربوطة (5 في التفكير الناقد، 15 في معالجة المعلومات). الموافقة على الربط ليست موافقة على جودة العناصر.').replace('{date}', qbFmtDate(m.approved_on));
    var h = '<section class="qb-mapdec" aria-labelledby="qbMapDecTitle">' +
      '<h2 id="qbMapDecTitle">' + esc(tr('Mapping decision', 'قرار الربط')) + '</h2>' +
      '<p>' + esc(text) + '</p>';
    /* Approval source: the public page does not render the message IDs,
       so only the channel from the data file is shown (the owner asked
       for the approval source; the wamid IDs are opaque identifiers). */
    var src = m.approval_source && m.approval_source.channel;
    if (src) h += '<p><span class="qb-mut">' + esc(tr('Approval source:', 'مصدر الموافقة:')) + '</span> <span class="lat">' + esc(src) + '</span></p>';
    return h + '</section>';
  }
  function qbUnmappedHtml() {
    var d = QB_STATE.data, u = d && d.unmapped, m = d && d.mapping;
    if (!u) return '';
    if (u.count === 0 && m && Array.isArray(m.items) && m.items.length) {
      var approvedCount = m.count || m.items.length;
      var byArea = {};
      m.items.forEach(function (it) { var k = it.approved_area || ''; byArea[k] = (byArea[k] || 0) + 1; });
      var breakdown = Object.keys(byArea).sort().map(function (k) {
        return esc(qbAreaName(k)) + ': ' + num(byArea[k]);
      }).join(' · ');
      var lis = '';
      m.items.forEach(function (it) {
        lis += '<li class="qb-um-item"><b>' + esc(it.item_code) + '</b>' +
          '<br><span class="qb-mut">' + esc(tr('Approved area:', 'المجال المعتمَد:')) + ' ' + esc(qbAreaName(it.approved_area)) + ' · <span class="lat">' + esc(m.approved_on) + '</span></span></li>';
      });
      var dec = (LANG === 'ar' && QB_DECISION_AR[m.decision]) ? QB_DECISION_AR[m.decision] : null;
      var decHtml = dec ? esc(dec) : '<span class="lat">' + esc(m.decision) + '</span>';
      return '<section class="qb-unmapped" aria-labelledby="qbUnmappedTitle">' +
        '<h2 id="qbUnmappedTitle">' + esc(tr('UCS-U mapping approved', 'تم اعتماد ربط عناصر UCS-U')) + ' (' + num(approvedCount) + ')</h2>' +
        '<p>' + esc(tr('Approved areas:', 'المجالات المعتمَدة:')) + ' ' + breakdown + '.</p>' +
        '<p><span class="qb-mut">' + esc(tr('Decision (from the data file):', 'نص القرار (من ملف البيانات):')) + '</span> ' + decHtml + '</p>' +
        '<ul>' + lis + '</ul></section>';
    }
    var items = Array.isArray(u.items) ? u.items : [];
    var byArea2 = {};
    items.forEach(function (it) { var k = it.proposed_area || ''; byArea2[k] = (byArea2[k] || 0) + 1; });
    var breakdown2 = Object.keys(byArea2).sort().map(function (k) {
      return esc(qbAreaName(k)) + ': ' + num(byArea2[k]);
    }).join(' · ');
    var lis2 = '';
    items.forEach(function (it) {
      lis2 += '<li class="qb-um-item"><b>' + esc(it.item_code) + '</b> · ' + esc(it.sub_competency) +
        '<br><span class="qb-mut">' + esc(tr('Original:', 'الأصل:')) + ' ' + esc(it.original_competency) + ' — ' + esc(it.original_framework_competency) + '</span>' +
        '<br><span class="qb-mut">' + esc(tr('Proposed:', 'المقترح:')) + ' ' + esc(qbAreaName(it.proposed_area)) + ' · ' + esc(tr('proposal only — not applied', 'مقترح فقط — لم يُطبَّق')) + '</span>' +
        '<br><span class="qb-mut">' + esc(tr('Review needed:', 'المراجعة المطلوبة:')) + ' ' + esc(it.review_needed) + '</span>' +
        '<br><span class="qb-mut">' + esc(tr('Not counted toward target', 'غير محسوبة ضمن الهدف')) + '</span></li>';
    });
    return '<section class="qb-unmapped" aria-labelledby="qbUnmappedTitle">' +
      '<h2 id="qbUnmappedTitle">' + esc(tr('Unmapped UCS-U items', 'عناصر UCS-U غير المرتبطة')) + ' (' + num(u.count) + ')</h2>' +
      '<p>' + esc(tr('Excluded from all totals.', 'مستثناة من جميع الإجماليات.')) + ' ' + esc(tr('Proposed areas only:', 'المجالات المقترحة فقط:')) + ' ' + breakdown2 + '. ' + esc(tr('Blueprint-owner approval and construct-fit review remain open. Original items unchanged.', 'لا تزال موافقة مالك المخطط ومراجعة ملاءمة البنية مفتوحتين. والعناصر الأصلية دون تغيير.')) + '</p>' +
      '<ul>' + lis2 + '</ul></section>';
  }
  function qbActionsHtml(key) {
    var st = QB_STATE.genState[key] || { st: 'idle' };
    var label = st.st === 'queued' ? tr('Queued…', 'في الانتظار…') : st.st === 'running' ? tr('Running…', 'قيد التشغيل…') : tr('Generate', 'توليد');
    var dis = (st.st === 'queued' || st.st === 'running') ? ' disabled' : '';
    /* Dec 6 2026 (pagination, owner voice note 2:55 PM -- supersedes the
       fixed Generate 5): Generate takes a number the owner types -- one
       number input plus one generate action per exam. The typed count is
       kept in genState so it survives page changes. View an item is on
       every exam page now: on an exam with no bank data the panel
       honestly says the item source is not connected. */
    var n = (st.count && st.count > 0) ? st.count : 5;
    return '<div class="qb-actions"><div class="qb-genrow">' +
      '<input type="number" id="qb-gennum-' + key + '" class="qb-gennum" min="1" step="1" value="' + n + '" aria-label="' + esc(tr('Number of questions to generate', 'عدد الأسئلة المطلوب توليدها')) + '"' + dis + '>' +
      '<button type="button" class="btn btn-navy btn-sm" id="qb-genbtn-' + key + '" data-qbgen="' + key + '"' + dis + '>' + esc(label) + '</button></div>' +
      '<button type="button" class="btn btn-line btn-sm" data-qbview="' + key + '">' + esc(tr('View an item', 'عرض عنصر')) + '</button>' +
      '<button type="button" class="btn btn-line btn-sm" data-qbdel="' + key + '">' + esc(tr('Delete an item', 'حذف عنصر')) + '</button>' +
      '<div id="qb-gen-' + key + '" style="font-size:.95rem;color:var(--ink-2)">' + qbGenStatusHtml(key) + '</div></div>';
  }
  function qbGenStatusHtml(key) {
    var st = QB_STATE.genState[key];
    if (!st || st.st === 'idle') return '';
    if (st.st === 'not-configured') return esc(tr('Generation is not connected yet: needs the generation function and the Gemini key', 'التوليد غير متصل بعد: يحتاج إلى دالة التوليد ومفتاح Gemini'));
    if (st.st === 'running') return esc(st.msg || tr('Generation started.', 'بدأ التوليد.'));
    return esc(tr('Queued…', 'في الانتظار…'));
  }
  function qbGenerate(key) {
    var st = QB_STATE.genState[key] || (QB_STATE.genState[key] = { st: 'idle' });
    if (st.st === 'queued' || st.st === 'running') return;
    /* Dec 6 2026 (pagination): the owner types the count -- any positive
       whole number; 5 when the input is empty or invalid. */
    var n = 5;
    var inp = $('qb-gennum-' + key);
    if (inp) { var v = parseInt(inp.value, 10); if (isFinite(v) && v > 0) n = Math.floor(v); }
    st.count = n;
    st.st = 'queued'; st.msg = ''; qbRenderGen(key);
    call({ action: 'generateQuestions', exam: key, count: n, languages: ['ar', 'en'] }, token()).then(function (res) {
      if (res && (res.error || res.unsupported || res.ok === false)) st.st = 'not-configured';
      else { st.st = 'running'; st.msg = (res && typeof res.message === 'string') ? res.message : ''; }
      qbRenderGen(key);
    }).catch(function () { st.st = 'not-configured'; st.msg = ''; qbRenderGen(key); });
  }
  function qbRenderGen(key) {
    var btn = $('qb-genbtn-' + key), box = $('qb-gen-' + key);
    if (!btn && !box) return;
    var st = QB_STATE.genState[key] || { st: 'idle' };
    if (btn) {
      btn.textContent = st.st === 'queued' ? tr('Queued…', 'في الانتظار…') : st.st === 'running' ? tr('Running…', 'قيد التشغيل…') : tr('Generate', 'توليد');
      btn.disabled = (st.st === 'queued' || st.st === 'running');
    }
    if (box) box.innerHTML = qbGenStatusHtml(key);
  }
  function qbDeleteDlg() {
    if (QB_DEL_DLG) return QB_DEL_DLG;
    var d = document.createElement('dialog');
    d.className = 'txn-dialog'; d.id = 'qbDelDialog';
    document.body.appendChild(d);
    QB_DEL_DLG = d;
    return d;
  }
  /* Dec 7 2026 (owner: two-tier delete, both plainly not connected): an item
     leaves the pools one of two ways -- marked deleted, which is restorable, or
     deleted permanently, which is not. Neither is connected until the delete
     function is deployed, so both are written as text with their state spelled
     out: nothing here is a control that looks live. */
  function qbDelTiers() {
    function row(title, what, state) {
      return '<div class="qb-del2-row"><b>' + esc(title) + '</b><p>' + esc(what) + '</p><span class="qb-del2-off">' + esc(state) + '</span></div>';
    }
    return '<div class="qb-del2"><h3>' + esc(tr('Two ways to remove an item', 'طريقتان لحذف عنصر')) + '</h3>' +
      row(tr('Mark as deleted', 'تعليم كمحذوف'),
        tr('Takes the item out of every pool. It stays on record and can be restored.', 'يخرج العنصر من كل المجموعات. يبقى في السجل ويمكن استعادته.'),
        tr('Not connected — nothing is marked deleted until the delete function is deployed.', 'غير متصل — لا يُعلَّم أي عنصر كمحذوف حتى تُنشر وظيفة الحذف.')) +
      row(tr('Delete permanently', 'حذف نهائي'),
        tr('Removes the item and its history for good. It cannot be undone.', 'يحذف العنصر وسجله نهائيًا. لا يمكن التراجع عنه.'),
        tr('Not connected — nothing is deleted until the delete function is deployed.', 'غير متصل — لا يُحذف أي شيء حتى تُنشر وظيفة الحذف.')) +
      '</div>';
  }
  function qbOpenDelete(key) {
    var d = qbDeleteDlg();
    d.innerHTML = '<div class="txn-dialog-head"><h2>' + esc(tr('Delete an item', 'حذف عنصر')) + '</h2><button type="button" class="icon-btn" data-qbdel-close="1" aria-label="' + esc(tr('Close', 'إغلاق')) + '">&times;</button></div>' +
      '<div id="qbDelBody"><p class="empty" style="padding:1rem 1.25rem 1.4rem">' + esc(tr('Loading…', 'جارٍ التحميل…')) + '</p></div>' +
      qbDelTiers() +
      '<div style="display:flex;gap:.5rem;justify-content:flex-end;padding:0 1.25rem 1.2rem"><button type="button" class="btn btn-line btn-sm" data-qbdel-close="1">' + esc(tr('Close', 'إغلاق')) + '</button></div>';
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    call({ action: 'bankItems', exam: key, status: 'not_validated', limit: 1 }, token()).then(function (res) {
      var item = qbFirstItem(res);
      var body = $('qbDelBody'); if (!body || !d.open) return;
      if (!item) {
        body.innerHTML = '<p class="empty" style="padding:1rem 1.25rem 1.4rem">' + esc(tr('No unvalidated item was found for this exam.', 'لم يتم العثور على عنصر غير مُتحقَّق منه لهذا الاختبار.')) + '</p>';
        return;
      }
      body.innerHTML = '<dl>' +
        '<dt>' + esc(tr('Code', 'الرمز')) + '</dt><dd>' + esc(item.code) + '</dd>' +
        '<dt>' + esc(tr('Area', 'المجال')) + '</dt><dd>' + esc(qbAreaName(item.area)) + '</dd>' +
        '<dt>' + esc(tr('English text', 'النص الإنجليزي')) + '</dt><dd>' + esc(item.en) + '</dd>' +
        '<dt>' + esc(tr('Arabic text', 'النص العربي')) + '</dt><dd>' + esc(item.ar) + '</dd>' +
        '<dt>' + esc(tr('Status', 'الحالة')) + '</dt><dd>' + esc(item.status) + '</dd></dl>';
      var c = $('qbDelConfirm'); if (c) c.disabled = false;
    }).catch(function (e) {
      var body = $('qbDelBody'); if (!body || !d.open) return;
      /* Dec 6 2026 fix round: in Arabic mode the message is the Arabic
         sentence only -- the raw English error text is dropped. English
         mode keeps its sentence plus the error text. */
      var msg = esc(tr('Could not load an item.', 'تعذّر تحميل العنصر.'));
      if (LANG !== 'ar' && e && e.message) msg += ' ' + esc(errText(e));
      body.innerHTML = '<p class="empty" style="padding:1rem 1.25rem 1.4rem">' + msg + '</p>';
    });
  }
  function qbOptList(v) {
    if (!Array.isArray(v)) return null;
    var out = v.filter(function (o) { return typeof o === 'string' && o !== ''; });
    return out.length ? out : null;
  }
  function qbFirstItem(res) {
    var raw = null;
    if (!res || typeof res !== 'object') return null;
    if (Array.isArray(res)) raw = res[0];
    else if (Array.isArray(res.items)) raw = res.items[0];
    else if (res.data && Array.isArray(res.data.items)) raw = res.data.items[0];
    else if (res.data && typeof res.data === 'object') raw = res.data;
    else if (res.item && typeof res.item === 'object') raw = res.item;
    else raw = res;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var code = raw.code || raw.item_code || raw.id || '';
    var en = raw.english || raw.en_text || raw.text_en || raw.question_en || '';
    var ar = raw.arabic || raw.ar_text || raw.text_ar || raw.question_ar || '';
    var area = raw.area || raw.domain || '';
    var status = raw.status || '';
    if (!code && !en && !ar) return null;
    /* Options: bilingual fields first; a single plain array is kept
       language-neutral (shown under "Options", never guessed as
       English). No answer key is read here: none is ever shown. */
    var optsEn = qbOptList(raw.options_en || raw.optionsEn) || qbOptList(raw.options && raw.options.en);
    var optsAr = qbOptList(raw.options_ar || raw.optionsAr) || qbOptList(raw.options && raw.options.ar);
    var optsNeutral = (!optsEn && !optsAr) ? qbOptList(raw.options) : null;
    return { code: code || '—', en: en || '—', ar: ar || '—', area: area || '—', status: status || '—',
      competency: raw.competency || '', sub: raw.sub_competency || raw.subCompetency || '',
      difficulty: raw.difficulty_band || raw.difficultyBand || (raw.difficulty != null ? String(raw.difficulty) : ''),
      optionsEn: optsEn, optionsAr: optsAr, options: optsNeutral };
  }
  function qbOptsHtml(list) {
    if (!list || !list.length) return null;
    return '<ol class="qb-view-opts">' + list.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ol>';
  }
  /* One read-only rendering for both sources. The source line is part
     of the panel: a live bank item and the static sample are never
     shown as if they were the same thing. */
  function qbItemHtml(item, source) {
    var src = source === 'live'
      ? tr('Live item from the bank.', 'عنصر حي من البنك.')
      : tr('Read-only sample, one real pilot item, machine-checked, not a live bank record, no human or native review yet.', 'عيّنة للقراءة فقط، عنصر تجريبي حقيقي واحد، مفحوص آليًا، وليست سجلًا حيًا في البنك، ولم تخضع بعد لمراجعة بشرية أو مراجعة لغة أم.');
    var h = '<p class="qb-view-src">' + esc(src) + '</p><dl>';
    h += '<dt>' + esc(tr('Code', 'الرمز')) + '</dt><dd>' + esc(item.code) + '</dd>';
    if (item.competency) h += '<dt>' + esc(tr('Competency', 'الكفاءة')) + '</dt><dd>' + esc(qbAreaName(item.competency)) + '</dd>';
    else if (item.area && item.area !== '—') h += '<dt>' + esc(tr('Area', 'المجال')) + '</dt><dd>' + esc(qbAreaName(item.area)) + '</dd>';
    if (item.sub) h += '<dt>' + esc(tr('Sub-competency', 'الكفاءة الفرعية')) + '</dt><dd>' + esc(item.sub) + '</dd>';
    if (item.difficulty) h += '<dt>' + esc(tr('Difficulty', 'الصعوبة')) + '</dt><dd>' + esc(item.difficulty) + '</dd>';
    h += '<dt>' + esc(tr('English text', 'النص الإنجليزي')) + '</dt><dd class="qb-view-prompt">' + esc(item.en) + '</dd>';
    h += '<dt>' + esc(tr('Arabic text', 'النص العربي')) + '</dt><dd class="qb-view-prompt">' + esc(item.ar) + '</dd>';
    var oe = qbOptsHtml(item.optionsEn), oa = qbOptsHtml(item.optionsAr), oo = qbOptsHtml(item.options);
    if (oe) h += '<dt>' + esc(tr('English options', 'الخيارات الإنجليزية')) + '</dt><dd>' + oe + '</dd>';
    if (oa) h += '<dt>' + esc(tr('Arabic options', 'الخيارات العربية')) + '</dt><dd>' + oa + '</dd>';
    if (oo) h += '<dt>' + esc(tr('Options', 'الخيارات')) + '</dt><dd>' + oo + '</dd>';
    h += '<dt>' + esc(tr('Status', 'الحالة')) + '</dt><dd>' + esc(item.status) + '</dd></dl>';
    return h;
  }
  function qbViewDlg() {
    if (QB_VIEW_DLG) return QB_VIEW_DLG;
    var d = document.createElement('dialog');
    d.className = 'txn-dialog'; d.id = 'qbViewDialog';
    document.body.appendChild(d);
    QB_VIEW_DLG = d;
    return d;
  }
  function qbOpenView(key) {
    var d = qbViewDlg();
    d.innerHTML = '<div class="txn-dialog-head"><h2>' + esc(tr('View an item', 'عرض عنصر')) + '</h2><button type="button" class="icon-btn" data-qbview-close="1" aria-label="' + esc(tr('Close', 'إغلاق')) + '">&times;</button></div>' +
      '<div id="qbViewBody"><p class="empty" style="padding:1rem 1.25rem 1.4rem">' + esc(tr('Loading…', 'جارٍ التحميل…')) + '</p></div>' +
      '<div style="display:flex;gap:.5rem;justify-content:flex-end;padding:0 1.25rem 1.2rem"><button type="button" class="btn btn-line btn-sm" data-qbview-close="1">' + esc(tr('Close', 'إغلاق')) + '</button></div>';
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    /* Precedence: the live bankItems action first (same call shape as
       the delete dialog: exam, status not_validated, limit 1 -- so the
       item shown is a not-yet-validated one); the static sample in
       data/bank-samples.json only if that action is unavailable or
       returns no item. The two sources are never shown as one. */
    call({ action: 'bankItems', exam: key, status: 'not_validated', limit: 1 }, token()).then(function (res) {
      var item = qbFirstItem(res);
      var body = $('qbViewBody'); if (!body || !d.open) return;
      if (item) { body.innerHTML = qbItemHtml(item, 'live'); return; }
      qbLoadSample(key, d);
    }).catch(function () { qbLoadSample(key, d); });
  }
  function qbLoadSample(key, d) {
    var code = null;
    Object.keys(QB_CODE_TO_KEY).forEach(function (c) { if (QB_CODE_TO_KEY[c] === key) code = c; });
    function fail() {
      var body = $('qbViewBody'); if (!body || !d.open) return;
      body.innerHTML = '<p class="empty" style="padding:1rem 1.25rem 1.4rem">' + esc(tr('The item source is not connected.', 'مصدر العنصر غير متصل.')) + '</p>';
    }
    if (!code) { fail(); return; }
    function use(j) {
      var body = $('qbViewBody'); if (!body || !d.open) return;
      var items = (j && Array.isArray(j.items)) ? j.items : [], it = null;
      items.forEach(function (x) { if (x && x.exam_code === code) it = x; });
      if (!it) { fail(); return; }
      body.innerHTML = qbItemHtml(qbNormalizeSample(it), 'sample');
    }
    if (QB_SAMPLES_CACHE) { use(QB_SAMPLES_CACHE); return; }
    fetch(QB_SAMPLES_URL).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) { QB_SAMPLES_CACHE = j; use(j); }).catch(fail);
  }
  /* The static sample slot: data/bank-samples.json, one real pilot item
     per university bank. No answer key is read or shown anywhere here:
     the file deliberately has none, and keys stay server-side. */
  function qbNormalizeSample(it) {
    return {
      code: it.code || '—',
      competency: it.competency || '',
      sub: it.sub_competency || '',
      difficulty: it.difficulty_band || (it.difficulty != null ? String(it.difficulty) : ''),
      en: it.prompt_en || '—',
      ar: it.prompt_ar || '—',
      optionsEn: Array.isArray(it.options_en) ? it.options_en : null,
      optionsAr: Array.isArray(it.options_ar) ? it.options_ar : null,
      options: null,
      area: '',
      status: it.status || '—'
    };
  }
  function qbCloseView() { if (QB_VIEW_DLG) QB_VIEW_DLG.close(); }
  function qbCloseDelete() { if (QB_DEL_DLG) QB_DEL_DLG.close(); }
  function renderErpInterface() {
    $('view').innerHTML = HEAD + '<div class="ph"><span class="status">' + esc(tr('Prepared, not connected', 'مُعدة، غير متصلة')) + '</span>' +
      '<div><h3>' + esc(tr('Today', 'حاليًا')) + '</h3><p>' + esc(tr('Invoices and payments are posted to the internal OMSAZE ERP records (customer, request and seat records). No external system is needed.', 'تُرحَّل الفواتير والمدفوعات إلى سجلات OMSAZE الداخلية (العميل والطلب والمقاعد). لا حاجة لنظام خارجي.')) + '</p></div>' +
      '<div><h3>' + esc(tr('External ERP (future)', 'ERP خارجي (مستقبلًا)')) + '</h3><ul>' +
      '<li>' + esc(tr('Interface OMSAZE ERP v1: JSON envelope, HMAC-SHA256 or bearer sign-in, idempotent message IDs, retries.', 'واجهة OMSAZE ERP v1: رسالة JSON، توقيع HMAC-SHA256 أو رمز، معرفات رسائل غير مكررة، إعادة المحاولة.')) + '</li>' +
      '<li>' + esc(tr('Messages: invoice issued, payment received, reconciliation period export.', 'الرسائل: إصدار فاتورة، استلام دفعة، تصدير فترة التسوية.')) + '</li>' +
      '<li>' + esc(tr('Switch: System settings > Email & ERP delivery > ERP destination (internal, external webhook, off).', 'التفعيل: إعدادات النظام > البريد والإرسال > وجهة ERP (داخلي، ربط خارجي، إيقاف).')) + '</li></ul>' +
      '<p><a href="#settings/delivery">' + esc(tr('Open delivery settings', 'فتح إعدادات الإرسال')) + '</a> · <a href="#finance/reconciliation">' + esc(tr('Reconciliation export', 'تصدير التسوية')) + '</a></p></div></div>';
  }
  function renderAccess() {
    $('view').innerHTML = HEAD + '<div class="ph"><div><h3>' + esc(tr('Sign-in', 'تسجيل الدخول')) + '</h3><p>' + esc(tr('Only the owner email can sign in: a one-time email code plus the passcode. The session lasts 30 minutes in this browser tab and is shared by every admin tab.', 'يدخل بريد المالك فقط: رمز لمرة واحدة بالبريد مع كلمة المرور. تستمر الجلسة 30 دقيقة في علامة التبويب هذه وتشمل كل أقسام الإدارة.')) + '</p>' +
      (DEMO ? '' : '<button type="button" class="btn btn-line btn-sm" id="signOut2">' + esc(tr('Sign out', 'تسجيل الخروج')) + '</button>') + '</div>' +
      '<div><h3>' + esc(tr('Language', 'اللغة')) + '</h3><p>' + esc(tr('The admin menus follow the language chosen here or in the side menu. Pricing screens switch too.', 'قوائم الإدارة تتبع اللغة المختارة هنا أو في القائمة الجانبية. شاشات التسعير تتغير أيضًا.')) + '</p>' +
      '<button type="button" class="btn btn-navy btn-sm" data-setlang="' + (LANG === 'ar' ? 'en' : 'ar') + '">' + (LANG === 'ar' ? 'English' : 'العربية') + '</button></div></div>';
  }
  function setLang(l) {
    LANG = l === 'ar' ? 'ar' : 'en';
    try { localStorage.setItem('omsaze-language', LANG); } catch (e) { /* ignore */ }
    applyLoginLang();   /* first: the login chrome has no DATA to render */
    if (window.OmsCommerce && window.OmsCommerce.setLang) window.OmsCommerce.setLang(LANG);
    if (window.OmsQ2C && window.OmsQ2C.setLang) window.OmsQ2C.setLang(LANG);
    if (DATA) { remapCountryNames(); route(); applyWsLang($('view')); }   /* login screen: no workspace to render */
  }

  /* ---------- Assessment ---------- */
  function seg(name, opts, cur) { return '<div class="seg" role="group" aria-label="' + name + '">' + opts.map(function (o) { return '<button type="button" data-' + name + '="' + o.id + '" aria-pressed="' + (o.id === cur) + '">' + esc(o.name) + '</button>'; }).join('') + '</div>'; }
  function renderAssessment(part) {
    part = part || CUR.part || 'analytics'; CUR.part = part;
    var A = part === 'analytics', P = part === 'payments', R = part === 'reports' || part === 'certificates';
    var list = rows(), s = sum(list), prev = prevRange(S.period), ps = prev ? sum(rows({ range: prev })) : null;
    var checkouts = s.n, avg = s.paid ? s.paidAmt / s.paid : 0;
    function delta(a, b) { if (!ps) return '<small>Since the first payment</small>'; if (!b) return '<small>' + tr(a ? 'New vs previous period' : 'Same as previous period', a ? 'جديد مقارنة بالفترة السابقة' : 'كما في الفترة السابقة') + '</small>'; var d = Math.round((a - b) / b * 100); return '<small class="' + (d >= 0 ? 'up' : 'down') + '">' + (d >= 0 ? '+' : '') + d + tr('% vs previous period', '% مقارنة بالفترة السابقة') + '</small>'; }
    var h = HEAD;
    if (A || P || R) h += envNote();
    if (A || P) {
      h += '<div class="filters">' + seg('period', PERIODS, S.period) +
        '<label>Measure <select id="measure"><option value="revenue">Paid revenue</option><option value="count">Paid payments</option><option value="all">All transactions</option></select></label>' +
        '<label>Currency <select id="cur"><option>EGP</option><option>USD</option></select></label>' +
        '<label>' + esc(tr('Time zone', 'المنطقة الزمنية')) + ' <select id="tz"><option value="Africa/Cairo">' + esc(tr('Cairo', 'القاهرة')) + '</option>' +
        '<option value="Asia/Riyadh">' + esc(tr('Riyadh', 'الرياض')) + '</option><option value="UTC">UTC</option></select></label></div>';
      h += chipsHtml();
      h += '<div class="kpis">' +
        kpi('Paid revenue', money(s.paidAmt), delta(s.paidAmt, ps && ps.paidAmt), 'gold') +
        kpi('Paid payments', num(s.paid), delta(s.paid, ps && ps.paid)) +
        kpi('Average ticket', s.paid ? money(avg) : 'n/a', '<small>Per paid payment</small>') +
        kpi('Checkout success', pct(s.paid + s.refunded, checkouts), '<small>' + num(s.paid + s.refunded) + tr(' of ', ' من ') + num(checkouts) + tr(' checkouts', ' عمليات دفع') + '</small>') +
        kpi('Refunded', num(s.refunded), '<small>' + money(s.refAmt) + '</small>') +
        kpi('Rejected', num(s.rejected), '<small>Declined, failed or voided</small>') + '</div>';
    }
    if (R) h += '<div class="filters">' + seg('period', PERIODS, S.period) + '</div>';
    h += '<div class="grid">';
    if (A || P) h += card('wide', 'Period summary', 'Click a period to see its transactions', periodTable());
    if (A) {
      h += card('two-thirds', timeTitle(), measureName(), '<div class="chart" id="timeChart"></div>');
      h += card('third', 'By status', 'All transactions in the period', statusBlock(rows({ skip: 'status' })));
      h += card('', 'By country', measureName() + ' &middot; ' + tr('self-reported at registration', 'يُبلَّغ عنه ذاتيًا عند التسجيل'), '<div id="cCountry"></div>');
      h += card('', 'By age', measureName() + ' &middot; ' + tr('age at payment', 'العمر عند الدفع'), '<div id="cAge"></div>');
      h += card('', 'By exam', measureName(), '<div id="cExam"></div>');
      h += card('', 'Checkout funnel', 'Exams started to payment in the period', funnel());
      h += card('', 'Hour of day', measureName() + tr(' by local hour', ' حسب الساعة المحلية'), '<div class="chart" id="hourChart"></div>');
      h += card('', 'Day of week', measureName() + tr(' by weekday', ' حسب يوم الأسبوع'), '<div id="cWeekday"></div>');
      h += card('', 'Insights', 'Worked out from the data in view', '<ul class="insights">' + insights(list, s).map(function (t, i) { return '<li><i>' + (i + 1) + '</i><span>' + t + '</span></li>'; }).join('') + '</ul>');
      h += card('', 'Visitors by country', 'MindProof site visits in the period', '<div id="cVisits"></div>');
    }
    if (A || P) h += card('wide', 'Transactions', 'Every transaction behind the numbers above', txnBlock(), 'txnCard');
    if (part === 'pricing') {
      h += card('wide', 'Prices', 'One table for Individual and Corporate prices. Type a new price, tick Activate, optionally pick a start date, and Apply: the new price starts then, the old price closes at the same moment and stays in the history.', pricesBlock(), 'priceCard');
      /* OMS-MND-261130-01 */ h += card('wide', tr('Assessment price list', 'قائمة أسعار الاختبارات'), tr('Assessments for Individuals, Corporate default and each company: questions, time, prices (USD, EGP, SAR) and the promotion in force.', 'الاختبارات للأفراد والشركات وكل شركة: الأسئلة والمدة والأسعار (دولار، جنيه، ريال) والعرض الساري.'), '<div id="commerce"></div>', 'commerceCard');
    }
    /* Dec 7 2026 (owner: "Why promotion in Exam Settings! Move it to the Promotions tab page"):
       the promotion plan lives here now, not on Exam settings. Nothing is applied until the
       commerce-admin function is deployed, and the block says so. */
    if (part === 'promotions') h += card('wide', 'Promotion plan', tr('Plan name, which exams it applies to, discount type and value, start and end date. Nothing is applied until the commerce-admin function is deployed.', 'اسم الخطة، والاختبارات التي تنطبق عليها، ونوع الخصم وقيمته، وتاريخ البدء والانتهاء. لا يُطبَّق شيء حتى تُنشر وظيفة commerce-admin.'), '<div id="promoPlan"></div>', 'promoPlanCard');
    var CM = { pricing: ['assess', 'prices'], promotions: ['promos'], fx: ['fx'], locks: ['money'], rules: ['policy'], audit: ['audit'] }[part];
    if (CM && part !== 'pricing') h += card('wide', tr('Pricing, currency and promotions', 'التسعير والعملات والعروض'), '', '<div id="commerce"></div>', 'commerceCard');
    /* OMS-MND-261129-14 */ if (part === 'settings') h += card('wide', 'Exam settings', 'Candidate lengths and per-exam overrides. The table says whether saving is connected.', '<div id="examSettings"></div>', 'examSetCard');
    if (part === 'corporate') h += card('wide', 'Corporate accounts', 'Companies registered from the Corporate page. Approve a company, set its own price per exam and add seats to its balance.', corpBlock(), 'corpCard');
    if (part === 'requests') h += card('wide', 'Service requests', 'Every service request from every company: follow its status, payment and balances. Hover a balance to see what it means. Click a request to open its page.', svcBlock(), 'svcCard');
    if (R) h += card('wide', part === 'certificates' ? 'Certificates' : 'Results register', part === 'certificates' ? 'Certificate column: valid (paid, QR verifiable, with its code), revoked or not issued. Search by certificate code.' : 'One permanent record per submitted exam, for accreditation and university reports. Follows the period above.', resultsBlock(), 'resCard');
    if (part === 'audit') h += card('wide', tr('Quotation to cash audit', 'سجل من عرض السعر إلى التحصيل'), '', '<div id="q2cAdmin"></div>', 'q2cAuditCard');
    h += '</div>';
    $('view').innerHTML = h;
    if ($('measure')) { $('measure').value = S.measure; $('cur').value = S.cur; $('tz').value = S.tz; }
    if (A) {
      hbars('cCountry', groupMeasure(rows({ skip: 'country' }), 'country', true), 'country');
      hbars('cAge', AGE_BANDS.map(function (b) { var l = rows({ skip: 'age' }).filter(function (p) { return p.ageBand === b; }); return { k: b, v: measureOf(l), n: l.length }; }).filter(function (x) { return x.n || x.k !== 'Unknown'; }), 'age');
      hbars('cExam', groupMeasure(rows({ skip: 'exam' }), 'exam', true), 'exam');
      hbars('cWeekday', WEEKDAYS.map(function (d) { var l = rows({ skip: 'weekday' }).filter(function (p) { return dimValue(p, 'weekday') === d; }); return { k: d, v: measureOf(l), n: l.length }; }), 'weekday');
      hbars('cVisits', visitsByCountry(), null, num);
      timeChart(); hourChart();
    }
    if ($('txnBody')) txnTable();
    resTable(); corpTable(); svcTable();
    if ($('examSettings') && window.OmsExamSettings) window.OmsExamSettings.mount($('examSettings'), token); /* OMS-MND-261129-14 */
    if ($('promoPlan') && window.OmsExamSettings && window.OmsExamSettings.mountPromo) window.OmsExamSettings.mountPromo($('promoPlan'), token);
    if ($('commerce') && window.OmsCommerce) window.OmsCommerce.mount($('commerce'), token, { tabs: CM, lang: LANG }); /* OMS-MND-261130-01 */
    if ($('q2cAdmin') && window.OmsQ2C) window.OmsQ2C.mount($('q2cAdmin'), ['audit']);
  }
  function kpi(label, value, sub, cls) { return '<div class="kpi ' + (cls || '') + '"><span>' + label + '</span><b>' + value + '</b>' + (sub || '') + '</div>'; }
  function card(cls, title, sub, body, id) { return '<section class="card ' + cls + '"' + (id ? ' id="' + id + '"' : '') + '><div class="card-head"><h2>' + title + '</h2><p>' + sub + '</p></div>' + body + '</section>'; }
  function chipsHtml() {
    var keys = Object.keys(S.f); if (!keys.length) return '';
    return '<div class="chips active-filters" aria-label="Active drill-down filters">' + keys.map(function (k) {
      var v = k === 'status' ? STATUS[S.f[k]] : k === 'hour' ? pad(S.f[k]) + ':00' : S.f[k];
      return '<button type="button" class="chip" data-unfilter="' + k + '" aria-label="' + tr('Remove filter ', 'إزالة المرشح ') + esc(LANG === 'ar' ? DIM_NAMES_AR[k] || k : DIM_NAMES[k] || k) + ': ' + esc(chipValue(k, v)) + '">' + esc(LANG === 'ar' ? DIM_NAMES_AR[k] || k : DIM_NAMES[k] || k) + ': ' + esc(chipValue(k, v)) + ' <span aria-hidden="true">&times;</span></button>';
    }).join('') + '<button type="button" class="linkbtn" data-clearall="1">Clear all</button></div>';
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function groupMeasure(list, key, sort) {
    var g = by(list, key), out = Object.keys(g).map(function (k) { return { k: k, v: measureOf(g[k]), n: g[k].length }; });
    if (sort) out.sort(function (a, b) { return (b.v - a.v) || (b.n - a.n) || a.k.localeCompare(b.k); });
    var unk = out.filter(function (x) { return x.k === 'Unknown'; }); out = out.filter(function (x) { return x.k !== 'Unknown'; });
    if (out.length > 9) { var rest = out.slice(9); out = out.slice(0, 9); out.push({ k: 'Other', v: rest.reduce(function (a, x) { return a + x.v; }, 0), n: rest.reduce(function (a, x) { return a + x.n; }, 0), noPick: true }); }
    return out.concat(unk);
  }
  function visitsByCountry() {
    var r = ranges()[S.period], m = {};
    (DATA.visits || []).forEach(function (v) { if (inRange(v, r)) m[v.country] = (m[v.country] || 0) + 1; });
    return Object.keys(m).map(function (k) { return { k: k, v: m[k], n: m[k], noPick: true }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 10);
  }
  function periodTable() {
    var r = ranges();
    var body = PERIODS.map(function (p) {
      var s = sum(DATA.payments.filter(function (x) {
        if (!inRange(x, r[p.id])) return false;
        for (var k in S.f) if (String(dimValue(x, k)) !== String(S.f[k])) return false; return true;
      }));
      return '<tr tabindex="0" data-goperiod="' + p.id + '"' + (p.id === S.period ? ' aria-current="true"' : '') + '><td><b>' + p.name + '</b><span class="drill">View transactions &rsaquo;</span></td><td>' + num(s.paid) + '</td><td><b>' + money(s.paidAmt) + '</b></td><td>' + (s.paid ? money(s.paidAmt / s.paid) : 'n/a') + '</td><td>' + num(s.refunded) + '</td><td>' + num(s.rejected) + '</td><td>' + num(s.pending) + '</td><td>' + num(s.n) + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="ptable"><thead><tr><th>Period</th><th>Paid</th><th>Paid amount</th><th>Avg ticket</th><th>Refunded</th><th>Rejected</th><th>Not completed</th><th>All</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function statusBlock(list) {
    var c = { paid: 0, refunded: 0, rejected: 0, pending: 0 }; list.forEach(function (p) { c[p.status]++; }); var n = list.length;
    if (!n) return '<p class="empty">No transactions in this period.</p>';
    var stack = '<div class="stack" role="img" aria-label="Status split">' + Object.keys(c).filter(function (k) { return c[k]; }).map(function (k) {
      return '<span class="s-' + k + '" style="flex:' + c[k] + '" data-filter="status" data-value="' + k + '" data-tip="<b>' + (LANG === 'ar' ? STATUS_AR[k] : STATUS[k]) + '</b><br>' + c[k] + (LANG === 'ar' ? ' من ' : ' of ') + n + ' (' + pct(c[k], n) + ')<br>' + (LANG === 'ar' ? STATUS_HELP_AR[k] : STATUS_HELP[k]) + '"></span>';
    }).join('') + '</div>';
    return stack + '<ul class="legend">' + Object.keys(c).map(function (k) {
      return '<li tabindex="0" data-filter="status" data-value="' + k + '"><span class="sw s-' + k + '"></span>' + STATUS[k] + ' <b>' + c[k] + '</b> <span class="muted">' + pct(c[k], n) + '</span></li>';
    }).join('') + '</ul>';
  }
  function funnel() {
    var r = ranges()[S.period];
    var ex = (DATA.exams || []).filter(function (e) { return inRange(e, r) && (!S.f.exam || examName(e.exam) === S.f.exam) && (!S.f.country || (countryName(e.country) || 'Unknown') === S.f.country); });
    var list = rows(), started = ex.length, submitted = ex.filter(function (e) { return e.submitted; }).length;
    var steps = [['Exams started', started], ['Exams submitted', submitted], ['Checkouts opened', list.length], ['Paid', list.filter(function (p) { return p.status === 'paid' || p.status === 'refunded'; }).length]];
    var max = Math.max.apply(null, steps.map(function (s) { return s[1]; }).concat([1]));
    return '<div class="funnel">' + steps.map(function (s, i) {
      var conv = i ? ' (' + pct(s[1], steps[i - 1][1]) + ')' : '';
      return '<div class="funnel-row"><span>' + s[0] + '</span><div class="funnel-track"><div class="funnel-fill" style="width:' + (s[1] / max * 100) + '%"></div></div><span>' + num(s[1]) + '<small class="muted">' + conv + '</small></span></div>';
    }).join('') + '</div><p class="muted" style="font-size:.85rem;margin:.8rem 0 0">Exams are counted when started; payments when the checkout opened. One exam can lead to more than one checkout attempt.</p>';
  }
  function insights(list, s) {
    var out = [];
    if (!list.length) return [tr('No transactions in this period yet. Try a longer period, such as Since launch.', 'لا توجد معاملات في هذه الفترة بعد. جرّب فترة أطول، مثل «منذ الإطلاق».')];
    out.push(LANG === 'ar' ? '<b>' + money(s.paidAmt) + '</b> تم تحصيلها من <b>' + num(s.paid) + '</b> اختبارًا مدفوعًا' + (s.paid ? '، بمتوسط <b>' + money(s.paidAmt / s.paid) + '</b> لكل اختبار.' : '.') : '<b>' + money(s.paidAmt) + '</b> collected from <b>' + num(s.paid) + '</b> paid exams' + (s.paid ? ', an average of <b>' + money(s.paidAmt / s.paid) + '</b> each.' : '.'));
    var paid = list.filter(function (p) { return p.status === 'paid'; });
    var top = groupMeasure(paid, 'country', true).filter(function (x) { return x.k !== 'Unknown' && x.k !== 'Other'; })[0];
    if (top && s.paidAmt) out.push(LANG === 'ar' ? '<b>' + esc(top.k) + '</b> تحقق أعلى إيراد: <b>' + pct(paid.filter(function (p) { return p.country === top.k; }).reduce(function (a, p) { return a + amount(p); }, 0), s.paidAmt) + '</b> من إجمالي المدفوع.' : '<b>' + esc(top.k) + '</b> brings the most revenue: <b>' + pct(paid.filter(function (p) { return p.country === top.k; }).reduce(function (a, p) { return a + amount(p); }, 0), s.paidAmt) + '</b> of the paid total.');
    var ages = AGE_BANDS.map(function (b) { return { k: b, n: paid.filter(function (p) { return p.ageBand === b; }).length }; }).filter(function (x) { return x.k !== 'Unknown'; }).sort(function (a, b) { return b.n - a.n; });
    if (ages[0] && ages[0].n) out.push(LANG === 'ar' ? 'معظم المرشحين الدافعين في الفئة العمرية <b>' + (AGE_BANDS_AR[ages[0].k] || ages[0].k) + '</b> (' + pct(ages[0].n, paid.length) + ' من المدفوعة).' : 'Most paying candidates are aged <b>' + ages[0].k + '</b> (' + pct(ages[0].n, paid.length) + ' of paid).');
    if (paid.length >= 2) {
      var hrs = {}; paid.forEach(function (p) { var h = parts(p.at).hour; hrs[h] = (hrs[h] || 0) + 1; });
      var bh = Object.keys(hrs).sort(function (a, b) { return hrs[b] - hrs[a]; })[0];
      var wds = {}; paid.forEach(function (p) { var d = WEEKDAYS[parts(p.at).wd]; wds[d] = (wds[d] || 0) + 1; });
      var bd = Object.keys(wds).sort(function (a, b) { return wds[b] - wds[a]; })[0];
      out.push(LANG === 'ar' ? 'أكثر وقت للدفع: <b>' + pad(bh) + ':00-' + pad(bh) + ':59</b>، وأكثر يوم هو <b>' + (WEEKDAYS_AR[bd] || bd) + '</b>.' : 'Busiest time to pay: <b>' + pad(bh) + ':00-' + pad(bh) + ':59</b>, and <b>' + bd + '</b> is the busiest day.');
    }
    if (s.pending) out.push(LANG === 'ar' ? '<b>' + num(s.pending) + '</b> عمليات دفع فُتحت ولم تُستكمل، بقيمة <b>' + money(s.pendAmt) + '</b>. قد يعيد بريد تذكير بعضها.' : '<b>' + num(s.pending) + '</b> checkouts were opened but not finished, worth <b>' + money(s.pendAmt) + '</b>. A reminder email could win some back.');
    if (s.rejected) out.push(LANG === 'ar' ? '<b>' + num(s.rejected) + '</b> مدفوعات رفضتها البوابة (' + pct(s.rejected, s.n) + ' من عمليات الدفع).' : '<b>' + num(s.rejected) + '</b> payments were rejected by the gateway (' + pct(s.rejected, s.n) + ' of checkouts).');
    out.push(s.refunded ? (LANG === 'ar' ? '<b>' + num(s.refunded) + '</b> استردادات (' + money(s.refAmt) + ')، بمعدل استرداد ' + pct(s.refunded, s.paid + s.refunded) + '.' : '<b>' + num(s.refunded) + '</b> refunds (' + money(s.refAmt) + '), a refund rate of ' + pct(s.refunded, s.paid + s.refunded) + '.') : tr('No refunds in this period.', 'لا توجد استردادات في هذه الفترة.'));
    var noReport = paid.filter(function (p) { return !p.report_emailed_at; }).length;
    if (noReport) out.push(LANG === 'ar' ? '<b>' + num(noReport) + '</b> مرشحين مدفوعين لم يُسجَّل لهم بريد تقرير بعد. يستحق التحقق.' : '<b>' + num(noReport) + '</b> paid candidates have no report email recorded yet. Worth a check.');
    return out;
  }

  /* ---------- Charts ---------- */
  function hbars(id, items, dim, fmt) {
    var el = $(id); if (!el) return; fmt = fmt || fmtMeasure;
    items = items.filter(function (x) { return x.n > 0; });
    if (!items.length) { el.innerHTML = '<p class="empty">No data for this view.</p>'; return; }
    var max = Math.max.apply(null, items.map(function (x) { return x.v; }).concat([0])) || 1;
    el.innerHTML = '<div class="hbars">' + items.map(function (x) {
      var active = dim && String(S.f[dim]) === x.k, pick = dim && !x.noPick;
      var w = x.v > 0 ? Math.max(1, x.v / max * 100) : 0;
      return '<div class="hbar datum' + (active ? ' active' : '') + (pick ? ' pick' : '') + '"' + (pick ? ' data-filter="' + dim + '" data-value="' + esc(x.k) + '" tabindex="0" role="button"' : '') +
        ' data-tip="<b>' + esc(dimLabel(dim, x.k)) + '</b><br>' + esc(fmt(x.v)) + ' &middot; ' + txnWord(x.n) + (pick ? tr('<br>Click to drill down', '<br>اضغط لعرض التفاصيل') : '') + '">' +
        '<span class="hb-label" title="' + esc(x.k) + '">' + esc(x.k) + '</span><span class="hb-track"><span class="hb-fill" style="width:' + w + '%"></span></span><span class="hb-val">' + esc(fmt(x.v)) + '</span></div>';
    }).join('') + '</div>';
  }
  function barPath(x, y, w, h, dir) { // rounded data end (4px), square at baseline
    var r = Math.min(4, dir === 'h' ? w / 2 : h / 2, dir === 'h' ? h / 2 : w / 2); if (w <= 0 || h <= 0) return '';
    if (dir === 'h') return 'M' + x + ',' + y + 'h' + (w - r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'v' + (h - 2 * r) + 'a' + r + ',' + r + ' 0 0 1 -' + r + ',' + r + 'h-' + (w - r) + 'z';
    return 'M' + x + ',' + (y + h) + 'v-' + (h - r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',-' + r + 'h' + (w - 2 * r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'v' + (h - r) + 'z';
  }
  function timeTitle() { return S.period === 'today' ? 'Today by hour' : S.period === 'ytd' ? 'Year to date by month' : S.period === 'itd' ? 'Since launch' : (S.period === 'week' ? 'This week' : 'This month') + ' by day'; }
  function timeBuckets() {
    var r = ranges(), cur = r[S.period], list = rows({ skip: 'day' }), out = [];
    if (S.period === 'today') { for (var h = 0; h < 24; h++) out.push({ k: pad(h) + ':00', match: function (hh) { return function (p) { return parts(p.at).hour === hh; }; }(h), dim: 'hour', val: String(h) }); }
    else {
      var first = cur[0];
      if (S.period === 'itd') { var ds = DATA.payments.map(function (p) { return parts(p.at).day; }).sort(); first = ds[0] || cur[1]; }
      var days = Math.round((Date.parse(cur[1]) - Date.parse(first)) / 864e5) + 1;
      if (S.period === 'ytd' || days > 62) {
        var m = first.slice(0, 7);
        while (m <= cur[1].slice(0, 7)) { out.push({ k: monthShort(Number(m.slice(5)) - 1) + (S.period === 'itd' ? ' ' + m.slice(2, 4) : ''), match: function (mm) { return function (p) { return parts(p.at).month === mm; }; }(m) }); var d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); m = d.toISOString().slice(0, 7); }
      } else { for (var i = 0; i < days; i++) { var k = addDays(first, i); out.push({ k: k, label: Number(k.slice(8)) + ' ' + monthShort(Number(k.slice(5, 7)) - 1), match: function (kk) { return function (p) { return parts(p.at).day === kk; }; }(k), dim: 'day', val: k }); } }
    }
    out.forEach(function (b) { var l = list.filter(b.match); b.v = measureOf(l); b.n = l.length; });
    return out;
  }
  function timeChart() {
    var el = $('timeChart'), b = timeBuckets(), W = 720, H = 240, L = 58, B = 26, T = 10, pw = W - L - 6, ph = H - B - T;
    var max = niceMax(Math.max.apply(null, b.map(function (x) { return x.v; }).concat([0])));
    var step = pw / Math.max(b.length, 1), bw = Math.max(2, Math.min(36, step - 2));
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(timeTitle()) + '">';
    for (var g = 0; g <= 4; g++) { var y = T + ph - g / 4 * ph; svg += '<line class="gridline" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"></line><text x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + esc(fmtMeasure(max * g / 4)) + '</text>'; }
    var every = Math.ceil(b.length / 12);
    b.forEach(function (x, i) {
      var h = max ? x.v / max * ph : 0, cx = L + i * step + (step - bw) / 2, pick = x.dim ? ' data-filter="' + x.dim + '" data-value="' + esc(x.val) + '" tabindex="0" role="button"' : '';
      var active = x.dim && String(S.f[x.dim]) === String(x.val);
      svg += '<g class="datum' + (active ? ' active' : '') + '"' + pick + ' data-tip="<b>' + esc(LANG === 'ar' ? (MONTHS_AR[x.label || x.k] || (x.label || x.k)) : (x.label || x.k)) + '</b><br>' + esc(fmtMeasure(x.v)) + ' &middot; ' + txnWord(x.n) + '">' +
        '<rect class="hit" x="' + (L + i * step) + '" y="' + T + '" width="' + step + '" height="' + ph + '"></rect>' +
        (h > 0 ? '<path class="bar" d="' + barPath(cx, T + ph - Math.max(h, 2), bw, Math.max(h, 2), 'v') + '"></path>' : '') + '</g>';
      if (i % every === 0) svg += '<text x="' + (cx + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(x.label || x.k) + '</text>';
    });
    svg += '<line class="axis" x1="' + L + '" x2="' + W + '" y1="' + (T + ph) + '" y2="' + (T + ph) + '"></line></svg>';
    el.innerHTML = svg + (b.every(function (x) { return !x.v; }) ? '<p class="empty">Nothing in this period yet.</p>' : '');
  }
  function hourChart() {
    var list = rows({ skip: 'hour' }), W = 560, H = 150, L = 4, B = 22, T = 6, pw = W - L * 2, ph = H - B - T, b = [];
    for (var h = 0; h < 24; h++) { var l = list.filter(function (p) { return parts(p.at).hour === h; }); b.push({ h: h, v: measureOf(l), n: l.length }); }
    var max = Math.max.apply(null, b.map(function (x) { return x.v; }).concat([0])) || 1, step = pw / 24, bw = step - 3;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="By hour of day">';
    b.forEach(function (x, i) {
      var hh = x.v / max * ph, cx = L + i * step + 1.5, active = String(S.f.hour) === String(x.h);
      svg += '<g class="datum' + (active ? ' active' : '') + '" data-filter="hour" data-value="' + x.h + '" tabindex="0" role="button" data-tip="<b>' + pad(x.h) + ':00-' + pad(x.h) + ':59</b><br>' + esc(fmtMeasure(x.v)) + ' &middot; ' + x.n + '">' +
        '<rect class="hit" x="' + (L + i * step) + '" y="' + T + '" width="' + step + '" height="' + ph + '"></rect>' +
        (x.v > 0 ? '<path class="bar" d="' + barPath(cx, T + ph - Math.max(hh, 2), bw, Math.max(hh, 2), 'v') + '"></path>' : '<rect x="' + cx + '" y="' + (T + ph - 1) + '" width="' + bw + '" height="1" fill="rgba(16,45,70,.15)"></rect>') + '</g>';
      if (i % 3 === 0) svg += '<text x="' + (cx + bw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + pad(x.h) + '</text>';
    });
    $('hourChart').innerHTML = svg + '</svg>';
  }
  function niceMax(v) { if (v <= 0) return S.measure === 'revenue' ? 100 : 4; var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

  /* ---------- Transactions ---------- */
  var COLS = [
    { k: 'at', n: 'When', f: function (p) { return fmtDate(p.at); } },
    { k: 'status', n: 'Status', f: function (p) { return '<span class="pill ' + p.status + '">' + STATUS[p.status] + '</span>'; } },
    { k: 'amount', n: 'Amount', r: true, f: function (p) { return money(amount(p)); } },
    { k: 'name', n: 'Name', f: function (p) { return esc(p.name || '-'); } },
    { k: 'email', n: 'Email', f: function (p) { return esc(p.email || '-'); } },
    { k: 'country', n: 'Country', f: function (p) { return esc(p.country) + (p.city ? '<span class="muted">, ' + esc(titleCase(p.city)) + '</span>' : ''); } },
    { k: 'age', n: 'Age', r: true, f: function (p) { return p.age == null ? '-' : p.age; } },
    { k: 'examName', n: 'Exam', f: function (p) { return esc(p.examName); } },
    { k: 'order_id', n: 'Order', f: function (p) { return esc(p.order_id || '-'); } }
  ];
  function fmtDate(iso) {
    /* Dec 7 2026 (Arabic pass): the date follows the page language. Latin digits
       are kept in Arabic so a date reads the same way in a table cell. */
    var loc = LANG === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
    return new Intl.DateTimeFormat(loc, { timeZone: S.tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  }
  function txnBlock() {
    return '<div class="txn-tools"><input id="q" type="search" placeholder="Search name, email, country, order number" value="' + esc(S.q) + '" aria-label="Search transactions">' +
      '<button type="button" class="btn btn-line btn-sm" id="csv">Download CSV</button></div><div class="table-wrap"><table class="txn"><thead><tr>' +
      COLS.map(function (c) { return '<th scope="col" data-sort="' + c.k + '"' + (c.r ? ' class="r"' : '') + (S.sort.key === c.k ? ' aria-sort="' + (S.sort.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + c.n + '</th>'; }).join('') +
      '</tr></thead><tbody id="txnBody"></tbody></table></div><div class="txn-foot"><span id="txnCount"></span><button type="button" class="linkbtn" id="more">Show more</button></div>';
  }
  function txnRows() {
    var q = S.q.toLowerCase().trim(), list = rows();
    if (q) list = list.filter(function (p) { return [p.name, p.email, p.country, p.city, p.order_id, p.txn_id, p.examName, STATUS[p.status]].join(' ').toLowerCase().indexOf(q) >= 0; });
    var k = S.sort.key, d = S.sort.dir;
    return list.sort(function (a, b) { var x = k === 'amount' ? amount(a) : a[k], y = k === 'amount' ? amount(b) : b[k]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * d; });
  }
  function txnTable() {
    var list = txnRows(), shown = list.slice(0, S.shown);
    $('txnBody').innerHTML = shown.length ? shown.map(function (p) { return '<tr tabindex="0" data-txn="' + esc(p.id) + '">' + COLS.map(function (c) { return '<td' + (c.r ? ' class="r"' : '') + '>' + c.f(p) + '</td>'; }).join('') + '</tr>'; }).join('') :
      '<tr><td colspan="' + COLS.length + '" class="empty">No transactions match this view.</td></tr>';
    var s = sum(list);
    $('txnCount').textContent = LANG === 'ar' ? 'عرض ' + shown.length + ' من ' + list.length + ' معاملة · مدفوع ' + money(s.paidAmt) : 'Showing ' + shown.length + ' of ' + list.length + ' transactions · paid ' + money(s.paidAmt);
    $('more').hidden = list.length <= S.shown;
  }
  function openTxn(id) {
    var p = DATA.payments.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    var f = [['Status', (LANG === 'ar' ? STATUS_AR[p.status] : STATUS[p.status]) + (LANG === 'ar' ? ' (حالة البوابة: ' : ' (gateway state: ') + p.state + ')'], ['Amount', money(amount(p))], ['Amount (EGP)', p.egp.toFixed(2) + ' EGP'], ['Amount (USD)', p.usd != null ? '$' + p.usd.toFixed(2) : '-'], ['FX rate', p.fx || '-'],
      ['Status date', fmtDate(p.at)], ['Checkout opened', fmtDate(p.created_at)], ['Candidate', p.name || '-'], ['Email', p.email || '-'], ['Country', p.country], ['City', titleCase(p.city) || '-'], ['Age at payment', p.age == null ? '-' : p.age],
      ['Exam', p.examName], ['Exam language', p.langName], ['Exam submitted', p.exam_submitted == null ? '-' : p.exam_submitted ? 'Yes' : 'No'], ['Report emailed', p.report_emailed_at ? fmtDate(p.report_emailed_at) : 'Not recorded'],
      ['Paymob order', p.order_id || '-'], ['Paymob transaction', p.txn_id || '-'], ['Payment ID', p.id], ['Source', p.source]];
    $('txnTitle').textContent = tr('Transaction · ', 'المعاملة · ') + (LANG === 'ar' ? STATUS_AR[p.status] : STATUS[p.status]);
    $('txnDetail').innerHTML = f.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
    var dlg = $('txnDialog'); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function csv() {
    var head = ['when', 'status', 'gateway_state', 'amount_' + S.cur.toLowerCase(), 'amount_egp', 'amount_usd', 'name', 'email', 'country', 'city', 'age', 'exam', 'language', 'paymob_order', 'paymob_transaction', 'report_emailed_at', 'payment_id'];
    var lines = [head.join(',')].concat(txnRows().map(function (p) {
      return [fmtDate(p.at), STATUS[p.status], p.state, amount(p).toFixed(2), p.egp.toFixed(2), p.usd == null ? '' : p.usd.toFixed(2), p.name, p.email, p.country, p.city, p.age, p.examName, p.langName, p.order_id, p.txn_id, p.report_emailed_at, p.id]
        .map(function (v) { v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
    }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = 'omsaze-payments-' + S.period + '-' + ranges()._today + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------- Exam prices (OMS-MND-261126-06, activate flow OMS-MND-261126-11) ---------- */
  // One rule for global and company prices: type a new price, tick "Activate from now", Apply.
  // The old price closes at that moment and stays in the history; the new one applies to the next purchase.
  function activateCell(id, placeholder, label, extra) {
    return '<td><input class="np" type="number" min="1" max="1000" step="0.01" inputmode="decimal" id="np-' + id + '" aria-label="' + tr('New price for ', 'سعر جديد لـ ') + esc(label) + '" placeholder="' + esc(placeholder) + '"></td>' +
      '<td><span class="act-wrap"><label class="act"><input type="checkbox" id="act-' + id + '"> Activate from now</label>' + (extra || '') + '</span></td>';
  }
  // OMS-MND-261129-01 (owner 17:57Z): ONE price table for Individual and Corporate prices. Type column, company column,
  // and each row has its own New price + Activate + Apply. Filter by type and company.
  function pxRows() {
    var t = S.pxType || 'all', co = S.pxCo || '', rows = [], exams = Object.keys(EXAMS);
    DATA.prices.forEach(function (p) { if (inForce(p) && exams.indexOf(p.exam) < 0) exams.push(p.exam); });
    if (t !== 'corporate' && !co) exams.forEach(function (e) { rows.push({ kind: 'individual', exam: e, cur: globalPrice(e), next: nextPrice(DATA.prices, e) }); });
    if (t !== 'individual') (DATA.corporate || []).forEach(function (c) {
      if (co && c.id !== co) return;
      exams.forEach(function (e) {
        var cp = (c.prices || []).filter(function (p) { return inForce(p) && p.exam === e; })[0], nx = nextPrice(c.prices || [], e);
        if (cp || nx || co) rows.push({ kind: 'corporate', c: c, exam: e, cur: cp, next: nx, ind: globalPrice(e) });
      });
    });
    return rows;
  }
  function pricesBlock() {
    if (!DATA.pricesAvailable) return '<p class="empty">Prices are not available yet. They appear once the database change and the admin-analytics update are deployed.</p>';
    var t = S.pxType || 'all', co = S.pxCo || '', comps = DATA.corporate || [];
    var h = '<div class="filters"><label>Type <select id="pxType"><option value="all"' + (t === 'all' ? ' selected' : '') + '>All</option><option value="individual"' + (t === 'individual' ? ' selected' : '') + '>Individual</option><option value="corporate"' + (t === 'corporate' ? ' selected' : '') + '>Corporate</option></select></label> ' +
      '<label>Company <select id="pxCo"><option value="">' + (comps.length ? 'All companies (only those with a company price)' : 'No companies yet') + '</option>' + comps.map(function (c) { return '<option value="' + esc(c.id) + '"' + (co === c.id ? ' selected' : '') + '>' + esc(c.company) + '</option>'; }).join('') + '</select></label></div>' +
      '<p class="muted">Pick a company to see or set its price for every exam. A company without its own price pays the Individual price. Exams not ready yet show $0.00 (display only; they cannot be bought).</p>';
    var rows = pxRows();
    h += '<div class="table-wrap"><table class="txn price-table"><thead><tr><th scope="col">Type</th><th scope="col">Company</th><th scope="col">Variable</th><th scope="col">Exam</th><th scope="col" class="r">Current price</th><th scope="col">Since</th><th scope="col">New price (USD)</th><th scope="col">Activate</th><th scope="col"></th></tr></thead><tbody>';
    rows.forEach(function (r, i) {
      var id = 'px' + i, ind = r.kind === 'individual', cur = r.cur;
      var curCell = cur ? '$' + cur.usd.toFixed(2) : ind ? NOT_READY : '<span class="muted">Uses Individual price</span><div class="muted">' + (r.ind ? '$' + r.ind.usd.toFixed(2) : '$0.00') + '</div>';
      var key = r.kind + '|' + (ind ? '' : r.c.id) + '|' + r.exam;
      h += '<tr><td><span class="pill ' + (ind ? 'paid' : 'pending') + '">' + (ind ? 'Individual' : 'Corporate') + '</span></td><td>' + (ind ? '-' : esc(r.c.company)) + '</td>' +
        '<td><code>' + esc(ind ? priceVar(r.exam, cur && cur.variable) : 'Company price') + '</code></td><td>' + esc(examName(r.exam)) + '</td>' +
        '<td class="r">' + curCell + (r.next ? '<div class="muted">' + tr('Scheduled: $', 'مجدول: $') + r.next.usd.toFixed(2) + tr(' from ', ' من ') + fmtDate(r.next.from) + '</div>' : '') + '</td><td>' + (cur ? fmtDate(cur.from) : '-') + '</td>' +
        activateCell(id, cur ? tr('e.g. ', 'مثال: ') + cur.usd.toFixed(2) : tr('e.g. 10.00', 'مثال: 10.00'), examName(r.exam), (DATA.priceScheduling ? '<label class="act">from <input type="date" id="vf-' + id + '" min="' + new Date().toISOString().slice(0, 10) + '" aria-label="' + tr('Start date for ', 'تاريخ البدء لـ ') + esc(examName(r.exam)) + tr(' (empty = now)', ' (فارغ = الآن)') + '"></label>' : '') + (!ind && cur ? '<button type="button" class="linkbtn" data-pxglobal="' + esc(key) + '">Use Individual price</button>' : '')) +
        '<td><button type="button" class="btn btn-navy btn-sm" data-pxapply="' + esc(key) + '" data-pxid="' + id + '">' + (cur ? 'Apply' : 'Set price') + '</button></td></tr>';
    });
    if (!rows.length) h += '<tr><td colspan="9" class="empty">No prices for this filter. Pick a company to set its prices.</td></tr>';
    h += '</tbody></table></div><p class="login-msg" id="priceMsg" role="status" aria-live="polite"></p>';
    var hist = DATA.prices.map(function (p) { return { kind: 'Individual', co: '-', v: priceVar(p.exam, p.variable), p: p }; });
    comps.forEach(function (c) { (c.prices || []).forEach(function (p) { hist.push({ kind: 'Corporate', co: c.company, v: 'Company price', p: p }); }); });
    hist.sort(function (a, b) { return a.p.from < b.p.from ? 1 : -1; });
    h += '<details class="price-history"><summary>' + (LANG === 'ar' ? 'سجل الأسعار (' + hist.length + (hist.length === 1 ? ' صف)' : ' صفوف)') : 'Price history (' + hist.length + ' rows)') + '</summary><div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Type</th><th scope="col">Company</th><th scope="col">Exam</th><th scope="col" class="r">Price</th><th scope="col">Valid from</th><th scope="col">Valid to</th><th scope="col">Changed by</th><th scope="col">Note</th></tr></thead><tbody>' +
      hist.map(function (x) { var p = x.p; var st = p.to && p.to === p.from ? '<span class="pill rejected">Cancelled</span>' : isScheduled(p) ? '<span class="pill pending">Scheduled</span>' : inForce(p) ? '<span class="pill paid">Current</span>' : null; return '<tr><td>' + x.kind + '</td><td>' + esc(x.co) + '</td><td>' + esc(examName(p.exam)) + '</td><td class="r">$' + p.usd.toFixed(2) + '</td><td>' + fmtDate(p.from) + '</td><td>' + (st || fmtDate(p.to)) + '</td><td>' + esc(p.by || '-') + '</td><td>' + esc(p.note || '') + '</td></tr>'; }).join('') +
      '</tbody></table></div></details>';
    return h;
  }
  function pxApply(key, btn, toInd) {
    var parts = key.split('|'), kind = parts[0], company = parts[1], exam = parts[2], m = $('priceMsg'), usd = null;
    if (!toInd) { usd = readNewPrice(btn.dataset.pxid, m); if (usd == null) return; }
    var name = examName(exam), co = (DATA.corporate || []).filter(function (c) { return c.id === company; })[0];
    btn.disabled = true; m.textContent = tr('Activating…', 'جارٍ التفعيل…'); m.className = 'login-msg';
    var body = kind === 'individual' ? { action: 'setPrice', exam: exam, usd: usd } : { action: 'setCorporatePrice', company: company, exam: exam, usd: usd };
    var vfIn = $('vf-' + btn.dataset.pxid), vf = DATA.priceScheduling && vfIn && vfIn.value ? vfIn.value : '';
    if (vf && vf > new Date().toISOString().slice(0, 10)) body.validFrom = vf + 'T00:00:00Z'; else vf = '';
    var when = vf ? tr('from ', 'من ') + vf + ' (00:00 UTC)' : tr('from now on', 'من الآن فصاعدًا');
    var ok = toInd ? tr('Company price closed. ', 'أُغلق سعر الشركة. ') + (co ? co.company : '') + tr(' now pays the Individual price for ', ' تدفع الآن سعر الأفراد لـ ') + name + '.' :
      (vf ? tr('Scheduled: ', 'مجدول: ') : tr('Activated: ', 'تم التفعيل: ')) + (kind === 'individual' ? tr('Individual price', 'سعر الأفراد') : (co ? co.company : 'Company') + tr(' price', ' السعر')) + tr(' for ', ' لـ ') + name + tr(' is $', ' هو $') + usd.toFixed(2) + ' ' + when + tr('. The old price closes at that moment and stays in the history.', '. يُغلق السعر القديم في تلك اللحظة ويبقى في السجل.');
    call(body, token()).then(function () { return reloadThen('priceCard', 'priceMsg', ok); }).catch(failed(m, btn));
  }
  function readNewPrice(id, m) {
    var input = $('np-' + id), box = $('act-' + id), v = input ? input.value.trim() : '', usd = Number(v);
    if (!v || !isFinite(usd) || usd < 1 || usd > 1000 || Math.abs(usd * 100 - Math.round(usd * 100)) > 1e-6) { m.textContent = tr('Enter a new price between 1 and 1000 USD.', 'أدخل سعرًا جديدًا بين 1 و1000 دولار.'); m.className = 'login-msg err'; if (input) input.focus(); return null; }
    if (!box || !box.checked) { m.textContent = tr('Tick "Activate from now" to confirm the new price.', 'علّم «التفعيل من الآن» لتأكيد السعر الجديد.'); m.className = 'login-msg err'; if (box) box.focus(); return null; }
    return usd;
  }
  function reloadThen(cardId, msgId, text) {
    return call({ action: 'data' }, token()).then(function (d) {
      DATA = prepare(d); rerender(); var c = $(cardId); if (c) c.scrollIntoView({ block: 'start' });
      var mm = $(msgId); if (mm) { mm.textContent = text; mm.className = 'login-msg ok'; }
    });
  }
  function failed(m, btn) { return function (e) { m.textContent = e.status === 401 ? tr('Your session ended. Please sign in again.', 'انتهت الجلسة. يرجى تسجيل الدخول مجددًا.') : errText(e); m.className = 'login-msg err'; if (btn) btn.disabled = false; }; }
  function savePrice(exam, btn) {
    var m = $('priceMsg'), usd = readNewPrice(exam, m); if (usd == null) return;
    var cur = DATA.prices.filter(function (p) { return !p.to && p.exam === exam; })[0];
    btn.disabled = true; m.textContent = tr('Activating…', 'جارٍ التفعيل…'); m.className = 'login-msg';
    call({ action: 'setPrice', exam: exam, usd: usd }, token()).then(function () {
      return reloadThen('priceCard', 'priceMsg', tr('Activated: ', 'تم التفعيل: ') + examName(exam) + tr(' is now $', ' أصبح الآن $') + usd.toFixed(2) + tr(' from now on. The old price', ' من الآن فصاعدًا. السعر القديم') + (cur ? ' $' + cur.usd.toFixed(2) : '') + tr(' is closed and kept in the history.', ' أُغلق ويبقى في السجل.'));
    }).catch(failed(m, btn));
  }

  /* ---------- Corporate accounts (OMS-MND-261126-12) and company prices (OMS-MND-261126-13) ---------- */
  var ORG_TYPE = { company: 'Company', organization: 'Non-profit organization', government: 'Government authority', education: 'University or school',
    /* OMS-MND-261127-01 */ enterprise: 'Private & Commercial Sector: Enterprise / Large Corporation', holding: 'Private & Commercial Sector: Holding Company / Conglomerate', sme: 'Private & Commercial Sector: Small & Medium Enterprise (SME)', startup: 'Private & Commercial Sector: Startup', consulting: 'Private & Commercial Sector: Consulting / Professional Services Firm', system_integrator: 'Private & Commercial Sector: System Integrator / Technology Partner', gov_ministry: 'Public & Semi-Government Sector: Government Ministry / Department', gov_authority: 'Public & Semi-Government Sector: Government Authority / Regulatory Body', municipality: 'Public & Semi-Government Sector: Municipality / Local Government', soe: 'Public & Semi-Government Sector: State-Owned Enterprise (SOE) / Semi-Government', university: 'Education & Research: University / College', school: 'Education & Research: School (K–12)', training_center: 'Education & Research: Training Center / Vocational Academy', research_institute: 'Education & Research: Research & Development Institute', ngo: 'Non-Profit & International: Non-Profit Organization (NGO)', charity: 'Non-Profit & International: Charity / Foundation', association: 'Non-Profit & International: Industry Association / Chamber of Commerce', international_org: 'Non-Profit & International: International / Multilateral Organization (e.g., UN, World Bank)', healthcare: 'Healthcare & Specialized: Hospital / Healthcare Network', financial: 'Healthcare & Specialized: Financial Institution / Bank', individual: 'Other: Individual / Freelancer', other: 'Other: Other' };
  var CORP_STATUS = { pending: 'Waiting for approval', active: 'Active', suspended: 'Suspended', rejected: 'Rejected' };
  var CORP_PILL = { pending: 'pending', active: 'paid', suspended: 'refunded', rejected: 'rejected' };
  function corpList() {
    var q = (S.cq || '').toLowerCase().trim(), list = DATA.corporate || [];
    if (S.cs) list = list.filter(function (c) { return c.status === S.cs; });
    if (q) list = list.filter(function (c) { return [c.ref, c.company, c.contact, c.email, c.phone, c.countryName].join(' ').toLowerCase().indexOf(q) >= 0; });
    return list;
  }
  function sumBy(a, f) { return a.reduce(function (t, x) { return t + (f(x) || 0); }, 0); }
  function corpBlock() {
    if (!DATA.corporateAvailable) return '<p class="empty">Corporate accounts are not available yet. They appear once the database change and the admin-analytics update are deployed.</p>';
    var all = DATA.corporate || [];
    var h = '<div class="kpis">' +
      kpi('Companies', num(all.length), '<small>Registered from the Corporate page</small>') +
      kpi('Waiting for approval', num(all.filter(function (c) { return c.status === 'pending'; }).length), '<small>New registrations</small>', 'gold') +
      kpi('Active', num(all.filter(function (c) { return c.status === 'active'; }).length), '<small>Can receive seats</small>') +
      kpi('Seats available', num(sumBy(all, function (c) { return sumBy(c.balances, function (b) { return b.balance; }); })), '<small>Balance across all companies</small>') + '</div>';
    h += '<div class="txn-tools"><input id="cq" type="search" placeholder="Search company, reference, contact, email" value="' + esc(S.cq || '') + '" aria-label="Search companies">' +
      '<select id="cs" aria-label="Status"><option value="">All statuses</option>' + Object.keys(CORP_STATUS).map(function (k) { return '<option value="' + k + '"' + (S.cs === k ? ' selected' : '') + '>' + CORP_STATUS[k] + '</option>'; }).join('') + '</select></div>';
    h += '<div class="table-wrap"><table class="txn"><thead><tr>' + ['Registered', 'Reference', 'Company', 'Country', 'Contact', 'Exams requested', 'Seats available', 'Status'].map(function (n, i) { return '<th scope="col"' + (i === 6 ? ' class="r"' : '') + '>' + n + '</th>'; }).join('') + '</tr></thead><tbody id="corpBody"></tbody></table></div>';
    h += '<div id="corpDetail"></div>';
    return h;
  }
  function corpTable() {
    if (!DATA.corporateAvailable || !$('corpBody')) return;
    var list = corpList();
    $('corpBody').innerHTML = list.length ? list.map(function (c) {
      return '<tr class="row-link' + (S.corp === c.id ? ' is-open' : '') + '" data-corp="' + esc(c.id) + '" tabindex="0"><td>' + fmtDate(c.at) + '</td><td><code>' + esc(c.ref) + '</code></td><td><strong>' + esc(c.company) + '</strong></td><td>' + esc(c.countryName) + '</td>' +
        '<td>' + esc(c.contact) + '<div class="muted">' + esc(c.email) + '</div></td><td>' + c.requests.map(function (r) { return esc(examName(r.exam)) + ' &times; ' + num(r.seats); }).join('<br>') + '</td>' +
        '<td class="r">' + num(sumBy(c.balances, function (b) { return b.balance; })) + '</td><td><span class="pill ' + CORP_PILL[c.status] + '">' + esc(CORP_STATUS[c.status] || c.status) + '</span></td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty">No companies yet.</td></tr>';
    var c = (DATA.corporate || []).filter(function (x) { return x.id === S.corp; })[0];
    $('corpDetail').innerHTML = c ? corpDetail(c) : '';
  }
  // OMS-MND-261127-10: exams without a price yet (not ready for testing) show $0.00. Display only: no 0 price is stored and they cannot be bought.
  var NOT_READY = '$0.00 <div class="muted">Not ready yet</div>';
  // OMS-MND-261129-01: a price is in force when it has started and not ended; a later start date = scheduled.
  function inForce(p) { var n = Date.now(); return Date.parse(p.from) <= n && (!p.to || Date.parse(p.to) > n); }
  function isScheduled(p) { return Date.parse(p.from) > Date.now() && (!p.to || p.to > p.from); }
  function globalPrice(exam) { return DATA.prices.filter(function (p) { return inForce(p) && p.exam === exam; })[0]; }
  function nextPrice(list, exam) { return list.filter(function (p) { return isScheduled(p) && p.exam === exam; }).sort(function (a, b) { return a.from < b.from ? -1 : 1; })[0]; }
  function corpExams(c) {
    // OMS-MND-261127-10: every exam in the catalogue, in catalogue order, then any other exam the company asked for.
    var out = Object.keys(EXAMS);
    DATA.prices.forEach(function (p) { if (!p.to && out.indexOf(p.exam) < 0) out.push(p.exam); });
    c.requests.forEach(function (r) { if (out.indexOf(r.exam) < 0) out.push(r.exam); });
    return out;
  }
  function corpDetail(c) {
    var id = esc(c.id), exams = corpExams(c);
    var h = '<section class="corp-detail" aria-label="' + esc(c.company) + '"><div class="corp-head"><div><h3>' + esc(c.company) + '</h3><p class="muted"><code>' + esc(c.ref) + '</code> &middot; ' + tr('registered ', 'سُجّلت في ') + fmtDate(c.at) + ' &middot; <span class="pill ' + CORP_PILL[c.status] + '">' + esc(CORP_STATUS[c.status]) + '</span></p></div>' +
      '<div class="corp-actions">' + (c.status !== 'active' ? '<button type="button" class="btn btn-navy btn-sm" data-corpstatus="active">Activate company</button>' : '') +
      (c.status === 'active' ? '<button type="button" class="btn btn-line btn-sm" data-corpstatus="suspended">Suspend</button>' : '') +
      (c.status === 'pending' ? '<button type="button" class="btn btn-line btn-sm" data-corpstatus="rejected">Reject</button>' : '') +
      '<button type="button" class="linkbtn" data-corpclose>Close</button></div></div>';
    h += '<dl class="corp-info">' + [['Type', ORG_TYPE[c.org_type] || c.org_type], ['Commercial registration', c.reg_no], ['Tax number', c.tax_no], ['Sector', c.sector], ['Employees', c.employees], ['Employees taking exams', c.exam_takers != null ? c.exam_takers : (c.male_count == null && c.female_count == null ? null : (c.male_count || 0) + (c.female_count || 0))], ['Contact', c.contact + (c.title ? ', ' + c.title : '')], ['Work email', c.email], ['Phone', c.phone], ['City', [c.city, c.countryName].filter(Boolean).join(', ')], ['Address', c.address], ['Website', c.website], ['Billing email', c.billing_email], ['Language', c.lang === 'ar' ? 'Arabic' : 'English'], ['Notes', c.notes]]
      .filter(function (x) { return x[1]; }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>';
    /* OMS-MND-261127-04: company admin email; OMS-MND-261127-06: service requests per year */
    h += '<h4>Company admins</h4><p class="muted">Company code <code>' + esc(c.ref) + '</code>. Only these emails can sign in for this company. Change the registered email or add more admins when the company asks (for example the admin left). Removed or changed admins are signed out at once.</p>' +
      '<ul class="admin-list"><li><strong>' + esc(c.email) + '</strong> <span class="muted">(registered)</span></li>' + (c.admins || []).map(function (a) { return '<li>' + esc(a.email) + ' <span class="muted">(' + tr('added ', 'أُضيفت ') + fmtDate(a.at) + ')</span> <button type="button" class="linkbtn" data-corprmadmin="' + esc(a.email) + '">Remove</button></li>'; }).join('') + '</ul>' +
      '<span class="price-edit"><input type="email" maxlength="200" id="corpNewEmail" placeholder="new.admin@company.com" aria-label="Admin email"><input type="text" maxlength="300" id="corpEmailNote" class="note" placeholder="Reason, e.g. request by email" aria-label="Reason">' +
      '<button type="button" class="btn btn-line btn-sm" data-corpaddadmin="1">Add admin</button><button type="button" class="btn btn-line btn-sm" data-corpemail="1">Replace registered email</button></span><p class="login-msg" id="corpEmailMsg" role="status" aria-live="polite"></p>';
    var sv = c.services || [], years = {};
    sv.forEach(function (r) { var y = years[r.year] = years[r.year] || { n: 0, total: 0, lines: {} }; y.n++; y.total += r.total; Object.keys(r.lines || {}).forEach(function (k) { y.lines[k] = (y.lines[k] || 0) + r.lines[k]; }); });
    h += '<h4>Service requests</h4><p class="muted">' + tr('New request, In process, Approved, then Mark paid (payment in advance).', 'طلب جديد، ثم قيد المعالجة، ثم معتمد، ثم «تعليم كمدفوع» (الدفع مقدمًا).') + ' ' + tr('Paid requests get a balance per item that is used one seat per exam, oldest first, until fully used or expired.', 'تحصل الطلبات المدفوعة على رصيد لكل بند يُستخدم مقعدًا لكل اختبار، الأقدم أولًا، حتى يُستنفد بالكامل أو تنتهي صلاحيته.') + '</p>' + (DATA.servicesAvailable === false ? '<p class="empty">Service requests appear once the database changes OMS-MND-261127-04/-06/-07 and the admin-analytics update are deployed.</p>' :
      '<p class="muted">' + (Object.keys(years).sort().reverse().map(function (y) { var v = years[y]; return '<strong>' + y + '</strong>: ' + num(v.n) + tr(' requests, ', ' طلبات، ') + num(v.total) + tr(' in total (', ' في المجموع (') + Object.keys(v.lines).map(function (k) { return esc(svcItemAr(k)) + ' ' + num(v.lines[k]); }).join(', ') + ')'; }).join(' &middot; ') || 'No requests yet.') + '</p>' +
      '<div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Date</th><th scope="col">Reference</th><th scope="col">Service</th><th scope="col">Quantities</th><th scope="col" class="r">Total</th><th scope="col">Notes</th><th scope="col">Status</th></tr></thead><tbody>' +
      (sv.length ? sv.map(function (r) {
        return '<tr><td>' + fmtDate(r.at) + '</td><td><code>' + esc(r.ref) + '</code></td><td>' + esc(SVC_NAME[r.service] || r.service) + '</td><td>' + Object.keys(r.lines || {}).map(function (k) { return esc(svcItemAr(k)) + ' ' + num(r.lines[k]); }).join('<br>') + '</td><td class="r"><strong>' + num(r.total) + '</strong></td><td>' + esc(r.notes || '') + '</td>' +
          '<td>' + svcStatusCell(r, 'c') + '</td></tr>';
      }).join('') : '<tr><td colspan="7" class="empty">No service requests yet.</td></tr>') + '</tbody></table></div><p class="login-msg" id="corpSvcMsg" role="status" aria-live="polite"></p>');
    h += '<h4>Company prices</h4><p class="muted">Company prices are in the one Prices table (Type = Corporate), next to the Individual prices.</p><button type="button" class="btn btn-line btn-sm" data-corpopenprices="' + id + '">Open this company in the Prices table</button><p class="login-msg" id="corpPriceMsg" role="status" aria-live="polite"></p>';
    h += '<h4>Seat balance</h4><p class="muted">' + (c.status === 'active' ? 'Add seats after the company pays. Each entry keeps the unit price in force at that moment. Use a negative number to correct.' : 'Activate the company before adding seats.') + '</p>';
    h += '<div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Exam</th><th scope="col" class="r">Requested</th><th scope="col" class="r">Added</th><th scope="col" class="r">Used</th><th scope="col" class="r">Available</th><th scope="col">Add seats</th></tr></thead><tbody>';
    exams.forEach(function (e) {
      var r = c.requests.filter(function (x) { return x.exam === e; })[0], b = c.balances.filter(function (x) { return x.exam === e; })[0] || { granted: 0, used: 0, balance: 0 };
      h += '<tr><td>' + esc(examName(e)) + '</td><td class="r">' + (r ? num(r.seats) : '-') + '</td><td class="r">' + num(b.granted) + '</td><td class="r">' + num(b.used) + '</td><td class="r"><strong>' + num(b.balance) + '</strong></td>' +
        '<td><span class="price-edit seats-edit"><input type="number" step="1" min="-10000" max="10000" id="seats-' + esc(e) + '" aria-label="' + tr('Seats to add for ', 'مقاعد للإضافة لـ ') + esc(examName(e)) + '" placeholder="' + (r ? r.seats : 10) + '"' + (c.status === 'active' ? '' : ' disabled') + '>' +
        '<input type="text" maxlength="300" id="snote-' + esc(e) + '" class="note" placeholder="Note, e.g. invoice no." aria-label="Note"' + (c.status === 'active' ? '' : ' disabled') + '>' +
        '<button type="button" class="btn btn-line btn-sm" data-corpseats="' + esc(e) + '"' + (c.status === 'active' ? '' : ' disabled') + '>Add</button></span></td></tr>';
    });
    h += '</tbody></table></div><p class="login-msg" id="corpSeatMsg" role="status" aria-live="polite"></p>';
    h += '<details class="price-history"><summary>' + (LANG === 'ar' ? 'سجل أسعار الشركة (' + c.prices.length + (c.prices.length === 1 ? ' صف)' : ' صفوف)') : 'Company price history (' + c.prices.length + ' rows)') + '</summary><div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Exam</th><th scope="col" class="r">Price</th><th scope="col">Valid from</th><th scope="col">Valid to</th><th scope="col">Changed by</th><th scope="col">Note</th></tr></thead><tbody>' +
      (c.prices.length ? c.prices.map(function (p) { return '<tr><td>' + esc(examName(p.exam)) + '</td><td class="r">$' + p.usd.toFixed(2) + '</td><td>' + fmtDate(p.from) + '</td><td>' + (p.to ? fmtDate(p.to) : '<span class="pill paid">Current</span>') + '</td><td>' + esc(p.by || '-') + '</td><td>' + esc(p.note || '') + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="empty">No company prices. The global prices apply.</td></tr>') +
      '</tbody></table></div></details>';
    h += '<details class="price-history"><summary>' + (LANG === 'ar' ? 'سجل المقاعد (' + c.ledger.length + (c.ledger.length === 1 ? ' إدخال)' : ' إدخالات)') : 'Seat history (' + c.ledger.length + ' entries)') + '</summary><div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Date</th><th scope="col">Exam</th><th scope="col" class="r">Seats</th><th scope="col" class="r">Unit price</th><th scope="col">Price used</th><th scope="col">Note</th></tr></thead><tbody>' +
      (c.ledger.length ? c.ledger.map(function (l) { return '<tr><td>' + fmtDate(l.at) + '</td><td>' + esc(examName(l.exam)) + '</td><td class="r">' + (l.seats > 0 ? '+' : '') + num(l.seats) + '</td><td class="r">' + (l.unit_usd == null ? '-' : '$' + l.unit_usd.toFixed(2)) + '</td><td>' + (l.source === 'company' ? 'Company price' : 'Individual price') + '</td><td>' + esc(l.note || '') + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="empty">No seats added yet.</td></tr>') +
      '</tbody></table></div></details></section>';
    return h;
  }
  var SVC_NAME = { assessment: 'Assessment', training: 'Training', academy: 'Academy', digital_labs: 'Digital Labs', ai_automation: 'AI Automation' };
  var SVC_LEVEL = { junior: 'Junior', university: 'Tertiary Education', manager: 'Manager', senior_manager: 'Senior Manager', c_level: 'C-Level' };
  var SVC_ITEM = {}; ['junior', 'university', 'manager', 'senior_manager', 'c_level'].forEach(function (l) { SVC_ITEM['mindproof_' + l] = 'MindProof ' + SVC_LEVEL[l]; SVC_ITEM['cognitive_' + l] = 'Cognitive ' + SVC_LEVEL[l]; });
  var BAL_STATE = { active: 'Active', fully_used: 'Fully used', expired: 'Expired' };
  var SVC_STATUS = { 'new': 'New request', in_process: 'In process', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
  function svcPaid(btn) {
    var ref = btn.dataset.svcpaid, p = btn.dataset.pfx || 'c', m = $(p === 's' ? 'svcMsg' : 'corpSvcMsg'), card = p === 's' ? 'svcCard' : 'corpCard', months = Number(($('svcm-' + p + ref) || {}).value || 12), usd = (($('svcu-' + p + ref) || {}).value || '').trim(), pr = (($('svcr-' + p + ref) || {}).value || '').trim();
    if (!Number.isInteger(months) || months < 1 || months > 36) { m.textContent = tr('Validity must be 1 to 36 months.', 'يجب أن تكون الصلاحية من 1 إلى 36 شهرًا.'); m.className = 'login-msg err'; return; }
    btn.disabled = true; m.textContent = tr('Saving…', 'جارٍ الحفظ…'); m.className = 'login-msg';
    call({ action: 'markRequestPaid', reference: ref, months: months, usd: usd === '' ? null : Number(usd), paymentRef: pr }, token()).then(function () { return reloadThen(card, m.id, tr('Request ', 'الطلب ') + ref + tr(' is paid. Its balance is open for ', ' مدفوع. رصيده مفتوح لمدة ') + months + tr(' months.', ' أشهر.')); }).catch(failed(m, btn));
  }
  /* OMS-MND-261127-08: one status/balance cell used by the company card and the service requests page */
  var HOVER_AVAIL = 'Available balance: seats the company can still book. Paid seats minus seats used minus seats booked for exams that are not taken or finished yet.';
  var HOVER_ACTUAL = 'Actual balance: paid seats not used yet. A seat leaves it only when the exam is actually taken. Booked but not taken exams are still in it.';
  function svcStatusCell(r, p) {
    return (r.status === 'paid'
            ? '<span class="pill paid">Paid</span><div class="muted">' + fmtDate(r.paid_at) + (r.usd != null ? ' &middot; $' + r.usd.toFixed(2) : '') + (r.payment_ref ? ' &middot; ' + esc(r.payment_ref) : '') + '<br>valid until ' + fmtDate(r.valid_until) + '</div>' +
              Object.keys(r.balance || {}).map(function (k) { var b = r.balance[k]; return '<div>' + esc(svcItemAr(k)) + ': <span title="' + HOVER_AVAIL + '">available <strong>' + num(b.available) + '</strong></span>, <span title="' + HOVER_ACTUAL + '">actual <strong>' + num(b.actual) + '</strong></span>' + tr(' of ', ' من ') + num(b.granted) + (b.booked ? ' (' + num(b.booked) + tr(' booked)', ' محجوزة)') : '') + ' <span class="pill ' + (b.state === 'active' ? 'paid' : 'pending') + '">' + BAL_STATE[b.state] + '</span></div>'; }).join('')
            : '<select data-svcstatus="' + esc(r.ref) + '" data-pfx="' + p + '" aria-label="' + tr('Status of ', 'حالة ') + esc(r.ref) + '">' + Object.keys(SVC_STATUS).map(function (k) { return '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + SVC_STATUS[k] + '</option>'; }).join('') + '</select>' +
              (r.status === 'approved' ? '<span class="price-edit seats-edit"><input type="number" min="1" max="36" step="1" value="12" id="svcm-' + p + esc(r.ref) + '" aria-label="Valid for months"><input type="number" min="0" step="0.01" id="svcu-' + p + esc(r.ref) + '" placeholder="USD paid" aria-label="Amount paid in USD"><input type="text" maxlength="120" id="svcr-' + p + esc(r.ref) + '" class="note" placeholder="Invoice or payment ref" aria-label="Payment reference"><button type="button" class="btn btn-navy btn-sm" data-svcpaid="' + esc(r.ref) + '" data-pfx="' + p + '">Mark paid</button></span>' : '')) ;
  }
  function corpEmail(btn) {
    var m = $('corpEmailMsg'), v = ($('corpNewEmail').value || '').trim(), note = ($('corpEmailNote').value || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { m.textContent = tr('Enter a valid email.', 'أدخل بريدًا إلكترونيًا صالحًا.'); m.className = 'login-msg err'; return; }
    corpAction({ action: 'setCompanyEmail', email: v, note: note }, m, btn, tr('Registered admin email changed to ', 'تم تغيير البريد المسجل للمدير إلى ') + v + tr('. The new admin was emailed.', '. وتم إرسال بريد للمدير الجديد.'));
  }
  function corpAdmin(btn, add, email) {
    var m = $('corpEmailMsg'), v = add ? ($('corpNewEmail').value || '').trim() : email, note = ($('corpEmailNote').value || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { m.textContent = tr('Enter a valid email.', 'أدخل بريدًا إلكترونيًا صالحًا.'); m.className = 'login-msg err'; return; }
    corpAction({ action: add ? 'addCompanyAdmin' : 'removeCompanyAdmin', email: v, note: note }, m, btn, add ? tr('Admin added: ', 'تمت إضافة المدير: ') + v + tr('. They were emailed with the company code.', '. وتم إرسال بريد له مع رمز الشركة.') : tr('Admin removed: ', 'تم حذف المدير: ') + v + tr('. Their sessions are closed.', '. وأُغلقت جلساته.'));
  }
  function svcStatus(sel) {
    var sp = sel.dataset.pfx === 's', m = $(sp ? 'svcMsg' : 'corpSvcMsg'); sel.disabled = true; m.textContent = tr('Saving…', 'جارٍ الحفظ…'); m.className = 'login-msg';
    call({ action: 'setServiceRequestStatus', reference: sel.dataset.svcstatus, status: sel.value }, token()).then(function () { return reloadThen(sp ? 'svcCard' : 'corpCard', m.id, tr('Request ', 'الطلب ') + sel.dataset.svcstatus + ': ' + (LANG === 'ar' ? SVC_STATUS_AR[sel.value] : SVC_STATUS[sel.value]) + '.'); }).catch(failed(m, sel));
  }
  function corpAction(body, m, btn, okText) {
    if (btn) btn.disabled = true; m.textContent = tr('Saving…', 'جارٍ الحفظ…'); m.className = 'login-msg';
    body.company = S.corp;
    call(body, token()).then(function () { return reloadThen('corpCard', m.id, okText); }).catch(failed(m, btn));
  }
  function corpStatus(status, btn) {
    var m = $('corpPriceMsg');
    corpAction({ action: 'setCorporateStatus', status: status }, m, btn, tr('Company status: ', 'حالة الشركة: ') + (LANG === 'ar' ? CORP_STATUS_AR[status] : CORP_STATUS[status]) + '.');
  }
  function corpPrice(exam, btn, toGlobal) {
    var m = $('corpPriceMsg'), usd = null;
    if (!toGlobal) { usd = readNewPrice('c-' + exam, m); if (usd == null) return; }
    corpAction({ action: 'setCorporatePrice', exam: exam, usd: usd }, m, btn, toGlobal ? tr('Company price closed. ', 'أُغلق سعر الشركة. ') + examName(exam) + tr(' now uses the individual price.', ' يستخدم الآن سعر الأفراد.') : tr('Activated: ', 'تم التفعيل: ') + examName(exam) + tr(' for this company is $', ' لهذه الشركة أصبح $') + usd.toFixed(2) + tr(' from now on. The old price is closed and kept in the history.', ' من الآن فصاعدًا. السعر القديم أُغلق ويبقى في السجل.'));
  }
  function corpSeats(exam, btn) {
    var m = $('corpSeatMsg'), v = ($('seats-' + exam) || {}).value, n = Number(v), note = (($('snote-' + exam) || {}).value || '').trim();
    if (!v || !Number.isInteger(n) || n === 0 || Math.abs(n) > 10000) { m.textContent = tr('Enter a whole number of seats (not 0).', 'أدخل عددًا صحيحًا من المقاعد (ليس صفرًا).'); m.className = 'login-msg err'; return; }
    corpAction({ action: 'grantSeats', exam: exam, seats: n, note: note }, m, btn, (n > 0 ? tr('Added ', 'أُضيفت ') + num(n) : tr('Removed ', 'أُزيلت ') + num(-n)) + tr(' seats for ', ' مقاعد لـ ') + examName(exam) + '.');
  }

  /* ---------- Service requests page (OMS-MND-261127-08) ---------- */
  var SVC_DESC = { assessment: 'MindProof Reasoning Score (MRS) and Cognitive Assessment exam seats, per category (Junior, Tertiary Education, Manager, Senior Manager, C-Level).', training: 'Training programs.', academy: 'Academy courses.', digital_labs: 'Digital Labs projects.', ai_automation: 'AI automation projects.' };
  function svcAll() {
    var out = [];
    (DATA.corporate || []).forEach(function (c) { (c.services || []).forEach(function (r) { out.push({ r: r, c: c }); }); });
    return out.sort(function (a, b) { return a.r.at < b.r.at ? 1 : -1; });
  }
  function balSum(r, k) { return sumBy(Object.keys(r.balance || {}), function (i) { return r.balance[i].state === 'active' ? r.balance[i][k] : 0; }); }
  function svcBlock() {
    if (DATA.servicesAvailable === false || !DATA.corporateAvailable) return '<p class="empty">Service requests appear once the database changes OMS-MND-261127-04/-06/-07 and the admin-analytics update are deployed.</p>';
    var all = svcAll();
    var h = '<div class="kpis">' + kpi('Requests', num(all.length), '<small>All companies</small>') +
      kpi('New', num(all.filter(function (x) { return x.r.status === 'new'; }).length), '<small>Not handled yet</small>', 'gold') +
      kpi('In process / approved', num(all.filter(function (x) { return x.r.status === 'in_process' || x.r.status === 'approved'; }).length), '<small>Waiting for payment</small>') +
      kpi('Paid', num(all.filter(function (x) { return x.r.status === 'paid'; }).length), '<small>With a balance</small>') + '</div>';
    h += '<div class="txn-tools"><input id="sq" type="search" placeholder="Search company, reference, service" value="' + esc(S.sq || '') + '" aria-label="Search requests">' +
      '<select id="ss" aria-label="Status"><option value="">All statuses</option>' + Object.keys(SVC_STATUS).concat(['paid']).map(function (k) { return '<option value="' + k + '"' + (S.ss === k ? ' selected' : '') + '>' + (SVC_STATUS[k] || 'Paid') + '</option>'; }).join('') + '</select></div>';
    h += '<div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Date</th><th scope="col">Reference</th><th scope="col">Company</th><th scope="col">Service</th><th scope="col" class="r">Requested</th><th scope="col">Status</th>' +
      '<th scope="col" class="r"><span title="' + HOVER_AVAIL + '">Available balance &#9432;</span></th><th scope="col" class="r"><span title="' + HOVER_ACTUAL + '">Actual balance &#9432;</span></th></tr></thead><tbody id="svcBody"></tbody></table></div>';
    h += '<p class="login-msg" id="svcMsg" role="status" aria-live="polite"></p><div id="svcDetail"></div>';
    return h;
  }
  function svcTable() {
    if (!$('svcBody')) return;
    var q = (S.sq || '').toLowerCase().trim(), list = svcAll();
    if (S.ss) list = list.filter(function (x) { return x.r.status === S.ss; });
    if (q) list = list.filter(function (x) { return [x.r.ref, x.c.company, x.c.ref, SVC_NAME[x.r.service] || x.r.service].join(' ').toLowerCase().indexOf(q) >= 0; });
    $('svcBody').innerHTML = list.length ? list.map(function (x) {
      var r = x.r, paid = r.status === 'paid';
      return '<tr class="row-link' + (S.svc === r.ref ? ' is-open' : '') + '" data-svcopen="' + esc(r.ref) + '" tabindex="0"><td>' + fmtDate(r.at) + '</td><td><code>' + esc(r.ref) + '</code></td><td>' + esc(x.c.company) + '</td><td>' + esc(SVC_NAME[r.service] || r.service) + '</td><td class="r">' + num(r.total) + '</td>' +
        '<td><span class="pill ' + (paid ? 'paid' : r.status === 'new' ? 'pending' : r.status === 'rejected' || r.status === 'cancelled' ? 'rejected' : 'pending') + '">' + esc(paid ? 'Paid' : SVC_STATUS[r.status] || r.status) + '</span></td>' +
        '<td class="r" title="' + HOVER_AVAIL + '">' + (paid ? '<strong>' + num(balSum(r, 'available')) + '</strong>' : '-') + '</td><td class="r" title="' + HOVER_ACTUAL + '">' + (paid ? num(balSum(r, 'actual')) : '-') + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty">No service requests yet.</td></tr>';
    var o = svcAll().filter(function (x) { return x.r.ref === S.svc; })[0];
    $('svcDetail').innerHTML = o ? svcDetail(o.r, o.c) : '';
  }
  function svcDetail(r, c) {
    var h = '<section class="corp-detail" aria-label="' + esc(r.ref) + '"><div class="corp-head"><div><h3>' + esc(SVC_NAME[r.service] || r.service) + ' request <code>' + esc(r.ref) + '</code></h3>' +
      '<p class="muted">' + esc(SVC_DESC[r.service] || '') + '</p></div><div class="corp-actions"><button type="button" class="linkbtn" data-svcclose>Close</button></div></div>';
    h += '<dl class="corp-info">' + [['Company', c.company + ' (' + c.ref + ')'], ['Company admin', c.email], ['Contact', c.contact + (c.phone ? ', ' + c.phone : '')], ['Sent', fmtDate(r.at)], ['Year', r.year], ['Total seats requested', num(r.total)], ['Notes', r.notes],
      ['Paid', r.paid_at ? fmtDate(r.paid_at) + (r.usd != null ? ', $' + r.usd.toFixed(2) : '') + (r.payment_ref ? ', ' + r.payment_ref : '') : null], ['Valid until', r.valid_until ? fmtDate(r.valid_until) : null], ['Last status change', r.status_at ? fmtDate(r.status_at) : null]]
      .filter(function (x) { return x[1]; }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>';
    var items = Object.keys(r.lines || {});
    h += '<h4>Requested items and balances</h4><div class="table-wrap"><table class="txn"><thead><tr><th scope="col">Exam and category</th><th scope="col" class="r">Requested</th><th scope="col" class="r">Booked</th><th scope="col" class="r">Used</th>' +
      '<th scope="col" class="r"><span title="' + HOVER_AVAIL + '">Available balance &#9432;</span></th><th scope="col" class="r"><span title="' + HOVER_ACTUAL + '">Actual balance &#9432;</span></th><th scope="col">State</th></tr></thead><tbody>' +
      items.map(function (k) { var b = (r.balance || {})[k]; return '<tr><td>' + esc(svcItemAr(k)) + '</td><td class="r">' + num(r.lines[k]) + '</td><td class="r">' + (b ? num(b.booked) : '-') + '</td><td class="r">' + (b ? num(b.used) : '-') + '</td>' +
        '<td class="r" title="' + HOVER_AVAIL + '"><strong>' + (b ? num(b.available) : '-') + '</strong></td><td class="r" title="' + HOVER_ACTUAL + '">' + (b ? num(b.actual) : '-') + '</td><td>' + (b ? esc(BAL_STATE[b.state] || b.state) : 'Not paid yet') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    h += '<h4>Status</h4><p class="muted">New request, In process, Approved, then Mark paid (payment in advance).</p>' + svcStatusCell(r, 's') + '</section>';
    return h;
  }

  /* ---------- Results register (OMS-MND-261126-05, duration OMS-MND-261126-07, certificate OMS-MND-261126-04) ---------- */
  var DOMAIN_KEYS = [];
  var CERT = { valid: 'Valid', revoked: 'Revoked', not_issued: 'Not issued (unpaid)' };
  function dur(s) { if (s == null) return '-'; var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + pad(m) : m) + ':' + pad(x); }
  function resRows() {
    var r = ranges()[S.period] || ranges().itd, q = (S.rq || '').toLowerCase().trim();
    var list = (DATA.results || []).filter(function (x) { return inRange(x, r); });
    if (q) list = list.filter(function (x) { return [x.name, x.email, x.country, x.examName, x.cert_code].join(' ').toLowerCase().indexOf(q) >= 0; });
    return list;
  }
  function median(a) { if (!a.length) return null; a = a.slice().sort(function (x, y) { return x - y; }); var m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); }
  function resultsBlock() {
    if (!DATA.resultsAvailable) return '<p class="empty">The results register is not available yet. It appears once the database change and the admin-analytics update are deployed.</p>';
    return '<div class="kpis" id="resKpis"></div><div class="txn-tools"><input id="rq" type="search" placeholder="Search name, email, country, exam, certificate code" value="' + esc(S.rq || '') + '" aria-label="Search results">' +
      '<button type="button" class="btn btn-line btn-sm" id="resCsv">Download CSV</button></div><div class="table-wrap"><table class="txn"><thead><tr>' +
      ['Submitted', 'Name', 'Exam', 'Lang', 'Country', 'Age', 'Gender', 'Score', '%', 'Time taken', 'Certificate'].map(function (n, i) { return '<th scope="col"' + ([5, 7, 8, 9].indexOf(i) >= 0 ? ' class="r"' : '') + '>' + n + '</th>'; }).join('') +
      '</tr></thead><tbody id="resBody"></tbody></table></div><div class="txn-foot"><span id="resCount"></span><button type="button" class="linkbtn" id="resMore">Show more</button></div>';
  }
  function resTable() {
    if (!DATA.resultsAvailable || !$('resBody')) return;
    var list = resRows(), shown = list.slice(0, S.rshown || 25), d = list.map(function (x) { return x.duration_s; }).filter(function (x) { return x != null; });
    var avg = list.length ? list.reduce(function (a, x) { return a + (x.percent || 0); }, 0) / list.length : null;
    $('resKpis').innerHTML = kpi('Results', num(list.length), '<small>Submitted exams in the period</small>') +
      kpi('Average score', avg == null ? 'n/a' : Math.round(avg) + '%', '<small>Correct answers</small>') +
      kpi('Median time', d.length ? dur(median(d)) : 'n/a', '<small>' + num(d.length) + tr(' with a known time', ' بوقت معروف') + '</small>') +
      kpi('Valid certificates', num(list.filter(function (x) { return x.cert_status === 'valid'; }).length), '<small>Paid and verifiable by QR</small>');
    $('resBody').innerHTML = shown.length ? shown.map(function (x) {
      return '<tr><td>' + fmtDate(x.at) + '</td><td title="' + esc(x.email || '') + '">' + esc(x.name || '-') + '</td><td>' + esc(x.examName) + '</td><td>' + esc(x.lang || '-') + '</td><td>' + esc(x.country) + '</td>' +
        '<td class="r">' + (x.age == null ? '-' : x.age) + '</td><td>' + (x.gender === 'male' ? 'Male' : x.gender === 'female' ? 'Female' : '-') + '</td><td class="r">' + x.correct + ' / ' + x.total + '</td><td class="r">' + (x.percent == null ? '-' : Math.round(x.percent) + '%') + '</td>' +
        '<td class="r">' + dur(x.duration_s) + (x.timed_out ? ' <span class="muted">(time up)</span>' : '') + '</td>' +
        '<td><span class="pill ' + (x.cert_status === 'valid' ? 'paid' : x.cert_status === 'revoked' ? 'refunded' : 'pending') + '">' + esc(CERT[x.cert_status] || x.cert_status || '-') + '</span>' + (x.cert_status === 'valid' ? '<div class="muted"><code>' + esc(x.cert_code) + '</code></div>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="11" class="empty">No results in this period.</td></tr>';
    $('resCount').textContent = LANG === 'ar' ? 'عرض ' + shown.length + ' من ' + list.length + ' نتيجة' : 'Showing ' + shown.length + ' of ' + list.length + ' results';
    $('resMore').hidden = list.length <= shown.length;
  }
  function resCsv() {
    var doms = DOMAIN_KEYS;
    var head = ['submitted_at', 'started_at', 'session_id', 'name', 'email', 'exam', 'language', 'country', 'city', 'age', 'gender', 'total_items', 'answered', 'correct', 'percent_correct', 'duration_seconds', 'time_limit_seconds', 'timed_out', 'payment_state', 'certificate_status', 'certificate_code', 'certificate_issued_at', 'certificate_valid_until'].concat(doms.map(function (k) { return 'domain_' + k + '_correct'; }));
    var lines = [head.join(',')].concat(resRows().map(function (x) {
      return [x.at, x.started_at, x.id, x.name, x.email, x.examName, x.lang, x.country, x.city, x.age, x.gender, x.total, x.answered, x.correct, x.percent, x.duration_s, x.limit_s, x.timed_out ? 'yes' : 'no', x.payment, x.cert_status, x.cert_code, x.cert_issued, x.cert_valid_until]
        .concat(doms.map(function (k) { var v = x.domains && x.domains[k]; return v && v.correct != null ? v.correct : ''; }))
        .map(function (v) { v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
    }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = 'omsaze-results-' + S.period + '-' + ranges()._today + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------- Events ---------- */
  function rerender(scrollToTxn) { var y = window.scrollY; renderAssessment(CUR.part); if (scrollToTxn) { var c = $('txnCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } else window.scrollTo(0, y); }
  function savePrefs() { try { localStorage.setItem('omsaze-admin-prefs', JSON.stringify({ tz: S.tz, cur: S.cur })); } catch (e) {} }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-period],[data-goperiod],[data-filter],[data-unfilter],[data-clearall],[data-sort],[data-txn],[data-saveprice],[data-pxapply],[data-pxglobal],[data-corpopenprices],[data-corp],[data-corpstatus],[data-corpprice],[data-corpglobal],[data-corpseats],[data-corpemail],[data-corpaddadmin],[data-corprmadmin],[data-svcpaid],[data-svcopen],[data-svcclose],[data-corpclose],#more,#csv,#resCsv,#resMore,#txnClose,#signOut,#signOut2,#langBtn,#loginLangBtn,[data-setlang],[data-qbgen],[data-qbdel],[data-qbretry],[data-qbdel-close],[data-qbdel-confirm],[data-qbview],[data-qbview-close],[data-qbpage],[data-qbprev],[data-qbnext],[data-xsview]');
    /* Dec 6 2026 (structural fix): [data-qbview] and [data-qbview-close] were
       missing from this selector, so in a real browser closest() returned
       null and the View an item button (and its Close buttons) did nothing.
       The dispatch lines below already existed; only the gate was wrong. */
    if (!t) return;
    if (t.dataset.saveprice) return savePrice(t.dataset.saveprice, t);
    if (t.dataset.pxapply) return pxApply(t.dataset.pxapply, t);
    if (t.dataset.pxglobal) return pxApply(t.dataset.pxglobal, t, true);
    if (t.dataset.corpopenprices) { S.pxType = 'corporate'; S.pxCo = t.dataset.corpopenprices; if (location.hash !== '#assessment/pricing') { location.hash = '#assessment/pricing'; return; } rerender(); var pc = $('priceCard'); if (pc) pc.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (t.dataset.corpstatus) return corpStatus(t.dataset.corpstatus, t);
    if (t.dataset.corpprice) return corpPrice(t.dataset.corpprice, t);
    if (t.dataset.corpglobal) return corpPrice(t.dataset.corpglobal, t, true);
    if (t.dataset.corpseats) return corpSeats(t.dataset.corpseats, t);
    if (t.dataset.corpemail) return corpEmail(t);
    if (t.dataset.corpaddadmin) return corpAdmin(t, true);
    if (t.dataset.corprmadmin) return corpAdmin(t, false, t.dataset.corprmadmin);
    if (t.dataset.svcpaid) return svcPaid(t);
    if (t.hasAttribute('data-svcclose')) { S.svc = null; return svcTable(); }
    if (t.dataset.svcopen) { S.svc = S.svc === t.dataset.svcopen ? null : t.dataset.svcopen; svcTable(); var sd = $('svcDetail'); if (sd && S.svc) sd.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (t.hasAttribute('data-corpclose')) { S.corp = null; return corpTable(); }
    if (t.dataset.corp) { S.corp = S.corp === t.dataset.corp ? null : t.dataset.corp; corpTable(); var dd = $('corpDetail'); if (dd && S.corp) dd.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (t.id === 'resCsv') return resCsv();
    if (t.id === 'resMore') { S.rshown = (S.rshown || 25) + 50; return resTable(); }
    if (t.id === 'signOut' || t.id === 'signOut2') return signOut();
    if (t.dataset.setlang) return setLang(t.dataset.setlang);
    if (t.id === 'langBtn') return setLang(LANG === 'ar' ? 'en' : 'ar');
    if (t.id === 'loginLangBtn') return setLang(LANG === 'ar' ? 'en' : 'ar');
    if (t.id === 'txnClose') return $('txnDialog').close();
    if (t.id === 'csv') return csv();
    if (t.id === 'more') { S.shown += 50; return txnTable(); }
    if (t.dataset.qbgen) return qbGenerate(t.dataset.qbgen);
    if (t.dataset.qbdel) return qbOpenDelete(t.dataset.qbdel);
    if (t.dataset.qbview) return qbOpenView(t.dataset.qbview);
    if (t.hasAttribute('data-qbretry')) return qbRetry();
    if (t.hasAttribute('data-qbdel-close')) return qbCloseDelete();
    if (t.hasAttribute('data-qbview-close')) return qbCloseView();
    /* Dec 7 2026 (owner): the Exam settings table's View link must open that
       row's exam, not just the Question banks tab. The exam key was rendered but
       never read, so set the page first, then let the hash change route there. */
    if (t.dataset.xsview) { var xi = QB_EXAM_KEYS.indexOf(t.dataset.xsview); if (xi >= 0) { QB_PAGE = xi + 1; if (location.hash === '#assessment/questions') { e.preventDefault(); rerender(); } } return; }
    if (t.dataset.qbpage) return qbGoPage(parseInt(t.dataset.qbpage, 10));
    if (t.hasAttribute('data-qbprev')) return qbGoPage(QB_PAGE - 1);
    if (t.hasAttribute('data-qbnext')) return qbGoPage(QB_PAGE + 1);
    if (t.dataset.txn) return openTxn(t.dataset.txn);
    if (t.dataset.period) { S.period = t.dataset.period; S.shown = 25; delete S.f.day; delete S.f.hour; return rerender(); }
    if (t.dataset.goperiod) { S.period = t.dataset.goperiod; S.shown = 25; delete S.f.day; return rerender(true); }
    if (t.dataset.filter) { var k = t.dataset.filter, v = t.dataset.value; if (String(S.f[k]) === v) delete S.f[k]; else S.f[k] = v; S.shown = 25; hideTip(); return rerender(true); }
    if (t.dataset.unfilter) { delete S.f[t.dataset.unfilter]; return rerender(); }
    if (t.dataset.clearall) { S.f = {}; return rerender(); }
    if (t.dataset.sort) { var key = t.dataset.sort; S.sort = { key: key, dir: S.sort.key === key ? -S.sort.dir : (key === 'at' || key === 'amount' ? -1 : 1) }; var th = document.querySelectorAll('.txn th'); th.forEach(function (h) { h.removeAttribute('aria-sort'); if (h.dataset.sort === key) h.setAttribute('aria-sort', S.sort.dir > 0 ? 'ascending' : 'descending'); }); return txnTable(); }
  });
  document.addEventListener('change', function (e) { var sel = e.target.closest && e.target.closest('[data-svcstatus]'); if (sel) svcStatus(sel); });
  document.addEventListener('change', function (e) { if (e.target.id === 'pxType' || e.target.id === 'pxCo') { S[e.target.id] = e.target.value; if (e.target.id === 'pxCo' && e.target.value && S.pxType === 'individual') S.pxType = 'all'; rerender(); var pc = $('priceCard'); if (pc) pc.scrollIntoView({ block: 'start' }); } });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-filter],[data-goperiod],[data-txn],[data-corp],[data-svcopen]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'measure') { S.measure = e.target.value; rerender(); }
    if (e.target.id === 'cur') { S.cur = e.target.value; savePrefs(); rerender(); }
    if (e.target.id === 'cs') { S.cs = e.target.value; corpTable(); }
    if (e.target.id === 'ss') { S.ss = e.target.value; svcTable(); }
    if (e.target.id === 'tz') { S.tz = e.target.value; savePrefs(); S.f = {}; rerender(); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'q') { S.q = e.target.value; S.shown = 25; txnTable(); } if (e.target.id === 'rq') { S.rq = e.target.value; S.rshown = 25; resTable(); } if (e.target.id === 'cq') { S.cq = e.target.value; corpTable(); } if (e.target.id === 'sq') { S.sq = e.target.value; svcTable(); } });
  var tip = $('tip');
  function hideTip() { tip.hidden = true; }
  function showTip(el, x, y) { tip.innerHTML = el.getAttribute('data-tip'); tip.hidden = false; var w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.min(window.innerWidth - w - 8, x + 14) + 'px'; tip.style.top = Math.max(8, y - h - 12) + 'px'; }
  document.addEventListener('mousemove', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) showTip(el, e.clientX, e.clientY); else hideTip(); });
  document.addEventListener('focusin', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) { var r = el.getBoundingClientRect(); showTip(el, r.left + r.width / 2, r.top); } else hideTip(); });
  window.addEventListener('scroll', hideTip, { passive: true });
  window.addEventListener('hashchange', function () { if (DATA) { route(); $('view').focus(); window.scrollTo(0, 0); } });

  initLogin();
  applyLoginLang();
  if (DEMO || token()) load();
})();
