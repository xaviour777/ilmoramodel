import { requireRole } from "@/lib/me";
import { LessonTabs } from "@/components/lesson-tabs";
import { createClient } from "@/lib/supabase/server";
import { mySections, mySubjects } from "@/lib/teacher";
import { shortDate } from "@/lib/format";
import { addBehaviour, addDiary } from "../actions";

export default async function DiaryPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const sections = await mySections(me.id);
  const label = new Map(sections.map((s) => [s.id, s.label]));
  const [{ data: subjects }, { data: diary }, { data: notes }, { data: students }] = await Promise.all([
    mySubjects(me.id, sections).then((data) => ({ data })),
    supabase.from("lesson_diary").select("id, date, topic, notes, section_id, subjects(name)").eq("teacher_id", me.id).order("date", { ascending: false }).limit(10),
    supabase.from("behaviour_notes").select("id, kind, note, share_with_parents, created_at, students(full_name)").eq("teacher_id", me.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("students").select("id, full_name, section_id").in("section_id", sections.map((s) => s.id)).eq("status", "enrolled").order("full_name"),
  ]);
  const subjectOptions = [...new Map(((subjects ?? []) as unknown as { subject_id: string; subjects: { name: string } }[]).map((s) => [s.subject_id, s.subjects.name])).entries()];

  return (
    <>
      <div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Lesson diary and student notes</h1>
        <p className="muted text-base">What you taught today, and praise or concerns about a student.</p>
      </div>
      <LessonTabs current="diary" />
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      <div className="grid gap-5 xl:grid-cols-2">
        <form action={addDiary} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Today&apos;s lesson</h2>
          {sp.saved === "diary" && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Diary saved. Parents can see it in the app.</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="field text-[15px] font-extrabold text-[#14213D]">Class<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="section_id" required>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Subject<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="subject_id">{subjectOptions.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          </div>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Topic<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="topic" required placeholder="Chapter 5: factorisation" /></label>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Notes<textarea className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-20 py-3" name="notes" placeholder="Covered exercise 5.2. 5.3 given as homework." /></label>
          <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Save diary</button>
          <h3 className="mt-2 font-black">Recent entries</h3>
          {(diary ?? []).map((d) => (
            <div key={d.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
              <div className="flex-1">
                <div className="eyebrow text-[14px] font-extrabold text-[#475569]">{shortDate(d.date)} · {label.get(d.section_id) ?? ""} · {(d.subjects as unknown as { name: string } | null)?.name}</div>
                <div className="font-extrabold">{d.topic}</div>
                {d.notes && <div className="muted text-[14px]">{d.notes}</div>}
              </div>
            </div>
          ))}
        </form>

        <form action={addBehaviour} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#475569] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Note about a student</h2>
          {sp.saved === "note" && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Note saved.</div>}
          <label className="field text-[15px] font-extrabold text-[#14213D]">Student
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="student_id" required>
              {(students ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name} · {label.get(s.section_id)}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <label className="seg p"><input type="radio" name="kind" value="praise" defaultChecked /><span className="px-4">Praise</span></label>
            <label className="seg a"><input type="radio" name="kind" value="concern" /><span className="px-4">Concern</span></label>
          </div>
          <label className="field text-[15px] font-extrabold text-[#14213D]">Note<textarea className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-20 py-3" name="note" required placeholder="Helped classmates during the test review." /></label>
          <label className="flex items-center gap-2.5 text-[15px] font-extrabold"><input type="checkbox" name="share" className="h-7 w-7" /> Share with parents</label>
          <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Save note</button>
          <h3 className="mt-2 font-black">Recent notes</h3>
          {(notes ?? []).map((n) => (
            <div key={n.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
              <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${n.kind === "praise" ? "pill-green" : "pill-red"}`}>{n.kind}</span>
              <div className="flex-1">
                <div className="font-extrabold">{(n.students as unknown as { full_name: string } | null)?.full_name}</div>
                <div className="muted text-[14px]">{n.note}{n.share_with_parents ? " · shared with parents" : ""}</div>
              </div>
            </div>
          ))}
        </form>
      </div>
    </>
  );
}
