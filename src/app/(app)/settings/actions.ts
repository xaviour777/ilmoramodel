"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { loadMessagingConfig, sendOne } from "@/lib/deliver";
import { mobilePK } from "@/lib/messages";
import { listTemplates, listWabaPhones, normalizeStatus, registerPhone, submitTemplate, subscribeWaba, TEMPLATES } from "@/lib/wa/meta";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Makes sure this school's WhatsApp account has every Prinqo template: sends Meta the missing
// ones and copies the approval status of all of them. Returns a short line for the page.
async function ensureTemplates(supabase: Supabase, wabaId: string, token: string, submit: boolean) {
  const have = await listTemplates(wabaId, token);
  let sent = 0, approved = 0;
  const problems: string[] = [];
  for (const t of TEMPLATES) {
    const m = have.find((x) => x.name === t.name && x.language === t.language);
    let row: { meta_id: string | null; status: string; category: string | null; reason: string | null } | null = m
      ? { meta_id: m.id, status: normalizeStatus(m.status), category: m.category ?? null, reason: m.rejected_reason && m.rejected_reason !== "NONE" ? m.rejected_reason : null }
      : null;
    if (!row && submit) {
      try { row = { ...(await submitTemplate(wabaId, token, t)), reason: null }; sent++; }
      catch (e) { problems.push(`${t.name} (${t.language}): ${(e as Error).message}`); continue; }
    }
    if (!row) continue;
    if (row.status === "APPROVED") approved++;
    await supabase.from("wa_templates").upsert(
      { waba_id: wabaId, kind: t.kind, name: t.name, language: t.language, body: t.body, ...row, updated_at: new Date().toISOString() },
      { onConflict: "waba_id,name,language" });
  }
  return { sent, approved, problems };
}

