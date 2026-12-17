import {
  requireStaging,
  timingSafeEqual,
} from "../exam-payment/_shared/staging-db.ts";

export const deliverablesBucket = "exam-deliverables";
export const signedLinkSeconds = 7 * 24 * 60 * 60;

export function deliveryReply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export async function authorizeDeliveryWorker(req: Request) {
  requireStaging();
  if (req.method !== "POST") return null;
  const secret = Deno.env.get("OMSAZE_EXAM_DELIVERY_WORKER_SECRET") ?? "";
  if (
    secret.length < 32 ||
    !timingSafeEqual(secret, req.headers.get("x-exam-delivery-secret") ?? "")
  ) return null;
  const data = await req.json().catch(() => null);
  return typeof data?.sitting_id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        data.sitting_id,
      )
    ? data.sitting_id.toLowerCase()
    : null;
}

export function callDeliveryWorker(
  worker: "exam-render" | "exam-deliver",
  sittingId: string,
  timeoutMs: number,
) {
  requireStaging();
  const secret = Deno.env.get("OMSAZE_EXAM_DELIVERY_WORKER_SECRET") ?? "";
  if (secret.length < 32) throw new Error("Delivery worker secret is missing");
  const root = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
  return fetch(root + "/functions/v1/" + worker, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-exam-delivery-secret": secret,
    },
    body: JSON.stringify({ sitting_id: sittingId }),
    signal: AbortSignal.timeout(timeoutMs),
  });
}
