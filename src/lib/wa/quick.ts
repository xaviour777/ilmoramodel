/**
 * Quick answers on WhatsApp, without AI (so they cost nothing): today's fee, absent children,
 * absent staff, defaulters, expenses and a short summary. Words are read in English, Roman Urdu
 * and Urdu script. The numbers come from one database call (wa_numbers) made as the person, so
 * they see only what the app lets them see; a director sees every campus of the school.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayPK } from "@/lib/format";

export type Lang = "en" | "roman_urdu" | "urdu";
export type Topic = "summary" | "fee" | "absent" | "staff" | "defaulters" | "expenses";
export type Period = "today" | "yesterday" | "week" | "month" | "lastmonth";
export type Context = { topic: string | null; period: string | null; scope: string | null; updated_at: string } | null;

export const TOPICS: Topic[] = ["summary", "fee", "absent", "staff", "defaulters", "expenses"];

// The menu: the same order everywhere (numbers 1-6 work on every kind of WhatsApp number)
export const MENU: Record<Topic, [string, string, string]> = {
  summary: ["Today's summary", "Aaj ka khulasa", "آج کا خلاصہ"],
  fee: ["Fee received", "Fee kitni jama hui", "فیس کتنی جمع ہوئی"],
  absent: ["Absent children", "Absent bache", "غیر حاضر بچے"],
  staff: ["Absent staff", "Absent teachers", "غیر حاضر اساتذہ"],
  defaulters: ["Fee defaulters", "Fee baqi (defaulters)", "فیس بقایا"],
  expenses: ["Expenses", "Kharcha", "اخراجات"],
};

const L = (lang: Lang, en: string, ro: string, ur: string) => (lang === "en" ? en : lang === "urdu" ? ur : ro);
const n = new Intl.NumberFormat("en-IN");
const rs = (paisa: number, lang: Lang) => (lang === "urdu" ? `${n.format(Math.round(paisa / 100))} روپے` : `Rs ${n.format(Math.round(paisa / 100))}`);
const rsSpoken = (paisa: number, en: boolean) => (en ? `${n.format(Math.round(paisa / 100))} rupees` : `${n.format(Math.round(paisa / 100))} روپے`);

// ---------- reading the words ----------
const W = {
  action: /\b(bhej|bhejo|bhejna|send|notice|message|msg|paigham|paygham|elaan|announce|chutti|chhutti|holiday|band|salary|tankhwah|tankha)\b|بھیج|نوٹس|پیغام|اعلان|چھٹی|تنخواہ/i,
  cls: /\b(class|jamat|jamaat|section|grade)\b|کلاس|جماعت/i,
  defaulters: /\b(defaulters?|baqi|baaqi|baki|baaki|bakaya|bqaya|baqaya|outstanding|owe|owing|dues?|wajib|wajibat|unpaid)\b|بقایا|باقی|واجب/i,
  fee: /\b(fee|fees|fess|fis|jama|collection|collect(ed)?|wasool|wasooli|wasuli|recovery|paise|paisay|paisa|raqam|received|income|amdan|aamdan)\b|فیس|جمع|وصول|رقم|آمدن/i,
  staff: /\b(teachers?|staff|ustad|ustaad|ustani|asatiza|asatza|madam|sir|employees?|mulazim)\b|استاد|اساتذہ|اساتذا|ٹیچر|سٹاف|عملہ|ملازم/i,
  absent: /\b(absent|ghair ?hazir|gair ?hazir|ghayr ?hazir|nahi aaye|nahi aye|nahin aaye|nahi aaya|nahi aya|nahi aayi|nahi ayi|nahi aai|hazri|haziri|hazari|attendance|present|haazir|hazir)\b|غیر حاضر|حاضری|حاضر|نہیں آئے/i,
  expenses: /\b(kharcha|kharch|kharchay|kharche|expenses?|spent|spend)\b|اخراجات|خرچ/i,
  summary: /\b(khulasa|khulaasa|summary|report|brief|haal|hal|update|overview|sab kuch|kya scene)\b|خلاصہ|رپورٹ|حال/i,
  lastmonth: /\b(pichl[ae] mahin[ae]|last month|guzishta mahin[ae]|previous month)\b|پچھلے مہینے|گزشتہ مہینے/i,
  month: /\b(mahin[ae]|mahina|month|monthly)\b|مہینے|مہینہ|ماہ/i,
  week: /\b(hafte|hafta|week|weekly)\b|ہفتے|ہفتہ/i,
  yesterday: /\b(kal|yesterday|guzishta kal)\b|کل/i,
  today: /\b(aaj|aj|today|abhi)\b|آج|ابھی/i,
  all: /\b(sab|saare|sare|saray|tamam|all|har|every|total|kul)\b\s*(campus|campuses|branch|branches|school)?|سب|تمام|ہر کیمپس|کل کیمپس/i,
  more: /^\s*(aur|or|and|phir|اور)\b/i,
};

// Urdu or Roman Urdu words for common campus names
const CAMPUS_WORDS: [RegExp, RegExp][] = [
  [/boys?/i, /\b(boys?|larkon|larkay|ladkon)\b|بوائز|لڑکوں|لڑکے/i],
  [/girls?/i, /\b(girls?|larkiyon|larkiyan|ladkiyon)\b|گرلز|لڑکیوں|لڑکیاں/i],
  [/kids?|junior|montessori/i, /\b(kids?|junior|montessori|chhote|chote)\b|کڈز|جونیئر|چھوٹے/i],
];

export function guessLang(text: string): Lang {
  if (/[؀-ۿ]/.test(text)) return "urdu";
  return /\b(kya|kitne|kitni|kitna|hai|hain|aaj|kal|chutti|bache|bachay|fee|ko|ka|ki|ke|mein|bhej|do|kis|batao|bataen|hui|huay)\b/i.test(text) ? "roman_urdu" : "en";
}

export type Parsed = { topic: Topic | null; period: Period | null; all: boolean; campusHint: string | null; followUp: boolean; text: string };

export function parseQuick(raw: string): Parsed | null {
  const text = raw.trim();
  const pick = /^q:(\w+)$/.exec(text)?.[1] ?? (/^[1-6]$/.test(text) ? TOPICS[Number(text) - 1] : null);
  if (pick && (TOPICS as string[]).includes(pick)) return { topic: pick as Topic, period: null, all: false, campusHint: null, followUp: false, text };
  // "kaun chutti par hai" asks about staff on leave; any other action word goes to the AI
  const onLeave = /chh?utti (par|pe|pr)|on leave|leave (par|pe)|رخصت پر|چھٹی پر/i;
  if (text.length > 140 || W.action.test(text.replace(onLeave, "")) || W.cls.test(text)) return null;
  const topic: Topic | null = onLeave.test(text) ? "staff"
    : W.defaulters.test(text) ? "defaulters"
    : W.staff.test(text) && (W.absent.test(text) || onLeave.test(text) || /leave|rukhsat|رخصت/i.test(text) || text.split(/\s+/).length <= 4) ? "staff"
    : W.absent.test(text) ? "absent"
    : W.fee.test(text) ? "fee"
    : W.expenses.test(text) ? "expenses"
    : W.summary.test(text) ? "summary"
    : null;
  const period: Period | null = W.lastmonth.test(text) ? "lastmonth" : W.month.test(text) ? "month" : W.week.test(text) ? "week"
    : W.today.test(text) ? "today" : W.yesterday.test(text) ? "yesterday" : null;
  const all = W.all.test(text);
  const campusHint = CAMPUS_WORDS.find(([, words]) => words.test(text))?.[0].source ?? null;
  const followUp = !topic && text.length <= 60 && (!!period || all || !!campusHint || W.more.test(text));
  if (!topic && !followUp) return null;
  return { topic, period, all, campusHint, followUp, text };
}

// ---------- the numbers ----------
type Campus = {
  id: string; name: string; mine: boolean; students: number;
  att: { marked: number; present: number; absent: number; late: number; leave: number };
  sections: number; sections_marked: number; not_marked: string[]; absent_list: string[];
  staff: number; staff_marked: number; staff_absent: string[]; staff_late: string[]; staff_leave: string[];
  collected: number; receipts: number; by_mode: Record<string, number>;
  outstanding: number; owing: number; top_owing: { name: string; paisa: number }[];
  expenses: number; leave_waiting: number; enquiries: number;
};

function range(period: Period) {
  const today = todayPK();
  const d = new Date(today + "T00:00:00Z");
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const yest = iso(new Date(d.getTime() - 864e5));
  if (period === "yesterday") return { day: yest, from: yest, to: yest };
  if (period === "week") return { day: today, from: iso(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5)), to: today };
  if (period === "month") return { day: today, from: today.slice(0, 8) + "01", to: today };
  if (period === "lastmonth") {
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
    return { day: today, from: iso(first), to: iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0))) };
  }
  return { day: today, from: today, to: today };
}

const PERIOD: Record<Period, [string, string, string]> = {
  today: ["Today", "Aaj", "آج"],
  yesterday: ["Yesterday", "Kal", "کل"],
  week: ["This week", "Is hafte", "اس ہفتے"],
  month: ["This month", "Is mahine", "اس مہینے"],
  lastmonth: ["Last month", "Pichle mahine", "پچھلے مہینے"],
};

function sum(list: Campus[]): Campus {
  const add = (k: keyof Campus) => list.reduce((t, c) => t + Number(c[k] ?? 0), 0);
  const att = { marked: 0, present: 0, absent: 0, late: 0, leave: 0 };
  for (const c of list) for (const k of Object.keys(att) as (keyof typeof att)[]) att[k] += Number(c.att?.[k] ?? 0);
  const by_mode: Record<string, number> = {};
  for (const c of list) for (const [m, v] of Object.entries(c.by_mode ?? {})) by_mode[m] = (by_mode[m] ?? 0) + Number(v);
  const tag = (c: Campus, s: string) => (list.length > 1 ? `${s} – ${short(c.name)}` : s);
  return {
    id: "all", name: "", mine: false, students: add("students"), att, sections: add("sections"), sections_marked: add("sections_marked"),
    not_marked: list.flatMap((c) => c.not_marked.map((s) => tag(c, s))), absent_list: list.flatMap((c) => c.absent_list.map((s) => tag(c, s))),
    staff: add("staff"), staff_marked: add("staff_marked"),
    staff_absent: list.flatMap((c) => c.staff_absent.map((s) => tag(c, s))), staff_late: list.flatMap((c) => c.staff_late.map((s) => tag(c, s))),
    staff_leave: list.flatMap((c) => c.staff_leave.map((s) => tag(c, s))),
    collected: add("collected"), receipts: add("receipts"), by_mode, outstanding: add("outstanding"), owing: add("owing"),
    top_owing: list.flatMap((c) => c.top_owing.map((t) => ({ name: tag(c, t.name), paisa: Number(t.paisa) }))).sort((a, b) => b.paisa - a.paisa).slice(0, 5),
    expenses: add("expenses"), leave_waiting: add("leave_waiting"), enquiries: add("enquiries"),
  };
}

// "Boys Campus Allahabad" -> "Boys Campus"; short enough for one line
const short = (name: string) => name.replace(/\s*[-–,(].*$/, "").split(/\s+/).slice(0, 2).join(" ");

function pickCampuses(all: Campus[], p: Parsed, ctxScope: string | null): { list: Campus[]; scope: string } {
  if (all.length <= 1) return { list: all, scope: "mine" };
  if (p.campusHint) {
    const re = new RegExp(p.campusHint, "i");
    const hit = all.filter((c) => re.test(c.name));
    if (hit.length) return { list: hit, scope: hit.map((c) => c.id).join(",") };
  }
  // a campus named by a word that only its own name has ("Kanganpur")
  const words = (c: Campus) => c.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !["campus", "school", "college", "model", "science"].includes(w));
  const own = all.filter((c) => words(c).some((w) => all.filter((o) => words(o).includes(w)).length === 1 && p.text.toLowerCase().includes(w)));
  if (own.length) return { list: own, scope: own.map((c) => c.id).join(",") };
  if (p.all) return { list: all, scope: "all" };
  if (ctxScope && ctxScope !== "all" && ctxScope !== "mine") {
    const ids = ctxScope.split(",");
    const hit = all.filter((c) => ids.includes(c.id));
    if (hit.length && p.followUp && !p.campusHint) return { list: hit, scope: ctxScope };
  }
  return { list: all, scope: "all" };
}

export type QuickAnswer = { text: string; speech: string; topic: Topic; period: Period; scope: string };

/** A quick answer, or null when the message is not one of the quick questions. */
export async function quickAnswer(sb: SupabaseClient, raw: string, ctx: Context, lang: Lang): Promise<QuickAnswer | null> {
  const p = parseQuick(raw);
  if (!p) return null;
  const fresh = ctx && Date.now() - Date.parse(ctx.updated_at) < 60 * 60000 ? ctx : null;
  const topic = p.topic ?? ((fresh?.topic && (TOPICS as string[]).includes(fresh.topic) ? fresh.topic : null) as Topic | null);
  if (!topic) return null;
  const defaultPeriod: Period = topic === "defaulters" ? "today" : topic === "expenses" ? "month" : "today";
  const period: Period = p.period ?? (!p.topic && fresh?.period ? (fresh.period as Period) : defaultPeriod);
  const r = range(period);
  const { data, error } = await sb.rpc("wa_numbers", { p_day: r.day, p_from: r.from, p_to: r.to, p_all: true });
  if (error) return null;
  const all = (data ?? []) as Campus[];
  if (!all.length) return null;
  const { list, scope } = pickCampuses(all, p, fresh?.scope ?? null);
  const out = write(topic, period, lang, list);
  return { ...out, topic, period, scope };
}

