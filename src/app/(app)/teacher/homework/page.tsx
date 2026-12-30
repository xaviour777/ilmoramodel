import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { mySections, mySubjects } from "@/lib/teacher";
import { shortDate, todayPK } from "@/lib/format";
import { createHomework } from "../actions";

export default async function HomeworkPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const sections = await mySections(me.id);
  const label = new Map(sections.map((s) => [s.id, s.label]));
  const [{ data: subjects }, { data: tasks }] = await Promise.all([
    mySubjects(me.id, sections).then((data) => ({ data })),
    supabase.from("homework_progress").select("*").eq("teacher_id", me.id).order("due_on", { ascending: false }).limit(30),
  ]);
  const subjectOptions = [...new Map(((subjects ?? []) as unknown as { subject_id: string; subjects: { name: string } }[])
    .map((s) => [s.subject_id, s.subjects.name])).entries()];

  return (
    <>
      <div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#16A34A] pl-3">Homework tasks</h1>
        <p className="muted text-base">Give a task once. Students see it in their app and parents get one message per family.</p>
      </div>
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <form action={createHomework} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm xl:w-[400px]" data-guide="t-homework">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">New task</h2>
          {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Assigned. It&apos;s now at the top of the list.</div>}
          {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
          <label className="field text-[15px] font-extrabold text-[#14213D]">Class
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="section_id" required>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Subject
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="subject_id">
              {subjectOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Title<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="title" required placeholder="Exercise 5.3, questions 1 to 10" /></label>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Instructions<textarea className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-24 py-3" name="instructions" placeholder="Solve in your copy. Show every step." /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="field text-[15px] font-extrabold text-[#14213D]">Due date<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="date" name="due_on" required min={todayPK()} /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Marks<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="total_marks" min={0} placeholder="10" /></label>
          </div>
          <label className="flex items-center gap-2.5 text-[15px] font-extrabold"><input type="checkbox" name="notify_parents" defaultChecked className="h-7 w-7" /> Tell parents on WhatsApp</label>
          <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Assign</button>
        </form>

        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm flex-1">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Given recently</h2>
          {(tasks ?? []).length === 0 && <p className="muted">No homework yet.</p>}
          {(tasks ?? []).map((t) => {
            const r = t.students ? t.submitted / t.students : 0;
            const allChecked = t.submitted > 0 && t.checked >= t.submitted;
            const badge = t.submitted === 0 ? ["New", "pill-blue"] : allChecked ? ["All checked", "pill-green"] : r < 0.5 ? ["Few in", "pill-orange"] : ["To check", "pill-purple"];
            return (
              <div key={t.homework_id} className="flex flex-col gap-2.5 rounded-2xl border-2 p-3.5" style={{ borderColor: "var(--line)" }}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="eyebrow text-[14px] font-extrabold text-[#475569]">{label.get(t.section_id) ?? ""} · due {shortDate(t.due_on)}</div>
                    <div className="text-lg font-black">{t.title}</div>
                  </div>
                  <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${badge[1]}`}>{badge[0]}</span>
                </div>
                <div className="track"><i style={{ width: `${Math.round(r * 100)}%`, background: r < 0.5 ? "var(--orange)" : undefined }} /></div>
                <div className="flex items-center justify-between gap-2"><span className="muted">{t.submitted} of {t.students} submitted · {t.checked} checked</span>
                  <Link href={`/teacher/homework/${t.homework_id}`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]">Check</Link></div>
              </div>
            );
          })}
        </section>
      </div>
    </>
  );
}
