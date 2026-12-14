/* OMS-MND-261129-14: Exam settings, admin only.
   Dec 6 2026 (owner correction, 15:58): the four lengths 40 in 52, 50 in 64,
   60 in 75, 80 in 99 are FOUR CANDIDATE LENGTHS FOR ONE EXAM, not a ladder
   across levels. Each is labelled Proposal -- none is approved and none is
   the default. No length is the default until the owner names one.
   This page shows, for all ten exams (same codes as the Question banks
   table): the four proposal lengths, with the pool-size consequence next to
   each; per-exam override fields (questions, minutes, split across the
   exam's categories) with a reset action; and a promotion-plan structure.
   Overrides never overwrite anything: there is no default to overwrite,
   and reset clears an override back to unset. The per-category split has
   no supplied numbers, so it renders as unset fields -- no split is
   invented. The promotion plan is structure only: values stay unset until
   the owner fills them in, and no discount figure is ever defaulted.
   Saving stays honest: the exam-settings function is not deployed, so Save
   says it is not connected yet; applying a promotion needs the
   commerce-admin function, which is not deployed either. No fake saved
   messages, no invented numbers. Every value carries a label: Proposal,
   Override or Unset.
   The earlier live version of this module (list/set/rollback, version
   history, audit log) is in git history. When the exam-settings function
   deploys, a future round re-wires Save from there. */
