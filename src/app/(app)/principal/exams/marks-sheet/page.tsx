import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { SubjectMarksEditor } from "@/components/subject-marks-editor";
import { ExaminationCards, loadExams, loadSheet, PRINT_AREA_CSS } from "../examination";
import { saveSubjectMarks } from "../actions";
import { effectivePapers, sectionPublishRows } from "@/lib/section-exam";

type Search = {
  exam?: string; cls?: string; section?: string; subject?: string;
  view?: string; saved?: string; error?: string; student?: string;
};

// Marks Sheet, approved subject-wise flow: Exam -> Class -> Section ->
// Subject -> every student with obtained / total in front (28 / 30).
// Save writes the same marks Result Cards read for this exam and section,
// so total, percentage, grade, position and remark update there.
// "All subjects total" is the secondary whole-section sheet.
export default async function MarksSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [exams, termsRes, classesRes, sectionsRes, subjectsRes] = await Promise.all([
    loadExams(supabase),
    supabase.from("terms")
      .select("id, name, starts_on, academic_sessions(is_current)")
      .order("starts_on"),
    supabase.from("classes").select("id, name, sort").order("sort"),
    supabase.from("sections").select("id, name, class_id").order("name"),
    supabase.from("subjects").select("id, name").order("name"),
  ]);
  type TermRow = {
    id: string; name: string; starts_on: string;
    academic_sessions: { is_current: boolean } | { is_current: boolean }[] | null;
  };
  const termRows = (termsRes.data ?? []) as unknown as TermRow[];
  const terms = termRows.map((t) => ({
    id: t.id, name: t.name,
    year: Number(String(t.starts_on).slice(0, 4)),
    current: Array.isArray(t.academic_sessions)
      ? !!t.academic_sessions[0]?.is_current : !!t.academic_sessions?.is_current,
  }));
  const classes = classesRes.data ?? [];
  const allSections = sectionsRes.data ?? [];
  const allSubjects = subjectsRes.data ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const years = [...new Set([...terms.map((t) => t.year), thisYear, thisYear + 1, thisYear + 2])].sort();

  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sectionByParam = allSections.find((s) => s.id === sp.section);
  const cls = classes.find((c) => c.id === sp.cls)
    ?? classes.find((c) => c.id === sectionByParam?.class_id)
    ?? classes.find((c) => exam?.sections.some((s) => s.class_id === c.id))
    ?? classes[0];
  const sectionsOfClass = allSections.filter((s) => s.class_id === cls?.id);
  const section = sectionsOfClass.find((s) => s.id === sp.section)
    ?? sectionsOfClass.find((s) => exam?.sections.some((x) => x.id === s.id))
    ?? sectionsOfClass[0];

  // Subjects of this section: subject teachers first, then date-sheet
  // papers, exactly the set Result Cards total over.
  const sheet = exam && section
    ? await loadSheet(supabase, {
        ...exam,
        sections: exam.sections.some((s) => s.id === section.id)
          ? exam.sections
          : [...exam.sections, {
              id: section.id, name: section.name, class_id: section.class_id,
              className: cls?.name ?? "", sort: cls?.sort ?? 0,
              resultPublishedAt: null, dateSheetPublishedAt: null,
              dateInstructions: null, dateParentNote: null,
            }],
      }, section.id)
    : null;
  const classSubjects = sheet?.subjects ?? [];
  const subject = classSubjects.find((s) => s.id === sp.subject)
    ?? allSubjects.find((s) => s.id === sp.subject)
    ?? classSubjects[0]
    ?? allSubjects[0];

  const [{ data: papers }, { data: students }, { data: marks }] = await Promise.all([
    exam && cls
      ? supabase.from("exam_papers").select("subject_id, class_id, section_id, paper_date")
          .eq("exam_id", exam.id).eq("class_id", cls.id)
      : Promise.resolve({ data: [] }),
    section
      ? supabase.from("students").select("id, full_name, roll_no")
          .eq("section_id", section.id).eq("status", "enrolled").order("roll_no").order("full_name")
      : Promise.resolve({ data: [] }),
    exam && subject
      ? supabase.from("marks").select("student_id, obtained, is_absent, locked")
          .eq("exam_id", exam.id).eq("subject_id", subject.id)
      : Promise.resolve({ data: [] }),
  ]);
  const paper = section && cls && subject
    ? effectivePapers(
        ((papers ?? []) as { subject_id: string; class_id: string; section_id: string | null; paper_date: string }[]),
        section.id, cls.id,
      ).find((x) => x.subject_id === subject.id)
    : undefined;
  const markOf = new Map((marks ?? []).map((r) => [r.student_id, r]));
  const publishRows = exam && section ? await sectionPublishRows(supabase, exam.id, [section.id]) : null;
  const locked = publishRows
    ? !!publishRows[0]?.result_published_at
    : exam?.status === "results";

  // Missing subjects are named with counts, each one tap from its entry.
  const missingSubjects = (sheet?.subjects ?? []).map((s, i) => ({
    id: s.id, name: s.name,
    missing: (sheet?.rows ?? []).filter((r) => r.cells[i] === null).length,
    href: `/principal/exams/marks-sheet?exam=${exam?.id ?? ""}&cls=${cls?.id ?? ""}&section=${section?.id ?? ""}&subject=${s.id}`,
  })).filter((s) => s.missing > 0);
  const missingTotal = missingSubjects.reduce((t, s) => t + s.missing, 0);
  const resultHref = exam && section
    ? `/principal/exams/result-card?exam=${exam.id}&section=${section.id}${sp.student ? `&student=${sp.student}` : ""}` : "";
  const allHref = exam && section
    ? `/principal/exams/marks-sheet?exam=${exam.id}&cls=${cls?.id ?? ""}&section=${section.id}&subject=${subject?.id ?? ""}&view=all` : "";
  const cell = { border: "1px solid #94A3B8", padding: "6px 8px", textAlign: "center" as const };

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="2. Marks Sheet" title="Marks Sheet"
        sub="Choose exam, class and subject. Add marks out of the total, save, print. Saved marks go straight to Result Cards.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {resultHref && <Link href={resultHref} className="btn-ghost">Go to Result Cards</Link>}
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="marks-sheet" />
        {!classes.length && <Empty>No classes yet. Add classes first, then add marks here.</Empty>}
        {cls && !sectionsOfClass.length && (
          <Empty>{cls.name} has no sections yet. Add a section on Classes first.</Empty>
        )}
        {cls && section && subject && sp.view !== "all" && (
          <SubjectMarksEditor
            key={`${exam?.id ?? "new"}|${section.id}|${subject.id}|${sp.saved ?? ""}`}
            action={saveSubjectMarks}
            basePath="/principal/exams/marks-sheet"
            principal
            exams={exams.map((e) => ({
              id: e.id,
              name: new RegExp(`\\b${e.year}\\b`).test(e.name) ? e.name : `${e.name} ${e.year}`,
            }))}
            classes={classes.map((c) => ({ id: c.id, name: c.name }))}
            sections={sectionsOfClass.map((s) => ({ id: s.id, name: s.name }))}
            subjects={allSubjects}
            classSubjects={classSubjects}
            terms={terms.filter((t) => t.current || t.id === exam?.term_id)
              .map((t) => ({ id: t.id, name: t.name, year: t.year }))}
            years={years}
            examId={exam?.id ?? ""}
            examName={exam?.name ?? "New test"}
            classId={cls.id}
            className={cls.name}
            sectionId={section.id}
            sectionName={section.name}
            subjectId={subject.id}
            subjectName={subject.name}
            testDate={paper?.paper_date ?? ""}
            totalMarks={exam?.total_marks ?? 30}
            bands={exam?.bands ?? [{ grade: "A+", min: 90 }, { grade: "A", min: 80 }, { grade: "B", min: 70 }, { grade: "C", min: 60 }, { grade: "D", min: 50 }, { grade: "E", min: 40 }, { grade: "F", min: 0 }]}
            students={(students ?? []).map((s) => {
              const r = markOf.get(s.id);
              return {
                id: s.id, name: s.full_name, roll: s.roll_no,
                value: r ? (r.is_absent ? "A" : String(r.obtained ?? "")) : "",
                locked: !!r?.locked, focus: s.id === sp.student,
              };
            })}
            locked={locked}
            saved={!!sp.saved}
            error={sp.error ?? ""}
            missingSubjects={missingSubjects}
            missingTotal={missingTotal}
            allSubjectsHref={allHref}
            resultHref={resultHref}
            importHref={exam && section ? `/principal/exams/import?exam=${exam.id}&section=${section.id}` : ""}
          />
        )}
        {sp.view === "all" && exam && section && sheet && (
          <>
            <section className="rounded-[16px] border-2 border-[#7C3AED] bg-[#F5F3FF] p-4">
              <div className="text-[19px] font-black text-[#14213D]">
                All subjects total · {cls?.name}-{section.name} · {exam.name}
              </div>
              <p className="mt-1 text-[15px] font-bold text-[#475569]">
                {missingTotal > 0
                  ? `Missing: ${missingSubjects.map((s) => `${s.name} (${s.missing})`).join(", ")}. Missing subjects count as 0 in total, percentage, grade and position.`
                  : "All subject marks are in. Result cards are ready to check and publish."}
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <Link href={`/principal/exams/marks-sheet?exam=${exam.id}&cls=${cls?.id ?? ""}&section=${section.id}&subject=${subject?.id ?? ""}`}
                  className="flex min-h-[54px] items-center justify-center rounded-[14px] bg-[#2563EB] px-4 text-[16px] font-black text-white shadow-[0_4px_0_#14213D]">
                  Back to subject marks
                </Link>
                <span className="flex"><PrintButton label="Print all subjects sheet" className="flex min-h-[54px] w-full items-center justify-center rounded-[14px] bg-[#14213D] px-4 text-[16px] font-black text-white shadow-[0_4px_0_#020617]" /></span>
                <Link href={resultHref}
                  className="flex min-h-[54px] items-center justify-center rounded-[14px] bg-[#16A34A] px-4 text-[16px] font-black text-white shadow-[0_4px_0_#14213D]">
                  Go to Result Cards
                </Link>
              </div>
            </section>
            <section id="print-area" className="card overflow-x-auto bg-white">
              <div className="mb-3 text-center">
                <div className="text-[26px] font-black text-[#14213D]">Model Science School &amp; College (Allahabad)</div>
                <div className="text-[16px] font-black text-[#475569]">{me.campus_name}</div>
                <div className="text-[18px] font-black text-[#2563EB]">
                  Marks Sheet · {exam.name} · {cls?.name}-{section.name}
                </div>
                <div className="text-[14px] font-bold text-[#475569]">
                  Each subject out of {exam.total_marks} · {locked ? "Published" : "Draft"}
                  {missingTotal > 0 ? ` · ${missingTotal} marks still missing` : " · all marks in"}
                </div>
              </div>
              {!sheet.subjects.length
                ? <Empty>No subjects for this section yet. Make the date sheet first, or choose a subject above.</Empty>
                : (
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
              <p className="mt-3 text-[13px] font-bold text-[#475569]">
                A means absent. A dash means the mark is not entered yet and counts as 0 in the percentage.
              </p>
            </section>
          </>
        )}
      </div>
    </>
  );
}
