import { certificateVerification } from "../supabase/functions/exam-payment/_shared/certificate-verify.ts";

Deno.test("DEV document verification uses the configured DEV origin and keeps the issued code", async () => {
  const originalEnvironment = Deno.env.get("OMSAZE_ENVIRONMENT");
  const originalOrigin = Deno.env.get("OMSAZE_EMAIL_VERIFICATION_ORIGIN");
  const code = "MP-TEST-AB12-CD34";
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: { verification_code: code } }),
        }),
      }),
    }),
  };
  const read = () => certificateVerification(db, "test-sitting", { submitted_at: "2026-12-20T08:00:00Z" });
  try {
    Deno.env.set("OMSAZE_ENVIRONMENT", "dev");
    Deno.env.set("OMSAZE_EMAIL_VERIFICATION_ORIGIN", "https://dev.omsaze.com");
    const verification = await read();
    if (verification.url !== "https://dev.omsaze.com/verify.html?c=" + code ||
        verification.date !== "2026-12-20" || verification.code !== code) {
      throw new Error("Unexpected DEV verification details");
    }
    Deno.env.set("OMSAZE_EMAIL_VERIFICATION_ORIGIN", "https://staging.omsaze.com");
    let acceptedStagingOrigin = true;
    try {
      await read();
    } catch {
      acceptedStagingOrigin = false;
    }
    if (acceptedStagingOrigin) throw new Error("DEV accepted a staging verification origin");
  } finally {
    if (originalEnvironment === undefined) Deno.env.delete("OMSAZE_ENVIRONMENT");
    else Deno.env.set("OMSAZE_ENVIRONMENT", originalEnvironment);
    if (originalOrigin === undefined) Deno.env.delete("OMSAZE_EMAIL_VERIFICATION_ORIGIN");
    else Deno.env.set("OMSAZE_EMAIL_VERIFICATION_ORIGIN", originalOrigin);
  }
});
