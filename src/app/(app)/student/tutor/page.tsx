import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { getLearningAi } from "@/lib/ai";
import { shortDate, todayPK } from "@/lib/format";
import { DAILY_MESSAGE_LIMIT, messagesToday } from "@/lib/tutor/tutor";
import { loadSession, myKids, sessionsFor, tutorToday } from "@/lib/tutor/data";
import { sendTutorMessage, startTutor, submitPractice } from "./actions";

type Search = { child?: string; session?: string; error?: string };

export default async function TutorPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("student", "parent");
  const sp = await searchParams;
  const supabase = await createClient();
  const kids = await myKids(me);
  const kid = kids.find((k) => k.id === sp.child) ?? kids[0];
  if (!kid) return <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>Your account is not linked to a student record yet. Please ask the school office.</div>;

  const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const [{ data: homework }, sessions, open] = await Promise.all([
    kid.section_id
      ? supabase.from("homework").select("id, title, instructions, due_on, subjects(name)").eq("section_id", kid.section_id).gte("due_on", since).order("due_on", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
    sessionsFor(kid.id, 7),
    sp.session ? loadSession(sp.session) : Promise.resolve(null),
  ]);
  const session = open && open.student_id === kid.id ? open : null;
  const used = messagesToday(sessions, tutorToday());
  const demo = (await getLearningAi(supabase)).name === "demo";
  const tasks = (homework ?? []) as unknown as { id: string; title: string; instructions: string | null; due_on: string; subjects: { name: string } | null }[];

  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #0284C7" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#0284C7" }} aria-hidden="true">🤖</span><span className="text-base font-black uppercase tracking-widest">Student</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Homework Tutor</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Tap Explain on any question you do not understand. First a hint, then the steps, and the full method after two tries.</p>
      </div>
      {kids.length > 1 && (
        <div className="flex flex-wrap gap-2">{kids.map((k) => (
          <Link key={k.id} href={`/student/tutor?child=${k.id}`} className="flex min-h-12 items-center rounded-full border-2 border-[#CBD5E1] bg-white px-5 text-base font-black text-[#14213D]" aria-current={k.id === kid.id ? "page" : undefined}>{k.full_name}</Link>
        ))}</div>
      )}
      {sp.error && <div className="notice-bad rounded-2xl p-4 text-base font-bold">{sp.error}</div>}
      {demo && <div className="notice-warn rounded-2xl p-4 text-base font-bold">Demo tutor: it gives general hints until the real AI key is added.</div>}

      {session ? (
        <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#2563EB]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-2xl font-black text-[#14213D]">{session.subject_name} · {session.topic}</h2>
            <Link href={`/student/tutor?child=${kid.id}`} className="flex min-h-12 items-center rounded-full bg-[#475569] px-5 text-base font-black text-white">All homework</Link>
          </div>
          <div className="flex flex-col gap-2">
            {session.messages.map((m, i) => (
              <div key={i} className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-base font-semibold ${m.role === "student" ? "self-end" : "self-start"}`}
                style={m.role === "student" ? { background: "#2563EB", color: "#FFFFFF" } : { background: "#0F766E", color: "#FFFFFF" }}>
                {m.text}
              </div>
            ))}
          </div>
          {session.stage === "PRACTICE" && session.practice ? (
            <form action={submitPractice} className="flex flex-col gap-3">
              <input type="hidden" name="session_id" value={session.id} />
              {session.practice.map((p, i) => (
                <fieldset key={p.id} className="rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                  <legend className="px-1 font-extrabold">{i + 1}. {p.question}</legend>
                  <div className="flex flex-wrap gap-3">
                    {p.options.map((o) => (
                      <label key={o} className="flex items-center gap-2"><input type="radio" name={`p_${p.id}`} value={o} required className="h-5 w-5" /> {o}</label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <button className="btn min-h-14 px-6 text-base font-black self-end" type="submit">Check my answers</button>
            </form>
          ) : session.stage === "DONE" ? (
            <p className="text-base font-semibold text-[#475569]">This homework is complete. {session.practice_score != null && `Practice: ${session.practice_score}/5.`}</p>
          ) : (
            <form action={sendTutorMessage} className="flex gap-2">
              <input type="hidden" name="session_id" value={session.id} />
              <input className="input min-h-14 text-base font-semibold flex-1" name="text" required maxLength={800} autoComplete="off"
                placeholder={session.stage === "ANSWER" ? 'Write it in your notebook, then write practice' : "Write your try here…"} />
              <button className="btn min-h-14 px-6 text-base font-black" type="submit" disabled={used >= DAILY_MESSAGE_LIMIT}>Send</button>
            </form>
          )}
          <p className="text-base font-semibold text-[#475569] text-base">Today: {used}/{DAILY_MESSAGE_LIMIT} messages. Your parents can see this chat.</p>
        </section>
      ) : (
        <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#7C3AED]">
          <h2 className="text-2xl font-black text-[#14213D]">{kid.full_name}&apos;s homework</h2>
          {tasks.length === 0 && <p className="text-base font-semibold text-[#475569]">No homework found this week.</p>}
          {tasks.map((h) => {
            const s = sessions.find((x) => x.homework_id === h.id);
            return (
              <div key={h.id} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold">{h.title}</div>
                  <div className="text-base font-semibold text-[#475569] text-base">{h.subjects?.name ?? "General"} · due {shortDate(h.due_on)}{h.due_on < todayPK() ? " (past)" : ""}</div>
                </div>
                {s ? (
                  <Link className="btn min-h-14 px-6 text-base font-black btn-ghost min-h-12 px-5 text-base font-black" href={`/student/tutor?child=${kid.id}&session=${s.id}`}>{s.stage === "DONE" ? "View" : "Continue"}</Link>
                ) : (
                  <form action={startTutor} className="flex items-center gap-2">
                    <input type="hidden" name="student_id" value={kid.id} />
                    <input type="hidden" name="homework_id" value={h.id} />
                    <select className="input min-h-14 text-base font-semibold w-auto" name="language" defaultValue="ENGLISH" aria-label="Language">
                      <option value="ENGLISH">English</option><option value="ROMAN_URDU">Urdu</option>
                    </select>
                    <button className="btn min-h-14 px-6 text-base font-black" type="submit">Explain</button>
                  </form>
                )}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
