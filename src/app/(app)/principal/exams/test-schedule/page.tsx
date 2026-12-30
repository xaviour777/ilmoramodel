import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time, todayPK } from "@/lib/format";
import { dayLabel } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, PRINT_AREA_CSS } from "../examination";
import { addScheduledTest } from "../actions";

type Search = { cls?: string; saved?: string; error?: string };

// Test Schedule: every coming paper from the existing exam papers, grouped
// by date. Adding a test makes a normal class test or monthly test exam
// with its paper, so marks entry, the date sheet and parents all see it.
export default async function TestSchedulePage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();
  const [{ data: papers }, { data: classes }, { data: subjects }] = await Promise.all([
    supabase.from("exam_papers")
      .select("id, exam_id, class_id, paper_date, starts_at, ends_at, classes(name, sort), subjects(name), exams(name, kind, status, total_marks)")
      .gte("paper_date", today).order("paper_date").order("starts_at").limit(400),
    supabase.from("classes").select("id, name").order("sort"),
    supabase.from("subjects").select("id, name").order("name"),
  ]);
  type P = {
    id: string; exam_id: string; class_id: string; paper_date: string; starts_at: string | null; ends_at: string | null;
    classes: { name: string; sort: number }; subjects: { name: string };
    exams: { name: string; kind: string; status: string; total_marks: number };
  };
  const all = ((papers ?? []) as unknown as P[]).filter((p) => p.exams.status !== "results");
  const shown = sp.cls ? all.filter((p) => p.class_id === sp.cls) : all;
  const dates = [...new Set(shown.map((p) => p.paper_date))];
  const chip = (on: boolean) =>
    `inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[16px] font-black ${on ? "border-[#F97316] bg-[#F97316] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`;

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Test Schedule" sub="Coming tests by date, class and subject. Add a new test below and it shows here at once.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="test-schedule" />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {sp.saved && <div className="notice-ok">Test added. It is on the schedule, and parents and teachers can see it.</div>}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Class">
          <Link href="/principal/exams/test-schedule" scroll={false} className={chip(!sp.cls)}>All classes</Link>
          {(classes ?? []).map((c) => (
            <Link key={c.id} href={`/principal/exams/test-schedule?cls=${c.id}`} scroll={false} className={chip(sp.cls === c.id)}>{c.name}</Link>
          ))}
        </div>
        <form action={addScheduledTest} className="card flex flex-col gap-3 border-t-8 border-t-[#F97316] bg-white">
          <div className="text-[20px] font-black text-[#14213D]">Add a test</div>
          <div className="grid items-end gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
            <label className="field">Test name<input className="input" name="name" required placeholder="Weekly test" /></label>
            <label className="field">Type
              <select className="input" name="kind">
                <option value="class_test">Class test</option>
                <option value="monthly">Monthly test</option>
              </select>
            </label>
            <label className="field">Class
              <select className="input" name="class_id" required>
                {(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="field">Subject
              <select className="input" name="subject_id" required>
                {(subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="field">Date<input className="input" type="date" name="paper_date" required defaultValue={today} /></label>
            <label className="field">Starts<input className="input" type="time" name="starts_at" defaultValue="08:30" /></label>
            <label className="field">Ends<input className="input" type="time" name="ends_at" defaultValue="09:30" /></label>
            <label className="field">Total marks<input className="input" type="number" name="total_marks" min="1" defaultValue="20" required /></label>
            <button className="btn" type="submit">Add test</button>
          </div>
          <p className="muted text-[14px] font-bold">The test is made for every section of the class. Teachers enter its marks from their Marks entry page when you open marks entry on the Exam steps page.</p>
        </form>
      </div>
      <section id="print-area" className="flex flex-col gap-4">
        {!shown.length && <Empty>No coming tests{sp.cls ? " for this class" : ""}. Add one above, or make an exam date sheet on the Exam steps page.</Empty>}
        {dates.map((d) => (
          <div key={d} className="card bg-white">
            <div className="mb-2 rounded-[12px] bg-[#F97316] px-4 py-2 text-[18px] font-black text-white">{dayLabel(d)}{d === today ? " · Today" : ""}</div>
            <div className="flex flex-col">
              {shown.filter((p) => p.paper_date === d)
                .sort((a, b) => a.classes.sort - b.classes.sort || a.subjects.name.localeCompare(b.subjects.name))
                .map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#E2E8F0] py-2.5 text-[16px]">
                    <span className="font-black text-[#14213D]">{p.classes.name} · {p.subjects.name}</span>
                    <span className="font-bold text-[#475569]">{p.exams.name} · out of {p.exams.total_marks}{p.exams.status === "draft" ? " · draft, parents cannot see it yet" : ""}</span>
                    <span className="font-black tabular-nums text-[#14213D]">{time(p.starts_at)}{p.ends_at ? ` to ${time(p.ends_at)}` : ""}</span>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
