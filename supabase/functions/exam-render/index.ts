import {
  authorizeDeliveryWorker,
  callDeliveryWorker,
  deliverablesBucket,
  deliveryReply,
} from "../_shared/exam-deliverables.ts";
import { readPaidReport } from "../_shared/report-delivery.ts";
import { certificatePdfBytes } from "../exam-payment/_shared/certificate.ts";
import { reportPdfBytes } from "../exam-payment/_shared/report-mail.ts";
import { stagingDb } from "../exam-payment/_shared/staging-db.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

Deno.serve(async (req) => {
  try {
    const sittingId = await authorizeDeliveryWorker(req);
    if (!sittingId) {
      return deliveryReply({ error: "Invalid worker request" }, 403);
    }
    const db = stagingDb();
    const { data: rows, error } = await db.rpc("claim_exam_deliverable", {
      p_sitting: sittingId,
      p_stage: "render",
    });
    if (error) return deliveryReply({ error: "Render claim unavailable" }, 503);
    const job = rows?.[0];
    if (!job) return deliveryReply({ rendered: false, skipped: true });

    EdgeRuntime.waitUntil(
      (async () => {
        try {
          const payment = await db.from("exam_payments").select("candidate_id")
            .eq("id", job.payment_id).single();
          if (payment.error || !payment.data) {
            throw new Error("Payment unavailable");
          }
          const { report, session, verification } = await readPaidReport(
            db,
            sittingId,
            payment.data.candidate_id,
            "",
          );
          const bucket = db.storage.from(deliverablesBucket);
          const certPath = sittingId + "/certificate.pdf",
            reportPath = sittingId + "/report.pdf";
          const existing = await bucket.list(sittingId, { limit: 3 });
          if (existing.error) throw new Error("Storage unavailable");
          const stored = new Set(existing.data.map((object) => object.name));
          const upload = async (path: string, bytes: Uint8Array) => {
            const result = await bucket.upload(path, new Uint8Array(bytes), {
              contentType: "application/pdf",
              upsert: false,
            });
            if (
              result.error &&
              String((result.error as { statusCode?: string }).statusCode) !==
                "409"
            ) {
              throw new Error("PDF upload failed");
            }
          };
          if (!stored.has("certificate.pdf")) {
            await upload(
              certPath,
              await certificatePdfBytes({
                name: report.name || "MindProof",
                candidateNo: report.candidateNo,
                nameAr: session.candidate_name_ar ?? undefined,
                date: verification.date,
                correct: report.correct,
                total: report.total,
                pctl: 0,
                iq: 0,
                lang: report.lang,
                verifyCode: verification.code,
                verifyUrl: verification.url,
                examTag: report.examTag,
              }),
            );
          }
          if (!stored.has("report.pdf")) {
            await upload(reportPath, await reportPdfBytes(report));
          }
          const updated = await db.from("exam_deliverables").update({
            certificate_path: certPath,
            report_path: reportPath,
            rendered_at: new Date().toISOString(),
            status: "rendered",
            lease: null,
            lease_until: null,
          }).eq("id", job.id).eq("lease", job.lease).select("id").maybeSingle();
          if (updated.error || !updated.data) {
            throw new Error("Render lease lost");
          }
        } catch {
          await db.from("exam_deliverables").update({
            status: "failed",
            last_error: "render_failed",
            lease: null,
            lease_until: null,
          }).eq("id", job.id).eq("lease", job.lease);
          return;
        }

        await callDeliveryWorker("exam-deliver", sittingId, 18000).then((
          response,
        ) => response.body?.cancel()).catch(() => undefined);
      })().catch(() =>
        console.error("Exam rendering background task interrupted")
      ),
    );
    return deliveryReply({ accepted: true }, 202);
  } catch {
    return deliveryReply({ error: "Render worker unavailable" }, 503);
  }
});