(function () {
  'use strict';
  var NAMES = { 'junior-reasoning-score': 'MindProof Reasoning Score (MRS) for Junior', 'junior-cognitive-assessment': 'Cognitive Assessment for Junior',
    'university-iq-preparation': 'MindProof Reasoning Score (MRS) — Tertiary Education', 'university-cognitive-skills': 'Cognitive Assessment — Tertiary Education',
    'manager-reasoning-score': 'MindProof Reasoning Score (MRS) for Manager', 'manager-cognitive-assessment': 'Cognitive Assessment for Manager',
    'senior-manager-reasoning-score': 'MindProof Reasoning Score (MRS) for Senior Manager', 'senior-manager-cognitive-assessment': 'Cognitive Assessment for Senior Manager',
    'c-level-reasoning-score': 'MindProof Reasoning Score (MRS) for C-Level', 'c-level-cognitive-assessment': 'Cognitive Assessment for C-Level' };
  var EXAM_ORDER = ['junior-reasoning-score', 'junior-cognitive-assessment', 'university-iq-preparation', 'university-cognitive-skills',
    'manager-reasoning-score', 'manager-cognitive-assessment', 'senior-manager-reasoning-score', 'senior-manager-cognitive-assessment',
    'c-level-reasoning-score', 'c-level-cognitive-assessment'];
  /* Area lists are the owner's exact lists (Dec 6 2026, exam areas): the
     instrument's proposed blueprint, same as the Question banks table.
     Arabic labels are the same QB_AREA_AR map the Question banks table
     already uses. */
  var MRS_AREAS = ['Numerical reasoning', 'Analytical reasoning', 'Logical reasoning', 'Visual and spatial reasoning', 'Verbal reasoning', 'Abstract reasoning', 'Imagination', 'Creative reasoning'];
  var COG_AREAS = ['Critical thinking', 'Problem-solving', 'Decision-making', 'Information processing', 'Attention', 'Working memory', 'Cognitive flexibility', 'Planning'];
  var AREA_AR = { 'Numerical reasoning': 'التفكير العددي', 'Analytical reasoning': 'التفكير التحليلي', 'Logical reasoning': 'التفكير المنطقي', 'Verbal reasoning': 'التفكير اللفظي', 'Visual and spatial reasoning': 'التفكير البصري والمكاني', 'Abstract reasoning': 'التفكير المجرَّد', 'Imagination': 'التخيّل', 'Creative reasoning': 'التفكير الإبداعي', 'Critical thinking': 'التفكير الناقد', 'Information processing': 'معالجة المعلومات', 'Problem-solving': 'حل المشكلات', 'Attention': 'الانتباه', 'Decision-making': 'اتخاذ القرار', 'Working memory': 'الذاكرة العاملة', 'Cognitive flexibility': 'المرونة المعرفية', 'Planning': 'التخطيط' };
  /* Four candidate lengths for one exam. Minutes follow the rule 70 seconds
     a question plus 5 minutes of instructions (40 x 70s = 46m40s + 5 = 52;
     50 x 70s = 58m20s + 5 = 64; 60 x 70s = 70m + 5 = 75; 80 x 70s = 93m20s
     + 5 = 99). Pool sizes are the owner's figures, not computed here. */
  var LENGTHS = [
    { q: 40, m: 52, pool: 75 },
    { q: 50, m: 64, pool: 92 },
    { q: 60, m: 75, pool: 112 },
    { q: 80, m: 99, pool: 147 }
  ];
  /* Arabic for the dynamic strings in this module. Static labels (headings,
     field labels, button text, select options) stay in English in this file:
     the parent admin workspace walker translates those text nodes (see the
     exam-settings entries in ADMIN_TR in admin.js). tr() templates keep
     numbers and the function names exam-settings / commerce-admin as-is. */
  var LANG = 'en';
  function readLang() { try { LANG = localStorage.getItem('omsaze-language') === 'ar' ? 'ar' : 'en'; } catch (e) { LANG = 'en'; } }
  readLang();
  var EXAM_TR = {
    proposal: ['Proposal', 'مقترح'],
    override: ['Override', 'تجاوز'],
    unset: ['Unset', 'غير محدَّد'],
    noDefault: ['No length is the default until the owner names one.', 'لا يوجد طول افتراضي حتى يسمّي المالك طولًا.'],
    candIntro: ['Four candidate lengths for one exam. Each is a proposal — none is approved and none is the default.', 'أربعة أطوال مرشحة لاختبار واحد. كل منها مقترح — لا شيء منها معتمد ولا شيء منها هو الافتراضي.'],
    ruleLine: ['Times follow 70 seconds a question plus 5 minutes of instructions.', 'المدة تتبع قاعدة 70 ثانية لكل سؤال إضافة إلى 5 دقائق للتعليمات.'],
    lenLine: ['{q} questions in {m} minutes', '{q} سؤالًا في {m} دقيقة'],
    needsPool: ['Needs about {n} items in the pool.', 'يحتاج إلى نحو {n} عنصرًا في بنك الأسئلة.'],
    splitNote: ['Split across categories — unset. No split has been supplied yet.', 'التوزيع على الفئات — غير محدَّد. لم يُقدَّم أي توزيع بعد.'],
    overrideHint: ['Leave a field empty to keep it unset. Reset clears every override field back to unset.', 'اترك الحقل فارغًا ليبقى غير محدَّد. زر إعادة التعيين يمسح كل حقول التجاوز ويعيدها إلى غير محدَّد.'],
    saveNotConnected: ['The exam-settings function is not connected yet — nothing was saved.', 'وظيفة exam-settings غير متصلة بعد — لم يُحفظ شيء.'],
    saving: ['Saving…', 'جارٍ الحفظ…'],
    saved: ['Saved. This is now stored and survives a reload.', 'تم الحفظ. أصبح محفوظًا ويبقى بعد إعادة التحميل.'],
    saveFailed: ['The save did not go through. Nothing was changed.', 'لم يتم الحفظ. لم يتغيّر شيء.'],
    badOverride: ['Override needs both numbers: questions 10 to 300, minutes 1 to 360.', 'التجاوز يحتاج الرقمين: الأسئلة من 10 إلى 300، والمدة من 1 إلى 360.'],
    nothingToSave: ['Pick a standard length or fill the override first.', 'اختر طولًا معياريًا أو املأ التجاوز أولًا.'],
    saveBtn: ['Save', 'حفظ'],
    standardTag: ['standard', 'معياري'], overrideTag: ['override', 'تجاوز'],
    applyNotConnected: ['Applying a promotion needs the commerce-admin function, which is not deployed.', 'يتطلب تطبيق الترويج وظيفة commerce-admin، وهي غير منشورة بعد.'],
    promoIntro: ['Fill in the fields. Nothing is set yet, and no discount figure is assumed.', 'املأ الحقول. لا شيء محدَّد بعد، ولا يُفترض أي رقم خصم.'],
    promoHint: ['The plan stays unset until it is applied. Applying needs the commerce-admin function, which is not deployed.', 'تبقى الخطة غير محدَّدة حتى تُطبَّق. ويتطلب التطبيق وظيفة commerce-admin، وهي غير منشورة بعد.'],
    notSet: ['Not set', 'غير محدد'],
    view: ['View', 'عرض'],
    colNo: ['No', 'م'],
    colExam: ['Exam name', 'اسم الاختبار'],
    colView: ['View', 'عرض'],
    colStandard: ['Standard (#Q, time)', 'المعيار (عدد الأسئلة، الوقت)'],
    colOverride: ['Override (#Q, time)', 'تجاوز (عدد الأسئلة، الوقت)'],
    colCurrent: ['Current (#Q, time)', 'الحالي (عدد الأسئلة، الوقت)'],
    noLengthNamed: ['No length is named yet, so nothing applies.', 'لم يُحدَّد أي طول بعد، لذا لا ينطبق شيء.'],
    footNote: ['Choosing a length or filling in an override changes nothing until the exam-settings function is deployed.', 'اختيار طول أو ملء تجاوز لا يغيّر شيئًا حتى تُنشر وظيفة exam-settings.'],
    liveFoot: ['Saved values are stored on the server and survive a reload.', 'القيم المحفوظة تُخزَّن على الخادم وتبقى بعد إعادة التحميل.']
  };
  function tr(key, vars) {
    var v = EXAM_TR[key], s = Array.isArray(v) ? v[LANG === 'ar' ? 1 : 0] : key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }
  function areaName(a) { return LANG === 'ar' ? (AREA_AR[a] || a) : a; }
  function examAreas(key) { return /cognitive/.test(key) ? COG_AREAS : MRS_AREAS; }
  var state = { el: null, token: null, picked: {}, overrides: {}, standard: {}, promo: {}, live: false };

  /* Dec 7 2026: Save is wired to the admin-analytics function, which already
     carries the admin token check. Until that function is redeployed with the
     examSettingsGet / examSettingsSave actions, the first read fails and the
     page keeps its plain-text "Not set" table and says so; once it answers,
     the same table grows the picker and the two fields and Save really saves. */
  var API = 'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/admin-analytics';
  function tok() { try { return (state.token && state.token()) || ''; } catch (e) { return ''; } }
  function post(body) {
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-omsaze-admin-token': tok() },
      body: JSON.stringify(body), cache: 'no-store', credentials: 'omit'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function loadServer() {
    return post({ action: 'examSettingsGet' }).then(function (j) {
      state.live = true;
      state.standard = j.standard || {}; state.overrides = j.overrides || {};
      if (state.el) renderReal();
      return true;
    }).catch(function () { state.live = false; if (state.el) renderReal(); return false; });
  }
  function saveRow(key, btn) {
    var sel = document.querySelector('[data-xsstd="' + key + '"]');
    var q = document.querySelector('[data-xsq="' + key + '"]');
    var m = document.querySelector('[data-xsm="' + key + '"]');
    var std = sel && sel.value ? sel.value.split('/') : null;
    var oq = q && q.value.trim() !== '' ? Number(q.value) : null;
    var om = m && m.value.trim() !== '' ? Number(m.value) : null;
    var msg = 'xsRowMsg-' + key;
    if (oq != null && (om == null || !isFinite(oq) || !isFinite(om) || oq < 10 || oq > 300 || om < 1 || om > 360)) {
      say(msg, tr('badOverride'), 'err'); return;
    }
    if (!std && oq == null && sel && sel.value === '') { say(msg, tr('nothingToSave'), 'err'); return; }
    if (btn) btn.disabled = true;
    say(msg, tr('saving'), '');
    post({
      action: 'examSettingsSave', exam: key,
      standard: std ? { questionCount: Number(std[0]), durationMinutes: Number(std[1]) } : null,
      override: oq != null ? { questionCount: oq, durationMinutes: om } : null
    }).then(function () {
      return loadServer().then(function () { say(msg, tr('saved'), 'ok'); });
    }).catch(function (e) {
      say(msg, (e && e.status === 404) ? tr('saveNotConnected') : tr('saveFailed'), 'err');
    }).then(function () { if (btn) btn.disabled = false; });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pill(kind) { return '<span class="xs-tag xs-' + kind + '">' + esc(tr(kind)) + '</span>'; }
  function say(id, text, kind) { var m = document.getElementById(id); if (m) { m.textContent = text; m.className = 'login-msg ' + (kind || ''); } }
  function ov(key) { return state.overrides[key] || (state.overrides[key] = {}); }
  function ovFilled(key) { var o = state.overrides[key] || {}; return Object.keys(o).some(function (k) { return o[k] !== '' && o[k] != null; }); }
  function updatePill(key) {
    var s = document.getElementById('xsState-' + key);
    if (s) s.innerHTML = pill(ovFilled(key) ? 'override' : 'unset');
  }

  function examCard(key) {
    var name = NAMES[key] || key, areas = examAreas(key), picked = state.picked[key], o = state.overrides[key] || {};
    var h = '<section class="xs-exam" aria-label="' + esc(name) + '"><div class="xs-head"><h3>' + esc(name) + '</h3></div>';
    h += '<form class="xs-form" id="xsForm-' + esc(key) + '" data-exam="' + esc(key) + '" novalidate>';
    h += '<h4>Candidate lengths</h4><div class="xs-opts" role="radiogroup" aria-label="Candidate lengths">';
    LENGTHS.forEach(function (L, i) {
      h += '<label class="xs-opt"><input type="radio" name="xs-len-' + esc(key) + '" value="' + L.q + '/' + L.m + '"' + (picked === i ? ' checked' : '') + ' data-xslen="' + esc(key) + '|' + i + '">' +
        '<span><b>' + esc(tr('lenLine', { q: L.q, m: L.m })) + '</b> ' + pill('proposal') + '<br><span class="muted">' + esc(tr('needsPool', { n: L.pool })) + '</span></span></label>';
    });
    h += '</div>';
    h += '<h4>Override for this exam</h4> <span class="xs-state" id="xsState-' + esc(key) + '">' + pill(ovFilled(key) ? 'override' : 'unset') + '</span>';
    h += '<div class="xs-fields">' +
      '<label>Number of questions <input type="number" name="questionCount" min="10" max="300" step="1" placeholder="' + esc(tr('unset')) + '" value="' + esc(o.questionCount || '') + '"></label>' +
      '<label>Total time (minutes) <input type="number" name="durationMinutes" min="1" max="360" step="0.5" placeholder="' + esc(tr('unset')) + '" value="' + esc(o.durationMinutes || '') + '"></label></div>' +
      '<p class="muted">' + esc(tr('splitNote')) + '</p><div class="xs-split">' +
      areas.map(function (a, i) {
        return '<label>' + esc(areaName(a)) + ' <input type="number" name="split' + i + '" min="0" step="1" placeholder="' + esc(tr('unset')) + '" value="' + esc(o['split' + i] || '') + '" data-area="' + esc(a) + '"></label>';
      }).join('') + '</div>' +
      '<p class="xs-hint muted">' + esc(tr('overrideHint')) + '</p>' +
      '<div class="xs-actions"><button type="button" class="btn btn-sm" data-xsreset="' + esc(key) + '">Reset override</button>' +
      '<button type="submit" class="btn btn-navy btn-sm">Save</button></div></form>';
    h += '<p class="login-msg" id="xsMsg-' + esc(key) + '" role="status" aria-live="polite"></p></section>';
    return h;
  }

  function promoBlock(bare) {
    var p = state.promo;
    function sel(name, val) { var v = p[name] || ''; return v === val ? ' selected' : ''; }
    /* bare: mounted inside the Promotions tab card, which already carries the
       title, so the block does not repeat it. */
    var h = '<section class="xs-promo" aria-label="Promotion plan">' + (bare ? '' : '<div class="xs-head"><h3>Promotion plan</h3> ' + pill('unset') + '</div>') +
      '<p class="muted">' + esc(tr('promoIntro')) + '</p>' +
      '<form class="xs-form" id="xsPromoForm" novalidate><div class="xs-fields">' +
      '<label class="xs-note">Plan name <input type="text" name="planName" maxlength="120" placeholder="' + esc(tr('unset')) + '" value="' + esc(p.planName || '') + '"></label>' +
      '<label>Applies to <select name="appliesTo"><option value=""' + sel('appliesTo', '') + '>Unset</option><option value="all"' + sel('appliesTo', 'all') + '>All exams</option>' +
      EXAM_ORDER.map(function (k) { return '<option value="' + esc(k) + '"' + sel('appliesTo', k) + '>' + esc(NAMES[k]) + '</option>'; }).join('') + '</select></label>' +
      '<label>Discount type <select name="discountType"><option value=""' + sel('discountType', '') + '>Unset</option><option value="percentage"' + sel('discountType', 'percentage') + '>Percentage</option><option value="fixed"' + sel('discountType', 'fixed') + '>Fixed amount</option></select></label>' +
      '<label>Discount value <input type="number" name="discountValue" min="0" step="any" placeholder="' + esc(tr('unset')) + '" value="' + esc(p.discountValue || '') + '"></label>' +
      '<label>Start date <input type="date" name="startDate" value="' + esc(p.startDate || '') + '"></label>' +
      '<label>End date <input type="date" name="endDate" value="' + esc(p.endDate || '') + '"></label></div>' +
      '<p class="xs-hint muted">' + esc(tr('promoHint')) + '</p>' +
      '<button type="submit" class="btn btn-navy btn-sm">Apply</button></form>';
    h += '<p class="login-msg" id="xsPromoMsg" role="status" aria-live="polite"></p></section>';
    return h;
  }

  /* Dec 7 2026 (owner via main, Dec 6 9:28 PM): "Exam settings must be simple
     10 records (No, Exam name and view, Standard(# Q, time), Override (#Q, time)
     and current (#Q, time))". One table, ten rows, nothing else on the tab.

     Everything here is plain text on purpose. Save is not connected to a
     server yet, and the owner does not want a control he can click that does
     not save. So Standard shows "Not set" with the four candidate lengths as
     plain text under it, Override shows "Not set", Current shows "Not set",
     and one line under the table says nothing applies yet.

     WHEN SAVE IS WIRED: the Standard cell becomes the picker for the four
     candidates (40 in 52, 50 in 64, 60 in 75, 80 in 99), and the Override
     cell becomes the two number fields. That is one change, in tableRow only. */
  function candLine() {
    return LENGTHS.map(function (L) { return L.q + ' in ' + L.m; }).join(' \u00b7 ');
  }
  function fmtLen(o) { return Number(o.questionCount) + ' in ' + Number(o.durationMinutes); }
  function currentCell(key) {
    var st = state.standard[key], o = state.overrides[key];
    if (st && st.questionCount) return esc(fmtLen(st)) + ' <span class="xs-tag xs-proposal">' + esc(tr('standardTag')) + '</span>';
    if (o && o.questionCount) return esc(fmtLen(o)) + ' <span class="xs-tag xs-override">' + esc(tr('overrideTag')) + '</span>';
    return '<span class="muted">' + esc(tr('notSet')) + '</span>';
  }
  function tableRow(key, i) {
    var o = state.overrides[key] || {};
    if (state.live) {
      var std = state.standard[key];
      var cur = std && std.questionCount ? Number(std.questionCount) + '/' + Number(std.durationMinutes) : '';
      var opts = '<option value="">' + esc(tr('notSet')) + '</option>' + LENGTHS.map(function (L) {
        var v = L.q + '/' + L.m;
        return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + L.q + ' in ' + L.m + '</option>';
      }).join('');
      return '<tr data-exam="' + esc(key) + '">' +
        '<td class="xs-no">' + (i + 1) + '</td>' +
        '<td>' + esc(NAMES[key] || key) + '</td>' +
        '<td><a href="#assessment/questions" data-xsview="' + esc(key) + '">' + esc(tr('view')) + '</a></td>' +
        '<td><select class="xs-pick" data-xsstd="' + esc(key) + '" aria-label="' + esc(tr('colStandard')) + '">' + opts + '</select></td>' +
        '<td class="xs-ovcell"><input type="number" class="xs-num" data-xsq="' + esc(key) + '" min="10" max="300" step="1" placeholder="' + esc(tr('notSet')) + '" value="' + esc(o.questionCount || '') + '" aria-label="' + esc(tr('colOverride')) + '">' +
        '<input type="number" class="xs-num" data-xsm="' + esc(key) + '" min="1" max="360" step="0.5" placeholder="' + esc(tr('notSet')) + '" value="' + esc(o.durationMinutes || '') + '" aria-label="' + esc(tr('colOverride')) + '">' +
        '<button type="button" class="btn btn-navy btn-sm" data-xssave="' + esc(key) + '">' + esc(tr('saveBtn')) + '</button>' +
        '<p class="login-msg" id="xsRowMsg-' + esc(key) + '" role="status" aria-live="polite"></p></td>' +
        '<td>' + currentCell(key) + '</td>' +
        '</tr>';
    }
    var ov = (o.questionCount !== '' && o.questionCount != null && isFinite(Number(o.questionCount)) &&
      o.durationMinutes !== '' && o.durationMinutes != null && isFinite(Number(o.durationMinutes)))
      ? fmtLen(o)
      : '<span class="muted">' + esc(tr('notSet')) + '</span>';
    return '<tr data-exam="' + esc(key) + '">' +
      '<td class="xs-no">' + (i + 1) + '</td>' +
      '<td>' + esc(NAMES[key] || key) + '</td>' +
      '<td><a href="#assessment/questions" data-xsview="' + esc(key) + '">' + esc(tr('view')) + '</a></td>' +
      '<td><span class="muted">' + esc(tr('notSet')) + '</span><br><span class="xs-cands" dir="ltr">' + esc(candLine()) + '</span></td>' +
      '<td>' + ov + '</td>' +
      '<td>' + currentCell(key) + '</td>' +
      '</tr>';
  }
  function renderReal() {
    var el = state.el; if (!el) return;
    el.innerHTML = '<div class="xs-tablewrap"><table class="xs-table"><thead><tr>' +
      '<th scope="col">' + esc(tr('colNo')) + '</th>' +
      '<th scope="col">' + esc(tr('colExam')) + '</th>' +
      '<th scope="col">' + esc(tr('colView')) + '</th>' +
      '<th scope="col">' + esc(tr('colStandard')) + '</th>' +
      '<th scope="col">' + esc(tr('colOverride')) + '</th>' +
      '<th scope="col">' + esc(tr('colCurrent')) + '</th>' +
      '</tr></thead><tbody>' + EXAM_ORDER.map(tableRow).join('') + '</tbody></table></div>' +
      '<p class="muted xs-foot">' + esc(state.live ? tr('liveFoot') : tr('noLengthNamed')) + '</p>';
  }

  function resetExam(key) {
    state.overrides[key] = {};
    var f = document.getElementById('xsForm-' + key);
    /* Only the override fields (numbers): the proposal radios are in the
       same form but the pick is not an override and stays. */
    if (f) Array.prototype.forEach.call(f.querySelectorAll('input'), function (i) { if (i.type === 'number') i.value = ''; });
    updatePill(key);
    say('xsMsg-' + key, '', '');
  }

  function wire() {
    var el = state.el; if (!el) return;
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-xssave]') : null;
      if (!b) return;
      e.preventDefault();
      saveRow(b.getAttribute('data-xssave'), b);
    });
    el.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f) return;
      e.preventDefault();
      if (f.id === 'xsPromoForm') { say('xsPromoMsg', tr('applyNotConnected'), 'err'); return; }
      if (f.dataset && f.dataset.exam) say('xsMsg-' + f.dataset.exam, tr('saveNotConnected'), 'err');
    });
    el.addEventListener('input', function (e) {
      var t = e.target; if (!t) return;
      if (t.form && t.form.id === 'xsPromoForm') { state.promo[t.name] = t.value; return; }
      var f = t.form || (t.closest ? t.closest('form') : null);
      if (!f || !f.dataset || !f.dataset.exam) return;
      /* Only override fields count: the proposal radios live in the same
         form but fire 'change', not 'input', and are not overrides. */
      if (!/^(questionCount|durationMinutes|split\d+)$/.test(t.name)) return;
      ov(f.dataset.exam)[t.name] = t.value;
      updatePill(f.dataset.exam);
    });
    el.addEventListener('change', function (e) {
      var t = e.target; if (!t) return;
      if (t.form && t.form.id === 'xsPromoForm') { state.promo[t.name] = t.value; return; }
      if (t.dataset && t.dataset.xslen) {
        var p = t.dataset.xslen.split('|');
        state.picked[p[0]] = Number(p[1]);
      }
    });
    el.addEventListener('click', function (e) {
      var t = e.target, b = null;
      if (t) b = t.closest ? t.closest('[data-xsreset]') : (t.dataset && t.dataset.xsreset ? t : null);
      if (b && b.dataset) resetExam(b.dataset.xsreset);
    });
  }

  /* The promotion plan moved to the Promotions tab (owner, Dec 6). It mounts
     into its own card there, so it carries its own handlers. */
  function wirePromo(el) {
    if (!el) return;
    el.addEventListener('submit', function (e) {
      var f = e.target; if (!f) return;
      e.preventDefault();
      if (f.id === 'xsPromoForm') say('xsPromoMsg', tr('applyNotConnected'), 'err');
    });
    function keep(e) { var t = e.target; if (t && t.form && t.form.id === 'xsPromoForm') state.promo[t.name] = t.value; }
    el.addEventListener('input', keep);
    el.addEventListener('change', keep);
  }

  window.OmsExamSettings = {
    /* el: the card body element; tokenFn: returns the current admin token or null (kept for the future wiring, unused while the function is undeployed). */
    mount: function (el, tokenFn) {
      if (!el) return;
      readLang(); /* admin.js re-mounts this module when the workspace re-renders on a language toggle */
      state.el = el; state.token = tokenFn;
      renderReal();
      wire();
      loadServer();
    },
    /* Same contract as OmsCommerce.setLang; mount() re-reading the storage key is the path admin.js uses. */
    /* Promotions tab: the plan block, mounted on its own. */
    mountPromo: function (el, tokenFn) {
      if (!el) return;
      readLang();
      state.promoEl = el; state.token = tokenFn;
      el.innerHTML = promoBlock(true);
      wirePromo(el);
    },
    setLang: function (l) { LANG = l === 'ar' ? 'ar' : 'en'; if (state.el) renderReal(); if (state.promoEl) { state.promoEl.innerHTML = promoBlock(true); } },
    _state: state,
    _tr: tr
  };
})();
