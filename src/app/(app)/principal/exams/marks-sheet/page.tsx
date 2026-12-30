import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, EXAM_STATUS, PRINT_AREA_CSS } from "../examination";

type Search = { exam?: string; section?: string };

// Marks Sheet: one exam, one section, every student against every subject,
// with total, percentage, grade and position. Read only here — marks are
// typed by teachers for their own sections, or in the office marks page.
export default async function MarksSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const missing = sheet ? sheet.rows.reduce((t, r) => t + (sheet.subjects.length - r.entered), 0) : 0;
  const cell = { border: "1px solid #94A3B8", padding: "6px 8px", textAlign: "center" as const };

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Marks Sheet" sub="Pick the exam and the class. Totals, percentage, grade and position are worked out for you.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && <Link href={`/principal/exams/import?exam=${exam.id}&section=${section.id}`} className="btn" style={{ background: "#16A34A", fontSize: 17, padding: "12px 20px" }}>Import marks CSV</Link>}
        {exam && section && <Link href={`/principal/exams/marks?exam=${exam.id}&section=${section.id}`} className="btn-ghost">Type marks</Link>}
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="marks-sheet" />
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then the marks sheet shows here.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/marks-sheet" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/marks-sheet" />}
        {exam && section && (
          <section className="card flex flex-wrap items-center justify-between gap-3" style={{ borderTop: "8px solid #16A34A" }}>
            <div>
              <div className="text-[20px] font-black">Import marks from CSV</div>
              <p className="text-[15px] font-bold text-[#475569]">Whole class list in one file. Download the template with names filled, or upload your award list. Preview shows red problems before saving. A means absent.</p>
            </div>
            <Link href={`/principal/exams/import?exam=${exam.id}&section=${section.id}`} className="btn" style={{ background: "#16A34A", fontSize: 18, padding: "14px 24px" }}>Import marks CSV</Link>
          </section>
        )}
        <p className="muted text-[14px] font-bold">Teachers type marks for their own sections in their Marks entry page. Percentage is on all subjects, so a missing subject counts as 0.</p>
      </div>
      {exam && section && sheet && (
        <section id="print-area" className="card overflow-x-auto bg-white">
          <div className="mb-3 text-center">
            <div className="text-[22px] font-black text-[#14213D]">{me.campus_name}</div>
            <div className="text-[18px] font-black text-[#2563EB]">Marks Sheet · {exam.name} · {section.className}-{section.name}</div>
            <div className="text-[14px] font-bold text-[#475569]">Each subject out of {exam.total_marks} · {EXAM_STATUS[exam.status] ?? exam.status}{missing > 0 ? ` · ${missing} marks still missing` : " · all marks in"}</div>
          </div>
          {!sheet.subjects.length ? <Empty>No subjects for this section yet. Set subject teachers on Classes, or make the date sheet first.</Empty> : (
            <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 15 }}>
              <thead>
                <tr style={{ background: "#14213D", color: "#fff" }}>
                  <th style={cell}>Roll</th>
                  <th style={{ ...cell, textAlign: "left" }}>Student</th>
                  {sheet.subjects.map((s) => <th key={s.id} style={cell}>{s.name}</th>)}
                  <th style={cell}>Total</th><th style={cell}>%</th><th style={cell}>Grade</th><th style={cell}>Position</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r, i) => (
                  <tr key={r.student.id} style={{ background: i % 2 ? "#EFF6FF" : "#fff" }}>
                    <td style={cell}>{r.student.roll_no ?? i + 1}</td>
                    <td style={{ ...cell, textAlign: "left", fontWeight: 800 }}>{r.student.full_name}</td>
                    {r.cells.map((c, j) => <td key={j} style={{ ...cell, fontWeight: 700 }}>{c ?? "–"}</td>)}
                    <td style={{ ...cell, fontWeight: 900 }}>{r.entered ? `${r.total}/${r.outOf}` : "–"}</td>
                    <td style={{ ...cell, fontWeight: 900 }}>{r.entered ? pct(r.percent, 1) : "–"}</td>
                    <td style={{ ...cell, fontWeight: 900 }}>{r.grade || "–"}</td>
                    <td style={{ ...cell, fontWeight: 900 }}>{r.position ? ordinal(r.position) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!sheet.rows.length && <Empty>No students in this section.</Empty>}
          <p className="mt-3 text-[13px] font-bold text-[#475569]">A means absent. A dash means the mark is not entered yet and counts as 0 in the percentage.</p>
        </section>
      )}
    </>
  );
}
