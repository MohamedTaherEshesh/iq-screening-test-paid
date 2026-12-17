import {
  authorizeDeliveryWorker,
  deliverablesBucket,
  deliveryReply,
  signedLinkSeconds,
} from "../_shared/exam-deliverables.ts";
import {
  type ResendReportRequest,
  resendSend,
} from "../_shared/resend-report.ts";
import { stagingDb } from "../exam-payment/_shared/staging-db.ts";

function link(url: string, label: string) {
  const safeUrl = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
  return '<li><a href="' + safeUrl + '">' + label + "</a></li>";
}

Deno.serve(async (req) => {
  try {
    const sittingId = await authorizeDeliveryWorker(req);
    if (!sittingId) {
      return deliveryReply({ error: "Invalid worker request" }, 403);
    }
    const db = stagingDb();
    const { data: rows, error } = await db.rpc("claim_exam_deliverable", {
      p_sitting: sittingId,
      p_stage: "send",
    });
    if (error) return deliveryReply({ error: "Send claim unavailable" }, 503);
    const job = rows?.[0];
    if (!job) {
      const current = await db.from("exam_deliverables").select("status").eq(
        "sitting_id",
        sittingId,
      ).maybeSingle();
      if (current.error) {
        return deliveryReply({ error: "Delivery status unavailable" }, 503);
      }
      return deliveryReply({
        sent: current.data?.status === "sent",
        skipped: true,
      });
    }

    try {
      let mail = job.mail_request as ResendReportRequest | null;
      if (!mail) {
        const payment = await db.from("exam_payments").select("candidate_id")
          .eq("id", job.payment_id).single();
        if (payment.error || !payment.data) {
          throw new Error("Payment unavailable");
        }
        const recipient = await db.auth.admin.getUserById(
          payment.data.candidate_id,
        );
        const email = recipient.data?.user?.email;
        if (
          recipient.error || !email || !recipient.data.user.email_confirmed_at
        ) throw new Error("Unverified recipient");
        const session = await db.from("university_challenge_sessions").select(
          "language",
        )
          .eq("id", sittingId).eq("candidate_id", payment.data.candidate_id)
          .single();
        if (session.error || !session.data) {
          throw new Error("Sitting unavailable");
        }
        const paths = await db.storage.from(deliverablesBucket)
          .createSignedUrls(
            [job.report_path, job.certificate_path],
            signedLinkSeconds,
          );
        const report = paths.data?.find((path) => path.path === job.report_path)
          ?.signedUrl;
        const certificate = paths.data?.find((path) =>
          path.path === job.certificate_path
        )?.signedUrl;
        if (paths.error || !report || !certificate) {
          throw new Error("Download links unavailable");
        }
        const from = Deno.env.get("OMSAZE_VERIFICATION_FROM");
        if (!from) throw new Error("Report sender is not configured");
        const arabic = session.data.language === "ar";
        mail = {
          from,
          to: [email],
          subject: arabic
            ? "OMSAZE — تقرير MindProof وشهادة الإتمام"
            : "OMSAZE — Your MindProof report and certificate",
          html: (arabic
            ? '<div lang="ar" dir="rtl"><p>يمكنك تنزيل المستندات خلال سبعة أيام.</p>'
            : '<div lang="en"><p>You can download your documents for seven days.</p>') +
            "<ul>" +
            link(report, arabic ? "تقرير MindProof" : "MindProof report") +
            link(
              certificate,
              arabic ? "شهادة الإتمام" : "Completion certificate",
            ) + "</ul></div>",
        };
        // Signed URLs are random. Store the exact request before sending so a retry
        // after a lost provider response reuses both the key and the same payload.
        const saved = await db.from("exam_deliverables").update({
          mail_request: mail,
        })
          .eq("id", job.id).eq("lease", job.lease).select("id").maybeSingle();
        if (saved.error || !saved.data) {
          throw new Error("Send lease lost");
        }
      }
      const providerId = await resendSend(mail, "sitting-" + sittingId);
      if (!providerId) throw new Error("Provider acceptance unavailable");
      const final = await db.rpc("finish_exam_deliverable", {
        p_sitting: sittingId,
        p_lease: job.lease,
        p_provider_id: providerId,
      });
      if (final.error || final.data !== true) {
        throw new Error("Delivery receipt could not be stored");
      }
      return deliveryReply({ sent: true });
    } catch {
      await db.from("exam_deliverables").update({
        status: "failed",
        last_error: "send_unconfirmed",
        lease: null,
        lease_until: null,
      }).eq("id", job.id).eq("lease", job.lease);
      return deliveryReply({ error: "Send unconfirmed" }, 503);
    }
  } catch {
    return deliveryReply({ error: "Delivery worker unavailable" }, 503);
  }
});
