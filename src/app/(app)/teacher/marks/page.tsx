import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { mySections, mySubjects } from "@/lib/teacher";
import { saveMarks } from "../actions";
import { effectivePapers, sectionPublishRows } from "@/lib/section-exam";
import { SubjectMarksEditor } from "@/components/subject-marks-editor";
import { PRINT_AREA_CSS } from "@/app/(app)/principal/exams/examination";

type Search = { exam?: string; cls?: string; subject?: string; section?: string; saved?: string; error?: string };

// Teacher Marks Sheet, same approved subject-wise flow as the office:
// Exam -> Class -> Section -> Subject, obtained / total in front of
// every student. A teacher only sees their own sections and subjects.
// Saving writes the same marks Result Cards read, so the section result
// total, percentage, grade, position and remark update there.
export default async function MarksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const sections = await mySections(me.id);
  const [{ data: exams }, subjectRows] = await Promise.all([
    supabase.from("exams")
      .select("id, name, total_marks, status, starts_on, terms(starts_on), grading_scales(bands)")
      .in("status", ["marks_entry", "date_sheet", "results"])
      .order("starts_on", { ascending: false, nullsFirst: false }),
    mySubjects(me.id, sections),
  ]);
  type ExamRow = {
    id: string; name: string; total_marks: number; status: string; starts_on: string | null;
    terms: { starts_on: string } | { starts_on: string }[] | null;
    grading_scales: { bands: { grade: string; min: number }[] } | null;
  };
  const examRows = ((exams ?? []) as unknown as ExamRow[]).map((e) => {
    const term = Array.isArray(e.terms) ? e.terms[0] : e.terms;
    const year = Number(String(term?.starts_on ?? e.starts_on ?? "").slice(0, 4)) || new Date().getFullYear();
    return { ...e, year, label: new RegExp(`\\b${year}\\b`).test(e.name) ? e.name : `${e.name} ${year}` };
  });
  const exam = examRows.find((e) => e.id === sp.exam)
    ?? examRows.find((e) => e.status !== "results")
    ?? examRows[0];

  const classes = [...new Map(sections.map((s) => [
    s.classId,
    { id: s.classId, name: s.label.replace(/-[^-]*$/, "") },
  ])).values()];
  const sectionByParam = sections.find((s) => s.id === sp.section);
  const cls = classes.find((c) => c.id === sp.cls)
    ?? classes.find((c) => c.id === sectionByParam?.classId)
    ?? classes[0];
  const sectionsOfClass = sections.filter((s) => s.classId === cls?.id);
  const section = sectionsOfClass.find((s) => s.id === sp.section) ?? sectionsOfClass[0];
  const subs = subjectRows.filter((r) => r.section_id === section?.id);
  const subject = subs.find((s) => s.subject_id === sp.subject) ?? subs[0];

  const papersRes = exam && section
    ? await supabase.from("exam_papers").select("subject_id, class_id, section_id, paper_date").eq("exam_id", exam.id)
    : { data: [] };
  const paper = subject && section
    ? effectivePapers(
        ((papersRes.data ?? []) as { subject_id: string; class_id: string; section_id: string | null; paper_date: string }[]),
        section.id, section.classId,
      ).find((x) => x.subject_id === subject.subject_id)
      ?? ((papersRes.data ?? []) as { subject_id: string; paper_date: string }[])
        .find((x) => x.subject_id === subject.subject_id)
    : undefined;
  const [{ data: students }, { data: marks }, { data: ownMarks }] = await Promise.all([
    section
      ? supabase.from("students").select("id, full_name, roll_no")
          .eq("section_id", section.id).eq("status", "enrolled").order("roll_no").order("full_name")
      : Promise.resolve({ data: [] }),
    exam && subject
      ? supabase.from("marks").select("student_id, obtained, is_absent, locked")
          .eq("exam_id", exam.id).eq("subject_id", subject.subject_id)
      : Promise.resolve({ data: [] }),
    exam && subs.length
      ? supabase.from("marks").select("student_id, subject_id")
          .eq("exam_id", exam.id).in("subject_id", subs.map((s) => s.subject_id))
      : Promise.resolve({ data: [] }),
  ]);
  const markOf = new Map((marks ?? []).map((r) => [r.student_id, r]));
  const studentIds = new Set((students ?? []).map((s) => s.id));
  const missingSubjects = subs.map((s) => ({
    id: s.subject_id, name: s.subjects.name,
    missing: (students ?? []).length
      - new Set((ownMarks ?? [])
          .filter((m) => m.subject_id === s.subject_id && studentIds.has(m.student_id))
          .map((m) => m.student_id)).size,
    href: `/teacher/marks?exam=${exam?.id ?? ""}&cls=${cls?.id ?? ""}&section=${section?.id ?? ""}&subject=${s.subject_id}`,
  })).filter((s) => s.missing > 0);
  const publishRows = exam && section ? await sectionPublishRows(supabase, exam.id, [section.id]) : null;
  const published = publishRows ? !!publishRows[0]?.result_published_at : exam?.status === "results";

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Marks Sheet</h1>
        <p className="muted text-base">
          Choose exam, class and subject. Add marks out of the total, then Save.
          Saved marks go straight to Result Cards. Type A for absent.
        </p>
      </div>
      {!exam || !section || !subject ? (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <p className="muted">No exam is open for marks, or you do not teach a subject in this section.</p>
          {sp.error && <div className="notice-bad">{sp.error}</div>}
        </section>
      ) : (
        <SubjectMarksEditor
          key={`${exam.id}|${section.id}|${subject.subject_id}|${sp.saved ?? ""}`}
          action={saveMarks}
          basePath="/teacher/marks"
          principal={false}
          exams={examRows.map((e) => ({ id: e.id, name: e.label }))}
          classes={classes}
          sections={sectionsOfClass.map((s) => ({
            id: s.id, name: s.label.slice((cls?.name.length ?? 0) + 1),
          }))}
          subjects={subs.map((s) => ({ id: s.subject_id, name: s.subjects.name }))}
          classSubjects={subs.map((s) => ({ id: s.subject_id, name: s.subjects.name }))}
          terms={[]}
          years={[]}
          examId={exam.id}
          examName={exam.label}
          classId={cls?.id ?? section.classId}
          className={cls?.name ?? section.label.replace(/-[^-]*$/, "")}
          sectionId={section.id}
          sectionName={section.label.slice((cls?.name.length ?? 0) + 1)}
          subjectId={subject.subject_id}
          subjectName={subject.subjects.name}
          testDate={paper?.paper_date ?? ""}
          totalMarks={exam.total_marks}
          bands={exam.grading_scales?.bands?.length
            ? exam.grading_scales.bands
            : [{ grade: "A+", min: 90 }, { grade: "A", min: 80 }, { grade: "B", min: 70 }, { grade: "C", min: 60 }, { grade: "D", min: 50 }, { grade: "E", min: 40 }, { grade: "F", min: 0 }]}
          students={(students ?? []).map((s) => {
            const r = markOf.get(s.id);
            return {
              id: s.id, name: s.full_name, roll: s.roll_no,
              value: r ? (r.is_absent ? "A" : String(r.obtained ?? "")) : "",
              locked: !!r?.locked,
            };
          })}
          locked={published}
          saved={!!sp.saved}
          error={sp.error ?? ""}
          missingSubjects={missingSubjects}
          missingTotal={missingSubjects.reduce((t, s) => t + s.missing, 0)}
          allSubjectsHref=""
          resultHref=""
          importHref=""
        />
      )}
    </>
  );
}
