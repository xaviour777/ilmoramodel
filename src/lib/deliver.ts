import { createClient } from "@/lib/supabase/server";
import type { Channel } from "@/lib/messages";
import { evoReady, evoSend } from "@/lib/evolution";
import { todayPK } from "@/lib/format";
import { META_API, explainMetaError } from "@/lib/wa/meta";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type MessagingConfig = {
  whatsapp_enabled: boolean;
  whatsapp_phone_number_id: string | null;
  whatsapp_template: string | null;
  whatsapp_template_lang: string;
  sms_enabled: boolean;
  sms_method: "GET" | "POST";
  sms_url: string | null;
  sms_body: string | null;
  sms_sender: string | null;
  whatsapp_token: string | null;
  sms_api_key: string | null;
  // numbers linked by QR scan (WhatsApp module); used before the Business API when present
  qr_numbers?: QrNumber[];
  // the school's own WhatsApp Business account and the Prinqo templates Meta approved for it
  whatsapp_waba_id?: string | null;
  school_name?: string | null;
  approved?: { name: string; language: string; kind: string }[];
};
// What a queued message carries besides its text, so the right template can be filled in.
export type MessageMeta = { kind?: string | null; params?: Record<string, unknown> | null };
export type SendResult = { id?: string | null; template?: string | null };
export type QrNumber = { id: string; instance: string; daily_limit: number; sent_today: number; sent_on: string | null; last_used_at: string | null };

export const SETTINGS_COLS = "campus_id, whatsapp_waba_id, whatsapp_enabled, whatsapp_phone_number_id, whatsapp_template, whatsapp_template_lang, sms_enabled, sms_method, sms_url, sms_body, sms_sender";

// `campusId` is given by server jobs that run without a signed-in person (service key).
export async function loadMessagingConfig(supabase: Supabase, campusId?: string): Promise<MessagingConfig | null> {
  const one = <T,>(q: T) => (campusId ? (q as unknown as { eq: (c: string, v: string) => T }).eq("campus_id", campusId) : q);
  const [{ data: s }, { data: k }] = await Promise.all([
    one(supabase.from("campus_settings").select(SETTINGS_COLS)).maybeSingle(),
    one(supabase.from("campus_secrets").select("whatsapp_token, sms_api_key")).maybeSingle(),
  ]);
  let qr: QrNumber[] = [];
  if (evoReady()) {
    const [{ data: on }, { data: nums }] = await Promise.all([
      campusId ? Promise.resolve({ data: true }) : supabase.rpc("has_module", { p_module: "whatsapp" }),
      one(supabase.from("wa_numbers").select("id, instance, daily_limit, sent_today, sent_on, last_used_at").eq("status", "connected")),
    ]);
    if (on) qr = (nums ?? []) as QrNumber[];
  }
  if (!s) return null;
  const row = s as unknown as Omit<MessagingConfig, "whatsapp_token" | "sms_api_key"> & { campus_id: string };
  const [{ data: cp }, { data: tpl }] = await Promise.all([
    supabase.from("campuses").select("name, schools(name)").eq("id", row.campus_id).maybeSingle(),
    row.whatsapp_waba_id
      ? supabase.from("wa_templates").select("name, language, kind").eq("waba_id", row.whatsapp_waba_id).eq("status", "APPROVED")
      : Promise.resolve({ data: [] }),
  ]);
  const school = (cp as { name?: string; schools?: { name?: string } | { name?: string }[] } | null);
  const sn = Array.isArray(school?.schools) ? school?.schools[0]?.name : school?.schools?.name;
  return {
    ...row, whatsapp_token: k?.whatsapp_token ?? null, sms_api_key: k?.sms_api_key ?? null, qr_numbers: qr,
    school_name: sn ?? school?.name ?? null, approved: (tpl ?? []) as MessagingConfig["approved"],
  };
}

