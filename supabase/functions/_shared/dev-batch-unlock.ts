import { resolveFunctionProject } from "./function-project.ts";

export function mayUseDevBatchUnlock(
  email: string,
  sittingId: string,
  payment: { state: string; transaction_id: unknown },
): boolean {
  return Deno.env.get("OMSAZE_ENVIRONMENT") === "dev" &&
    resolveFunctionProject().projectRef === "rluubfkzsjglbjalogar" &&
    email === Deno.env.get("OMSAZE_EMAIL_TEST_RECIPIENT") &&
    (payment.state === "ready" || payment.state === "creating") &&
    payment.transaction_id == null &&
    (Deno.env.get("OMSAZE_DEV_BATCH_DOCUMENT_UNLOCK_IDS")?.split(",").includes(sittingId) ?? false);
}
