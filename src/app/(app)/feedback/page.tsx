import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { shortDate } from "@/lib/format";
import { sendFeedback } from "./actions";

const STATUS: Record<string, [string, string]> = { open: ["Received", "pill-orange"], in_progress: ["Working on it", "pill-blue"], resolved: ["Resolved", "pill-green"] };

// Complaints & suggestions straight to the principal.
export default async function Feedback({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("parent", "student", "teacher", "accountant");
  const sp = await searchParams;
  const sb = await createClient();
  const { data } = await sb.from("feedback").select("id, kind, topic, body, status, reply, created_at, anonymous").order("created_at", { ascending: false });
  return (
    <>
      <div>
        <div className="kick">Feedback</div><h1 className="h1">Complaints &amp; suggestions</h1>
        <p className="muted text-base">Goes straight to the principal. You can keep your name hidden, and the reply appears on this page.</p>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          {([["1. Write it", "Pick the type and write in simple words.", "#F97316"], ["2. Send it", "It reaches the principal straight away.", "#2563EB"], ["3. See the reply", "The school answer shows under Sent by me.", "#16A34A"]] as [string, string, string][]).map(([h, d, c]) => (
            <div key={h} className="rounded-[14px] border-2 bg-white p-3.5" style={{ borderColor: c, borderTopWidth: 6 }}><div className="text-[16px] font-black">{h}</div><div className="muted mt-0.5 text-[14px]">{d}</div></div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <form action={sendFeedback} className="card xl:w-[420px]" style={{ borderTop: "6px solid #F97316" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>Write to the principal</h2>
          {sp.saved && <div className="notice-ok">Sent. You will see the reply here.</div>}
          {sp.error && <div className="notice-bad">{sp.error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="field">Type<select className="input" name="kind"><option value="complaint">Complaint</option><option value="suggestion">Suggestion</option><option value="praise">Praise</option></select></label>
            <label className="field">About<select className="input" name="topic">{["teaching", "fees", "transport", "safety", "facilities", "other"].map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          </div>
          <label className="field">Message<textarea className="input min-h-28 py-2" name="body" required minLength={3} maxLength={2000} /></label>
          <label className="flex items-center gap-2.5 text-[16px] font-extrabold"><input type="checkbox" name="anonymous" className="h-6 w-6" /> Hide my name</label><p className="muted text-[14px]">With this on, the principal sees the message but not who sent it.</p>
          <button className="btn" type="submit">Send to the principal</button>
        </form>
        <section className="card flex-1" style={{ borderTop: "6px solid #2563EB" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>Sent by me</h2><p className="muted mt-1 text-[15px]">Newest first. The school reply shows under your message.</p>
          {(data ?? []).length === 0 && <p className="muted">Nothing yet.</p>}
          {(data ?? []).map((r) => (
            <div key={r.id} className="row-box flex-col items-stretch">
              <div className="flex items-center gap-2"><span className="tagx">{r.kind} · {r.topic}</span><span className="muted text-xs">{shortDate(r.created_at)}{r.anonymous ? " · name hidden" : ""}</span><span className={`pill ${STATUS[r.status][1]} ml-auto`}>{STATUS[r.status][0]}</span></div>
              <p className="text-[16px] font-bold">{r.body}</p>
              {r.reply && <p className="rounded-[12px] border-2 border-[#16A34A] p-3 text-[15px]"><b>School reply:</b> {r.reply}</p>}
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
