import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { WaTabs } from "@/components/wa-tabs";
import { showPhone } from "@/lib/messages";
import { aiStatus } from "@/lib/ai";
import { evoReady } from "@/lib/evolution";
import QRCode from "qrcode";
import { hookKey, transcribeReady } from "@/lib/wa/channel";
import { ttsReady } from "@/lib/wa/voice";
import { serviceReady, siteOrigin } from "@/lib/wa/session";
import { connectNumbers, saveAssistant } from "./actions";

const WHO: Record<string, [string, string]> = { staff: ["Staff", "pill-blue"], parent: ["Parent", "pill-green"], public: ["New parent", "pill-orange"] };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// Prinqo AI on WhatsApp: staff ask questions and give instructions by text or voice; new parents
// get the admissions helper. Settings, how to connect, and the latest conversations.
export default async function Assistant({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const sb = await createClient();
  const [{ data: s }, { data: nums }, { data: chats }, ai, origin, { data: mine }, { count: staffMsgs }] = await Promise.all([
    sb.from("campus_settings").select("wa_bot_staff, wa_bot_admissions, wa_bot_voice, wa_bot_info, whatsapp_phone_number_id, whatsapp_display_number").eq("campus_id", me.campus_id).maybeSingle(),
    sb.from("wa_numbers").select("label, phone, status").order("created_at"),
    sb.from("wa_chats").select("id, phone, who, direction, kind, body, created_at, profiles(full_name)").order("created_at", { ascending: false }).limit(40),
    aiStatus(sb),
    siteOrigin(),
    sb.from("profiles").select("phone").eq("id", me.id).maybeSingle(),
    sb.from("wa_chats").select("id", { count: "exact", head: true }).eq("who", "staff").eq("direction", "in"),
  ]);
  const ready = serviceReady();
  const connected = (nums ?? []).filter((n) => n.status === "connected");
  const voice = transcribeReady(ai?.provider === "openai");
  const talk = ttsReady();
  // the school's number, for the "scan and say hi" code
  const schoolNo = (s?.whatsapp_display_number ?? connected[0]?.phone ?? "").replace(/\D/g, "").replace(/^0(3\d{9})$/, "92$1");
  const chatLink = schoolNo ? `https://wa.me/${schoolNo}?text=${encodeURIComponent("Menu")}` : "";
  const qr = chatLink ? await QRCode.toDataURL(chatLink, { margin: 1, width: 180 }) : "";
  const steps: [boolean, string, string][] = [
    [!!(s?.whatsapp_phone_number_id || connected.length), "School WhatsApp number connected", "Settings → WhatsApp"],
    [!!s?.wa_bot_staff, "“Principal, owner and accountant” switched on", "tick it below and Save"],
    [!!mine?.phone, "Your mobile number is on your profile", "My profile → mobile"],
    [voice, "Voice notes: Prinqo can listen", "free Groq key (GROQ_API_KEY) in Vercel"],
    [talk, "Voice replies in Urdu", "free Azure Speech key (AZURE_SPEECH_KEY + AZURE_SPEECH_REGION) in Vercel"],
    [(staffMsgs ?? 0) > 0, "First message received", "scan the code and send “Menu”"],
  ];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><div className="kick">Messages</div><h1 className="h1">Prinqo assistant</h1><p className="muted text-base">Ask Prinqo about your school on WhatsApp, by text or voice note.</p></div>
        <WaTabs current="assistant" />
      </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">{sp.saved.startsWith("numbers-") ? `Connected ${sp.saved.slice(8)} number(s). Send “hi” from your own phone to test.` : "Saved."}</div>}
      {!ai?.ready && <div className="notice-bad">AI is off. Turn it on in Settings → AI so Prinqo can understand messages. Without AI it only answers from the closest report.</div>}
      <section className="card flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1.5 text-sm font-bold">
          <h2 className="h2">Ready in one minute</h2>
          {steps.map(([ok, label, how]) => (
            <div key={label} className="flex items-start gap-2"><span aria-hidden>{ok ? "✅" : "⬜"}</span><span>{label}{!ok && <span className="muted"> – {how}</span>}</span></div>
          ))}
          <p className="muted mt-1">Then ask anything: “aaj fee kitni jama hui”, “kitne bache absent hain”, or send a voice note. Everyday questions are answered straight from your data, free, without AI.</p>
        </div>
        {qr && (
          <a href={chatLink} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 text-center text-xs font-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Scan to message Prinqo on WhatsApp" width={150} height={150} className="rounded-xl" />
            Scan with your phone, or tap
          </a>
        )}
      </section>
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <form action={saveAssistant} className="card flex flex-col gap-3">
          <h2 className="h2">Who Prinqo answers</h2>
          <label className="flex items-start gap-2.5 text-sm font-extrabold"><input type="checkbox" name="wa_bot_staff" defaultChecked={s?.wa_bot_staff ?? false} className="mt-0.5 h-5 w-5" />
            <span>Principal, owner and accountant<span className="muted block font-bold">From the mobile number saved on their profile. They see only what the app lets them see. Holidays, notices and messages to parents are done only after they reply “haan”.</span></span></label>
          <label className="flex items-start gap-2.5 text-sm font-extrabold"><input type="checkbox" name="wa_bot_voice" defaultChecked={s?.wa_bot_voice ?? true} className="mt-0.5 h-5 w-5" />
            <span>Answer a voice note with a voice note<span className="muted block font-bold">In Urdu (or English if they spoke English), plus the same answer as text. Uses the free Azure minutes; when they run out, Prinqo answers in text.</span></span></label>
          <label className="flex items-start gap-2.5 text-sm font-extrabold"><input type="checkbox" name="wa_bot_admissions" defaultChecked={s?.wa_bot_admissions ?? false} className="mt-0.5 h-5 w-5" />
            <span>New parents (admissions)<span className="muted block font-bold">Answers from the text below, your classes and fee structure. Saves their name, child and class in Admissions. Never shares any student&apos;s data.</span></span></label>
          <label className="field">What Prinqo may tell new parents
            <textarea className="input" name="wa_bot_info" rows={7} defaultValue={s?.wa_bot_info ?? ""} placeholder={"Timings: 8:00 am to 1:30 pm, Mon–Sat\nAdmission test: English, Urdu, Maths\nAddress: Main Road, near ... \nOffice: 0300 1234567\nVan service on most routes"} />
          </label>
          <button className="btn self-start" type="submit">Save</button>
        </form>
        <div className="flex flex-col gap-5">
          <section className="card flex flex-col gap-2 text-sm font-bold">
            <h2 className="h2">Connect WhatsApp</h2>
            {!ready && <div className="notice-bad">Add SUPABASE_SERVICE_ROLE_KEY in Vercel first (the same key the morning brief uses).</div>}
            <p><b>QR-linked numbers</b> ({connected.length} connected{connected.length ? `: ${connected.map((n) => n.phone ? showPhone(n.phone) : n.label).join(", ")}` : ""}). Staff and parents message one of these numbers.</p>
            <form action={connectNumbers}><button className="btn-ghost" type="submit" disabled={!evoReady() || !connected.length}>Connect my numbers to Prinqo</button></form>
            <p className="mt-2"><b>Official WhatsApp Business number</b> {s?.whatsapp_phone_number_id ? "(set up in Settings)" : "(not set up)"}. In Meta’s app dashboard → WhatsApp → Configuration, use:</p>
            <div className="rounded-xl p-2 font-mono text-xs break-all" style={{ background: "var(--blue-soft)" }}>Callback URL: {origin}/api/wa/meta<br />Verify token: {ready ? hookKey() : "(needs the server key)"}<br />Webhook field: messages</div>
            <p className="muted mt-2">Voice notes: {voice ? "Prinqo can listen." : "add the free GROQ_API_KEY in Vercel (or an OpenAI key in Settings → AI). Until then Prinqo asks people to type."} Voice replies: {talk ? "on (Urdu voice)." : "add the free AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in Vercel."}</p>
          </section>
        </div>
      </div>
      <section className="card flex flex-col gap-2">
        <h2 className="h2">Latest conversations</h2>
        {!(chats ?? []).length && <p className="muted">Nothing yet.</p>}
        {(chats ?? []).map((c) => (
          <div key={c.id} className={`flex gap-2 rounded-xl p-2 text-sm ${c.direction === "out" ? "ml-8" : "mr-8"}`} style={{ background: c.direction === "out" ? "var(--blue-soft)" : "#f3f4f6" }}>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-black">
                {c.direction === "in" ? <><span className={`pill ${WHO[c.who]?.[1]}`}>{WHO[c.who]?.[0]}</span>{(c.profiles as unknown as { full_name: string } | null)?.full_name ?? showPhone(c.phone)}</> : "Prinqo"}
                <span className="muted">{when(c.created_at)}</span>
              </div>
              <div className="whitespace-pre-wrap font-bold">{c.body}</div>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
