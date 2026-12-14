// Pinned DEV and Staging Admin database connection. Never import from production functions.
import { createClient } from "npm:@supabase/supabase-js@2";

const STAGING_URL = "https://cbklbucvidcutshhmwjy.supabase.co";

function adminProjectUrl(): string {
  const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
  const environment = Deno.env.get("OMSAZE_ENVIRONMENT");
  if (environment === "staging" && url === STAGING_URL) return url;
  const pinnedDevUrl = Deno.env.get("OMSAZE_MINDPROOF_DEV_SUPABASE_URL");
  if (environment === "dev" && url !== STAGING_URL &&
      url === pinnedDevUrl && /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) return url;
  throw new Error("OMSAZE Admin guard: refusing operation outside a pinned DEV or Staging project");
}

export function requireStaging(): void {
  adminProjectUrl();
}

export function stagingDb() {
  const url = adminProjectUrl();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("Missing staging service-role secret");
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
