/**
 * Text to speech for WhatsApp voice replies, on Azure Speech's free tier (F0: about half a million
 * characters a month, roughly 600 minutes; it stops at the limit and never sends a bill). Env:
 * AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (e.g. "centralindia"). Optional AZURE_TTS_VOICE_UR /
 * AZURE_TTS_VOICE_EN to change the voices. When the key is missing or the month's free minutes are
 * used up, Prinqo just answers in text.
 */
export const ttsReady = () => !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);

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

/** OGG/Opus audio of the text, or null. `english` picks the English voice. */
export async function speak(text: string, english: boolean): Promise<Buffer | null> {
  if (!ttsReady()) return null;
  const words = forSpeech(text, english);
  if (!words) return null;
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
