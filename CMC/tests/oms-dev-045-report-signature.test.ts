import assert from 'node:assert/strict';
import { renderReportSummaryForTest as direct } from '../../supabase/functions/exam-payment/_shared/report-mail.ts';
import { renderReportSummaryForTest as webhook } from '../../supabase/functions/exam-payment-webhook/_shared/report-mail.ts';

const example = {
  email: 'candidate@example.com',
  name: 'Test <Candidate>',
  runId: 'synthetic-report-mail',
  correct: 42,
  total: 80,
  attempted: 60,
  skipped: 20,
  submittedAt: '2026-12-03T08:00:00Z',
  domainStats: [],
  certificateBytes: new Uint8Array(),
  examTag: 'university-iq-preparation',
};

for (const [path, render] of Object.entries({ direct, webhook })) {
  for (const lang of ['en', 'ar', undefined] as const) {
    const expected = lang ?? 'en';
    Deno.test(`${path} ${lang ?? 'default'} report email displays one ${expected} signature`, () => {
      const html = render({ ...example, lang });
      const signatures = [...html.matchAll(/<img\b[^>]*\bsrc="[^"\s]*\/signature-(ar|en)\.png"/g)];
      assert.deepEqual(signatures.map(([, imageLanguage]) => imageLanguage), [expected]);
      assert.match(html, /Test &lt;Candidate&gt;/);
      if (lang === 'ar') assert.match(html, /dir="rtl" lang="ar"/);
    });
  }
}
