import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { resolveFunctionProject } from "../../_shared/function-project.ts";

export function requireStaging(): void {
  resolveFunctionProject();
}

export function stagingDb() {
  const { url } = resolveFunctionProject();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("Missing staging service-role secret");
  return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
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
