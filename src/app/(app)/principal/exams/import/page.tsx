import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PageHead, Empty } from "@/components/ilm";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet } from "../examination";
import { ImportForm } from "./import-form";

type Search = { exam?: string; section?: string; error?: string };

// Import marks: the handwritten award list, typed once in Excel, brought in
// for the whole class-section at once. Preview first, red lines never save.
export default async function ImportMarksPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;

  return (
    <>
      <PageHead kick="Examination" title="Import marks" sub="Pick the exam and the class, then bring in the whole marks list at once.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && <Link href={`/principal/exams/tally?exam=${exam.id}&section=${section.id}`} className="btn-ghost">Tally check</Link>}
        {exam && section && <Link href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}`} className="btn-ghost">Go to Result Cards</Link>}
      </PageHead>
      <div className="flex flex-col gap-4">
        <ExaminationCards />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then import marks here.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/import" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/import" />}
        {exam && section && sheet && (
          sheet.subjects.length ? (
            <ImportForm
              examId={exam.id} examName={exam.name} sectionId={section.id}
              sectionLabel={`${section.className}-${section.name}`}
              totalMarks={exam.total_marks}
              students={sheet.rows.map((r) => r.student)}
              subjects={sheet.subjects}
              locked={exam.status === "results"}
            />
          ) : <Empty>No subjects for this section yet. Set subject teachers on Classes, or make the date sheet first.</Empty>
        )}
      </div>
    </>
  );
}
