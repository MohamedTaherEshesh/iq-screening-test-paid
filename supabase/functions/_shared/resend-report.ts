export type ResendReportRequest = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  attachments?: { filename: string; content: string }[];
};

export async function resendSend(
  body: ResendReportRequest,
  idempotencyKey: string,
): Promise<string | null> {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key || !body.from) throw new Error("Report sender is not configured");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
      "idempotency-key": "omsaze-report-" + idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return null;
  const result = await response.json();
  return typeof result.id === "string" && result.id ? result.id : null;
}
