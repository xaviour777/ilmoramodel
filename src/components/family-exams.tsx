import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pct, shortDate, time, todayPK } from "@/lib/format";
import { DEFAULT_BANDS, gradeFor } from "@/lib/report-card";

type Kid = { id: string; full_name: string; section_id: string | null; sections: { name: string; class_id: string; classes: { name: string } } | null };

// For parents and students: each child's coming papers, admit card and report card.
export async function FamilyExams({ kids }: { kids: Kid[] }) {
  const supabase = await createClient();
  const today = todayPK();
  const classIds = [...new Set(kids.map((k) => k.sections?.class_id).filter(Boolean))] as string[];
  const [{ data: papers }, { data: bal }] = await Promise.all([
    classIds.length ? supabase.from("exam_papers").select("exam_id, class_id, paper_date, starts_at, ends_at, subjects(name), exams(name, status)").in("class_id", classIds).gte("paper_date", today).order("paper_date").order("starts_at") : Promise.resolve({ data: [] }),
    supabase.from("family_balances").select("balance_paisa"),
  ]);
  type P = { exam_id: string; class_id: string; paper_date: string; starts_at: string | null; ends_at: string | null; syllabus?: string | null; subjects: { name: string }; exams: { name: string; status: string } };
  // A draft date sheet is not out yet: parents and students only see papers
  // once the principal publishes the date sheet (or later steps).
  const P = ((papers ?? []) as unknown as P[]).filter((p) => p.exams.status !== "draft");
  // Syllabus per paper (migration 20261230000011); missing column means none yet.
  if (P.length) {
    const sy = await supabase.from("exam_papers").select("exam_id, class_id, syllabus, subjects(name)").in("class_id", classIds);
    if (!sy.error) {
      const rows = (sy.data ?? []) as unknown as { exam_id: string; class_id: string; syllabus: string | null; subjects: { name: string } }[];
      const byKey = new Map(rows.map((r) => [`${r.exam_id}|${r.class_id}|${r.subjects.name}`, r.syllabus]));
      for (const p of P) p.syllabus = byKey.get(`${p.exam_id}|${p.class_id}|${p.subjects.name}`) ?? p.syllabus;
    }
  }
  const kidIds = kids.map((k) => k.id);
  const { data: resultMarks } = kidIds.length
    ? await supabase.from("marks")
        .select("student_id, obtained, is_absent, subjects(name), exams!inner(id, name, total_marks, status, starts_on)")
        .in("student_id", kidIds).eq("exams.status", "results")
    : { data: [] };
  type RM = { student_id: string; obtained: number | null; is_absent: boolean; subjects: { name: string }; exams: { id: string; name: string; total_marks: number; starts_on: string | null } };
  const published = ((resultMarks ?? []) as unknown as RM[]);
  // Denominator is every subject of the exam for the child class (from the
  // date sheet), so a missing subject counts as 0 here too, same as the card.
  const examIds = [...new Set(published.map((m) => m.exams.id))];
  const { data: examPapers } = examIds.length && classIds.length
    ? await supabase.from("exam_papers").select("exam_id, class_id, subject_id").in("exam_id", examIds).in("class_id", classIds)
    : { data: [] as { exam_id: string; class_id: string; subject_id: string }[] };
  const subjectsOf = (examId: string, classId: string | undefined) =>
    new Set((examPapers ?? []).filter((x) => x.exam_id === examId && x.class_id === classId).map((x) => x.subject_id)).size;
  const owes = (bal ?? []).some((b) => Number(b.balance_paisa) > 0);
  if (!kids.length) return <p className="muted">No children linked to this account yet.</p>;
  return (
    <div className="flex flex-col gap-5">
      {owes && <div className="notice-warn">There are unpaid fees, so the school holds admit cards until they are paid. <Link href="/parent/fees" className="underline">Fees</Link></div>}
      {kids.map((k) => {
        const mine = P.filter((p) => p.class_id === k.sections?.class_id);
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
                const expected = Math.max(mine.length, subjectsOf(exam.id, k.sections?.class_id));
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
                  <span className="flex gap-2">{k.sections && <Link href={`/print/date-sheet?exam=${id}&cls=${k.sections.class_id}`} target="_blank" className="btn-ghost min-h-10 px-3 text-sm">Print date sheet</Link>}<Link href={`/print/admit/${k.id}?exam=${id}`} target="_blank" className="btn min-h-10 px-3 text-sm">Admit card</Link></span></div>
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
