import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { DEFAULT_BANDS, gradeFor } from "@/lib/report-card";
import { effectivePapers } from "@/lib/section-exam";

// Examination: three clear solid cards on top of the existing exam
// system (exams, exam_sections, exam_papers, marks). No new tables.
// Simple flow: 1 Date Sheet, 2 Marks Sheet, 3 Result Card.
// Below the three steps: Admit Cards (print one section or all) and
// Result Report (pass %, strong and weak subjects, top students).
// Test Schedule was removed on Shahid order: it had no use.
export const EXAMINATION = [
  { id: "date-sheet", label: "1. Date Sheet", href: "/principal/exams/date-sheet", color: "#7C3AED", sub: "Choose class and section. Subjects come from the class. Pick dates, print." },
  { id: "marks-sheet", label: "2. Marks Sheet", href: "/principal/exams/marks-sheet", color: "#2563EB", sub: "Choose class and subject. Add every student marks, save, print." },
  { id: "result-card", label: "3. Result Card", href: "/principal/exams/result-card", color: "#16A34A", sub: "Publish one section, print cards, send on WhatsApp." },
] as const;

export function ExaminationCards({ current }: { current?: string }) {
  return (
    <section aria-label="Examination">
      <div className="kick">Examination</div>
      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {EXAMINATION.map((c) => (
          <Link key={c.id} href={c.href} aria-current={c.id === current ? "page" : undefined}
            className="block min-h-[112px] rounded-[16px] p-4 text-white shadow-[0_4px_0_#020617]"
            style={{ background: c.color, outline: c.id === current ? "4px solid #14213D" : undefined }}>
            <div className="text-[24px] leading-7 font-black">{c.label}</div>
            <div className="mt-1 text-[14px] leading-5 font-bold">{c.sub}</div>
          </Link>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link href="/principal/exams/admit-cards" aria-current={current === "admit-cards" ? "page" : undefined}
          className="flex min-h-[64px] items-center justify-center rounded-[14px] bg-[#C2410C] px-4 text-center text-[19px] font-black text-white shadow-[0_4px_0_#020617]"
          style={{ outline: current === "admit-cards" ? "4px solid #14213D" : undefined }}>
          Admit Cards — print section or all
        </Link>
        <Link href="/principal/exams/result-report" aria-current={current === "result-report" ? "page" : undefined}
          className="flex min-h-[64px] items-center justify-center rounded-[14px] bg-[#0F766E] px-4 text-center text-[19px] font-black text-white shadow-[0_4px_0_#020617]"
          style={{ outline: current === "result-report" ? "4px solid #14213D" : undefined }}>
          Result Report — pass %, top students
        </Link>
      </div>
    </section>
  );
}

// Print only the sheet area, not the app menu around it.
export const PRINT_AREA_CSS = `@media print { body * { visibility: hidden; } #print-area, #print-area * { visibility: visible; } #print-area { position: absolute; left: 0; top: 0; width: 100%; } .no-print { display: none !important; } }`;

export const EXAM_STATUS: Record<string, string> = {
  draft: "Draft", date_sheet: "Date sheet out", marks_entry: "Marks entry open", results: "Results published",
};

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type ExamRow = {
  id: string; name: string; kind: string; status: string; total_marks: number;
  starts_on: string | null; ends_on: string | null; term_id: string; year: number; current: boolean;
  bands: { grade: string; min: number }[];
  sections: { id: string; name: string; class_id: string; className: string; sort: number; resultPublishedAt: string | null; dateSheetPublishedAt: string | null; dateInstructions: string | null; dateParentNote: string | null }[];
};

// Exams of every school year (custom tests for next year included),
// current session first, then newest, with their sections.
export async function loadExams(supabase: Supabase): Promise<ExamRow[]> {
  const base = "id, name, kind, status, total_marks, starts_on, ends_on, term_id, grading_scales(bands), terms!inner(starts_on, academic_sessions(is_current)), exam_sections(section_id, ";
  const tail = "sections(id, name, class_id, classes(name, sort)))";
  // Section publish columns arrive with migration 20261231000002. Before it
  // runs, fall back to the whole-exam status so every page still works.
  let res = await supabase.from("exams")
    .select(base + "result_published_at, date_sheet_published_at, date_instructions, date_parent_note, " + tail)
    .order("starts_on", { ascending: false, nullsFirst: false });
  if (res.error) {
    res = await supabase.from("exams").select(base + tail)
        .order("starts_on", { ascending: false, nullsFirst: false }) as typeof res;
  }
  const data = res.data;
  type Raw = {
    id: string; name: string; kind: string; status: string; total_marks: number;
    starts_on: string | null; ends_on: string | null; term_id: string;
    grading_scales: { bands: { grade: string; min: number }[] } | null;
    terms: { starts_on: string; academic_sessions: { is_current: boolean } | { is_current: boolean }[] | null } | null;
    exam_sections: { result_published_at?: string | null; date_sheet_published_at?: string | null; date_instructions?: string | null; date_parent_note?: string | null; sections: { id: string; name: string; class_id: string; classes: { name: string; sort: number } } }[];
  };
  const rows = ((data ?? []) as unknown as Raw[]).map((e) => ({
    id: e.id, name: e.name, kind: e.kind, status: e.status, total_marks: e.total_marks,
    starts_on: e.starts_on, ends_on: e.ends_on, term_id: e.term_id,
    year: Number(String(e.terms?.starts_on ?? e.starts_on ?? "").slice(0, 4)) || new Date().getFullYear(),
    current: Array.isArray(e.terms?.academic_sessions)
      ? !!e.terms?.academic_sessions[0]?.is_current
      : !!e.terms?.academic_sessions?.is_current,
    bands: e.grading_scales?.bands?.length ? e.grading_scales.bands : DEFAULT_BANDS,
    sections: (e.exam_sections ?? []).map((x) => ({
      id: x.sections.id, name: x.sections.name, class_id: x.sections.class_id,
      className: x.sections.classes.name, sort: x.sections.classes.sort,
      resultPublishedAt: x.result_published_at ?? (e.status === "results" ? "published" : null),
      dateSheetPublishedAt: x.date_sheet_published_at ?? (e.status !== "draft" ? "published" : null),
      dateInstructions: x.date_instructions ?? null,
      dateParentNote: x.date_parent_note ?? null,
    })).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)),
  }));
  return rows.sort((a, b) => Number(b.current) - Number(a.current)
    || String(b.starts_on ?? "").localeCompare(String(a.starts_on ?? "")));
}

export type SheetRow = {
  student: { id: string; full_name: string; father_name: string | null; roll_no: string | null; admission_no: string | null; photo_url: string | null };
  cells: (number | "A" | null)[];
  entered: number; total: number; outOf: number; percent: number; grade: string; position: number;
};

// One section in one exam: subjects, students and the full marks grid.
// Subjects come from subject teachers, else from the class date sheet —
// the same rule as marks entry and the publish check, so screens agree.
// Percentage is on all subjects: a missing subject counts as 0.
export async function loadSheet(supabase: Supabase, exam: ExamRow, sectionId: string) {
  const section = exam.sections.find((s) => s.id === sectionId) ?? exam.sections[0];
  if (!section) return { section: undefined, subjects: [] as { id: string; name: string }[], rows: [] as SheetRow[] };
  const [{ data: ss }, papersRes, { data: students }, marks] = await Promise.all([
    supabase.from("section_subjects").select("subject_id, subjects(name)").eq("section_id", section.id),
    supabase.from("exam_papers").select("subject_id, class_id, section_id, subjects(name)").eq("exam_id", exam.id).eq("class_id", section.class_id),
    supabase.from("students").select("id, full_name, father_name, roll_no, admission_no, photo_url").eq("section_id", section.id).eq("status", "enrolled").order("roll_no").order("full_name"),
    fetchAll<{ student_id: string; subject_id: string; obtained: number | null; is_absent: boolean }>((a, b) =>
      supabase.from("marks").select("student_id, subject_id, obtained, is_absent").eq("exam_id", exam.id).order("id").range(a, b) as unknown as PromiseLike<{ data: { student_id: string; subject_id: string; obtained: number | null; is_absent: boolean }[] | null; error: unknown }>),
  ]);
  const papers = papersRes.error
    ? (await supabase.from("exam_papers").select("subject_id, class_id, subjects(name)").eq("exam_id", exam.id).eq("class_id", section.class_id)).data
    : papersRes.data;
  type Sub = { subject_id: string; class_id: string; section_id: string | null; subjects: { name: string } };
  const own = ((ss ?? []) as unknown as Sub[]).map((x) => ({ id: x.subject_id, name: x.subjects.name }));
  const fromPapers = effectivePapers(((papers ?? []) as unknown as Sub[]), section.id, section.class_id).map((x) => ({ id: x.subject_id, name: x.subjects.name }));
  const subjects = [...new Map((own.length ? own : fromPapers).map((s) => [s.id, s])).values()]
    .sort((a, b) => a.name.localeCompare(b.name));
  // A subject with saved marks for this section always belongs on the
  // result card, even if it was added from All subjects on the Marks
  // Sheet and is not a configured class subject yet.
  const studentIds = new Set((students ?? []).map((st) => st.id));
  const markedIds = [...new Set(marks
    .filter((m) => studentIds.has(m.student_id))
    .map((m) => m.subject_id))]
    .filter((id) => !subjects.some((s) => s.id === id));
  if (markedIds.length) {
    const { data: marked } = await supabase.from("subjects").select("id, name").in("id", markedIds);
    subjects.push(...(marked ?? []));
    subjects.sort((a, b) => a.name.localeCompare(b.name));
  }
  const byKey = new Map(marks.map((m) => [`${m.student_id}|${m.subject_id}`, m]));
  const outOf = subjects.length * exam.total_marks;
  const rows: SheetRow[] = (students ?? []).map((st) => {
    let entered = 0, total = 0;
    const cells = subjects.map((sub) => {
      const m = byKey.get(`${st.id}|${sub.id}`);
      if (!m) return null;
      entered++;
      if (m.is_absent) return "A" as const;
      total += Number(m.obtained ?? 0);
      return Number(m.obtained ?? 0);
    });
    const percent = outOf ? total / outOf : 0;
    return { student: st, cells, entered, total, outOf, percent, grade: entered ? gradeFor(exam.bands, percent) : "", position: 0 };
  });
  const ranked = rows.filter((r) => r.entered > 0).sort((a, b) => b.total - a.total);
  for (const r of rows) r.position = r.entered ? ranked.findIndex((x) => x.total === r.total) + 1 : 0;
  return { section, subjects, rows };
}

export function ExamChips({ exams, current, base }: { exams: ExamRow[]; current?: string; base: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Exam">
      {exams.map((e) => (
        <Link key={e.id} href={`${base}?exam=${e.id}`} scroll={false}
          className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[16px] font-black ${e.id === current ? "border-[#14213D] bg-[#14213D] text-white shadow-[0_3px_0_#020617]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
          {e.name}
        </Link>
      ))}
    </div>
  );
}

export function SectionChips({ exam, current, base }: { exam: ExamRow; current?: string; base: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Class and section">
      {exam.sections.map((s) => (
        <Link key={s.id} href={`${base}?exam=${exam.id}&section=${s.id}`} scroll={false}
          className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[16px] font-black ${s.id === current ? "border-[#2563EB] bg-[#2563EB] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
          {s.className.replace("Class ", "")}-{s.name}
        </Link>
      ))}
    </div>
  );
}
