/**
 * Every WhatsApp message that reaches the school's number comes here (from either webhook).
 * 1. Saves it once (a webhook sent twice is ignored).
 * 2. Turns a voice note into text.
 * 3. Staff get the assistant (as themselves); everyone else gets the admissions helper.
 * 4. Sends the answer back the same way and saves it.
 */
import { actAs, service } from "./session";
import { fetchAudio, markReadTyping, sendReply, sendVoice, transcribe, type Extras, type Inbound } from "./channel";
import { spokenUrdu, staffTurn, type PendingAction, type Turn as StaffTurn } from "./assistant";
import { guessLang } from "./quick";
import { speak, ttsReady } from "./voice";
import { admissionsTurn, plainReply, type Facts, type Turn } from "./admissions";

const PENDING_MINUTES = 30;
const PUBLIC_DAILY_LIMIT = 40;   // messages a day from one non-staff number get an answer

export async function handleInbound(inb: Inbound, siteUrl: string) {
  // blue ticks and "typing…" at once, so the person knows Prinqo is on it
  void markReadTyping(inb.channel, inb.msgId);
  const db = service();
  type Who = { profile_id: string; user_id: string | null; role: string; full_name: string; who: "staff" | "parent" };
  const identify = async (campus: string) => (((await db.rpc("wa_identify", { p_campus: campus, p_phone: inb.from })).data ?? []) as Who[])[0] ?? null;
  let id = await identify(inb.campusId);
  // one number shared by several campuses (the owner copied it to every campus): answer from the
  // campus of the person writing
  for (const c of inb.otherCampusIds ?? []) {
    if (id?.who === "staff") break;
    const other = await identify(c);
    if (other?.who === "staff" || (!id && other)) { id = other; inb = { ...inb, campusId: c }; }
  }
  const { data: cs } = await db.from("campus_settings").select("wa_bot_staff, wa_bot_admissions, wa_bot_voice").eq("campus_id", inb.campusId).maybeSingle();
  if (!cs?.wa_bot_staff && !cs?.wa_bot_admissions) return { skipped: "off" };
  const who = (id?.who ?? "public") as "staff" | "parent" | "public";
  if (who === "staff" && !cs.wa_bot_staff) return { skipped: "staff off" };
  if (who !== "staff" && !cs.wa_bot_admissions) return { skipped: "admissions off" };

  // 1. once only
  const kind = inb.audio ? "voice" : "text";
  const { error: dup } = await db.from("wa_chats").insert({
    campus_id: inb.campusId, wa_msg_id: inb.msgId, phone: inb.from, profile_id: id?.profile_id ?? null, who, direction: "in", kind, body: inb.text ?? "(voice note)",
  });
  if (dup) return { skipped: "duplicate" };
  const reply = async (text: string, extras?: Extras) => {
    await sendReply(inb.channel, inb.from, text, extras);
    await db.from("wa_chats").insert({ campus_id: inb.campusId, phone: inb.from, profile_id: id?.profile_id ?? null, who, direction: "out", body: text.slice(0, 4000) });
  };

  if (who !== "staff") {
    const since = new Date(Date.now() - 86400000).toISOString();
    const { count } = await db.from("wa_chats").select("id", { count: "exact", head: true }).eq("campus_id", inb.campusId).eq("phone", inb.from).eq("direction", "in").gte("created_at", since);
    if ((count ?? 0) > PUBLIC_DAILY_LIMIT) return { skipped: "limit" };
  }

  // 2. voice note to text
  let text = (inb.text ?? "").trim();
  if (inb.audio) {
    const { data: k } = await db.from("ai_keys").select("api_key").eq("campus_id", inb.campusId).eq("provider", "openai").maybeSingle();
    const audio = await fetchAudio(inb).catch(() => null);
    const heard = audio ? await transcribe(audio, k?.api_key ?? null).catch(() => null) : null;
    if (!heard) {
      await reply("Maazrat, voice note samajh nahi aaya. Baraye meharbani likh kar bhej dein.\nSorry, I couldn't understand the voice note. Please type it.");
      return { ok: false, reason: "voice" };
    }
    text = heard;
    await db.from("wa_chats").update({ body: `🎤 ${heard}`.slice(0, 4000) }).eq("wa_msg_id", inb.msgId);
  }
  if (!text) return { skipped: "empty" };

  // 3a. staff: the assistant, signed in as them
  if (who === "staff" && id?.user_id) {
    const sb = await actAs(id.user_id);
    const { data: prof } = await sb.from("profiles").select("campus_id, campuses(name, school_id, schools(owner_is_principal))").eq("id", id.profile_id).maybeSingle();
    const camp = prof?.campuses as unknown as { name: string; school_id: string; schools: { owner_is_principal: boolean } | null } | null;
    const director = id.role === "owner" || (id.role === "principal" && !!camp?.schools?.owner_is_principal);
    if (prof?.campus_id !== inb.campusId && !director) {
      await reply("Aap ka account is waqt doosre campus par hai. App mein campus badal kar dobara likhein.\nYour account is on another campus right now. Switch campus in the app and write again.");
      return { ok: false, reason: "campus" };
    }
    // a director writing to any campus number: numbers cover every campus; holidays and notices go
    // to the campus their app is on now (named in the "haan" question)
    const home = prof?.campus_id ?? inb.campusId;
    const [{ data: p }, { data: ctx }, { data: hist }] = await Promise.all([
      db.from("wa_pending").select("action, created_at").eq("campus_id", inb.campusId).eq("phone", inb.from).maybeSingle(),
      db.from("wa_context").select("topic, period, scope, lang, updated_at").eq("campus_id", inb.campusId).eq("phone", inb.from).maybeSingle(),
      db.from("wa_chats").select("direction, body").eq("campus_id", inb.campusId).eq("phone", inb.from).gte("created_at", new Date(Date.now() - 3 * 3600000).toISOString()).order("created_at", { ascending: false }).limit(9),
    ]);
    const history: StaffTurn[] = ((hist ?? []) as { direction: string; body: string }[]).slice(1).reverse()
      .map((h) => ({ role: h.direction === "in" ? "user" as const : "assistant" as const, text: h.body.replace(/^🎤 /, "").slice(0, 600) }));
    while (history.length && history[0].role === "assistant") history.shift();
    const pending = p && Date.now() - Date.parse(p.created_at) < PENDING_MINUTES * 60000 ? (p.action as PendingAction) : null;
    const me = { profileId: id.profile_id, role: id.role, name: id.full_name, campusId: home, campusName: camp?.name ?? "School" };
    const out = await staffTurn(sb, me, text, pending, siteUrl, { ctx: (ctx as never) ?? null, history, director });
    if (out.pending) await db.from("wa_pending").upsert({ campus_id: inb.campusId, phone: inb.from, profile_id: id.profile_id, action: out.pending, created_at: new Date().toISOString() });
    else if (out.clearPending || p) await db.from("wa_pending").delete().eq("campus_id", inb.campusId).eq("phone", inb.from);
    if (out.context) await db.from("wa_context").upsert({ campus_id: inb.campusId, phone: inb.from, ...out.context, updated_at: new Date().toISOString() });

    // a voice note gets a voice reply back (free Gemini or Azure), then the same answer as text
    if (inb.audio && cs.wa_bot_voice !== false && ttsReady()) {
      const english = (out.context?.lang ?? guessLang(text)) === "en";
      let words = out.speech ?? null;
      if (!words) words = english || /[؀-ۿ]/.test(out.reply) ? out.reply : await spokenUrdu(sb, out.reply).catch(() => null);
      const audio = words ? await speak(words, english).catch(() => null) : null;
      if (audio) await sendVoice(inb.channel, inb.from, audio).catch((e) => console.error("wa voice", e));
    }
    await reply(out.reply, out.extras);
    return { ok: true, who };
  }

  // 3b. everyone else: the admissions helper
  const { data: f } = await db.rpc("wa_school_facts", { p_campus: inb.campusId });
  const facts = f as Facts;
  const { data: hist } = await db.from("wa_chats").select("direction, body").eq("campus_id", inb.campusId).eq("phone", inb.from).order("created_at", { ascending: false }).limit(11);
  const turns: Turn[] = ((hist ?? []) as { direction: string; body: string }[]).slice(1).reverse().map((h) => ({ role: h.direction === "in" ? "user" : "assistant", text: h.body.replace(/^🎤 /, "") }));
  while (turns.length && turns[0].role === "assistant") turns.shift();
  const { data: boss } = await db.from("profiles").select("user_id").eq("campus_id", inb.campusId).in("role", ["principal", "owner"]).eq("is_active", true).not("user_id", "is", null).order("role", { ascending: false }).limit(1).maybeSingle();
  let answer = { reply: plainReply(facts, who === "parent"), lead: null as null | { guardian_name: string | null; child_name: string | null; class_name: string | null; note: string | null } };
  if (boss?.user_id) {
    try { answer = await admissionsTurn(await actAs(boss.user_id), facts, turns, text, who === "parent"); } catch { /* keep the plain reply */ }
  }
  if (who === "public") {
    const l = answer.lead;
    await db.rpc("wa_save_enquiry", {
      p_campus: inb.campusId, p_phone: inb.from, p_guardian: l?.guardian_name ?? inb.name ?? "", p_child: l?.child_name ?? "",
      p_class: l?.class_name ?? "", p_note: l?.note ?? (turns.length ? "" : text.slice(0, 300)),
    });
  }
  await reply(answer.reply);
  return { ok: true, who };
}
