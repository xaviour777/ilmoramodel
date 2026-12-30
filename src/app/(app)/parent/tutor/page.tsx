import Link from "next/link";
import { requireRole } from "@/lib/me";
import { myKids, sessionsFor } from "@/lib/tutor/data";
import { shortDate } from "@/lib/format";

// A parent's weekly view of the homework tutor for one child, with every chat they can read.
export default async function ParentTutorPage({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const me = await requireRole("parent");
  const sp = await searchParams;
  const kids = await myKids(me);
  const kid = kids.find((k) => k.id === sp.child) ?? kids[0];
  if (!kid) return <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>No children are linked to your account yet. Please contact the school office.</div>;
  const sessions = await sessionsFor(kid.id, 7);
  const minutes = Math.round(sessions.reduce((m, s) => m + Math.min(30, s.messages.filter((x) => x.role === "student").length * 1.5), 0));
  const stuck = [...new Set(sessions.filter((s) => s.is_stuck).map((s) => `${s.subject_name}: ${s.topic}`))];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #0284C7" }}>
          <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0284C7] text-2xl" aria-hidden="true">🤖</span><span className="text-base font-black uppercase tracking-widest">Parent · Homework Tutor</span></div>
          <h1 className="mt-3 text-4xl font-black leading-tight">{kid.full_name}</h1>
          <p className="mt-2 text-base font-semibold text-white/85">What your child studied with the tutor this week, and where they got stuck.</p>
        </div>
        <Link href={`/student/tutor?child=${kid.id}`} className="btn min-h-14 px-6 text-base font-black">Open the tutor with your child</Link>
      </div>
      {kids.length > 1 && (
        <div className="flex flex-wrap gap-2">{kids.map((k) => (
          <Link key={k.id} href={`/parent/tutor?child=${k.id}`} className="flex min-h-12 items-center rounded-full border-2 border-[#CBD5E1] bg-white px-5 text-base font-black text-[#14213D]" aria-current={k.id === kid.id ? "page" : undefined}>{k.full_name}</Link>
        ))}</div>
      )}
      <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#2563EB]">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-[#14213D] p-4 text-white"><div className="text-base font-black uppercase tracking-wide text-white/80">Sessions</div><div className="text-2xl font-black">{sessions.length}</div></div>
          <div className="rounded-2xl bg-[#14213D] p-4 text-white"><div className="text-base font-black uppercase tracking-wide text-white/80">Time spent</div><div className="text-2xl font-black">{minutes} min</div></div>
          <div className="rounded-2xl bg-[#14213D] p-4 text-white"><div className="text-base font-black uppercase tracking-wide text-white/80">Practice done</div><div className="text-2xl font-black">{sessions.filter((s) => s.practice_score != null).length}</div></div>
        </div>
        {stuck.length > 0 && <div className="notice-warn rounded-2xl p-4 text-base font-bold">Topics your child found hard: {stuck.join(", ")}</div>}
      </section>
      <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#7C3AED]">
        <h2 className="text-2xl font-black text-[#14213D]">All tutor chats</h2>
        {sessions.length === 0 && <p className="text-base font-semibold text-[#475569]">The tutor was not used this week.</p>}
        {sessions.map((s) => (
          <details key={s.id} className="rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-black text-[#14213D]">{s.subject_name} · {s.topic} <span className="text-base font-semibold text-[#475569] text-base">{shortDate(s.created_at.slice(0, 10))}{s.practice_score != null && ` · practice ${s.practice_score}/5`}</span></summary>
            <div className="mt-2 flex flex-col gap-1.5">
              {s.messages.map((m, i) => (
                <div key={i} className="whitespace-pre-wrap rounded-2xl border-2 border-[#E2E8F0] p-3 text-base font-semibold"><b>{m.role === "student" ? "Student" : "Tutor"}:</b> {m.text}</div>
              ))}
            </div>
          </details>
        ))}
      </section>
    </>
  );
}
