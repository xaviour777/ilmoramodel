"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

// The principal or office changes one family's mark (WhatsApp / SMS / not asked).
export async function setFamilyChannel(f: FormData) {
  await requireRole("principal", "owner", "accountant");
  const ch = String(f.get("channel") ?? "");
  if (!["whatsapp", "sms", "auto"].includes(ch)) return;
  const sb = await createClient();
  await sb.from("families").update({ reminder_channel: ch }).eq("id", String(f.get("family") ?? ""));
  revalidatePath("/whatsapp/families");
}
