import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { mySections } from "@/lib/teacher";
import { shortDate, todayPK } from "@/lib/format";
import { saveLessonPlan } from "../class/actions";
import { LessonTabs } from "@/components/lesson-tabs";

const monday = (d: string) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
const addDays = (d: string, n: number) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// Weekly lesson plans, checked against what the diary says was actually taught.
export default async function Plans({ searchParams }: { searchParams: Promise<{ week?: string; saved?: string; error?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const week = monday(sp.week ?? todayPK());
  const end = addDays(week, 6);
  const sections = await mySections(me.id);
  const secIds = sections.map((s) => s.id);
  const [{ data: subs }, { data: plans }, { data: diary }, { data: obs }] = await Promise.all([
    secIds.length ? supabase.from("section_subjects").select("section_id, subject_id, teacher_id, subjects(name)").in("section_id", secIds) : Promise.resolve({ data: [] }),
    supabase.from("lesson_plans").select("*").eq("week_start", week).eq("teacher_id", me.id),
    secIds.length ? supabase.from("lesson_diary").select("section_id, subject_id, date, topic").in("section_id", secIds).gte("date", week).lte("date", end) : Promise.resolve({ data: [] }),
    supabase.from("observations").select("*").eq("teacher_id", me.id).order("observed_on", { ascending: false }).limit(10),
  ]);
  type S = { section_id: string; subject_id: string; teacher_id: string | null; subjects: { name: string } };
  const pairs = ((subs ?? []) as unknown as S[]).filter((s) => s.teacher_id === me.id || me.role !== "teacher");
  const label = new Map(sections.map((s) => [s.id, s.label]));
  const back = `/teacher/plans?week=${week}`;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#F97316] pl-3">Lesson plans</h1><p className="muted text-base">Plan the week per class and subject. The diary shows what was really taught.</p></div>
        <div className="flex items-center gap-2">
          <Link className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3" href={`/teacher/plans?week=${addDays(week, -7)}`}>‹</Link>
          <span className="font-black">Week of {shortDate(week)}</span>
          <Link className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3" href={`/teacher/plans?week=${addDays(week, 7)}`}>›</Link>
        </div>
      </div>
      <LessonTabs current="week" />
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Plan saved.</div>}
      {pairs.length === 0 && <p className="muted">No subjects are assigned to you yet.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {pairs.map((s) => {
          const p = (plans ?? []).find((x) => x.section_id === s.section_id && x.subject_id === s.subject_id);
          const done = (diary ?? []).filter((d) => d.section_id === s.section_id && d.subject_id === s.subject_id);
          return (
            <form key={s.section_id + s.subject_id} action={saveLessonPlan} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm">
              <input type="hidden" name="section_id" value={s.section_id} /><input type="hidden" name="subject_id" value={s.subject_id} />
              <input type="hidden" name="week_start" value={week} /><input type="hidden" name="back" value={back} />
              <div className="flex items-center justify-between"><h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{label.get(s.section_id)} · {s.subjects.name}</h2>
                <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${p ? (done.length ? "pill-green" : "pill-blue") : "pill-gray"}`}>{p ? (done.length ? `${done.length} lessons in diary` : "planned") : "no plan"}</span></div>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Topics<textarea className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-20 py-2" name="topics" required defaultValue={p?.topics ?? ""} placeholder="Ch 4: fractions, adding and subtracting" /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Aims<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="objectives" defaultValue={p?.objectives ?? ""} placeholder="Students can add unlike fractions" /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Homework<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="homework" defaultValue={p?.homework ?? ""} placeholder="Ex 4.2 Q1-10" /></label>
              {done.length > 0 && <div className="text-[15px]"><b>Taught (diary):</b> {done.map((d) => `${shortDate(d.date)} ${d.topic}`).join(" · ")}</div>}
              <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] self-start" type="submit">{p ? "Update plan" : "Save plan"}</button>
            </form>
          );
        })}
      </div>
      {(obs ?? []).length > 0 && <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm">
        <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Lesson observations by the principal</h2>
        {(obs ?? []).map((o) => (
          <div key={o.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-col items-stretch">
            <div className="flex flex-wrap gap-3 font-extrabold"><span>{shortDate(o.observed_on)}</span>{([["Planning", o.planning], ["Teaching", o.delivery], ["Involvement", o.engagement], ["Discipline", o.discipline]] as [string, number | null][]).filter(([, v]) => v != null).map(([k, v]) => <span key={k} className="tagx">{k} {v}/5</span>)}</div>
            {o.strengths && <div className="text-[15px]"><b>Went well:</b> {o.strengths}</div>}
            {o.improve && <div className="text-[15px]"><b>To improve:</b> {o.improve}</div>}
          </div>
        ))}
      </section>}
    </>
  );
}
