import { invokeWorker } from './report-worker-request.ts';
import { assembleReport, reportSections, type ReportMail, type ReportSection } from '../exam-payment/_shared/report-mail.ts';

export async function renderPaidReport(report: ReportMail): Promise<Uint8Array> {
  const { email: _email, certificateBytes: _cert, ...layout } = report;
  const parts: ReportSection[] = [];
  for (const section of reportSections.keys()) {
    const response = await invokeWorker('exam-report-render', { section, layout });
    const { keys, contents } = JSON.parse(response.headers.get('x-report-page-map') || 'null');
    parts.push({ bytes: new Uint8Array(await response.arrayBuffer()), keys, contents });
  }
  return assembleReport(report, parts);
}

export async function renderPaidCertificate(input: unknown): Promise<Uint8Array> {
  const response = await invokeWorker('exam-report-render', { certificate: input });
  return new Uint8Array(await response.arrayBuffer());
}