// ---------- writing the answer (text for WhatsApp, Urdu or English words for the voice note) ----------
function write(topic: Topic, period: Period, lang: Lang, list: Campus[]) {
  const t = sum(list);
  const many = list.length > 1;
  const where = many ? L(lang, "all campuses", "sab campus", "تمام کیمپس") : short(list[0].name);
  const P = L(lang, ...PERIOD[period]);
  const en = lang === "en";
  const lines: string[] = [];
  const say: string[] = [];
  const day = period === "yesterday" ? L(lang, "Yesterday", "Kal", "کل") : L(lang, "Today", "Aaj", "آج");
  const sayDay = period === "yesterday" ? (en ? "Yesterday" : "کل") : (en ? "Today" : "آج");
  const perCampus = (f: (c: Campus) => string) => (many ? list.map((c) => `• ${short(c.name)}: ${f(c)}`) : []);
  const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

  const attLines = () => {
    if (!t.att.marked) {
      lines.push(L(lang, `${day}: attendance not marked yet (${where}).`, `${day} abhi hazri nahi lagi (${where}).`, `${day} ابھی حاضری نہیں لگی (${where})۔`));
      say.push(en ? `${sayDay}, attendance has not been marked yet.` : `${sayDay} ابھی حاضری نہیں لگی۔`);
      return;
    }
    lines.push(L(lang,
      `👦 ${day}, ${where}: ${t.att.present} of ${t.att.marked} children present (${pctOf(t.att.present, t.att.marked)}%), *${t.att.absent} absent*${t.att.leave ? `, ${t.att.leave} on leave` : ""}${t.att.late ? `, ${t.att.late} late` : ""}.`,
      `👦 ${day}, ${where}: ${t.att.marked} mein se ${t.att.present} bache haazir (${pctOf(t.att.present, t.att.marked)}%), *${t.att.absent} absent*${t.att.leave ? `, ${t.att.leave} chutti par` : ""}${t.att.late ? `, ${t.att.late} late` : ""}.`,
      `👦 ${day}، ${where}: ${t.att.marked} میں سے ${t.att.present} بچے حاضر (${pctOf(t.att.present, t.att.marked)}%)، *${t.att.absent} غیر حاضر*${t.att.leave ? `، ${t.att.leave} رخصت پر` : ""}${t.att.late ? `، ${t.att.late} دیر سے` : ""}۔`));
    say.push(en ? `${sayDay}, ${t.att.present} of ${t.att.marked} children are present and ${t.att.absent} are absent.`
      : `${sayDay} ${t.att.marked} میں سے ${t.att.present} بچے حاضر ہیں اور ${t.att.absent} غیر حاضر ہیں۔`);
  };
  const notMarked = () => {
    if (!t.not_marked.length) return;
    lines.push(L(lang, `⚠️ Attendance not marked: ${t.not_marked.join(", ")}`, `⚠️ In ki hazri nahi lagi: ${t.not_marked.join(", ")}`, `⚠️ ان کی حاضری نہیں لگی: ${t.not_marked.join("، ")}`));
    say.push(en ? `${t.not_marked.length} sections have not marked attendance.` : `${t.not_marked.length} سیکشنز کی حاضری ابھی نہیں لگی۔`);
  };
  const staffLines = () => {
    const away = t.staff_absent.length, lv = t.staff_leave.length;
    if (!t.staff_marked && !lv) {
      lines.push(L(lang, `👩‍🏫 Staff attendance not marked ${day.toLowerCase()} (${t.staff} staff).`, `👩‍🏫 ${day} staff ki hazri nahi lagi (${t.staff} staff).`, `👩‍🏫 ${day} عملے کی حاضری نہیں لگی (${t.staff} افراد)۔`));
      say.push(en ? "Staff attendance has not been marked." : "عملے کی حاضری ابھی نہیں لگی۔");
      return;
    }
    lines.push(L(lang,
      `👩‍🏫 Staff absent: ${away}${away ? ` (${t.staff_absent.join(", ")})` : ""}${lv ? `\n🏖️ On leave: ${t.staff_leave.join(", ")}` : ""}${t.staff_late.length ? `\n⏰ Late: ${t.staff_late.join(", ")}` : ""}`,
      `👩‍🏫 Staff absent: ${away}${away ? ` (${t.staff_absent.join(", ")})` : ""}${lv ? `\n🏖️ Chutti par: ${t.staff_leave.join(", ")}` : ""}${t.staff_late.length ? `\n⏰ Late aaye: ${t.staff_late.join(", ")}` : ""}`,
      `👩‍🏫 غیر حاضر عملہ: ${away}${away ? ` (${t.staff_absent.join("، ")})` : ""}${lv ? `\n🏖️ رخصت پر: ${t.staff_leave.join("، ")}` : ""}${t.staff_late.length ? `\n⏰ دیر سے: ${t.staff_late.join("، ")}` : ""}`));
    say.push(en ? `${away ? `${away} staff are absent: ${t.staff_absent.slice(0, 5).join(", ")}.` : "No staff member is absent."}${lv ? ` ${lv} on leave.` : ""}`
      : `${away ? `${away} اساتذہ غیر حاضر ہیں: ${t.staff_absent.slice(0, 5).join("، ")}۔` : "کوئی استاد غیر حاضر نہیں۔"}${lv ? ` ${lv} رخصت پر ہیں۔` : ""}`);
  };
  const feeLines = () => {
    const modes = Object.entries(t.by_mode).sort((a, b) => b[1] - a[1]).map(([m, v]) => `${m === "cash" ? L(lang, "Cash", "Cash", "نقد") : m[0].toUpperCase() + m.slice(1)} ${rs(v, lang)}`).join(", ");
    lines.push(L(lang,
      `💰 ${P}, ${where}: *${rs(t.collected, lang)}* fee received (${t.receipts} receipts)${modes ? `\n${modes}` : ""}`,
      `💰 ${P}, ${where}: *${rs(t.collected, lang)}* fee jama hui (${t.receipts} raseedein)${modes ? `\n${modes}` : ""}`,
      `💰 ${P}، ${where}: *${rs(t.collected, lang)}* فیس جمع ہوئی (${t.receipts} رسیدیں)${modes ? `\n${modes}` : ""}`));
    say.push(en ? `${PERIOD[period][0]}, ${rsSpoken(t.collected, true)} fee was received in ${t.receipts} receipts.`
      : `${PERIOD[period][2]} ${rsSpoken(t.collected, false)} فیس جمع ہوئی، ${t.receipts} رسیدیں۔`);
  };
  const owingLines = (top: boolean) => {
    lines.push(L(lang,
      `📌 Fee still owed: *${rs(t.outstanding, lang)}* by ${t.owing} families`,
      `📌 Fee baqi: *${rs(t.outstanding, lang)}*, ${t.owing} families ki taraf`,
      `📌 فیس بقایا: *${rs(t.outstanding, lang)}*، ${t.owing} فیملیز کی طرف`));
    if (top && t.top_owing.length) lines.push(L(lang, "Highest:", "Sab se zyada:", "سب سے زیادہ:"), ...t.top_owing.map((x, i) => `${i + 1}. ${x.name}: ${rs(x.paisa, lang)}`));
    say.push(en ? `${rsSpoken(t.outstanding, true)} fee is still owed by ${t.owing} families.` : `${t.owing} فیملیز کی طرف ${rsSpoken(t.outstanding, false)} فیس بقایا ہے۔`);
  };

  if (topic === "absent") {
    attLines();
    lines.push(...perCampus((c) => (c.att.marked ? `${c.att.absent} absent / ${c.att.marked}` : L(lang, "not marked", "hazri nahi lagi", "حاضری نہیں لگی"))));
    if (t.absent_list.length) lines.push(L(lang, "Absent:", "Absent bache:", "غیر حاضر بچے:"), ...t.absent_list.slice(0, 15).map((s) => `• ${s}`));
    if (t.att.absent > t.absent_list.length && t.absent_list.length) lines.push(L(lang, `…and ${t.att.absent - t.absent_list.length} more`, `…aur ${t.att.absent - t.absent_list.length} mazeed`, `…اور ${t.att.absent - t.absent_list.length} مزید`));
    notMarked();
  } else if (topic === "staff") {
    staffLines();
    lines.push(...perCampus((c) => `${c.staff_absent.length} absent, ${c.staff_leave.length} ${L(lang, "on leave", "chutti", "رخصت")}`));
    if (t.leave_waiting) lines.push(L(lang, `📝 Leave requests waiting: ${t.leave_waiting}`, `📝 Chutti ki darkhwastein baqi: ${t.leave_waiting}`, `📝 رخصت کی درخواستیں باقی: ${t.leave_waiting}`));
  } else if (topic === "fee") {
    feeLines();
    lines.push(...perCampus((c) => rs(c.collected, lang)));
    owingLines(false);
  } else if (topic === "defaulters") {
    owingLines(true);
    lines.push(...perCampus((c) => `${rs(c.outstanding, lang)} (${c.owing})`));
  } else if (topic === "expenses") {
    lines.push(L(lang, `🧾 ${P}, ${where}: expenses *${rs(t.expenses, lang)}*, fee received ${rs(t.collected, lang)}`,
      `🧾 ${P}, ${where}: kharcha *${rs(t.expenses, lang)}*, fee aayi ${rs(t.collected, lang)}`,
      `🧾 ${P}، ${where}: اخراجات *${rs(t.expenses, lang)}*، فیس آئی ${rs(t.collected, lang)}`));
    lines.push(...perCampus((c) => rs(c.expenses, lang)));
    say.push(en ? `${PERIOD[period][0]}, expenses were ${rsSpoken(t.expenses, true)} and fee received was ${rsSpoken(t.collected, true)}.`
      : `${PERIOD[period][2]} ${rsSpoken(t.expenses, false)} خرچ ہوئے اور ${rsSpoken(t.collected, false)} فیس آئی۔`);
  } else {
    lines.push(L(lang, `📊 *${P} – ${where}*`, `📊 *${P} ka khulasa – ${where}*`, `📊 *${P} کا خلاصہ – ${where}*`));
    attLines();
    staffLines();
    feeLines();
    owingLines(false);
    if (t.expenses) lines.push(L(lang, `🧾 Expenses: ${rs(t.expenses, lang)}`, `🧾 Kharcha: ${rs(t.expenses, lang)}`, `🧾 اخراجات: ${rs(t.expenses, lang)}`));
    if (t.leave_waiting) lines.push(L(lang, `📝 Leave requests waiting: ${t.leave_waiting}`, `📝 Chutti ki darkhwastein: ${t.leave_waiting}`, `📝 رخصت کی درخواستیں: ${t.leave_waiting}`));
    if (t.enquiries) lines.push(L(lang, `🆕 Admission enquiries: ${t.enquiries}`, `🆕 Admission enquiries: ${t.enquiries}`, `🆕 داخلے کی معلومات: ${t.enquiries}`));
    lines.push(...perCampus((c) => `${c.att.marked ? `${pctOf(c.att.present, c.att.marked)}% ${L(lang, "present", "haazir", "حاضر")}` : L(lang, "no attendance", "hazri nahi", "حاضری نہیں")}, ${rs(c.collected, lang)}`));
    notMarked();
  }
  if (many && topic !== "summary") lines.unshift(L(lang, `*${where}*`, `*${where}*`, `*${where}*`));
  return { text: lines.filter(Boolean).join("\n"), speech: say.join(" ") };
}

