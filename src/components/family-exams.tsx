import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pct, shortDate, time, todayPK } from "@/lib/format";
import { DEFAULT_BANDS, gradeFor } from "@/lib/report-card";
import { effectivePapers } from "@/lib/section-exam";

type Kid = { id: string; full_name: string; section_id: string | null; sections: { name: string; class_id: string; classes: { name: string } } | null };

// For parents and students: each child's coming papers, admit card and report card.
export async function FamilyExams({ kids }: { kids: Kid[] }) {
  const supabase = await createClient();
  const today = todayPK();
  const classIds = [...new Set(kids.map((k) => k.sections?.class_id).filter(Boolean))] as string[];
  const sectionIds = [...new Set(kids.map((k) => k.section_id).filter(Boolean))] as string[];
  const papersRes = classIds.length
    ? await supabase.from("exam_papers").select("exam_id, class_id, section_id, subject_id, paper_date, starts_at, ends_at, syllabus, subjects(name), exams(name, status)").in("class_id", classIds).gte("paper_date", today).order("paper_date").order("starts_at")
    : { data: [], error: null };
  const papers = papersRes.error
    ? (await supabase.from("exam_papers").select("exam_id, class_id, subject_id, paper_date, starts_at, ends_at, subjects(name), exams(name, status)").in("class_id", classIds).gte("paper_date", today).order("paper_date").order("starts_at")).data
    : papersRes.data;
  const { data: bal } = await supabase.from("family_balances").select("balance_paisa");
  // Section publish state. Null before the migration: old whole-exam rule.
  const publishRes = sectionIds.length
    ? await supabase.from("exam_sections").select("exam_id, section_id, result_published_at, date_sheet_published_at").in("section_id", sectionIds)
    : { data: [], error: null };
  const publishRows = publishRes.error ? null : (publishRes.data ?? []) as { exam_id: string; section_id: string; result_published_at: string | null; date_sheet_published_at: string | null }[];
  const datePublished = (examId: string, sectionId: string | null, status: string) =>
    publishRows
      ? !!publishRows.find((r) => r.exam_id === examId && r.section_id === sectionId)?.date_sheet_published_at
      : status !== "draft";
  const resultPublished = (examId: string, sectionId: string | null, status: string) =>
    publishRows
      ? !!publishRows.find((r) => r.exam_id === examId && r.section_id === sectionId)?.result_published_at
      : status === "results";
  type P = { exam_id: string; class_id: string; section_id: string | null; subject_id: string; paper_date: string; starts_at: string | null; ends_at: string | null; syllabus?: string | null; subjects: { name: string }; exams: { name: string; status: string } };
  const allPapers = ((papers ?? []) as unknown as P[]).map((x) => ({ ...x, section_id: x.section_id ?? null }));
  const kidIds = kids.map((k) => k.id);
  const { data: resultMarks } = kidIds.length
    ? await supabase.from("marks")
        .select("student_id, obtained, is_absent, subjects(name), exams!inner(id, name, total_marks, status, starts_on)")
        .in("student_id", kidIds)
    : { data: [] };
  type RM = { student_id: string; obtained: number | null; is_absent: boolean; subjects: { name: string }; exams: { id: string; name: string; total_marks: number; status: string; starts_on: string | null } };
  const sectionOfKid = new Map(kids.map((k) => [k.id, k.section_id]));
  const published = ((resultMarks ?? []) as unknown as RM[])
    .filter((m) => resultPublished(m.exams.id, sectionOfKid.get(m.student_id) ?? null, m.exams.status));
  // Denominator is every subject of the exam for the child class (from the
  // date sheet), so a missing subject counts as 0 here too, same as the card.
  const examIds = [...new Set(published.map((m) => m.exams.id))];
  const examPapersRes = examIds.length && classIds.length
    ? await supabase.from("exam_papers").select("exam_id, class_id, section_id, subject_id").in("exam_id", examIds).in("class_id", classIds)
    : { data: [] as { exam_id: string; class_id: string; section_id: string | null; subject_id: string }[], error: null };
  const examPapers = examPapersRes.error
    ? (await supabase.from("exam_papers").select("exam_id, class_id, subject_id").in("exam_id", examIds).in("class_id", classIds)).data
    : examPapersRes.data;
  const subjectsOf = (examId: string, kid: Kid) =>
    new Set(effectivePapers(
      ((examPapers ?? []) as { exam_id: string; class_id: string; section_id: string | null; subject_id: string }[])
        .filter((x) => x.exam_id === examId),
      kid.section_id ?? "", kid.sections?.class_id ?? "",
    ).map((x) => x.subject_id)).size;
  const owes = (bal ?? []).some((b) => Number(b.balance_paisa) > 0);
  if (!kids.length) return <p className="muted">No children linked to this account yet.</p>;
  return (
    <div className="flex flex-col gap-5">
      {owes && <div className="notice-warn">There are unpaid fees, so the school holds admit cards until they are paid. <Link href="/parent/fees" className="underline">Fees</Link></div>}
      {kids.map((k) => {
        const mine = [...new Map(allPapers.map((x) => x.exam_id))]
          .flatMap((examId) => effectivePapers(allPapers.filter((x) => x.exam_id === examId), k.section_id ?? "", k.sections?.class_id ?? ""))
          .filter((x) => datePublished(x.exam_id, k.section_id, x.exams.status));
        const exams = [...new Map(mine.map((p) => [p.exam_id, p.exams.name])).entries()];
        return (
          <section key={k.id} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h2">{k.full_name}{k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}</h2>
              <Link href={`/print/report-card/${k.id}`} target="_blank" className="btn-ghost min-h-10 px-3 text-sm">Report card</Link>
            </div>
            {exams.length === 0 && <p className="muted">No papers coming up. The date sheet shows here when the school puts it out.</p>}
            {[...new Map(published.filter((m) => m.student_id === k.id).map((m) => [m.exams.id, m.exams])).values()]
              .sort((a, b) => (b.starts_on ?? "").localeCompare(a.starts_on ?? ""))
              .map((exam) => {
                const mine = published.filter((m) => m.student_id === k.id && m.exams.id === exam.id)
                  .sort((a, b) => a.subjects.name.localeCompare(b.subjects.name));
                const total = mine.reduce((t, m) => t + Number(m.obtained ?? 0), 0);
                const expected = Math.max(mine.length, subjectsOf(exam.id, k));
                const outOf = expected * exam.total_marks;
                const percent = outOf ? total / outOf : 0;
                return (
                  <div key={exam.id} className="rounded-2xl border-2 border-[#16A34A] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <b className="text-lg">{exam.name} result</b>
                      <span className="rounded-full bg-[#16A34A] px-4 py-1 text-base font-black text-white">
                        {total}/{outOf} · {pct(percent, 1)} · Grade {gradeFor(DEFAULT_BANDS, percent)}
                      </span>
                    </div>
                    {expected > mine.length && (
                      <p className="mt-1 text-base font-black text-[#B45309]">Incomplete result: {mine.length} of {expected} subject marks entered. Missing subjects count as 0.</p>
                    )}
                    <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                      {mine.map((m) => (
                        <div key={m.subjects.name} className="flex justify-between rounded-xl p-2 text-base font-bold" style={{ background: "var(--page)" }}>
                          <span>{m.subjects.name}</span>
                          <span>{m.is_absent ? "Absent" : `${Number(m.obtained)}/${exam.total_marks}`}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            {exams.map(([id, name]) => (
              <div key={id} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2"><b>{name}</b>
                  <span className="flex gap-2">{k.section_id && <Link href={`/print/date-sheet?exam=${id}&section=${k.section_id}`} target="_blank" className="btn-ghost min-h-10 px-3 text-sm">Print date sheet</Link>}<Link href={`/print/admit/${k.id}?exam=${id}`} target="_blank" className="btn min-h-10 px-3 text-sm">Admit card</Link></span></div>
                {mine.filter((p) => p.exam_id === id).map((p, i) => (
                  <div key={i} className="flex justify-between gap-2 rounded-xl p-2 text-sm font-bold" style={{ background: "var(--page)" }}>
                    <span>{shortDate(p.paper_date)} · {p.subjects.name}{p.syllabus ? <span className="block text-xs font-bold text-[#475569]">Syllabus: {p.syllabus}</span> : null}</span><span className="tabular-nums">{time(p.starts_at)}{p.ends_at ? `–${time(p.ends_at)}` : ""}</span>
                  </div>
                ))}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
