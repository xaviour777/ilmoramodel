import { createHmac, timingSafeEqual } from "crypto";
import { after, NextResponse } from "next/server";
import { hookKey, type Inbound } from "@/lib/wa/channel";
import { handleInbound } from "@/lib/wa/handle";
import { service, serviceReady } from "@/lib/wa/session";
import { mobilePK } from "@/lib/messages";

export const maxDuration = 60;

// Meta's check when the webhook is saved: echo the challenge when the verify token matches.
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  if (serviceReady() && u.get("hub.mode") === "subscribe" && u.get("hub.verify_token") === hookKey()) return new Response(u.get("hub.challenge") ?? "", { status: 200 });
  return new Response("forbidden", { status: 403 });
}

type MetaBody = { entry?: { changes?: { value?: {
  metadata?: { phone_number_id?: string };
  contacts?: { profile?: { name?: string }; wa_id?: string }[];
  messages?: { from?: string; id?: string; type?: string; text?: { body?: string }; audio?: { id?: string; mime_type?: string } }[];
} }[] }[] };

// New messages on the school's official WhatsApp Business number (Meta Cloud API webhook).
// With META_APP_SECRET in the server env, the signature on every call is checked.
export async function POST(req: Request) {
  if (!serviceReady()) return NextResponse.json({ ok: false }, { status: 503 });
  const raw = await req.text();
  const secret = process.env.META_APP_SECRET;
  if (secret) {
    const sig = (req.headers.get("x-hub-signature-256") ?? "").replace(/^sha256=/, "");
    const want = createHmac("sha256", secret).update(raw).digest("hex");
    if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return NextResponse.json({ ok: false }, { status: 401 });
  }
  let body: MetaBody;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }
  const db = service();
  const site = new URL(req.url).origin;
  for (const e of body.entry ?? []) for (const c of e.changes ?? []) {
    const v = c.value;
    const pid = v?.metadata?.phone_number_id;
    if (!pid || !v?.messages?.length) continue;
    const { data: cs } = await db.from("campus_settings").select("campus_id").eq("whatsapp_phone_number_id", pid).maybeSingle();
    if (!cs) continue;
    const { data: k } = await db.from("campus_secrets").select("whatsapp_token").eq("campus_id", cs.campus_id).maybeSingle();
    if (!k?.whatsapp_token) continue;
    for (const m of v.messages) {
      const from = mobilePK(m.from);
      if (!from || !m.id || (m.type !== "text" && m.type !== "audio")) continue;
      const inb: Inbound = {
        campusId: cs.campus_id, channel: { kind: "meta", phoneNumberId: pid, token: k.whatsapp_token }, from, msgId: `meta:${m.id}`,
        name: v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name ?? null,
        text: m.type === "text" ? m.text?.body ?? null : null,
        audio: m.type === "audio" ? { mediaId: m.audio?.id, mime: m.audio?.mime_type } : null,
      };
      after(() => handleInbound(inb, site).catch((err) => console.error("wa meta", err)));
    }
  }
  return NextResponse.json({ ok: true });
}
