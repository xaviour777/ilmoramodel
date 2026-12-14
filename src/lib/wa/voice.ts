/**
 * Text to speech for WhatsApp voice replies. Tried in this order, each free:
 * 1. Google Gemini TTS with GEMINI_API_KEY (made with a Gmail account at aistudio.google.com, no
 *    card). The free plan allows only a few voice replies a day. Optional GEMINI_TTS_MODEL and
 *    GEMINI_TTS_VOICE.
 * 2. Azure Speech free tier F0 with AZURE_SPEECH_KEY + AZURE_SPEECH_REGION (about 600 minutes a
 *    month; Azure asks for a card to open the account). Optional AZURE_TTS_VOICE_UR / _EN.
 * When none is set or the free limit is used up, Prinqo just answers in text.
 */

const azureReady = () => !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
const geminiReady = () => !!process.env.GEMINI_API_KEY;
export const ttsReady = () => geminiReady() || azureReady();
export type Speech = { data: Buffer; mime: "audio/ogg" | "audio/mpeg" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// What a voice should say: no emoji, no *bold*, no links, short.
export function forSpeech(text: string, english = false, max = 700) {
  const clean = text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_~`]/g, "")
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "")
    .replace(/\s*\n+\s*/g, english ? ". " : "۔ ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? clean.slice(0, clean.lastIndexOf(" ", max)) + "…" : clean;
}

/** Audio of the text (Gemini first, then Azure), or null. `english` picks English. */
export async function speak(text: string, english: boolean): Promise<Speech | null> {
  const words = forSpeech(text, english);
  if (!words) return null;
  if (geminiReady()) {
    const g = await gemini(words, english).catch(() => null);
    if (g) return { data: g, mime: "audio/mpeg" };
  }
  if (azureReady()) {
    const a = await azure(words, english).catch(() => null);
    if (a) return { data: a, mime: "audio/ogg" };
  }
  return null;
}

// Gemini answers with 24 kHz 16-bit mono PCM (WAV); WhatsApp wants MP3 or OGG, so it is turned
// into a small MP3 here. A busy or used-up model (429) falls back to the next one.
async function gemini(words: string, english: boolean): Promise<Buffer | null> {
  const models = [process.env.GEMINI_TTS_MODEL, "gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"].filter((m, i, a): m is string => !!m && a.indexOf(m) === i);
  const say = english ? words : `Read this aloud in natural Pakistani Urdu, warm and clear, like a helpful school office assistant:\n${words}`;
  const voice = process.env.GEMINI_TTS_VOICE || "Kore";
  // newer models take voiceConfig.voice, older ones voiceConfig.prebuiltVoiceConfig.voiceName
  const shapes = [{ voice }, { prebuiltVoiceConfig: { voiceName: voice } }];
  const call = (model: string, voiceConfig: object) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: say }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig } } }),
    signal: AbortSignal.timeout(40000),
  }).catch(() => null);
  for (const model of models) {
    let res = await call(model, shapes[0]);
    if (res?.status === 400) res = await call(model, shapes[1]);
    if (!res) continue;
    if (!res.ok) { if (res.status === 429 || res.status === 404 || res.status >= 500) continue; return null; }
    const j = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] } | null;
    const part = j?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!part?.data) continue;
    const raw = Buffer.from(part.data, "base64");
    const rate = Number(/rate=(\d+)/.exec(part.mimeType ?? "")?.[1]) || 24000;
    return await toMp3(raw, rate);
  }
  return null;
}

// 16-bit mono PCM (with or without a WAV header) to MP3
export async function toMp3(buf: Buffer, rate = 24000): Promise<Buffer | null> {
  // the package's ESM build (its CommonJS file exports nothing), loaded only when needed
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  let pcm = buf, sr = rate;
  if (buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF") {
    // find the "data" chunk; read the real sample rate from "fmt "
    let o = 12;
    while (o + 8 <= buf.length) {
      const id = buf.toString("ascii", o, o + 4), size = buf.readUInt32LE(o + 4);
      if (id === "fmt ") sr = buf.readUInt32LE(o + 12);
      if (id === "data") { pcm = buf.subarray(o + 8, Math.min(buf.length, o + 8 + size)); break; }
      o += 8 + size + (size % 2);
    }
  }
  const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length - (pcm.length % 2))));
  if (samples.length < 2400) return null;
  const enc = new Mp3Encoder(1, sr, 48);
  const out: Uint8Array[] = [];
  for (let i = 0; i < samples.length; i += 1152) out.push(enc.encodeBuffer(samples.subarray(i, i + 1152)));
  out.push(enc.flush());
  return Buffer.concat(out.map((u) => Buffer.from(u)));
}

async function azure(words: string, english: boolean): Promise<Buffer | null> {
  const voice = english ? process.env.AZURE_TTS_VOICE_EN || "en-IN-NeerjaNeural" : process.env.AZURE_TTS_VOICE_UR || "ur-PK-UzmaNeural";
  const lang = voice.split("-").slice(0, 2).join("-");
  const ssml = `<speak version="1.0" xml:lang="${lang}"><voice name="${voice}"><prosody rate="-4%">${esc(words)}</prosody></voice></speak>`;
  const res = await fetch(`https://${process.env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "ogg-24khz-16bit-mono-opus",
      "User-Agent": "prinqo",
    },
    body: ssml,
    signal: AbortSignal.timeout(25000),
  }).catch(() => null);
  if (!res?.ok) return null;   // 429 = free minutes used up this month; 401 = wrong key
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > 200 ? buf : null;
}