// Checks the number with Meta and links it to Prinqo: the number must belong to the business
// account, the account is subscribed to the webhook, the number is registered (with its PIN),
// and the templates are sent for approval. Everything it learns is saved for the page.
async function connectMeta(supabase: Supabase, campusId: string, pid: string, wabaId: string, token: string, pin: string) {
  const status: Record<string, unknown> = { whatsapp_last_error: null };
  try {
    const phones = await listWabaPhones(wabaId, token);
    const ph = phones.find((p) => p.id === pid);
    if (!ph) throw new Error(`Phone number ID ${pid} is not in WhatsApp account ${wabaId}. Copy both from WhatsApp Manager → API setup.`);
    status.whatsapp_display_number = ph.display_phone_number ?? null;
    status.whatsapp_verified_name = ph.verified_name ?? null;
    await subscribeWaba(wabaId, token);
    if (pin) await registerPhone(pid, token, pin);
    const t = await ensureTemplates(supabase, wabaId, token, true);
    if (t.problems.length) status.whatsapp_last_error = `Templates: ${t.problems.join(" · ")}`.slice(0, 900);
    status.whatsapp_connected_at = new Date().toISOString();
  } catch (e) {
    status.whatsapp_last_error = (e as Error).message.slice(0, 900);
  }
  await supabase.from("campus_settings").update(status).eq("campus_id", campusId);
  return status.whatsapp_last_error as string | null;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (q: string): never => redirect(`/settings?${q}`);

// Saves the WhatsApp Business or SMS gateway connection. A blank token or key keeps the saved one.
export async function saveMessaging(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const which = str(f, "which");
  const smsUrl = str(f, "sms_url");
  if (which === "sms" && smsUrl && !smsUrl.startsWith("https://")) back(`error=${encodeURIComponent("The gateway address must start with https://")}`);
  // the browser may fill a saved email or password into these boxes; refuse anything that isn't Meta's
  if (which === "whatsapp") {
    for (const [k, label] of [["phone_number_id", "Phone number ID"], ["waba_id", "WhatsApp Business Account ID"]] as const)
      if (str(f, k) && !/^\d{5,25}$/.test(str(f, k))) back(`error=${encodeURIComponent(`${label} is only digits (copy it from WhatsApp Manager → API setup). The browser may have filled your email there.`)}`);
    const tok = str(f, "secret");
    if (tok && !/^EA[A-Za-z0-9]{40,}$/.test(tok)) back(`error=${encodeURIComponent("That doesn't look like a Meta access token (it starts with EAA and is very long). The browser may have filled your login password there: clear the box and paste the token.")}`);
    const sec = str(f, "app_secret");
    if (sec && !/^[a-f0-9]{32}$/i.test(sec)) back(`error=${encodeURIComponent("The app secret is 32 letters and digits from App settings → Basic. The browser may have filled a password there.")}`);
    if (str(f, "pin") && !/^\d{6}$/.test(str(f, "pin"))) back(`error=${encodeURIComponent("The two-step PIN is 6 digits.")}`);
  }
  const settings = which === "whatsapp"
    ? {
        whatsapp_enabled: f.get("enabled") === "on", whatsapp_phone_number_id: str(f, "phone_number_id") || null,
        whatsapp_waba_id: str(f, "waba_id") || null,
        whatsapp_template: str(f, "template") || null, whatsapp_template_lang: str(f, "template_lang") || "en",
      }
    : {
        sms_enabled: f.get("enabled") === "on", sms_method: str(f, "method") === "POST" ? "POST" : "GET",
        sms_url: smsUrl || null, sms_body: str(f, "body") || null, sms_sender: str(f, "sender") || null,
      };
  const row: Record<string, unknown> = { campus_id: me.campus_id, ...settings, updated_by: me.id, updated_at: new Date().toISOString() };
  const { error } = await supabase.from("campus_settings").upsert(row, { onConflict: "campus_id" });
  if (error) back(`error=${encodeURIComponent(error.message)}`);

  const secret = str(f, "secret");
  if (secret || f.get("clear_secret") === "on") {
    const col = which === "whatsapp" ? "whatsapp_token" : "sms_api_key";
    const { error: e2 } = await supabase.from("campus_secrets").upsert({ campus_id: me.campus_id, [col]: secret || null }, { onConflict: "campus_id" });
    if (e2) back(`error=${encodeURIComponent(e2.message)}`);
  }
  if (which !== "whatsapp") { revalidatePath("/settings"); back(`saved=${which}`); }

  const appSecret = str(f, "app_secret");
  if (appSecret) {
    const { error: e3 } = await supabase.from("campus_secrets").upsert({ campus_id: me.campus_id, whatsapp_app_secret: appSecret }, { onConflict: "campus_id" });
    if (e3) back(`error=${encodeURIComponent(e3.message)}`);
  }
  // with the business account ID too, link the number to Prinqo and send the templates to Meta
  const { data: k } = await supabase.from("campus_secrets").select("whatsapp_token").eq("campus_id", me.campus_id).maybeSingle();
  const pid = str(f, "phone_number_id"), waba = str(f, "waba_id");
  let problem: string | null = null;
  if (pid && waba && k?.whatsapp_token) problem = await connectMeta(supabase, me.campus_id, pid, waba, k.whatsapp_token, str(f, "pin"));
  if (f.get("all_campuses") === "on") {
    const { error: e4 } = await supabase.rpc("copy_whatsapp_to_my_campuses");
    if (e4) problem = [problem, e4.message].filter(Boolean).join(" · ");
  }
  revalidatePath("/settings");
  if (problem) back(`error=${encodeURIComponent(problem)}`);
  back(`saved=${which}`);
}

// Asks Meta again which templates are approved (and sends any that are missing).
export async function checkTemplates() {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const [{ data: cs }, { data: k }] = await Promise.all([
    supabase.from("campus_settings").select("whatsapp_waba_id").eq("campus_id", me.campus_id).maybeSingle(),
    supabase.from("campus_secrets").select("whatsapp_token").eq("campus_id", me.campus_id).maybeSingle(),
  ]);
  if (!cs?.whatsapp_waba_id || !k?.whatsapp_token) back(`error=${encodeURIComponent("Save the WhatsApp account ID and token first.")}`);
  let t: Awaited<ReturnType<typeof ensureTemplates>>;
  try { t = await ensureTemplates(supabase, cs!.whatsapp_waba_id!, k!.whatsapp_token!, true); }
  catch (e) { back(`error=${encodeURIComponent((e as Error).message)}`); return; }
  revalidatePath("/settings");
  if (t.problems.length) back(`error=${encodeURIComponent(`Templates: ${t.problems.join(" · ")}`)}`);
  back(`templates=${t.approved}`);
}

// Sends one test message to a number the principal types, so they see the connection works.
export async function sendTest(f: FormData) {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const which = str(f, "which") === "sms" ? "sms" : "whatsapp";
  const to = mobilePK(str(f, "to"));
  if (!to) back(`error=${encodeURIComponent("Write the test number like 03001234567.")}`);
  const config = await loadMessagingConfig(supabase);
  if (!config) back(`error=${encodeURIComponent("Save the settings first.")}`);
  try {
    await sendOne(config!, which, to!, "Prinqo test: yeh message school ke system se aaya hai. Connection theek hai.");
  } catch (e) {
    back(`error=${encodeURIComponent(`Test failed: ${(e as Error).message}`)}`);
  }
  back(`tested=${which}`);
}

// Parents get a message when their child is marked absent (on by default).
export async function saveAbsentAlerts(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("campus_settings")
    .upsert({ campus_id: me.campus_id, absent_alerts: f.get("absent_alerts") === "on", updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: "campus_id" });
  if (error) back(`error=${encodeURIComponent(error.message)}`);
  revalidatePath("/settings");
  back("saved=1");
}
