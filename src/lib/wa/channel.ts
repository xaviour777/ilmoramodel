import { createHash } from "crypto";
import { evoMedia, evoSend, evoSendVoice } from "@/lib/evolution";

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
  otherCampusIds?: string[]; // other campuses that use the same number
};

import { META_API } from "./meta";

// The secret part of the webhook address (and Meta's verify token), made from the server key so
// there is nothing new to set up. Changing the service key changes it.
export function hookKey() {
  return createHash("sha256").update(`${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}:prinqo-wa-hook`).digest("hex").slice(0, 32);
}

export type Button = { id: string; title: string };
export type Extras = { buttons?: Button[]; list?: { button: string; rows: Button[] } };

async function metaPost(ch: Extract<WaChannel, { kind: "meta" }>, payload: Record<string, unknown>) {
  const res = await fetch(`${META_API}/${encodeURIComponent(ch.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ch.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`WhatsApp said ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
}

// A reply inside the 24-hour window that the person's own message opened (free, plain text allowed).
// On an official number, tap buttons ("Haan" / "Nahi") or a menu list can go with it; a QR-linked
// number gets the same words as text, with numbers to reply.
export async function sendReply(ch: WaChannel, to: string, text: string, extras?: Extras) {
  const body = text.slice(0, 3800);
  if (ch.kind === "evo") return evoSend(ch.instance, to, body);
  if (extras?.buttons?.length && body.length <= 1000) {
    return metaPost(ch, { to, type: "interactive", interactive: { type: "button", body: { text: body },
      action: { buttons: extras.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } })
      .catch(() => metaPost(ch, { to, type: "text", text: { body } }));
  }
  if (extras?.list?.rows.length && body.length <= 1000) {
    return metaPost(ch, { to, type: "interactive", interactive: { type: "list", body: { text: body },
      action: { button: extras.list.button.slice(0, 20), sections: [{ title: "Prinqo", rows: extras.list.rows.slice(0, 10).map((r) => ({ id: r.id.slice(0, 200), title: r.title.slice(0, 24) })) }] } } })
      .catch(() => metaPost(ch, { to, type: "text", text: { body } }));
  }
  return metaPost(ch, { to, type: "text", text: { body } });
}

// A voice reply (OGG/Opus or MP3) back to the person. Meta: upload, then send; OGG shows as a
// recorded voice note, MP3 as a short audio to play.
export async function sendVoice(ch: WaChannel, to: string, audio: { data: Buffer; mime: "audio/ogg" | "audio/mpeg" }) {
  if (ch.kind === "evo") return evoSendVoice(ch.instance, to, audio.data.toString("base64"));
  const ogg = audio.mime === "audio/ogg";
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", audio.mime);
  form.append("file", new Blob([new Uint8Array(audio.data)], { type: audio.mime }), ogg ? "prinqo.ogg" : "prinqo.mp3");
  const up = await fetch(`${META_API}/${encodeURIComponent(ch.phoneNumberId)}/media`, { method: "POST", headers: { Authorization: `Bearer ${ch.token}` }, body: form, signal: AbortSignal.timeout(30000) });
  const j = (await up.json().catch(() => null)) as { id?: string } | null;
  if (!up.ok || !j?.id) throw new Error(`WhatsApp media upload said ${up.status}`);
  await metaPost(ch, { to, type: "audio", audio: ogg ? { id: j.id, voice: true } : { id: j.id } });
}

// Shows "read" (blue ticks) and "typing…" while Prinqo works on the answer. Official numbers only.
export async function markReadTyping(ch: WaChannel, msgId: string) {
  if (ch.kind !== "meta" || !msgId.startsWith("meta:")) return;
  await metaPost(ch, { status: "read", message_id: msgId.slice(5), typing_indicator: { type: "text" } }).catch(() => null);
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

// Speech to text, free first: GROQ_API_KEY (Groq's free plan, Whisper large v3 turbo). Else any
// OpenAI-style service: TRANSCRIBE_API_KEY (+ TRANSCRIBE_URL and TRANSCRIBE_MODEL), or the
// school's own OpenAI key from Settings → AI. TRANSCRIBE_LANGUAGE (default "ur") keeps Urdu in
// Urdu letters; English words inside it still come through. Returns null when nothing is set.
export const transcribeReady = (campusOpenAi = false) => !!(process.env.GROQ_API_KEY || process.env.TRANSCRIBE_API_KEY) || campusOpenAi;

export async function transcribe(audio: { data: Buffer; mime: string }, campusOpenAiKey: string | null): Promise<string | null> {
  const groq = process.env.GROQ_API_KEY;
  const custom = process.env.TRANSCRIBE_API_KEY;
  const key = groq || custom || campusOpenAiKey;
  if (!key) return null;
  const base = groq ? "https://api.groq.com/openai/v1" : (custom && process.env.TRANSCRIBE_URL) || "https://api.openai.com/v1";
  const model = groq ? process.env.GROQ_TRANSCRIBE_MODEL || "whisper-large-v3-turbo" : (custom && process.env.TRANSCRIBE_MODEL) || "gpt-4o-mini-transcribe";
  if (audio.data.length > 20 * 1024 * 1024) return null;
  const ext = audio.mime.includes("mpeg") ? "mp3" : audio.mime.includes("mp4") || audio.mime.includes("m4a") ? "m4a" : audio.mime.includes("wav") ? "wav" : "ogg";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio.data)], { type: audio.mime.split(";")[0] }), `voice.${ext}`);
  form.append("model", model);
  const lang = process.env.TRANSCRIBE_LANGUAGE ?? "ur";
  if (lang && lang !== "auto") form.append("language", lang);
  form.append("prompt", "Assalam o alaikum. Aaj fee kitni jama hui? Kitne bache absent hain? Principal, school, campus, class, teacher, notice, chutti.");
  const res = await fetch(`${base.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60000) });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => null)) as { text?: string } | null;
  return j?.text?.trim() || null;
}
