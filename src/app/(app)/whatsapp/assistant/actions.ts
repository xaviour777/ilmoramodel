"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { evoReady, evoSetWebhook } from "@/lib/evolution";
import { hookKey } from "@/lib/wa/channel";
import { serviceReady, siteOrigin } from "@/lib/wa/session";

const back = (error?: string, saved = "1"): never => {
  revalidatePath("/whatsapp/assistant");
  redirect("/whatsapp/assistant" + (error ? `?error=${encodeURIComponent(error)}` : `?saved=${saved}`));
};

export async function saveAssistant(f: FormData) {
  const me = await requireRole("principal", "owner");
  const sb = await createClient();
  const { error } = await sb.from("campus_settings").update({
    wa_bot_staff: f.get("wa_bot_staff") === "on",
    wa_bot_admissions: f.get("wa_bot_admissions") === "on",
    wa_bot_voice: f.get("wa_bot_voice") === "on",
    wa_bot_info: String(f.get("wa_bot_info") ?? "").trim().slice(0, 4000) || null,
  }).eq("campus_id", me.campus_id);
  back(error?.message);
}

// Points every connected QR number of this campus at the assistant.
export async function connectNumbers() {
  await requireRole("principal", "owner");
  if (!serviceReady()) back("The server key (SUPABASE_SERVICE_ROLE_KEY) is not set in Vercel, so WhatsApp can't reach Prinqo yet.");
  if (!evoReady()) back("The WhatsApp server isn't set up yet (EVOLUTION_URL and EVOLUTION_KEY).");
  const sb = await createClient();
  const { data: nums } = await sb.from("wa_numbers").select("instance, label").eq("status", "connected");
  if (!nums?.length) back("No connected WhatsApp number yet. Link one on “WhatsApp numbers” first.");
  const url = `${await siteOrigin()}/api/wa/evolution?key=${hookKey()}`;
  const failed: string[] = [];
  for (const n of nums!) { try { await evoSetWebhook(n.instance, url); } catch { failed.push(n.label); } }
  back(failed.length ? `Could not connect: ${failed.join(", ")}` : undefined, `numbers-${nums!.length}`);
}
