import { createHmac, timingSafeEqual } from "crypto";
import { after, NextResponse } from "next/server";
import { hookKey, type Inbound } from "@/lib/wa/channel";
import { handleInbound } from "@/lib/wa/handle";
import { service, serviceReady } from "@/lib/wa/session";
import { mobilePK } from "@/lib/messages";
import { normalizeStatus, tickMovesForward } from "@/lib/wa/meta";

export const maxDuration = 60;

// Meta's check when the webhook is saved: echo the challenge when the verify token matches.
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  if (serviceReady() && u.get("hub.mode") === "subscribe" && u.get("hub.verify_token") === hookKey()) return new Response(u.get("hub.challenge") ?? "", { status: 200 });
  return new Response("forbidden", { status: 403 });
}

type MetaBody = { entry?: { id?: string; changes?: { field?: string; value?: {
  metadata?: { phone_number_id?: string };
  statuses?: { id?: string; status?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }[];
  event?: string; message_template_id?: number | string; message_template_name?: string; message_template_language?: string; reason?: string | null;
  contacts?: { profile?: { name?: string }; wa_id?: string }[];
  messages?: { from?: string; id?: string; type?: string; text?: { body?: string }; audio?: { id?: string; mime_type?: string };
    interactive?: { type?: string; button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
    button?: { payload?: string; text?: string } }[];
} }[] }[] };

// Every school's own WhatsApp Business number posts here (Meta Cloud API webhook): new messages,
// delivered/read ticks, and template approvals. Each delivery is checked with the app secret: the
// one in the server env (META_APP_SECRET, several allowed with commas) or the one the school saved
// in Settings → WhatsApp. When neither exists the old behaviour (no check) stays.
function signedBy(raw: string, header: string, secrets: string[]) {
  const sig = header.replace(/^sha256=/, "");
  let ok = false;
  for (const s of secrets) {
    const want = createHmac("sha256", s).update(raw).digest("hex");
    if (sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want))) ok = true;
  }
  return ok;
}

export async function POST(req: Request) {
  if (!serviceReady()) return NextResponse.json({ ok: false }, { status: 503 });
  const raw = await req.text();
  let body: MetaBody;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }
  const db = service();

  // which schools this delivery is about: by phone number, or by business account for template news
  const pids = new Set<string>(), wabas = new Set<string>();
  for (const e of body.entry ?? []) {
    if (e.id) wabas.add(e.id);
    for (const c of e.changes ?? []) if (c.value?.metadata?.phone_number_id) pids.add(c.value.metadata.phone_number_id);
  }
  const { data: rows } = pids.size || wabas.size
    ? await db.from("campus_settings").select("campus_id, whatsapp_phone_number_id, whatsapp_waba_id")
        .or([pids.size ? `whatsapp_phone_number_id.in.(${[...pids].map((x) => `"${x.replace(/"/g, "")}"`).join(",")})` : "", wabas.size ? `whatsapp_waba_id.in.(${[...wabas].map((x) => `"${x.replace(/"/g, "")}"`).join(",")})` : ""].filter(Boolean).join(","))
    : { data: [] };
  const campuses = (rows ?? []) as { campus_id: string; whatsapp_phone_number_id: string | null; whatsapp_waba_id: string | null }[];
  const { data: keys } = campuses.length
    ? await db.from("campus_secrets").select("campus_id, whatsapp_token, whatsapp_app_secret").in("campus_id", campuses.map((c) => c.campus_id))
    : { data: [] };
  const secretOf = new Map((keys ?? []).map((k) => [k.campus_id as string, k as { whatsapp_token: string | null; whatsapp_app_secret: string | null }]));

  const secrets = [...new Set([
    ...(process.env.META_APP_SECRET ?? "").split(",").map((x) => x.trim()),
    ...campuses.map((c) => secretOf.get(c.campus_id)?.whatsapp_app_secret ?? ""),
  ].filter(Boolean))];
  if (secrets.length && !signedBy(raw, req.headers.get("x-hub-signature-256") ?? "", secrets)) return NextResponse.json({ ok: false }, { status: 401 });

  // ticks and template news change records, so they are only trusted from a checked delivery
  const verified = secrets.length > 0;
  const site = new URL(req.url).origin;
  for (const e of body.entry ?? []) for (const c of e.changes ?? []) {
    const v = c.value;
    if (!v) continue;

    // a template was approved, rejected or paused for this school's account
    if (c.field === "message_template_status_update") {
      if (!verified || !v.event || !e.id) continue;
      const upd = { status: normalizeStatus(v.event), reason: v.reason && v.reason !== "NONE" ? v.reason : null, updated_at: new Date().toISOString() };
      if (v.message_template_id) await db.from("wa_templates").update(upd).eq("waba_id", e.id).eq("meta_id", String(v.message_template_id));
      else if (v.message_template_name) await db.from("wa_templates").update(upd).eq("waba_id", e.id).eq("name", v.message_template_name).eq("language", v.message_template_language ?? "");
      continue;
    }

    // delivered / read / failed ticks on messages the school sent
    for (const st of verified ? v.statuses ?? [] : []) {
      if (!st.id || !st.status) continue;
      const { data: m } = await db.from("messages").select("id, delivered_at, read_at").eq("wa_message_id", st.id).maybeSingle();
      if (!m) continue;
      const now = new Date().toISOString();
      if (st.status === "failed") {
        const er = st.errors?.[0];
        await db.from("messages").update({ status: "failed", error: `WhatsApp could not deliver: ${er?.error_data?.details ?? er?.message ?? er?.title ?? "unknown"}${er?.code ? ` (${er.code})` : ""}`.slice(0, 300) }).eq("id", m.id);
      } else if (tickMovesForward(m, st.status)) {
        await db.from("messages").update(st.status === "read" ? { read_at: now, delivered_at: m.delivered_at ?? now } : { delivered_at: now }).eq("id", m.id);
      }
    }

    // new messages from parents or staff
    const pid = v.metadata?.phone_number_id;
    if (!pid || !v.messages?.length) continue;
    const same = campuses.filter((x) => x.whatsapp_phone_number_id === pid && secretOf.get(x.campus_id)?.whatsapp_token);
    const cs = same[0];
    if (!cs) continue;
    const token = secretOf.get(cs.campus_id)?.whatsapp_token;
    if (!token) continue;
    for (const m of v.messages) {
      const from = mobilePK(m.from);
      // a tapped button or menu row comes back as its id ("yes", "q:fee"), handled like typed text
      const tapped = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? m.button?.payload ?? m.button?.text ?? null;
      if (!from || !m.id || (m.type !== "text" && m.type !== "audio" && !tapped)) continue;
      const inb: Inbound = {
        campusId: cs.campus_id, channel: { kind: "meta", phoneNumberId: pid, token }, from, msgId: `meta:${m.id}`,
        name: v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name ?? null,
        text: m.type === "text" ? m.text?.body ?? null : m.type === "audio" ? null : tapped,
        otherCampusIds: same.slice(1).map((x) => x.campus_id),
        audio: m.type === "audio" ? { mediaId: m.audio?.id, mime: m.audio?.mime_type } : null,
      };
      after(() => handleInbound(inb, site).catch((err) => console.error("wa meta", err)));
    }
  }
  return NextResponse.json({ ok: true });
}
