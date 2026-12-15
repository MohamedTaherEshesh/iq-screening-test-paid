/* Public presentation metadata. Match the question allocator's base count and remainder. */
(function (win) {
  const requests = new Map();
  async function load(config, examTag) {
    const key = config.apiBase + ':' + examTag;
    if (!requests.has(key)) {
      const request = (async () => {
        const url = config.apiBase.replace(/\/functions\/v1\/?$/, '') + '/rest/v1/rpc/exam_settings_public';
        const response = await fetch(url, {
          method: 'POST',
          headers: {'content-type': 'application/json', apikey: config.publishableKey},
          body: JSON.stringify({p_exam_tag: examTag}),
          signal: AbortSignal.timeout(8000),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Could not load exam settings');
        const settings = await response.json();
        if (settings?.examTag !== examTag || !Number.isSafeInteger(settings.questionCount) ||
            !Number.isSafeInteger(settings.durationSeconds) || settings.questionCount < 1 ||
            settings.durationSeconds < 1 || !Array.isArray(settings.sections) || !settings.sections.length ||
            !settings.sections.every(section => typeof section === 'string') ||
            new Set(settings.sections).size !== settings.sections.length) {
          throw new Error('Invalid exam settings');
        }
        return settings;
      })().catch(error => { requests.delete(key); throw error; });
      requests.set(key, request);
    }
    return requests.get(key);
  }
  function summarize(settings, lang) {
    const format = new Intl.NumberFormat(lang, {maximumFractionDigits: 2});
    const domainCount = settings.sections.length;
    const min = Math.floor(settings.questionCount / domainCount);
    const max = Math.ceil(settings.questionCount / domainCount);
    return {
      questions: format.format(settings.questionCount),
      minutes: format.format(settings.durationSeconds / 60),
      domains: format.format(domainCount),
      perDomain: min === max ? format.format(min) : format.format(min) + '–' + format.format(max),
    };
  }
  function summaryLine(examTag, lang) {
    const line = document.createElement('div');
    line.className = 'exam-settings-summary';
    const ar = lang === 'ar';
    line.textContent = ar ? 'جارٍ تحميل إعدادات الاختبار…' : 'Loading exam settings…';
    load(win.OMSAZE_ADVANCED70_CONFIG, examTag).then(settings => {
      if (!settings.active) throw new Error('Exam settings are inactive');
      const {questions, minutes, domains, perDomain} = summarize(settings, lang);
      line.textContent = ar
        ? `${questions} سؤال · ${minutes} دقيقة · ${domains} مجالات · ${perDomain} سؤال لكل مجال`
        : `${questions} questions · ${minutes} minutes · ${domains} domains · ${perDomain} questions per domain`;
    }).catch(() => {
      line.textContent = ar ? 'إعدادات الاختبار غير متاحة.' : 'Exam settings are unavailable.';
    });
    return line;
  }
  win.OMSAZE_EXAM_SETTINGS = Object.freeze({load, summarize, summaryLine});
})(window);
