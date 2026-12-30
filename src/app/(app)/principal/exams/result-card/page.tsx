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
import { saveResultRemark } from "../actions";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, PRINT_AREA_CSS } from "../examination";

type Search = { exam?: string; section?: string; student?: string; all?: string; per?: string; saved?: string; error?: string };

const remarkFor = (percent: number) =>
  percent >= 0.9 ? "Good effort and steady progress. Continue practicing daily."
  : percent >= 0.8 ? "Very good work. Keep it up and aim higher."
  : percent >= 0.7 ? "Good work. More practice will bring a higher grade."
  : percent >= 0.6 ? "Fair progress. Regular practice is needed."
  : percent >= 0.5 ? "Needs more effort and daily practice."
  : percent >= 0.4 ? "Needs serious attention. Please meet the class teacher."
  : "Needs serious attention. Please meet the class teacher.";

// Printed card follows the school Result Intimation Card template: photo on
// the right, father name, achievement, grade system, admin office note.
// Print the whole class one card per A4 page, or two cards per A4 page.
const BATCH_CSS = `@media print {
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; }
  #print-area { position: absolute; left: 0; top: 0; width: 210mm; gap: 0 !important; }
  .result-card { width: 190mm !important; height: 277mm; margin: 10mm auto !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .result-card:last-child { break-after: auto; page-break-after: auto; }
  .result-card * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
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
  const remarksByStudent = new Map<string, string>();
  let classRemark = "";
  if (exam && section) {
    const { data: savedRemarks } = await supabase.from("result_remarks")
      .select("student_id, remark").eq("exam_id", exam.id).eq("section_id", section.id);
    for (const r of (savedRemarks ?? []) as { student_id: string | null; remark: string }[]) {
      if (r.student_id) remarksByStudent.set(r.student_id, r.remark);
      else classRemark = r.remark;
    }
  }
  const shown = all ? sheet?.rows ?? [] : row ? [row] : [];
  const base = exam && section ? `/principal/exams/result-card?exam=${exam.id}&section=${section.id}` : "";

  return (
    <>
      <style>{PRINT_AREA_CSS + BATCH_CSS}</style>
      <PageHead kick="Examination" title="Result Card" sub="Exact school report card with student photo. First Term light blue, Mid Term light cream, Final Term white. One card per A4 page.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && !all && (
          <>
            <Link href={`${base}&all=1`} className="btn-ghost">Print all {sheet?.rows.length ?? 0} cards</Link>
          </>
        )}
        {exam && section && all && (
          <>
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
            {sheet.rows.length} cards for {section?.className}-{section?.name}, one card on each A4 page ({sheet.rows.length} pages).
            {" "}{published ? "Results are published." : "Not published yet — every card is marked DRAFT."}
            {" "}Press Print, choose A4 portrait, margins None, background graphics ON, check the first page, then print the rest.
          </p>
        )}
        {sp.saved && <p className="rounded-[13px] border-2 border-[#16A34A] bg-[#DCFCE7] p-3 text-[15px] font-black text-[#14532D]">Remarks saved. Print the card to see them.</p>}
        {sp.error && <p className="rounded-[13px] border-2 border-[#DC2626] bg-[#FEE2E2] p-3 text-[15px] font-black text-[#7F1D1D]">{sp.error}</p>}
        {exam && section && sheet && (
          <section className="rounded-[16px] border-2 border-[#14213D] bg-white p-4">
            <h2 className="text-[20px] font-black text-[#14213D]">Remarks</h2>
            <p className="text-[14px] font-bold text-[#475569]">Leave blank to use the automatic remark for the grade. A student remark replaces the class remark for that child only.</p>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <form action={saveResultRemark} className="flex flex-col gap-2">
                <input type="hidden" name="exam_id" value={exam.id} />
                <input type="hidden" name="section_id" value={section.id} />
                <input type="hidden" name="back_to" value={all ? `${base}&all=1` : row ? `${base}&student=${row.student.id}` : base} />
                <label className="text-[15px] font-black" htmlFor="class-remark">Class remark for {section.className}-{section.name}</label>
                <textarea id="class-remark" name="remark" defaultValue={classRemark} rows={3} maxLength={300} className="rounded-[12px] border-2 border-[#94A3B8] p-3 text-[15px] font-bold" placeholder="Example: Good effort and steady progress. Continue practicing daily." />
                <button className="btn-ghost" type="submit">Save class remark</button>
              </form>
              {!all && row && (
                <form action={saveResultRemark} className="flex flex-col gap-2">
                  <input type="hidden" name="exam_id" value={exam.id} />
                  <input type="hidden" name="section_id" value={section.id} />
                  <input type="hidden" name="student_id" value={row.student.id} />
                  <input type="hidden" name="back_to" value={`${base}&student=${row.student.id}`} />
                  <label className="text-[15px] font-black" htmlFor="student-remark">Remark for {row.student.full_name}</label>
                  <textarea id="student-remark" name="remark" defaultValue={remarksByStudent.get(row.student.id) ?? ""} rows={3} maxLength={300} className="rounded-[12px] border-2 border-[#94A3B8] p-3 text-[15px] font-bold" placeholder={row.entered ? remarkFor(row.percent) : "No marks entered yet."} />
                  <button className="btn-ghost" type="submit">Save student remark</button>
                </form>
              )}
            </div>
          </section>
        )}
      </div>
      {exam && section && sheet && shown.length > 0 && (
        <div id="print-area" className="flex flex-col gap-4">
          {shown.map((r) => {
            const incomplete = r.entered < sheet.subjects.length;
            const achievement = r.position
              ? `${ordinal(r.position)} position in class of ${sheet.rows.length}${r.position <= 3 ? " — excellent achievement" : ""}`
              : "–";
            return (
              <ResultIntimationCard key={r.student.id} d={{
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
                percentText: r.entered ? `${(r.percent * 100).toFixed(2)}%` : "–",
                position: r.position ? ordinal(r.position) : "–",
                grade: r.grade,
                status: !r.entered ? "–" : incomplete ? "Incomplete" : r.percent >= 0.4 ? "Passed" : "Failed",
                achievement,
                attendance: attendance.get(r.student.id) ?? "–",
                remarks: remarksByStudent.get(r.student.id) || classRemark || (r.entered ? remarkFor(r.percent) : "No marks entered yet."),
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
