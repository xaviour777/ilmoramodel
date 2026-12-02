/**
 * Prinqo on WhatsApp for staff (principal, owner, accountant).
 * Every read and write runs as the person who wrote (their own login), so they see and do only
 * what the app already lets them. Questions are answered from the Report Center. Anything that
 * changes the school (a holiday, a notice, messages to parents) is drafted first and done only
 * after the person answers "haan" within 30 minutes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { callAi } from "@/lib/ai";
import { askReports } from "@/lib/reports/ask";
import { writeNotice } from "@/lib/notice-writer";
import { publishNotice } from "@/lib/publish-notice";
import { todayPK } from "@/lib/format";

export type Staff = { profileId: string; role: string; name: string; campusId: string; campusName: string };
export type Lang = "en" | "roman_urdu" | "urdu";

export type PendingAction =
  | { type: "holiday"; title: string; from: string; to: string; phones: boolean; lang: Lang }
  | { type: "notice"; title: string; body: string; audience: "everyone" | "class" | "staff"; classId: string | null; className: string | null; phones: boolean; lang: Lang };

const INTENT_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string", enum: ["question", "holiday", "notice", "salary", "help", "other"] },
    language: { type: "string", enum: ["en", "roman_urdu", "urdu"] },
    question: { type: ["string", "null"] },
    holiday_from: { type: ["string", "null"] },
    holiday_to: { type: ["string", "null"] },
    title: { type: ["string", "null"] },
    notice_idea: { type: ["string", "null"] },
    audience: { type: ["string", "null"], enum: ["everyone", "class", "staff", null] },
    class_name: { type: ["string", "null"] },
    send_to_parents: { type: "boolean" },
    reply: { type: ["string", "null"] },
  },
  required: ["intent", "language", "question", "holiday_from", "holiday_to", "title", "notice_idea", "audience", "class_name", "send_to_parents", "reply"],
  additionalProperties: false,
};

const YES = /^\s*(haan|han|haa|ha|hn|yes|y|ji|jee|g|ok|okay|theek|thik|kar do|kardo|done|send|bhej do|ہاں|ہا|جی|ٹھیک|کر دو|بھیج دو)\b/i;
const NO = /^\s*(nahi|nahin|nai|na|no|n|cancel|mat|rehne do|ruk|نہیں|نہ|رہنے دو|مت)\b/i;

const t = (lang: Lang, en: string, ur: string, urdu?: string) => (lang === "en" ? en : lang === "urdu" && urdu ? urdu : ur);
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const isDate = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export function helpText(lang: Lang, name: string) {
  return t(lang,
    `Hello ${name}! I'm Prinqo. Ask me anything about your school, by text or voice note. For example:\n• How many children came today?\n• How much fee came in this month?\n• Who owes fee in Class 5?\n• Tomorrow is a holiday (I'll draft the notice and parents' message; I do it only after you say "yes")\n• Send parents a notice about the PTM on Saturday`,
    `Assalam o alaikum ${name}! Main Prinqo hoon. School ke baare mein kuch bhi poochein, likh kar ya voice note se. Maslan:\n• Aaj kitne bache aaye?\n• Is mahine kitni fee aayi?\n• Class 5 mein kis ki fee baqi hai?\n• Kal chutti hai (main notice aur parents ka paigham tayyar karunga, aap "haan" kahein ge tab hi bhejunga)\n• Parents ko Saturday PTM ka notice bhej do`,
    `السلام علیکم ${name}! میں Prinqo ہوں۔ سکول کے بارے میں کچھ بھی پوچھیں، لکھ کر یا وائس نوٹ سے۔ مثلاً:\n• آج کتنے بچے آئے؟\n• اس مہینے کتنی فیس آئی؟\n• کلاس 5 میں کس کی فیس باقی ہے؟\n• کل چھٹی ہے (میں نوٹس اور والدین کا پیغام تیار کروں گا، آپ "ہاں" کہیں گے تب ہی بھیجوں گا)`);
}

function guessLang(text: string): Lang {
  if (/[؀-ۿ]/.test(text)) return "urdu";
  return /\b(kya|kitne|kitni|hai|hain|aaj|kal|chutti|bache|bachay|fee|ko|ka|ki|ke|mein|bhej|do|kis)\b/i.test(text) ? "roman_urdu" : "en";
}

// Reads what the person wants. Without AI, everything is treated as a question to the reports.
async function readIntent(sb: SupabaseClient, me: Staff, text: string, classes: string[]) {
  const today = todayPK();
  const r = await callAi(sb, {
    feature: "wa", maxTokens: 500, schema: INTENT_SCHEMA,
    system: `You read WhatsApp messages from ${me.name}, the ${me.role} of ${me.campusName}, a school in Pakistan, and decide what they want. Today is ${today} (${day(today)}).\n`
      + `intent: "question" for anything to look up (attendance, fees, defaulters, results, students, staff, timetable, transport, expenses; put the question, clear and complete, in "question"); `
      + `"holiday" when they say the school is closed on some day(s) (holiday_from/holiday_to as YYYY-MM-DD; "kal" is tomorrow; title like "Holiday" or the reason); `
      + `"notice" when they want a notice or message sent to parents/staff (notice_idea in their words, audience everyone/class/staff, class_name if one class); `
      + `"salary" for paying or sending salaries; "help" for hello or what can you do; "other" for anything else (then write a short polite reply in "reply").\n`
      + `send_to_parents is true when they want parents to get it on WhatsApp/SMS (for a holiday, true unless they say app only). `
      + `language is the language they wrote in: en, roman_urdu (Urdu in English letters) or urdu (Urdu script). Classes: ${classes.join(", ") || "none"}. Use null for anything not said.`,
    messages: [{ role: "user", text }],
  });
  if (!r.ok) return { ai: false as const, reason: r.reason, lang: guessLang(text) };
  try {
    return { ai: true as const, ...(JSON.parse(r.text) as {
      intent: string; language: Lang; question: string | null; holiday_from: string | null; holiday_to: string | null; title: string | null;
      notice_idea: string | null; audience: string | null; class_name: string | null; send_to_parents: boolean; reply: string | null;
    }) };
  } catch {
    return { ai: false as const, reason: "error" as const, lang: guessLang(text) };
  }
}

export type StaffResult = { reply: string; pending?: PendingAction | null; clearPending?: boolean };

/** One message from a staff member. `pending` is the action waiting for "haan", if any. */
export async function staffTurn(sb: SupabaseClient, me: Staff, text: string, pending: PendingAction | null, siteUrl: string): Promise<StaffResult> {
  const trimmed = text.trim();
  if (pending && YES.test(trimmed)) return { reply: await runAction(sb, me, pending, siteUrl), clearPending: true };
  if (pending && NO.test(trimmed)) return { reply: t(pending.lang, "OK, cancelled. Nothing was sent.", "Theek hai, cancel kar diya. Kuch nahi bheja gaya.", "ٹھیک ہے، منسوخ کر دیا۔ کچھ نہیں بھیجا گیا۔"), clearPending: true };
  if (/^\s*(help|madad|menu|hi|hello|salam|assalam|aoa|السلام)/i.test(trimmed) && trimmed.length < 25) return { reply: helpText(guessLang(trimmed), me.name.split(" ")[0]) };

  const { data: cls } = await sb.from("classes").select("id, name").order("sort");
  const classes = (cls ?? []) as { id: string; name: string }[];
  const it = await readIntent(sb, me, trimmed, classes.map((c) => c.name));
  const admin = me.role === "principal" || me.role === "owner";

  if (!it.ai) {
    // AI off or out of budget: still answer from the closest report, without actions
    const a = await askReports(sb, trimmed);
    const note = it.reason === "budget" ? t(it.lang, "(Today's AI budget is used up, so this is the closest report.)", "(Aaj ka AI budget khatam hai, is liye qareeb tareen report ka jawab hai.)") : "";
    return { reply: `${a.answer}\n\n${note}\n${siteUrl}/principal/reports`.replace(/\n{3,}/g, "\n\n").trim() };
  }
  const lang = it.language;

  if (it.intent === "help") return { reply: helpText(lang, me.name.split(" ")[0]) };
  if (it.intent === "other") return { reply: it.reply || helpText(lang, me.name.split(" ")[0]) };

  if (it.intent === "salary") {
    const a = await askReports(sb, `salary sheet for this month ${todayPK().slice(0, 7)}`);
    return { reply: `${a.answer}\n\n` + t(lang,
      `I don't move money myself. Pay from your bank/JazzCash/Easypaisa, then mark it paid here: ${siteUrl}/principal/staff/salaries`,
      `Main khud paisa nahi bhejta. Bank/JazzCash/Easypaisa se tankhwah dein, phir yahan "paid" mark kar dein: ${siteUrl}/principal/staff/salaries`) };
  }

  if (it.intent === "holiday") {
    if (!admin) return { reply: t(lang, "Only the principal or owner can announce a holiday.", "Chutti ka elaan sirf principal ya owner kar sakte hain.") };
    const tomorrow = new Date(Date.parse(todayPK() + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    const from = isDate(it.holiday_from) ? it.holiday_from : tomorrow;
    const to = isDate(it.holiday_to) && it.holiday_to >= from ? it.holiday_to : from;
    if (from < todayPK()) return { reply: t(lang, "That date has already passed. Which day is the holiday?", "Yeh din guzar chuka hai. Chutti kis din hai?") };
    const title = (it.title || "Holiday").slice(0, 80);
    const action: PendingAction = { type: "holiday", title, from, to, phones: it.send_to_parents !== false, lang };
    const when = from === to ? day(from) : `${day(from)} – ${day(to)}`;
    return {
      pending: action,
      reply: t(lang,
        `I'll do this:\n1. Add "${title}" to the holiday calendar: ${when}\n2. Put a notice in the app for everyone\n${action.phones ? "3. Send every family a WhatsApp/SMS\n" : ""}\nReply "yes" to go ahead or "no" to cancel.`,
        `Main yeh karunga:\n1. Chutti calendar mein "${title}": ${when}\n2. App mein sab ke liye notice\n${action.phones ? "3. Har family ko WhatsApp/SMS\n" : ""}\n"Haan" likhein to kar dun, "nahi" to cancel.`,
        `میں یہ کروں گا:\n1. چھٹی کیلنڈر میں "${title}": ${when}\n2. ایپ میں سب کے لیے نوٹس\n${action.phones ? "3. ہر فیملی کو واٹس ایپ/SMS\n" : ""}\n"ہاں" لکھیں تو کر دوں، "نہیں" تو منسوخ۔`),
    };
  }

  if (it.intent === "notice") {
    if (!admin) return { reply: t(lang, "Only the principal or owner can send notices.", "Notice sirf principal ya owner bhej sakte hain.") };
    const idea = (it.notice_idea || trimmed).slice(0, 600);
    const cls1 = it.class_name ? classes.find((c) => c.name.toLowerCase() === it.class_name!.toLowerCase()) : undefined;
    const audience = it.audience === "staff" ? "staff" : cls1 ? "class" : "everyone";
    const d = await writeNotice(sb, idea, lang === "en" ? "en" : "roman_urdu", me.campusName);
    const action: PendingAction = { type: "notice", title: d.title.slice(0, 80), body: d.body.slice(0, 1200), audience, classId: cls1?.id ?? null, className: cls1?.name ?? null, phones: audience !== "staff" && it.send_to_parents !== false, lang };
    const who = audience === "staff" ? t(lang, "staff", "staff") : cls1 ? cls1.name : t(lang, "all parents", "sab parents");
    return {
      pending: action,
      reply: t(lang,
        `Notice for ${who}:\n\n*${action.title}*\n${action.body}\n\n${action.phones ? "It goes in the app and on WhatsApp/SMS to each family." : "It goes in the app only."}\nReply "yes" to send or "no" to cancel. To change it, say "no" and send the whole request again.`,
        `${who} ke liye notice:\n\n*${action.title}*\n${action.body}\n\n${action.phones ? "App mein bhi lage ga aur har family ko WhatsApp/SMS bhi jaye ga." : "Sirf app mein lage ga."}\n"Haan" likhein to bhej dun, "nahi" to cancel. Kuch badalna ho to "nahi" likh kar poori baat dobara bhej dein.`),
    };
  }

  // a question
  const a = await askReports(sb, it.question || trimmed);
  return { reply: `${a.answer}\n\n${t(lang, "Full report", "Poori report")}: ${siteUrl}/principal/reports?r=${a.report.id}` };
}

async function runAction(sb: SupabaseClient, me: Staff, p: PendingAction, siteUrl: string): Promise<string> {
  const who = { id: me.profileId, campus_id: me.campusId, campus_name: me.campusName };
  if (p.type === "holiday") {
    const { error } = await sb.from("holidays").insert({ campus_id: me.campusId, title: p.title, starts_on: p.from, ends_on: p.to, kind: "holiday", created_by: me.profileId });
    if (error) return t(p.lang, `Could not save the holiday: ${error.message}`, `Chutti save nahi hui: ${error.message}`);
    const res = await publishNotice(sb, who, {
      title: `Holiday: ${p.title}`,
      body: p.from === p.to ? `School will stay closed on ${day(p.from)}.` : `School will stay closed from ${day(p.from)} to ${day(p.to)}.`,
      audience: "everyone", classId: null, sectionId: null, toPhones: p.phones, kind: "holiday",
    });
    if (res.error) return t(p.lang, `Holiday saved, but the notice failed: ${res.error}`, `Chutti save ho gayi, magar notice mein masla aaya: ${res.error}`);
    return t(p.lang,
      `Done ✅ Holiday added, notice is in the app${p.phones ? `, ${res.queued} messages to families (${res.sent} sent now, the rest go out shortly)` : ""}.\n${siteUrl}/principal/notices`,
      `Ho gaya ✅ Chutti calendar mein lag gayi, app mein notice lag gaya${p.phones ? `, families ko ${res.queued} paighamat (${res.sent} abhi chale gaye, baqi thori der mein)` : ""}.\n${siteUrl}/principal/notices`);
  }
  const res = await publishNotice(sb, who, { title: p.title, body: p.body, audience: p.audience, classId: p.classId, sectionId: null, toPhones: p.phones, kind: "notice" });
  if (res.error) return t(p.lang, `The notice failed: ${res.error}`, `Notice mein masla aaya: ${res.error}`);
  return t(p.lang,
    `Sent ✅ The notice is in the app${p.phones ? `, ${res.queued} messages to families (${res.sent} sent now, the rest go out shortly)` : ""}.\n${siteUrl}/principal/notices`,
    `Bhej diya ✅ App mein notice lag gaya${p.phones ? `, families ko ${res.queued} paighamat (${res.sent} abhi chale gaye, baqi thori der mein)` : ""}.\n${siteUrl}/principal/notices`);
}
