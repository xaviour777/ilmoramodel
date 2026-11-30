import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/env";

// Server-only helpers for the WhatsApp assistant. Needs SUPABASE_SERVICE_ROLE_KEY.
export const serviceReady = () => !!process.env.SUPABASE_SERVICE_ROLE_KEY;

export function service(): SupabaseClient {
  return createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

// A database client signed in AS this person, so every read and write goes through the same
// row-level security, functions and AI limits as when they use the app themselves. The login is
// made on the server from a one-time link that is never sent anywhere, and kept for 40 minutes.
const cache = new Map<string, { sb: SupabaseClient; until: number }>();

export async function actAs(userId: string): Promise<SupabaseClient> {
  const hit = cache.get(userId);
  if (hit && hit.until > Date.now()) return hit.sb;
  const admin = service();
  const { data: u, error: ue } = await admin.auth.admin.getUserById(userId);
  if (ue || !u.user?.email) throw new Error("This login has no email, so the assistant can't act for it.");
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (le || !link.properties?.hashed_token) throw new Error(le?.message ?? "Could not sign in.");
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: s, error: ve } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (ve || !s.session) throw new Error(ve?.message ?? "Could not sign in.");
  cache.set(userId, { sb, until: Date.now() + 40 * 60 * 1000 });
  return sb;
}

// This site's address as the visitor opened it (for the webhook addresses shown in settings).
export async function siteOrigin() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  return `${h.get("x-forwarded-proto")?.split(",")[0] ?? "https"}://${host}`;
}
