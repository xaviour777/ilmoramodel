/**
 * Every WhatsApp message that reaches the school's number comes here (from either webhook).
 * 1. Saves it once (a webhook sent twice is ignored).
 * 2. Turns a voice note into text.
 * 3. Staff get the assistant (as themselves); everyone else gets the admissions helper.
 * 4. Sends the answer back the same way and saves it.
 */
import { actAs, service } from "./session";
import { fetchAudio, sendReply, transcribe, type Inbound } from "./channel";
import { staffTurn, type PendingAction } from "./assistant";
import { admissionsTurn, plainReply, type Facts, type Turn } from "./admissions";

const PENDING_MINUTES = 30;
const PUBLIC_DAILY_LIMIT = 40;   // messages a day from one non-staff number get an answer

export async function handleInbound(inb: Inbound, siteUrl: string) {
  const db = service();
  const { data: cs } = await db.from("campus_settings").select("wa_bot_staff, wa_bot_admissions").eq("campus_id", inb.campusId).maybeSingle();
  if (!cs?.wa_bot_staff && !cs?.wa_bot_admissions) return { skipped: "off" };

  const { data: idRows } = await db.rpc("wa_identify", { p_campus: inb.campusId, p_phone: inb.from });
  const id = ((idRows ?? []) as { profile_id: string; user_id: string | null; role: string; full_name: string; who: "staff" | "parent" }[])[0] ?? null;
  const who = (id?.who ?? "public") as "staff" | "parent" | "public";
  if (who === "staff" && !cs.wa_bot_staff) return { skipped: "staff off" };
  if (who !== "staff" && !cs.wa_bot_admissions) return { skipped: "admissions off" };

  // 1. once only
  const kind = inb.audio ? "voice" : "text";
  const { error: dup } = await db.from("wa_chats").insert({
    campus_id: inb.campusId, wa_msg_id: inb.msgId, phone: inb.from, profile_id: id?.profile_id ?? null, who, direction: "in", kind, body: inb.text ?? "(voice note)",
  });
  if (dup) return { skipped: "duplicate" };
  const reply = async (text: string) => {
    await sendReply(inb.channel, inb.from, text);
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
    const { data: prof } = await sb.from("profiles").select("campus_id, campuses(name)").eq("id", id.profile_id).maybeSingle();
    if (prof?.campus_id !== inb.campusId) {
      // an owner writing to another campus's number: the app works on one campus at a time
      await reply("Aap ka account is waqt doosre campus par hai. App mein campus badal kar dobara likhein.\nYour account is on another campus right now. Switch campus in the app and write again.");
      return { ok: false, reason: "campus" };
    }
    const { data: p } = await db.from("wa_pending").select("action, created_at").eq("campus_id", inb.campusId).eq("phone", inb.from).maybeSingle();
    const pending = p && Date.now() - Date.parse(p.created_at) < PENDING_MINUTES * 60000 ? (p.action as PendingAction) : null;
    const me = { profileId: id.profile_id, role: id.role, name: id.full_name, campusId: inb.campusId, campusName: (prof?.campuses as unknown as { name: string } | null)?.name ?? "School" };
    const out = await staffTurn(sb, me, text, pending, siteUrl);
    if (out.pending) await db.from("wa_pending").upsert({ campus_id: inb.campusId, phone: inb.from, profile_id: id.profile_id, action: out.pending, created_at: new Date().toISOString() });
    else if (out.clearPending || p) await db.from("wa_pending").delete().eq("campus_id", inb.campusId).eq("phone", inb.from);
    await reply(out.reply);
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
