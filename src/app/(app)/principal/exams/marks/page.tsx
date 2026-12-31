import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PageHead, Empty } from "@/components/ilm";
import { saveOfficeMarks } from "../actions";
import { effectivePapers, sectionPublishRows } from "@/lib/section-exam";
import { dayLabel } from "@/lib/exam-flow";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { PRINT_AREA_CSS } from "../examination";

type Search = { exam?: string; section?: string; subject?: string; student?: string; back_to?: string; saved?: string; error?: string };

// The office or principal types one section's marks for one subject: for schools where teachers
// hand in paper award lists, or a teacher is away. Tab and Enter move down the list.
export default async function OfficeMarks({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: exam } = await supabase.from("exams").select("id, name, term_id, total_marks, status, exam_sections(section_id, sections(id, name, class_id, classes(name, sort)))").eq("id", sp.exam ?? "").maybeSingle();
  if (!exam) return <Empty>Choose an exam on the Exams page first.</Empty>;
  type Sec = { id: string; name: string; class_id: string; classes: { name: string; sort: number } };
  const secs = ((exam.exam_sections ?? []) as unknown as { sections: Sec }[]).map((x) => x.sections)
    .sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const section = secs.find((s) => s.id === sp.section) ?? secs[0];
  const [{ data: ss }, { data: papers }] = await Promise.all([
    supabase.from("section_subjects").select("subject_id, subjects(name), profiles(full_name)").eq("section_id", section?.id ?? ""),
    supabase.from("exam_papers").select("subject_id, class_id, section_id, paper_date, starts_at, subjects(name)").eq("exam_id", exam.id).eq("class_id", section?.class_id ?? ""),
  ]);
  const subjects = [...new Map([
    ...((ss ?? []) as unknown as { subject_id: string; subjects: { name: string }; profiles: { full_name: string } | null }[]).map((x) => [x.subject_id, { name: x.subjects.name, teacher: x.profiles?.full_name ?? null }] as const),
    ...effectivePapers(((papers ?? []) as unknown as { subject_id: string; class_id: string; section_id: string | null; subjects: { name: string } }[]), section?.id ?? "", section?.class_id ?? "").map((x) => [x.subject_id, { name: x.subjects.name, teacher: null }] as const),
  ].reverse()).entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const subject = subjects.find(([id]) => id === sp.subject) ?? subjects[0];
  const paper = effectivePapers(((papers ?? []) as unknown as { subject_id: string; class_id: string; section_id: string | null; paper_date: string; starts_at: string | null }[]), section?.id ?? "", section?.class_id ?? "")
    .find((x) => x.subject_id === subject?.[0]);
  const [{ data: students }, { data: marks }] = await Promise.all([
    supabase.from("students").select("id, full_name, roll_no").eq("section_id", section?.id ?? "").eq("status", "enrolled").order("roll_no").order("full_name"),
    supabase.from("marks").select("student_id, obtained, is_absent, locked").eq("exam_id", exam.id).eq("subject_id", subject?.[0] ?? ""),
  ]);
  const m = new Map((marks ?? []).map((r) => [r.student_id, r]));
  const backTo = sp.back_to?.startsWith("/principal/exams/result-card") ? sp.back_to : "";
  const focus = (students ?? []).find((s) => s.id === sp.student);
  const link = (o: Partial<Search>) => `/principal/exams/marks?exam=${exam.id}&section=${o.section ?? section?.id}&subject=${o.subject ?? subject?.[0] ?? ""}`
    + (o.student ?? (o.section && o.section !== section?.id ? "" : sp.student ?? "") ? `&student=${o.student ?? sp.student}` : "")
    + (backTo ? `&back_to=${encodeURIComponent(backTo)}` : "");
  // after saving, go to the next subject of this section that still has blanks
  const at = subjects.findIndex(([id]) => id === subject?.[0]);
  const nextSubject = subjects[at + 1];
  const filled = (students ?? []).filter((s) => m.has(s.id)).length;
  const publishRows = section ? await sectionPublishRows(supabase, exam.id, [section.id]) : null;
  const locked = publishRows ? !!publishRows[0]?.result_published_at : exam.status === "results";

  return (
    <>
      <PageHead kick="2. Marks Sheet" title="Type marks" sub="Choose class and subject. Add marks for every student, then Save. Type A for absent.">
        {backTo && <Link href={backTo} className="btn-ghost">Back to result card</Link>}
        <Link href={`/principal/exams?term=${exam.term_id}&exam=${exam.id}&step=marks`} className="btn-ghost">Back to the exam</Link>
      </PageHead>
      <style>{PRINT_AREA_CSS}</style>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Marks saved. Total, percentage, grade and position update on the result card.</div>}
      {focus && !locked && <div className="notice-ok">Editing marks for {focus.full_name}. The highlighted row is this student. Change the subject above to edit another subject, then save.</div>}
      <section className="card no-print grid gap-3 md:grid-cols-3">
        <form method="get" action="/principal/exams/marks" className="flex flex-col gap-2">
          <input type="hidden" name="exam" value={exam.id} />
          <label className="text-[16px] font-black" htmlFor="marks-section">1. Class and section</label>
          <select id="marks-section" name="section" defaultValue={section?.id} className="input" style={{ minHeight: 54, fontSize: 17, fontWeight: 900 }}>
            {secs.map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}
          </select>
          <button className="btn-ghost" type="submit">Open class</button>
        </form>
        <form method="get" action="/principal/exams/marks" className="flex flex-col gap-2">
          <input type="hidden" name="exam" value={exam.id} /><input type="hidden" name="section" value={section?.id ?? ""} />
          <label className="text-[16px] font-black" htmlFor="marks-subject">2. Subject</label>
          <select id="marks-subject" name="subject" defaultValue={subject?.[0]} className="input" style={{ minHeight: 54, fontSize: 17, fontWeight: 900 }}>
            {subjects.map(([id, x]) => <option key={id} value={id}>{x.name}</option>)}
          </select>
          <button className="btn-ghost" type="submit">Open subject</button>
        </form>
        <div className="rounded-[14px] border-2 border-[#2563EB] bg-[#EFF6FF] p-3">
          <div className="text-[16px] font-black text-[#14213D]">3. Test day and total</div>
          <div className="mt-1 text-[17px] font-black">{paper ? dayLabel(paper.paper_date) : "Date not on date sheet"}</div>
          <div className="text-[16px] font-bold">Total marks: {exam.total_marks}</div>
          <div className="mt-2"><PrintButton label="Print marks list" /></div>
        </div>
        {subjects.length === 0 && <p className="muted">No subjects for this section. Make the date sheet first, subjects will come here.</p>}
      </section>
      {section && subject && (
        <form action={saveOfficeMarks} id="print-area" className="card flex flex-col gap-2">
          <input type="hidden" name="exam_id" value={exam.id} /><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="subject_id" value={subject[0]} />
          <input type="hidden" name="student_focus" value={focus?.id ?? ""} /><input type="hidden" name="back_to" value={backTo} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-center text-[22px] font-black text-[#14213D]">Model Science School &amp; College (Allahabad)</div>
              <h2 className="h2">{exam.name} · {section.classes.name}-{section.name} · {subject[1].name}</h2>
              <p className="text-[16px] font-black">{paper ? `Test: ${dayLabel(paper.paper_date)}` : "Test date not set"} · Total marks: {exam.total_marks}</p>
            </div>
            <span className="muted text-[13px]">{subject[1].teacher ? `Teacher: ${subject[1].teacher} · ` : ""}{filled} of {(students ?? []).length} filled</span>
          </div>
          {locked && <p className="notice-bad">This section result is published, so its marks are locked and cannot be saved here. To correct a mark, unpublish this section on Result Cards first. Other sections stay editable.</p>}
          <div className="grid gap-x-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
            {(students ?? []).map((s, i) => {
              const r = m.get(s.id);
              return (
                <label key={s.id} className={`flex items-center gap-2 border-t-2 border-[#E2E8F0] px-2 py-1.5 ${s.id === focus?.id ? "rounded-[10px] border-2 border-[#F97316] bg-[#FFF7ED]" : ""}`}>
                  <span className="w-8 text-right text-[12px] font-black text-[#94a3b8] tabular-nums">{s.roll_no ?? i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{s.full_name}</span>
                  <input type="hidden" name="student_id" value={s.id} />
                  <input className="input !min-h-[48px] w-20 text-center font-black" name={`m_${s.id}`} inputMode="decimal" autoComplete="off" disabled={locked || r?.locked}
                    defaultValue={r ? (r.is_absent ? "A" : String(r.obtained ?? "")) : ""} aria-label={`${s.full_name} marks`} />
                </label>
              );
            })}
          </div>
          {(students ?? []).length === 0 && <Empty>No students in this section.</Empty>}
          {!locked && (students ?? []).length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button className="btn" type="submit">{backTo ? "Save and back to result card" : "Save marks"}</button>
              {backTo && <button className="btn-ghost" type="submit" name="stay" value="1">Save and stay here</button>}
              {nextSubject && <button className="btn-ghost" type="submit" name="next" value={link({ subject: nextSubject[0] })}>Save, next: {nextSubject[1].name}</button>}
            </div>
          )}
        </form>
      )}
    </>
  );
}