// Which channels can go out without a tap.
export function readyChannels(c: MessagingConfig | null): Channel[] {
  const out: Channel[] = [];
  if ((c?.whatsapp_enabled && c.whatsapp_phone_number_id && c.whatsapp_token) || (c?.qr_numbers?.length ?? 0) > 0) out.push("whatsapp");
  if (c?.sms_enabled && c.sms_url) out.push("sms");
  return out;
}

// WhatsApp Business (Meta Cloud API). Messages a school starts must use an approved template.
// First choice: Prinqo's own templates that Meta approved for this school (made on connect),
// the absent one with its blanks, otherwise the general "school update" one. Then a template
// the school named itself (one blank carrying the whole text). Without any, plain text only
// reaches parents who messaged the school in the last 24 hours.
const flat = (t: string, max = 1000) => t.replace(/\s*\n\s*/g, " · ").replace(/ {4,}/g, "   ").slice(0, max);

export function pickTemplate(c: MessagingConfig, text: string, m?: MessageMeta) {
  const lang = c.whatsapp_template_lang === "ur" ? "ur" : "en";
  const has = (kind: string) => (c.approved ?? []).find((t) => t.kind === kind && t.language === lang) ?? (c.approved ?? []).find((t) => t.kind === kind);
  const p = (m?.params ?? {}) as Record<string, string>;
  const school = flat(String(p.school || c.school_name || "your school"), 120);
  const absent = m?.kind === "absent" && p.names ? has("absent") : null;
  if (absent) return { name: absent.name, language: absent.language, values: [school, flat(String(p.names), 600), flat(String(p.date ?? ""), 40)] };
  const upd = has("update");
  if (upd) {
    // the school's name is already in the template, so don't repeat a sign-off that ends the text
    const body = text.endsWith(school) ? text.slice(0, -school.length).trim() : text;
    return { name: upd.name, language: upd.language, values: [school, flat(body)] };
  }
  if (c.whatsapp_template) return { name: c.whatsapp_template, language: c.whatsapp_template_lang || "en", values: [flat(text)] };
  return null;
}

