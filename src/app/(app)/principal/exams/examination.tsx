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

const CARD_ICONS: Record<string, string> = {
  "date-sheet": "M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  "marks-sheet": "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  "result-card": "M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0Z M7 6H4a2 2 0 0 0 2 4h1M17 6h3a2 2 0 0 1-2 4h-1",
  "admit-cards": "M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6zM13 5v2M13 11v2M13 17v2",
  "result-report": "M4 20V10M10 20V4M16 20v-7M22 20H2",
};
function CardIcon({ id }: { id: string }) {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={CARD_ICONS[id]} />
    </svg>
  );
}

// New Examination version (Shahid, 2027-01-02): white premium cards,
// solid icon box, status pill. Same three steps, same links.
export function ExaminationCards({ current, status }: { current?: string; status?: Record<string, string> }) {
  return (
    <section aria-label="Examination">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {EXAMINATION.map((c) => (
          <Link key={c.id} href={c.href} aria-current={c.id === current ? "page" : undefined}
            className="block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,0.10)] transition hover:-translate-y-0.5"
            style={{ borderTop: `7px solid ${c.color}`, outline: c.id === current ? "4px solid #14213D" : undefined }}>
            <span className="flex h-[64px] w-[64px] items-center justify-center rounded-[18px]" style={{ background: c.color }}>
              <CardIcon id={c.id} />
            </span>
            <span className="mt-3.5 block text-[20px] font-black text-[#14213D]">{c.label}</span>
            <span className="mt-1 block text-[13px] font-bold text-[#64748B]">{c.sub}</span>
            {status?.[c.id] && (
              <span className="mt-3 inline-block rounded-full px-3 py-1.5 text-[11px] font-black text-[#14213D]" style={{ background: `${c.color}22` }}>
                {status[c.id]}
              </span>
            )}
          </Link>
        ))}
      </div>
      <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <Link href="/principal/exams/admit-cards" aria-current={current === "admit-cards" ? "page" : undefined}
          className="flex items-center gap-4 rounded-[18px] bg-white p-[18px] shadow-[0_8px_20px_rgba(20,33,61,0.08)] transition hover:-translate-y-0.5"
          style={{ borderTop: "7px solid #EA580C", outline: current === "admit-cards" ? "4px solid #14213D" : undefined }}>
          <span className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-[16px] bg-[#EA580C]"><CardIcon id="admit-cards" /></span>
          <span><span className="block text-[18px] font-black text-[#14213D]">Admit Cards</span>
          <span className="block text-[13px] font-bold text-[#64748B]">Print section or all</span></span>
        </Link>
        <Link href="/principal/exams/result-report" aria-current={current === "result-report" ? "page" : undefined}
          className="flex items-center gap-4 rounded-[18px] bg-white p-[18px] shadow-[0_8px_20px_rgba(20,33,61,0.08)] transition hover:-translate-y-0.5"
          style={{ borderTop: "7px solid #0F766E", outline: current === "result-report" ? "4px solid #14213D" : undefined }}>
          <span className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-[16px] bg-[#0F766E]"><CardIcon id="result-report" /></span>
          <span><span className="block text-[18px] font-black text-[#14213D]">Result Report</span>
          <span className="block text-[13px] font-bold text-[#64748B]">Pass %, top students, weak subject</span></span>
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
