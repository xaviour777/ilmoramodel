import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { printSchool } from "@/lib/print-school";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, EXAM_STATUS, PRINT_AREA_CSS, type ExamRow, type SheetRow } from "../examination";

type Search = { exam?: string; section?: string; student?: string; all?: string };

const remarkFor = (percent: number) =>
  percent >= 0.9 ? "Excellent work. Keep it up."
  : percent >= 0.8 ? "Very good work."
  : percent >= 0.7 ? "Good work. Aim higher."
  : percent >= 0.6 ? "Fair. More practice is needed."
  : percent >= 0.5 ? "Needs more effort and practice."
  : "Needs serious attention. Please meet the class teacher.";

// Two cards on one A4 page when printing the whole class; one card alone
// prints on its own page. Draft cards carry a DRAFT watermark across them.
const BATCH_CSS = `@media print {
  @page { size: A4; margin: 8mm; }
  .result-card { break-inside: avoid; page-break-inside: avoid; }
  .batch .result-card { height: 132mm; overflow: hidden; }
  .batch .result-card:nth-child(2n) { break-after: page; page-break-after: always; }
}`;

function Card({ exam, sectionLabel, subjects, row, classSize, attendance, school, campus, logo, published }: {
  exam: ExamRow; sectionLabel: string; subjects: { id: string; name: string }[];
  row: SheetRow; classSize: number; attendance: string;
  school: string; campus: string; logo: string | null; published: boolean;
}) {
  const cell = { border: "1px solid #94A3B8", padding: "5px 9px", textAlign: "center" as const };
  const incomplete = row.entered < subjects.length;
  return (
    <section className="result-card card relative mx-auto w-full max-w-[820px] overflow-hidden bg-white">
      {!published && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-[90px] font-black tracking-widest text-[#DC2626] opacity-15" style={{ transform: "rotate(-24deg)" }}>DRAFT</span>
        </div>
      )}
      <div className="relative">
        {!published && (
          <div className="mb-3 rounded-[14px] border-4 border-[#DC2626] p-2 text-center text-[18px] font-black text-[#DC2626]">
            DRAFT — results are not published yet. Not for parents.
          </div>
        )}
        <div className="flex items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-16 w-16 shrink-0 object-contain" />
          ) : (
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[14px] bg-[#14213D] text-[28px] font-black text-white">
              {(school || campus || "S")[0]}
            </span>
          )}
          <div className="flex-1 text-center">
            <div className="text-[26px] leading-8 font-black text-[#14213D]">{school || campus}</div>
            {school && campus && <div className="text-[16px] font-black text-[#475569]">{campus}</div>}
            <div className="text-[20px] font-black text-[#16A34A]">Result Card · {exam.name}</div>
            <div className="text-[14px] font-bold text-[#475569]">{EXAM_STATUS[exam.status] ?? exam.status}</div>
          </div>
          <span className="w-16 shrink-0" aria-hidden="true" />
        </div>
        <div className="mt-3 grid gap-2 text-[16px] font-bold text-[#14213D]" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          <div>Name: <b>{row.student.full_name}</b></div>
          <div>Class: <b>{sectionLabel}</b></div>
          <div>Roll no: <b>{row.student.roll_no ?? "–"}</b></div>
          <div>Student ID: <b>{row.student.admission_no ?? "–"}</b></div>
        </div>
        {incomplete && (
          <p className="mt-2 rounded-[12px] border-2 border-[#F97316] p-2 text-[14px] font-black text-[#14213D]">
            Incomplete result: {row.entered} of {subjects.length} subject marks entered. Missing subjects count as 0.
          </p>
        )}
        <table className="mt-3 w-full" style={{ borderCollapse: "collapse", fontSize: 15 }}>
          <thead>
            <tr style={{ background: "#14213D", color: "#fff" }}>
              <th style={{ ...cell, textAlign: "left" }}>Subject</th>
              <th style={cell}>Marks obtained</th>
              <th style={cell}>Total marks</th>
              <th style={cell}>%</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((s, i) => {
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
        <div className="mt-3 grid gap-3 text-center" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          <div className="rounded-[14px] bg-[#2563EB] p-2 text-white"><div className="text-[13px] font-black">GRADE</div><div className="text-[28px] leading-8 font-black">{row.grade || "–"}</div></div>
          <div className="rounded-[14px] bg-[#7C3AED] p-2 text-white"><div className="text-[13px] font-black">POSITION IN CLASS</div><div className="text-[28px] leading-8 font-black">{row.position ? `${ordinal(row.position)} of ${classSize}` : "–"}</div></div>
          <div className="rounded-[14px] bg-[#0284C7] p-2 text-white"><div className="text-[13px] font-black">ATTENDANCE</div><div className="text-[18px] leading-8 font-black">{attendance || "–"}</div></div>
        </div>
        <p className="mt-3 text-[15px] font-bold text-[#14213D]">Remarks: {row.entered ? remarkFor(row.percent) : "No marks entered yet."}</p>
        <div className="mt-8 flex flex-wrap justify-between gap-6 text-[14px] font-black text-[#14213D]">
          <span>Class teacher: ____________________</span>
          <span>Principal: ____________________</span>
          <span>Parent: ____________________</span>
        </div>
      </div>
    </section>
  );
}

// Result Card: one student, or the whole class in one print (two cards per
// A4 page). Published results print as the final card; anything not
// published is watermarked DRAFT, so a draft can never pass as the result.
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

  // Attendance for this session, for every child on show, in one read.
  const attendance = new Map<string, string>();
  if (exam && section && sheet?.rows.length) {
    const { data: term } = await supabase.from("terms")
      .select("academic_sessions(name, starts_on, ends_on)").eq("id", exam.term_id).maybeSingle();
    const session = (term as unknown as { academic_sessions: { name: string; starts_on: string; ends_on: string } } | null)?.academic_sessions;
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

  return (
    <>
      <style>{PRINT_AREA_CSS + BATCH_CSS}</style>
      <PageHead kick="Examination" title="Result Card" sub="One student, or print the whole class at once — two cards on each A4 page.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && !all && (
          <Link href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}&all=1`} className="btn-ghost">
            Print all {sheet?.rows.length ?? 0} cards
          </Link>
        )}
        {exam && section && all && (
          <Link href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}`} className="btn-ghost">One student</Link>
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
            {sheet.rows.length} cards for {section?.className}-{section?.name}, two on each A4 page
            ({Math.ceil(sheet.rows.length / 2)} pages). {published ? "Results are published." : "Not published yet — every card is marked DRAFT."}
            {" "}Press Print, check the first page, then print the rest.
          </p>
        )}
      </div>
      {exam && section && sheet && shown.length > 0 && (
        <div id="print-area" className={`flex flex-col gap-4 ${all ? "batch" : ""}`}>
          {shown.map((r) => (
            <Card key={r.student.id} exam={exam} sectionLabel={`${section.className}-${section.name}`}
              subjects={sheet.subjects} row={r} classSize={sheet.rows.length}
              attendance={attendance.get(r.student.id) ?? ""}
              school={brand.name} campus={brand.campus} logo={brand.logo ?? null} published={published} />
          ))}
        </div>
      )}
      {exam && section && sheet && !shown.length && <Empty>No students in this section.</Empty>}
    </>
  );
}