async function sendWhatsApp(c: MessagingConfig, to: string, text: string, m?: MessageMeta): Promise<SendResult> {
  const t = pickTemplate(c, text, m);
  const body = t
    ? {
        messaging_product: "whatsapp", to, type: "template",
        template: { name: t.name, language: { code: t.language }, components: [{ type: "body", parameters: t.values.map((v) => ({ type: "text", text: v })) }] },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { body: text } };
  const res = await fetch(`${META_API}/${encodeURIComponent(c.whatsapp_phone_number_id!)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.whatsapp_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(explainMetaError(j?.error?.error_user_msg ?? j?.error?.message ?? `WhatsApp said ${res.status}`, j?.error?.code));
  return { id: j?.messages?.[0]?.id ?? null, template: t?.name ?? null };
}

// Any HTTP SMS gateway: the URL (and POST body) carry {to} {to_local} {message} {sender} {key}.
export function fillSmsTemplate(tpl: string, v: Record<string, string>, encode: (s: string) => string) {
  return tpl.replace(/\{(to|to_local|message|sender|key)\}/g, (_, k: string) => encode(v[k] ?? ""));
}

async function sendSms(c: MessagingConfig, to: string, text: string) {
  const v = { to, to_local: "0" + to.slice(2), message: text, sender: c.sms_sender ?? "", key: c.sms_api_key ?? "" };
  const url = fillSmsTemplate(c.sms_url!, v, encodeURIComponent);
  const isJson = (c.sms_body ?? "").trim().startsWith("{");
  const res = await fetch(url, c.sms_method === "POST"
    ? {
        method: "POST",
        headers: { "Content-Type": isJson ? "application/json" : "application/x-www-form-urlencoded" },
        body: fillSmsTemplate(c.sms_body ?? "", v, isJson ? (s) => JSON.stringify(s).slice(1, -1) : encodeURIComponent),
        signal: AbortSignal.timeout(15000),
      }
    : { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`SMS gateway said ${res.status}: ${(await res.text().catch(() => "")).slice(0, 160)}`);
}

export async function sendOne(c: MessagingConfig, channel: Channel, to: string, text: string, m?: MessageMeta): Promise<SendResult> {
  if (channel === "whatsapp") return sendWhatsApp(c, to, text, m);
  await sendSms(c, to, text);
  return {};
}

// Sends waiting messages on the connected channels, a few at a time, and records each result.
// Stops after `limit` so one click never runs past the server's time limit; the rest stay queued.
export async function deliverQueued(supabase: Supabase, limit = 60, campusId?: string) {
  const config = await loadMessagingConfig(supabase, campusId);
  const channels = readyChannels(config);
  if (!channels.length) return { sent: 0, failed: 0, left: 0, channels };
  let q = supabase.from("messages").select("id, channel, to_phone, body, kind, params", { count: "exact" }).eq("status", "queued").in("channel", channels);
  if (campusId) q = q.eq("campus_id", campusId);
  const { data: queued, count } = await q.order("created_at").limit(limit);
  let sent = 0, failed = 0;
  const list = queued ?? [];
  const qr = config!.qr_numbers ?? [];
  if (qr.length) {
    // QR-linked numbers: one at a time, spread over the numbers, with a pause between
    // messages and a daily cap per number, so the traffic looks like a person and not a bot.
    const today = todayPK();
    for (const n of qr) if (n.sent_on !== today) { n.sent_today = 0; n.sent_on = today; }
    const started = Date.now();
    for (const m of list) {
      if (Date.now() - started > 45000) break;           // stay inside the server's time limit
      if (m.channel !== "whatsapp") {
        try { await sendOne(config!, m.channel as Channel, m.to_phone, m.body, m); await supabase.from("messages").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", m.id); sent++; }
        catch (e) { await supabase.from("messages").update({ status: "failed", error: (e as Error).message.slice(0, 300) }).eq("id", m.id); failed++; }
        continue;
      }
      const n = qr.filter((x) => x.sent_today < x.daily_limit).sort((a, b) => a.sent_today - b.sent_today || (a.last_used_at ?? "").localeCompare(b.last_used_at ?? ""))[0];
      if (!n) break;                                     // every number has reached today's limit
      try {
        await evoSend(n.instance, m.to_phone, m.body);
        await supabase.from("messages").update({ status: "sent", sent_at: new Date().toISOString(), error: null, via_number: n.id }).eq("id", m.id);
        sent++;
        n.sent_today++; n.last_used_at = new Date().toISOString();
        await supabase.from("wa_numbers").update({ sent_today: n.sent_today, sent_on: today, last_used_at: n.last_used_at, last_error: null }).eq("id", n.id);
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        await supabase.from("messages").update({ status: "failed", error: msg }).eq("id", m.id);
        failed++;
        if (/close|not connected|logged out|banned|401|404/i.test(msg)) {
          await supabase.from("wa_numbers").update({ status: /banned/i.test(msg) ? "banned" : "disconnected", last_error: msg }).eq("id", n.id);
          qr.splice(qr.indexOf(n), 1);
          if (!qr.length) break;
        }
      }
      await new Promise((r) => setTimeout(r, 2500 + Math.random() * 4000));
    }
    let lq = supabase.from("messages").select("id", { count: "exact", head: true }).eq("status", "queued").in("channel", channels);
    if (campusId) lq = lq.eq("campus_id", campusId);
    const { count: left } = await lq;
    return { sent, failed, left: left ?? 0, channels };
  }
  for (let i = 0; i < list.length; i += 6) {
    await Promise.all(list.slice(i, i + 6).map(async (m) => {
      try {
        const r = await sendOne(config!, m.channel as Channel, m.to_phone, m.body, m);
        await supabase.from("messages").update({ status: "sent", sent_at: new Date().toISOString(), error: null, wa_message_id: r.id ?? null, template_name: r.template ?? null }).eq("id", m.id);
        sent++;
      } catch (e) {
        await supabase.from("messages").update({ status: "failed", error: (e as Error).message.slice(0, 300) }).eq("id", m.id);
        failed++;
      }
    }));
  }
  return { sent, failed, left: Math.max(0, (count ?? 0) - list.length), channels };
}
