import { cache } from "react";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

// The school for the domain this page was opened on (set by middleware).
// On a domain that isn't any school's (the vercel.app address, localhost)
// it is null and the app shows the plain Prinqo look.
export type Branding = { id: string; name: string; logo_url: string | null; primary_color: string | null; support_email: string | null };

export const DEFAULT_COLOR = "#16a34a";

export const schoolDomain = cache(async () => (await headers()).get("x-school-domain") ?? "");

export const getBranding = cache(async (): Promise<Branding | null> => {
  const domain = await schoolDomain();
  if (!domain) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("school_branding", { p_domain: domain });
  const row = Array.isArray(data) ? data[0] : data;
  return (row as Branding | undefined) ?? null;
});

// Branding for the signed-in person's own school, so their logo and colour show
// even when the app is opened on the plain Prinqo address. The school's own domain wins.
export const getSchoolBranding = cache(async (): Promise<Branding | null> => {
  const byDomain = await getBranding();
  if (byDomain) return byDomain;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles")
    .select("campuses(schools(id, name, logo_url, primary_color, support_email))")
    .eq("user_id", user.id).eq("is_active", true).limit(1).maybeSingle();
  const school = (data?.campuses as unknown as { schools: Branding | null } | null)?.schools;
  return school ?? null;
});

// A darker shade of the brand colour, for the flat shadow under buttons and tiles.
export function shade(hex: string, by = 0.18) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.round(v * (1 - by))).toString(16).padStart(2, "0");
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}
