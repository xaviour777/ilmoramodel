import { getSchoolBranding } from "@/lib/branding";
import type { School } from "@/components/letterhead";

// Name, logo and colour of the signed-in person's school, with their campus, for printed pages.
export async function printSchool(campus: string, city?: string | null, fallbackName = ""): Promise<School> {
  const b = await getSchoolBranding();
  return { name: b?.name ?? fallbackName, campus, city: city ?? null, logo: b?.logo_url ?? null, color: b?.primary_color ?? null };
}
