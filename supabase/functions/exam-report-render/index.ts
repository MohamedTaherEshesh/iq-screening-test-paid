// Private PDF rendering isolate. This endpoint does not read or update payments
// and cannot send mail. Only the staging service role can supply the report.
import { requireStaging, timingSafeEqual } from '../exam-payment/_shared/staging-db.ts';
import { reportPdfBytes, type ReportMail } from '../exam-payment/_shared/report-mail.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, {status: 405});
  try {
    requireStaging();
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!secret || !timingSafeEqual(request.headers.get('authorization') ?? '', 'Bearer ' + secret)) {
      return new Response(null, {status: 401});
    }
    const raw = await request.text();
    if (raw.length > 16_384) return new Response(null, {status: 413});
    let report: ReportMail;
    try {
      report = JSON.parse(raw) as ReportMail;
      if (!report || typeof report.name !== 'string' || typeof report.runId !== 'string' ||
          !Array.isArray(report.domainStats) || report.domainStats.length > 20 ||
          !Number.isInteger(report.correct) || !Number.isInteger(report.total) ||
          report.correct < 0 || report.total < 1 || report.correct > report.total) {
        return new Response(null, {status: 400});
      }
    } catch {
      return new Response(null, {status: 400});
    }
    const bytes = await reportPdfBytes(report);
    return new Response(new Uint8Array(bytes), {headers:{
      'content-type': 'application/pdf', 'cache-control': 'no-store',
    }});
  } catch {
    return new Response(null, {status: 503});
  }
});