/** The menu as text, with numbers that work on every kind of WhatsApp number. */
export function menuText(lang: Lang, name: string, director: boolean) {
  const i = lang === "en" ? 0 : lang === "urdu" ? 2 : 1;
  const head = L(lang,
    `Hello ${name}! I'm Prinqo. Ask by text or voice note, or send a number:`,
    `Assalam o alaikum ${name}! Main Prinqo hoon. Likh kar ya voice note mein poochein, ya number bhejein:`,
    `السلام علیکم ${name}! میں Prinqo ہوں۔ لکھ کر یا وائس نوٹ میں پوچھیں، یا نمبر بھیجیں:`);
  const items = TOPICS.map((k, j) => `${j + 1}. ${MENU[k][i]}`);
  const tail = L(lang,
    `You can also say: "this month's fee", "yesterday's absent"${director ? `, "Girls campus fee", "all campuses"` : ""}, "tomorrow is a holiday", "send parents a notice about PTM". I do holidays and notices only after you say "yes".`,
    `Aap yeh bhi keh sakte hain: "is mahine ki fee", "kal kitne absent the"${director ? `, "Girls campus ki fee", "sab campus"` : ""}, "kal chutti hai", "parents ko PTM ka notice bhej do". Chutti aur notice sirf aap ke "haan" ke baad.`,
    `آپ یہ بھی کہہ سکتے ہیں: "اس مہینے کی فیس"، "کل کتنے غیر حاضر تھے"${director ? `، "گرلز کیمپس کی فیس"، "سب کیمپس"` : ""}، "کل چھٹی ہے"۔ چھٹی اور نوٹس صرف آپ کے "ہاں" کے بعد۔`);
  return `${head}\n${items.join("\n")}\n\n${tail}`;
}

export const menuRows = (lang: Lang) => TOPICS.map((k) => ({ id: `q:${k}`, title: MENU[k][lang === "en" ? 0 : lang === "urdu" ? 2 : 1].slice(0, 24) }));
