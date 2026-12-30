import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, EXAM_STATUS, PRINT_AREA_CSS } from "../examination";

type Search = { exam?: string; section?: string; student?: string };

const remarkFor = (percent: number) =>
  percent >= 0.9 ? "Excellent work. Keep it up."
  : percent >= 0.8 ? "Very good work."
  : percent >= 0.7 ? "Good work. Aim higher."
  : percent >= 0.6 ? "Fair. More practice is needed."
  : percent >= 0.5 ? "Needs more effort and practice."
  : "Needs serious attention. Please meet the class teacher.";

// Result Card: one student, one exam. Published results print as the final
// card. Anything not published is marked DRAFT in big letters, so a draft
// can never be handed to parents as the real result.
export default async function ResultCardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const row = sheet?.rows.find((r) => r.student.id === sp.student) ?? sheet?.rows[0];
  const published = exam?.status === "results";
  const incomplete = !!sheet && !!row && row.entered < sheet.subjects.length;

  // Attendance for this session, when the session dates are known.
  let attendance = "";
  if (exam && section && row) {
    const { data: term } = await supabase.from("terms")
      .select("academic_sessions(name, starts_on, ends_on)").eq("id", exam.term_id).maybeSingle();
    const session = (term as unknown as { academic_sessions: { name: string; starts_on: string; ends_on: string } } | null)?.academic_sessions;
    if (session) {
      const { data: att } = await supabase.from("attendance").select("status")
        .eq("student_id", row.student.id).gte("date", session.starts_on).lte("date", session.ends_on);
      const days = (att ?? []).length;
      const present = (att ?? []).filter((a) => a.status === "present" || a.status === "late").length;
      if (days) attendance = `${present} of ${days} days (${pct(present / days)})`;
    }
  }
  const cell = { border: "1px solid #94A3B8", padding: "8px 10px", textAlign: "center" as const };

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Result Card" sub="Pick the exam, the class, then the student. Print the card and sign it.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {row && <Link href={`/print/report-card/${row.student.id}`} target="_blank" className="btn-ghost">Full session report card</Link>}
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="result-card" />
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then result cards show here.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/result-card" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/result-card" />}
        {exam && section && sheet && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Student">
            {sheet.rows.map((r) => (
              <Link key={r.student.id} href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}&student=${r.student.id}`} scroll={false}
                className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[15px] font-black ${r.student.id === row?.student.id ? "border-[#16A34A] bg-[#16A34A] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
                {r.student.roll_no ? `${r.student.roll_no}. ` : ""}{r.student.full_name}
              </Link>
            ))}
          </div>
        )}
      </div>
      {exam && section && sheet && row && (
        <section id="print-area" className="card mx-auto w-full max-w-[820px] bg-white">
          {!published && (
            <div className="mb-4 rounded-[14px] border-4 border-[#DC2626] p-3 text-center text-[20px] font-black text-[#DC2626]">
              DRAFT — results are not published yet. Not for parents.
            </div>
          )}
          <div className="text-center">
            <div className="text-[26px] font-black text-[#14213D]">{me.campus_name}</div>
            <div className="text-[20px] font-black text-[#16A34A]">Result Card · {exam.name}</div>
            <div className="text-[15px] font-bold text-[#475569]">{EXAM_STATUS[exam.status] ?? exam.status}</div>
          </div>
          <div className="mt-4 grid gap-2 text-[17px] font-bold text-[#14213D]" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div>Name: <b>{row.student.full_name}</b></div>
            <div>Class: <b>{section.className}-{section.name}</b></div>
            <div>Roll no: <b>{row.student.roll_no ?? "–"}</b></div>
            <div>Student ID: <b>{row.student.admission_no ?? "–"}</b></div>
          </div>
          {incomplete && (
            <p className="mt-3 rounded-[12px] border-2 border-[#F97316] p-3 text-[15px] font-black text-[#14213D]">
              Incomplete result: {row.entered} of {sheet.subjects.length} subject marks entered. Missing subjects count as 0.
            </p>
          )}
          <table className="mt-4 w-full" style={{ borderCollapse: "collapse", fontSize: 16 }}>
            <thead>
              <tr style={{ background: "#14213D", color: "#fff" }}>
                <th style={{ ...cell, textAlign: "left" }}>Subject</th>
                <th style={cell}>Marks obtained</th>
                <th style={cell}>Total marks</th>
                <th style={cell}>%</th>
              </tr>
            </thead>
            <tbody>
              {sheet.subjects.map((s, i) => {
                const c = row.cells[i];
                return (
                  <tr key={s.id} style={{ background: i % 2 ? "#F0FDF4" : "#fff" }}>
                    <td style={{ ...cell, textAlign: "left", fontWeight: 800 }}>{s.name}</td>
                    <td style={{ ...cell, fontWeight: 900 }}>{c ?? "–"}</td>
                    <td style={cell}>{exam.total_marks}</td>
                    <td style={cell}>{typeof c === "number" ? pct(c / exam.total_marks) : "–"}</td>
                  </tr>
                );
              })}
              <tr style={{ background: "#DCFCE7", fontWeight: 900 }}>
                <td style={{ ...cell, textAlign: "left" }}>Grand total</td>
                <td style={cell}>{row.entered ? row.total : "–"}</td>
                <td style={cell}>{row.outOf}</td>
                <td style={cell}>{row.entered ? pct(row.percent, 1) : "–"}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-4 grid gap-3 text-center" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <div className="rounded-[14px] bg-[#2563EB] p-3 text-white"><div className="text-[14px] font-black">GRADE</div><div className="text-[30px] font-black">{row.grade || "–"}</div></div>
            <div className="rounded-[14px] bg-[#7C3AED] p-3 text-white"><div className="text-[14px] font-black">POSITION IN CLASS</div><div className="text-[30px] font-black">{row.position ? `${ordinal(row.position)} of ${sheet.rows.length}` : "–"}</div></div>
            <div className="rounded-[14px] bg-[#0284C7] p-3 text-white"><div className="text-[14px] font-black">ATTENDANCE</div><div className="text-[20px] leading-8 font-black">{attendance || "–"}</div></div>
          </div>
          <p className="mt-4 text-[16px] font-bold text-[#14213D]">Remarks: {row.entered ? remarkFor(row.percent) : "No marks entered yet."}</p>
          <div className="mt-10 flex flex-wrap justify-between gap-6 text-[15px] font-black text-[#14213D]">
            <span>Class teacher: ____________________</span>
            <span>Principal: ____________________</span>
            <span>Parent: ____________________</span>
          </div>
        </section>
      )}
      {exam && section && sheet && !row && <Empty>No students in this section.</Empty>}
    </>
  );
}
