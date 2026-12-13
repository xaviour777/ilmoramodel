// Meta WhatsApp Cloud API helpers for "every school connects its own number".
// Parts of this file are adapted from wacrm (https://github.com/ArnasDon/wacrm),
// MIT License, Copyright (c) 2026 Arnas Donauskas. See licenses/wacrm-MIT.txt.

const VERSION = /^v\d{1,3}\.\d$/.test(process.env.META_API_VERSION ?? "") ? process.env.META_API_VERSION! : "v21.0";
export const META_API = `https://graph.facebook.com/${VERSION}`;

type MetaError = { error?: { message?: string; code?: number; error_user_msg?: string } };

async function meta<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${META_API}/${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const j = (await res.json().catch(() => null)) as (T & MetaError) | null;
  if (!res.ok) throw new Error(explainMetaError(j?.error?.error_user_msg ?? j?.error?.message ?? `Meta said ${res.status}`, j?.error?.code));
  return j as T;
}

// Meta's errors in words a principal can act on.
export function explainMetaError(msg: string, code?: number) {
  if (code === 190 || /access token|session has expired|OAuthException/i.test(msg)) return `The access token is wrong or expired. Make a new permanent token (System user) and paste it again. (${msg})`;
  if (code === 133005 || /pin/i.test(msg)) return `Meta asked for the 6-digit two-step PIN of this number. Set it in WhatsApp Manager → Phone numbers → Two-step verification and write it here. (${msg})`;
  if (code === 131030 || /not in allowed list/i.test(msg)) return `This is still Meta's test number: it only sends to numbers added in API setup. Add your real school number. (${msg})`;
  if (code === 131047 || /re-engagement/i.test(msg)) return `More than 24 hours since this parent last wrote, so only an approved template can go. (${msg})`;
  if (code === 132001 || /template.*(not exist|does not exist)/i.test(msg)) return `The template isn't approved for this number yet. Press "Check templates" in Settings → WhatsApp. (${msg})`;
  if (/payment|billing/i.test(msg)) return `Meta needs a payment card on the WhatsApp account (WhatsApp Manager → Payment settings). (${msg})`;
  return msg;
}

export type PhoneInfo = { id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string };

// The numbers that live under a business account, to prove the number belongs to it.
export async function listWabaPhones(wabaId: string, token: string): Promise<PhoneInfo[]> {
  const j = await meta<{ data?: PhoneInfo[] }>(`${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating&limit=100`, token);
  return j.data ?? [];
}

// Sends this number's events to our app (needs the number's two-step PIN). "Already registered" is fine.
export async function registerPhone(phoneId: string, token: string, pin: string) {
  try {
    await meta(`${encodeURIComponent(phoneId)}/register`, token, { method: "POST", body: { messaging_product: "whatsapp", pin } });
  } catch (e) {
    if (!/already.*registered/i.test((e as Error).message)) throw e;
  }
}

// Subscribes the business account to the app's webhook. Safe to repeat.
export async function subscribeWaba(wabaId: string, token: string) {
  await meta(`${encodeURIComponent(wabaId)}/subscribed_apps`, token, { method: "POST" });
}

// ---------- Templates ----------
// Meta approves templates per business account, so every school gets its own copy, made here
// the moment the school connects. Kept short and plainly informational so Meta files them as
// Utility (the cheaper kind), and no blank sits at the very start or end of the text.
export type TemplateKind = "absent" | "update";
export type TemplateDef = { kind: TemplateKind; name: string; language: "en" | "ur"; body: string; example: string[] };

export const TEMPLATES: TemplateDef[] = [
  {
    kind: "absent", name: "prinqo_absent", language: "en",
    body: "Attendance update from {{1}}: {{2}} did not come to school today, {{3}}. If this was a planned leave, please inform the class teacher.",
    example: ["Model Science School", "Ali Raza (Class 5-Red)", "13 Dec 2026"],
  },
  {
    kind: "absent", name: "prinqo_absent", language: "ur",
    body: "حاضری کی اطلاع، {{1}}: {{2}} آج {{3}} کو اسکول نہیں آئے۔ اگر چھٹی پہلے سے طے تھی تو براہ کرم کلاس ٹیچر کو بتا دیں۔",
    example: ["Model Science School", "Ali Raza (Class 5-Red)", "13 Dec 2026"],
  },
  {
    kind: "update", name: "prinqo_school_update", language: "en",
    body: "Message from {{1}}: {{2}} For any question, please reply to this message.",
    example: ["Model Science School", "Fee for December is due by 10 Dec. Please pay at the school office."],
  },
  {
    kind: "update", name: "prinqo_school_update", language: "ur",
    body: "اسکول کی طرف سے پیغام، {{1}}: {{2}} کسی بھی سوال کے لیے اسی پیغام کا جواب دیں۔",
    example: ["Model Science School", "Fee for December is due by 10 Dec. Please pay at the school office."],
  },
];

// Meta's status words, tidied (from wacrm's template-status-normalize).
export function normalizeStatus(raw: string | null | undefined) {
  const s = (raw ?? "").toUpperCase();
  if (s === "PENDING_REVIEW") return "PENDING";
  if (s === "REINSTATED") return "APPROVED";
  if (s === "DELETED") return "PENDING_DELETION";
  return ["PENDING", "APPROVED", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL", "PENDING_DELETION", "FLAGGED"].includes(s) ? s : "PENDING";
}

export async function submitTemplate(wabaId: string, token: string, t: TemplateDef) {
  const j = await meta<{ id?: string; status?: string; category?: string }>(`${encodeURIComponent(wabaId)}/message_templates`, token, {
    method: "POST",
    body: {
      name: t.name, language: t.language, category: "UTILITY",
      components: [{ type: "BODY", text: t.body, example: { body_text: [t.example] } }],
    },
  });
  return { meta_id: j.id ?? null, status: normalizeStatus(j.status), category: j.category ?? "UTILITY" };
}

export type MetaTemplate = { id: string; name: string; language: string; status: string; category?: string; rejected_reason?: string };

export async function listTemplates(wabaId: string, token: string): Promise<MetaTemplate[]> {
  const out: MetaTemplate[] = [];
  let path: string | null = `${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,status,category,rejected_reason&limit=100`;
  for (let page = 0; path && page < 5; page++) {
    const j: { data?: MetaTemplate[]; paging?: { next?: string } } = await meta(path, token);
    out.push(...(j.data ?? []));
    path = j.paging?.next ? j.paging.next.replace(`${META_API}/`, "") : null;
  }
  return out;
}

// ---------- Ticks ----------
const LADDER = ["sent", "delivered", "read"];
// A tick only moves forward: a late "delivered" never undoes "read" (from wacrm's message-status).
export function tickMovesForward(current: { delivered_at: string | null; read_at: string | null }, incoming: string) {
  const now = current.read_at ? 2 : current.delivered_at ? 1 : 0;
  return LADDER.indexOf(incoming) > now;
}
