import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { mySections, mySubjects } from "@/lib/teacher";
import { saveMarks } from "../actions";
import { effectivePapers, sectionPublishRows } from "@/lib/section-exam";
import { dayLabel } from "@/lib/exam-flow";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";

type Search = { exam?: string; subject?: string; section?: string; saved?: string; error?: string };

export default async function MarksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const sections = await mySections(me.id);
  const [{ data: exams }, { data: subjectRows }] = await Promise.all([
    supabase.from("exams").select("id, name, total_marks, status").in("status", ["marks_entry", "date_sheet", "results"]).order("starts_on"),
    mySubjects(me.id, sections).then((data) => ({ data })),
  ]);
  const exam = (exams ?? []).find((e) => e.id === sp.exam) ?? (exams ?? []).find((e) => e.status !== "results") ?? (exams ?? [])[0];
  const section = sections.find((s) => s.id === sp.section) ?? sections[0];
  const subs = ((subjectRows ?? []) as unknown as { section_id: string; subject_id: string; subjects: { name: string } }[])
    .filter((r) => r.section_id === section?.id);
  const subject = subs.find((s) => s.subject_id === sp.subject) ?? subs[0];

  const papersRes = exam && section
    ? await supabase.from("exam_papers").select("subject_id, class_id, section_id, paper_date").eq("exam_id", exam.id)
    : { data: [], error: null };
  const paper = subject && section
    ? effectivePapers(((papersRes.data ?? []) as { subject_id: string; class_id: string; section_id: string | null; paper_date: string }[]), section.id, section.classId)
        .find((x) => x.subject_id === subject.subject_id)
      ?? ((papersRes.data ?? []) as { subject_id: string; paper_date: string }[]).find((x) => x.subject_id === subject.subject_id)
    : undefined;
  const [{ data: students }, { data: marks }] = await Promise.all([
    section ? supabase.from("students").select("id, full_name, roll_no").eq("section_id", section.id).eq("status", "enrolled").order("roll_no") : Promise.resolve({ data: [] }),
    exam && subject ? supabase.from("marks").select("student_id, obtained, is_absent, locked").eq("exam_id", exam.id).eq("subject_id", subject.subject_id) : Promise.resolve({ data: [] }),
  ]);
  const m = new Map((marks ?? []).map((r: { student_id: string; obtained: number | null; is_absent: boolean; locked: boolean }) => [r.student_id, r]));
  const link = (o: Partial<Search>) => `/teacher/marks?exam=${o.exam ?? exam?.id ?? ""}&section=${o.section ?? section?.id ?? ""}&subject=${o.subject ?? subject?.subject_id ?? ""}`;
  const publishRows = exam && section ? await sectionPublishRows(supabase, exam.id, [section.id]) : null;
  const published = publishRows ? !!publishRows[0]?.result_published_at : exam?.status === "results";
  const pillStyle = (on: boolean) => on
    ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)", color: "var(--blue-ink)" }
    : { borderColor: "var(--line)", background: "#fff" };

  return (
    <>
      <div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Marks entry</h1>
        <p className="muted text-base">Choose class and subject. Add marks for every student, then Save. Type A for absent.</p>
      </div>
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">{(exams ?? []).map((e) => (
            <Link key={e.id} href={link({ exam: e.id })} className="inline-flex min-h-[44px] items-center rounded-full border-2 px-3.5 text-[15px] font-extrabold" style={pillStyle(e.id === exam?.id)}>{e.name}</Link>
          ))}</div>
          <div className="flex flex-wrap gap-2">{sections.map((s) => (
            <Link key={s.id} href={link({ section: s.id, subject: "" })} className="inline-flex min-h-[44px] items-center rounded-full border-2 px-3.5 text-[15px] font-extrabold" style={pillStyle(s.id === section?.id)}>{s.label}</Link>
          ))}</div>
          <div className="flex flex-wrap gap-2">{subs.map((s) => (
            <Link key={s.subject_id} href={link({ subject: s.subject_id })} className="inline-flex min-h-[44px] items-center rounded-full border-2 px-3.5 text-[15px] font-extrabold" style={pillStyle(s.subject_id === subject?.subject_id)}>{s.subjects.name}</Link>
          ))}</div>
        </div>
        {!exam || !subject ? (
          <p className="muted">No exam is open for marks, or you don&apos;t teach a subject in this section.</p>
        ) : (
          <form action={saveMarks} className="flex flex-col gap-2">
            <input type="hidden" name="exam_id" value={exam.id} />
            <input type="hidden" name="subject_id" value={subject.subject_id} />
            <input type="hidden" name="section_id" value={section!.id} />
            <div>
              <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{exam.name} · {subject.subjects.name} · {section!.label}</h2>
              <p className="text-[16px] font-black">{paper ? `Test: ${dayLabel(paper.paper_date)}` : "Test date not on date sheet"} · Total marks: {exam.total_marks}</p>
              <PrintButton label="Print marks list" />
            </div>
            {published && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">This section result is published, so its marks are locked and cannot be changed here. Ask the principal to unpublish this section if a mark is wrong. Other sections stay editable.</div>}
            {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Marks saved.</div>}
            {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
            {(students ?? []).map((s: { id: string; full_name: string; roll_no: string }) => {
              const r = m.get(s.id);
              return (
                <div key={s.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
                  <input type="hidden" name="student_id" value={s.id} />
                  <div className="min-w-0 flex-1"><div className="truncate font-extrabold">{s.full_name}</div><div className="muted text-[14px]">Roll {s.roll_no}</div></div>
                  {(published || r?.locked) && <span className="pill pill-gray inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black bg-[#475569] text-white">Locked</span>}
                  <input className="input min-h-[48px] rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] w-24 text-center" name={`m_${s.id}`} inputMode="decimal" disabled={published || r?.locked}
                    defaultValue={r ? (r.is_absent ? "A" : r.obtained ?? "") : ""} aria-label={`Marks for ${s.full_name}`} />
                </div>
              );
            })}
            {!published && <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-end" type="submit">Save marks</button>}
          </form>
        )}
      </section>
    </>
  );
}
