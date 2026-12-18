export function resolveFunctionProject(): { url: string; projectRef: string } {
  const environment = Deno.env.get("OMSAZE_ENVIRONMENT");
  const configuredUrl = Deno.env.get("SUPABASE_URL")?.trim();
  const match = configuredUrl?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/);
  if (!match || (environment !== "dev" && environment !== "staging" && environment !== "production")) {
    throw new Error("Invalid OMSAZE Supabase environment configuration");
  }

  const projectRef = match[1];
  const deploymentId = Deno.env.get("DENO_DEPLOYMENT_ID");
  if (deploymentId && !deploymentId.startsWith(projectRef + "_")) {
    throw new Error("Supabase URL does not match the Edge Function project");
  }
  return { url: match[0].replace(/\/$/, ""), projectRef };
}
