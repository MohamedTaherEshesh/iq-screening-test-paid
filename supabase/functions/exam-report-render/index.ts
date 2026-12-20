import { authorizeReportWorker, workerReply } from '../_shared/report-worker-auth.ts';
import { certificatePdfBytes } from '../exam-payment/_shared/certificate.ts';
import { renderReportSection, reportSections } from '../exam-payment/_shared/report-mail.ts';

Deno.serve(async req => {
  try {
    const auth = authorizeReportWorker(req);
    if (auth !== 200) return workerReply({ error: 'Worker request denied' }, auth);
    const raw = await req.text();
    if (raw.length > 16_384) return workerReply({ error: 'Request too large' }, 413);
    const input = JSON.parse(raw);
    let bytes: Uint8Array;
    const headers = new Headers({ 'content-type': 'application/pdf', 'cache-control': 'no-store' });
    if (input.certificate) {
      bytes = await certificatePdfBytes(input.certificate);
    } else {
      const { layout, section } = input;
      if (!Number.isInteger(section) || !reportSections[section] || typeof layout?.name !== 'string' ||
          typeof layout.runId !== 'string' || !Array.isArray(layout.domainStats) || layout.domainStats.length > 20 ||
          !Number.isInteger(layout.correct) || !Number.isInteger(layout.total) ||
          layout.correct < 0 || layout.total < 1 || layout.correct > layout.total) {
        return workerReply({ error: 'Invalid report render request' }, 400);
      }
      const rendered = await renderReportSection(layout, reportSections[section]);
      bytes = rendered.bytes;
      headers.set('x-report-page-map', JSON.stringify({ keys: rendered.keys, contents: rendered.contents }));
    }
    return new Response(new Uint8Array(bytes), { headers });
  } catch (error) {
    console.error('Paid PDF worker failed', error instanceof Error ? error.constructor.name : 'unknown');
    return workerReply({ error: 'Could not render paid PDF' }, 503);
  }
});