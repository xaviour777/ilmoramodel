import { after, NextResponse } from "next/server";
import { hookKey, type Inbound } from "@/lib/wa/channel";
import { handleInbound } from "@/lib/wa/handle";
import { service, serviceReady } from "@/lib/wa/session";
import { mobilePK } from "@/lib/messages";

export const maxDuration = 60;

type EvoMsg = {
  event?: string; instance?: string;
  data?: {
    key?: { remoteJid?: string; remoteJidAlt?: string; senderPn?: string; fromMe?: boolean; id?: string };
    pushName?: string; messageType?: string;
    message?: { conversation?: string; extendedTextMessage?: { text?: string }; audioMessage?: { mimetype?: string }; base64?: string };
  };
};

// New messages on the school's QR-linked numbers (Evolution API webhook). The address carries a
// secret made from the server key; Settings → WhatsApp → Prinqo assistant sets it on each number.
export async function POST(req: Request) {
  if (!serviceReady() || new URL(req.url).searchParams.get("key") !== hookKey()) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as EvoMsg | null;
  const d = body?.data;
  if (!body || !/messages[._]upsert/i.test(body.event ?? "") || !d?.key?.id || d.key.fromMe || !body.instance) return NextResponse.json({ ok: true, skipped: true });
  const jid = d.key.remoteJid ?? "";
  if (jid.endsWith("@g.us") || jid.includes("broadcast")) return NextResponse.json({ ok: true, skipped: "group" });
  // newer WhatsApp hides the number behind a "lid"; Evolution then gives it separately
  const raw = (jid.endsWith("@lid") ? d.key.senderPn ?? d.key.remoteJidAlt ?? "" : jid).split("@")[0];
  const from = mobilePK(raw);
  if (!from) return NextResponse.json({ ok: true, skipped: "number" });
  const { data: num } = await service().from("wa_numbers").select("campus_id").eq("instance", body.instance).maybeSingle();
  if (!num) return NextResponse.json({ ok: true, skipped: "instance" });
  const text = d.message?.conversation ?? d.message?.extendedTextMessage?.text ?? null;
  const isAudio = d.messageType === "audioMessage" || !!d.message?.audioMessage;
  if (!text && !isAudio) return NextResponse.json({ ok: true, skipped: "type" });
  const inb: Inbound = {
    campusId: num.campus_id, channel: { kind: "evo", instance: body.instance }, from, msgId: `evo:${d.key.id}`, name: d.pushName ?? null,
    text, audio: isAudio ? { base64: d.message?.base64, mime: d.message?.audioMessage?.mimetype } : null,
  };
  const site = new URL(req.url).origin;
  after(() => handleInbound(inb, site).catch((e) => console.error("wa evolution", e)));
  return NextResponse.json({ ok: true });
}
