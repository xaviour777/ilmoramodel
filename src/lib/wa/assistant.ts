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
import { guessLang, menuRows, menuText, quickAnswer, type Context, type Lang } from "./quick";
import type { Extras } from "./channel";

export type { Lang } from "./quick";
export type Staff = { profileId: string; role: string; name: string; campusId: string; campusName: string };
export type Turn = { role: "user" | "assistant"; text: string };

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

// Reads what the person wants. Without AI, everything is treated as a question to the reports.
async function readIntent(sb: SupabaseClient, me: Staff, text: string, classes: string[], history: Turn[]) {
  const today = todayPK();
  const r = await callAi(sb, {
    feature: "wa", maxTokens: 500, schema: INTENT_SCHEMA,
    system: `You read WhatsApp messages from ${me.name}, the ${me.role} of ${me.campusName}, a school in Pakistan, and decide what they want. Today is ${today} (${day(today)}).\n`
      + `intent: "question" for anything to look up (attendance, fees, defaulters, results, students, staff, timetable, transport, expenses; put the question, clear and complete, in "question"); `
      + `"holiday" when they say the school is closed on some day(s) (holiday_from/holiday_to as YYYY-MM-DD; "kal" is tomorrow; title like "Holiday" or the reason); `
      + `"notice" when they want a notice or message sent to parents/staff (notice_idea in their words, audience everyone/class/staff, class_name if one class); `
      + `"salary" for paying or sending salaries; "help" for hello or what can you do; "other" for anything else (then write a short polite reply in "reply").\n`
      + `send_to_parents is true when they want parents to get it on WhatsApp/SMS (for a holiday, true unless they say app only). `
      + `language is the language they wrote in: en, roman_urdu (Urdu in English letters) or urdu (Urdu script). Classes: ${classes.join(", ") || "none"}. Use null for anything not said.\n`
      + `Earlier messages are only context: a short follow-up ("aur Class 6 ki?") continues the earlier question, so write the complete question.`,
    messages: [...history.slice(-6), { role: "user", text }],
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

export type StaffResult = {
  reply: string;
  speech?: string | null;          // the words for a voice reply, when different from the text
  extras?: Extras;                 // tap buttons or a menu list (official numbers)
  pending?: PendingAction | null;
  clearPending?: boolean;
  context?: { topic: string; period: string; scope: string; lang: Lang } | null;
};
export type TurnOptions = { ctx: (NonNullable<Context> & { lang?: string | null }) | null; history: Turn[]; director: boolean };

const YES_NO = (lang: Lang) => ({ buttons: [{ id: "yes", title: t(lang, "✅ Yes", "✅ Haan", "✅ ہاں") }, { id: "no", title: t(lang, "❌ No", "❌ Nahi", "❌ نہیں") }] });
const MENU_LIST = (lang: Lang) => ({ list: { button: t(lang, "Menu", "Menu", "مینو"), rows: menuRows(lang) } });

/** One message from a staff member. `pending` is the action waiting for "haan", if any. */
export async function staffTurn(sb: SupabaseClient, me: Staff, text: string, pending: PendingAction | null, siteUrl: string, opt: TurnOptions): Promise<StaffResult> {
  const trimmed = text.trim();
  const first = me.name.split(" ")[0];
  const known = (["en", "roman_urdu", "urdu"] as string[]).includes(opt.ctx?.lang ?? "") ? (opt.ctx!.lang as Lang) : null;
  const guess = /^(q:\w+|[0-9]|yes|no)$/i.test(trimmed) && known ? known : guessLang(trimmed);
  if (pending && YES.test(trimmed)) return { reply: await runAction(sb, me, pending, siteUrl), clearPending: true };
  if (pending && NO.test(trimmed)) return { reply: t(pending.lang, "OK, cancelled. Nothing was sent.", "Theek hai, cancel kar diya. Kuch nahi bheja gaya.", "ٹھیک ہے، منسوخ کر دیا۔ کچھ نہیں بھیجا گیا۔"), clearPending: true };
  if (/^\s*(help|madad|menu|hi|hello|hey|salam|slam|assalam|aoa|0|السلام|مینو|مدد)/i.test(trimmed) && trimmed.length < 30) {
    return {
      reply: menuText(guess, first, opt.director), extras: MENU_LIST(guess),
      speech: t(guess, `Hello ${first}! Ask me about attendance, fee or staff.`, `السلام علیکم ${first}! حاضری، فیس یا اساتذہ کے بارے میں پوچھیں۔`, `السلام علیکم ${first}! حاضری، فیس یا اساتذہ کے بارے میں پوچھیں۔`),
    };
  }

  // the everyday questions: straight from the database, no AI, no cost
  const quick = await quickAnswer(sb, trimmed, opt.ctx, guess).catch(() => null);
  if (quick) return { reply: quick.text, speech: quick.speech, context: { topic: quick.topic, period: quick.period, scope: quick.scope, lang: guess } };

  const { data: cls } = await sb.from("classes").select("id, name").order("sort");
  const classes = (cls ?? []) as { id: string; name: string }[];
  const it = await readIntent(sb, me, trimmed, classes.map((c) => c.name), opt.history);
  const admin = me.role === "principal" || me.role === "owner";

  if (!it.ai) {
    // AI off or out of budget: still answer from the closest report, without actions
    const a = await askReports(sb, trimmed);
    const note = it.reason === "budget" ? t(it.lang, "(Today's AI budget is used up, so this is the closest report.)", "(Aaj ka AI budget khatam hai, is liye qareeb tareen report ka jawab hai.)") : "";
    return { reply: `${a.answer}\n\n${note}\n${siteUrl}/principal/reports`.replace(/\n{3,}/g, "\n\n").trim(), extras: MENU_LIST(it.lang) };
  }
  const lang = it.language;

  if (it.intent === "help") return { reply: menuText(lang, first, opt.director), extras: MENU_LIST(lang) };
  if (it.intent === "other") return { reply: it.reply || menuText(lang, first, opt.director), extras: it.reply ? undefined : MENU_LIST(lang) };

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
      pending: action, extras: YES_NO(lang),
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
      pending: action, extras: YES_NO(lang),
      reply: t(lang,
        `Notice for ${who}:\n\n*${action.title}*\n${action.body}\n\n${action.phones ? "It goes in the app and on WhatsApp/SMS to each family." : "It goes in the app only."}\nReply "yes" to send or "no" to cancel. To change it, say "no" and send the whole request again.`,
        `${who} ke liye notice:\n\n*${action.title}*\n${action.body}\n\n${action.phones ? "App mein bhi lage ga aur har family ko WhatsApp/SMS bhi jaye ga." : "Sirf app mein lage ga."}\n"Haan" likhein to bhej dun, "nahi" to cancel. Kuch badalna ho to "nahi" likh kar poori baat dobara bhej dein.`),
    };
  }

  // a question: the AI's clean wording may be one of the quick questions after all
  const again = it.question ? await quickAnswer(sb, it.question, opt.ctx, lang).catch(() => null) : null;
  if (again) return { reply: again.text, speech: again.speech, context: { topic: again.topic, period: again.period, scope: again.scope, lang } };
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

/** Roman Urdu text turned into short Urdu-script words for the voice reply (uses the school's AI). */
export async function spokenUrdu(sb: SupabaseClient, text: string): Promise<string | null> {
  const r = await callAi(sb, {
    feature: "wa", maxTokens: 400,
    system: "Rewrite this WhatsApp answer from a school assistant as short spoken Urdu in Urdu script, for a voice note. Keep every number and name. At most 70 words. No links, no emoji, no lists. Reply with the Urdu words only.",
    messages: [{ role: "user", text: text.slice(0, 2500) }],
  });
  return r.ok ? r.text.trim() : null;
}
