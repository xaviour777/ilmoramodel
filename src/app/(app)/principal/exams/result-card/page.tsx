import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { printSchool } from "@/lib/print-school";
import { PageHead, Empty } from "@/components/ilm";
import { ResultIntimationCard } from "@/components/result-intimation-card";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, PRINT_AREA_CSS } from "../examination";

type Search = { exam?: string; section?: string; student?: string; all?: string; per?: string };

const remarkFor = (percent: number) =>
  percent >= 0.9 ? "Excellent work. Keep it up."
  : percent >= 0.8 ? "Very good work."
  : percent >= 0.7 ? "Good work. Aim higher."
  : percent >= 0.6 ? "Fair. More practice is needed."
  : percent >= 0.5 ? "Needs more effort and practice."
  : "Needs serious attention. Please meet the class teacher.";

// Printed card follows the school Result Intimation Card template: photo on
// the right, father name, achievement, grade system, admin office note.
// Print the whole class one card per A4 page, or two cards per A4 page.
const BATCH_CSS = `@media print {
  @page { size: A4 portrait; margin: 8mm; }
  .result-card { break-inside: avoid; page-break-inside: avoid; }
  .per1 .result-card { break-after: page; page-break-after: always; }
  .per1 .result-card:last-child { break-after: auto; page-break-after: auto; }
  .per2 .result-card { height: 136mm; overflow: hidden; }
  .per2 .result-card:nth-child(2n) { break-after: page; page-break-after: always; }
}`;

export default async function ResultCardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const all = sp.all === "1";
  const per2 = sp.per === "2";
  const row = sheet?.rows.find((r) => r.student.id === sp.student) ?? sheet?.rows[0];
  const published = exam?.status === "results";
  const brand = await printSchool(me.campus_name);

  let termName = "";
  let sessionName = "";
  const attendance = new Map<string, string>();
  if (exam && section && sheet?.rows.length) {
    const { data: term } = await supabase.from("terms")
      .select("name, academic_sessions(name, starts_on, ends_on)").eq("id", exam.term_id).maybeSingle();
    const t = term as unknown as { name: string; academic_sessions: { name: string; starts_on: string; ends_on: string } } | null;
    termName = t?.name ?? "";
    sessionName = t?.academic_sessions?.name ?? "";
    const session = t?.academic_sessions;
    if (session) {
      const att = await fetchAll<{ student_id: string; status: string }>((a, b) =>
        supabase.from("attendance").select("student_id, status").eq("section_id", section.id)
          .gte("date", session.starts_on).lte("date", session.ends_on).order("id").range(a, b) as unknown as PromiseLike<{ data: { student_id: string; status: string }[] | null; error: unknown }>);
      for (const r of sheet.rows) {
        const mine = att.filter((x) => x.student_id === r.student.id);
        if (mine.length) {
          const present = mine.filter((x) => x.status === "present" || x.status === "late").length;
          attendance.set(r.student.id, `${present} of ${mine.length} days (${pct(present / mine.length)})`);
        }
      }
    }
  }
  const shown = all ? sheet?.rows ?? [] : row ? [row] : [];
  const base = exam && section ? `/principal/exams/result-card?exam=${exam.id}&section=${section.id}` : "";

  return (
    <>
      <style>{PRINT_AREA_CSS + BATCH_CSS}</style>
      <PageHead kick="Examination" title="Result Card" sub="School Result Intimation Card with the student photo. Print one card per A4 page, or two cards per page for the whole class.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && !all && (
          <>
            <Link href={`${base}&all=1&per=1`} className="btn-ghost">Print all {sheet?.rows.length ?? 0} cards, 1 per page</Link>
            <Link href={`${base}&all=1&per=2`} className="btn-ghost">Print all, 2 per page</Link>
          </>
        )}
        {exam && section && all && (
          <>
            <Link href={`${base}&all=1&per=${per2 ? "1" : "2"}`} className="btn-ghost">{per2 ? "One card per page" : "Two cards per page"}</Link>
            <Link href={base} className="btn-ghost">One student</Link>
          </>
        )}
        {row && !all && <Link href={`/print/report-card/${row.student.id}`} target="_blank" className="btn-ghost">Full session report card</Link>}
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="result-card" />
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then result cards show here.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/result-card" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/result-card" />}
        {exam && section && sheet && !all && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Student">
            {sheet.rows.map((r) => (
              <Link key={r.student.id} href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}&student=${r.student.id}`} scroll={false}
                className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[15px] font-black ${r.student.id === row?.student.id ? "border-[#16A34A] bg-[#16A34A] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
                {r.student.roll_no ? `${r.student.roll_no}. ` : ""}{r.student.full_name}
              </Link>
            ))}
          </div>
        )}
        {all && sheet && (
          <p className="text-[16px] font-black text-[#14213D]">
            {sheet.rows.length} cards for {section?.className}-{section?.name}, {per2 ? `two on each A4 page (${Math.ceil(sheet.rows.length / 2)} pages)` : `one card on each A4 page (${sheet.rows.length} pages)`}.
            {" "}{published ? "Results are published." : "Not published yet — every card is marked DRAFT."}
            {" "}Press Print, choose A4 portrait, margins None, background graphics ON, check the first page, then print the rest.
          </p>
        )}
      </div>
      {exam && section && sheet && shown.length > 0 && (
        <div id="print-area" className={`flex flex-col gap-4 ${all ? (per2 ? "per2" : "per1") : ""}`}>
          {shown.map((r) => {
            const incomplete = r.entered < sheet.subjects.length;
            const achievement = r.position
              ? `${ordinal(r.position)} position in class of ${sheet.rows.length}${r.position <= 3 ? " — excellent achievement" : ""}`
              : "–";
            return (
              <ResultIntimationCard key={r.student.id} compact={all && per2} d={{
                school: brand.name || "Model Science School",
                campus: brand.campus,
                logo: brand.logo ?? null,
                term: termName || exam.name,
                session: sessionName,
                studentName: r.student.full_name,
                fatherName: r.student.father_name,
                className: section.className,
                sectionName: section.name,
                rollNo: r.student.roll_no,
                studentId: r.student.admission_no,
                photoUrl: r.student.photo_url,
                subjects: sheet.subjects.map((s, i) => ({ name: s.name, max: exam.total_marks, obtained: r.cells[i] })),
                totalObtained: r.entered ? r.total : null,
                totalMax: r.outOf,
                percentText: r.entered ? pct(r.percent, 1) : "–",
                grade: r.grade,
                status: !r.entered ? "–" : incomplete ? "Incomplete" : r.percent >= 0.4 ? "Passed" : "Failed",
                achievement,
                attendance: attendance.get(r.student.id) ?? "–",
                remarks: r.entered ? remarkFor(r.percent) : "No marks entered yet.",
                incompleteNote: incomplete ? `Incomplete result: ${r.entered} of ${sheet.subjects.length} subject marks entered. Missing subjects count as 0.` : null,
                draft: !published,
                classIncharge: "",
              }} />
            );
          })}
        </div>
      )}
      {exam && section && sheet && !shown.length && <Empty>No students in this section.</Empty>}
    </>
  );
}
