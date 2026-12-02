import { createHash } from "crypto";
import { evoMedia, evoSend } from "@/lib/evolution";

// Where a message came in, so the answer goes back the same way.
export type WaChannel =
  | { kind: "evo"; instance: string }
  | { kind: "meta"; phoneNumberId: string; token: string };

export type Inbound = {
  campusId: string;
  channel: WaChannel;
  from: string;            // 923001234567
  msgId: string;
  name: string | null;     // the WhatsApp profile name, if any
  text: string | null;
  audio: { mediaId?: string; base64?: string; mime?: string } | null;
};

const META_API = "https://graph.facebook.com/v21.0";

// The secret part of the webhook address (and Meta's verify token), made from the server key so
// there is nothing new to set up. Changing the service key changes it.
export function hookKey() {
  return createHash("sha256").update(`${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}:prinqo-wa-hook`).digest("hex").slice(0, 32);
}

export async function sendReply(ch: WaChannel, to: string, text: string) {
  const body = text.slice(0, 3800);
  if (ch.kind === "evo") return evoSend(ch.instance, to, body);
  // a reply inside the 24-hour window that the person's own message opened: plain text is allowed
  const res = await fetch(`${META_API}/${encodeURIComponent(ch.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ch.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`WhatsApp said ${res.status}`);
}

// The voice note's bytes, from whichever service delivered it.
export async function fetchAudio(inb: Inbound): Promise<{ data: Buffer; mime: string } | null> {
  const a = inb.audio;
  if (!a) return null;
  if (a.base64) return { data: Buffer.from(a.base64, "base64"), mime: a.mime ?? "audio/ogg" };
  if (inb.channel.kind === "evo") {
    const m = await evoMedia(inb.channel.instance, inb.msgId).catch(() => null);
    return m ? { data: Buffer.from(m.base64, "base64"), mime: m.mime } : null;
  }
  if (!a.mediaId) return null;
  const token = inb.channel.token;
  const meta = await fetch(`${META_API}/${encodeURIComponent(a.mediaId)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  const j = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string } | null;
  if (!j?.url) return null;
  const bin = await fetch(j.url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  if (!bin.ok) return null;
  return { data: Buffer.from(await bin.arrayBuffer()), mime: j.mime_type ?? a.mime ?? "audio/ogg" };
}

// Speech to text with any OpenAI-style service. TRANSCRIBE_API_KEY (+ TRANSCRIBE_URL and
// TRANSCRIBE_MODEL for Groq or others) in the server env, or the school's own OpenAI key from
// Settings → AI. Returns null when neither is set.
export async function transcribe(audio: { data: Buffer; mime: string }, campusOpenAiKey: string | null): Promise<string | null> {
  const key = process.env.TRANSCRIBE_API_KEY || campusOpenAiKey;
  if (!key) return null;
  const base = (process.env.TRANSCRIBE_API_KEY && process.env.TRANSCRIBE_URL) || "https://api.openai.com/v1";
  const model = (process.env.TRANSCRIBE_API_KEY && process.env.TRANSCRIBE_MODEL) || "gpt-4o-mini-transcribe";
  if (audio.data.length > 20 * 1024 * 1024) return null;
  const ext = audio.mime.includes("mpeg") ? "mp3" : audio.mime.includes("mp4") || audio.mime.includes("m4a") ? "m4a" : audio.mime.includes("wav") ? "wav" : "ogg";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio.data)], { type: audio.mime.split(";")[0] }), `voice.${ext}`);
  form.append("model", model);
  const res = await fetch(`${base.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60000) });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => null)) as { text?: string } | null;
  return j?.text?.trim() || null;
}
