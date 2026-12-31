import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { printSchool } from "@/lib/print-school";
import { effectivePapers } from "@/lib/section-exam";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, loadExams, PRINT_AREA_CSS } from "../examination";
import { ExamSelectors } from "../exam-selectors";

type Search = { exam?: string; section?: string };

// Admit Cards: pick the exam, pick one section or All sections, print.
// Two cards on each A4 page. Subjects and dates come from the saved
// date sheet of that section (shared class sheet when the section has
// none of its own) — the same papers the Date Sheet page shows.
const ADMIT_CSS = `@media print {
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; }
  #print-area { position: absolute; left: 0; top: 0; width: 210mm; }
  .admit-card { width: 192mm !important; height: 134mm; margin: 7mm auto 0 !important; overflow: hidden; break-inside: avoid; page-break-inside: avoid; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .admit-card * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}`;

const bigBtn = "flex min-h-[64px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[19px] font-black text-white shadow-[0_4px_0_#14213D]";

const fmtDate = (d: string | null) =>
  d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Date not set";

type Student = {
  id: string; full_name: string; father_name: string | null;
  roll_no: string | null; admission_no: string | null; photo_url: string | null; section_id: string;
};
type Paper = {
  subject_id: string; class_id: string; section_id: string | null;
  paper_date: string; subjects: { name: string };
};

export default async function AdmitCardsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sectionId = !exam ? ""
    : sp.section === "all" ? "all"
    : exam.sections.find((s) => s.id === sp.section)?.id ?? exam.sections[0]?.id ?? "";
  const chosen = !exam ? [] : sectionId === "all" ? exam.sections : exam.sections.filter((s) => s.id === sectionId);
  const brand = await printSchool(me.campus_name);
  const school = brand.name || "Model Science School";
  const headerColor = brand.color || "#14213D";

  let students: Student[] = [];
  let papers: Paper[] = [];
  const classSubjects = new Map<string, string[]>();
  if (exam && chosen.length) {
    const ids = chosen.map((s) => s.id);
    const [kids, papersRes, subsRes] = await Promise.all([
      fetchAll<Student>((a, b) =>
        supabase.from("students")
          .select("id, full_name, father_name, roll_no, admission_no, photo_url, section_id")
          .eq("status", "enrolled").in("section_id", ids)
          .order("section_id").order("roll_no").order("full_name").range(a, b) as unknown as PromiseLike<{ data: Student[] | null; error: unknown }>),
      supabase.from("exam_papers")
        .select("subject_id, class_id, section_id, paper_date, subjects(name)")
        .eq("exam_id", exam.id).order("paper_date"),
      supabase.from("section_subjects").select("section_id, subjects(name)").in("section_id", ids),
    ]);
    students = kids;
    if (!papersRes.error) papers = (papersRes.data ?? []) as unknown as Paper[];
    else {
      // Before the section date-sheet migration, papers are class-wide only.
      const plain = await supabase.from("exam_papers")
        .select("subject_id, class_id, paper_date, subjects(name)")
        .eq("exam_id", exam.id).order("paper_date");
      papers = ((plain.data ?? []) as unknown as Omit<Paper, "section_id">[])
        .map((x) => ({ ...x, section_id: null }));
    }
    for (const row of (subsRes.data ?? []) as unknown as { section_id: string; subjects: { name: string } }[]) {
      classSubjects.set(row.section_id, [...(classSubjects.get(row.section_id) ?? []), row.subjects.name]);
    }
  }

  // One block per section: its students and its exam dates with subjects.
  const blocks = chosen.map((section) => {
    const own = effectivePapers(papers, section.id, section.class_id)
      .slice()
      .sort((a, b) => a.paper_date.localeCompare(b.paper_date) || a.subjects.name.localeCompare(b.subjects.name));
    const dates = own.length
      ? own.map((p) => ({ subject: p.subjects.name, date: p.paper_date as string | null }))
      : [...new Set(classSubjects.get(section.id) ?? [])].sort()
          .map((name) => ({ subject: name, date: null as string | null }));
    const first = own[0]?.paper_date ?? exam?.starts_on ?? null;
    const last = own[own.length - 1]?.paper_date ?? exam?.ends_on ?? null;
    return {
      section,
      dates,
      hasSheet: own.length > 0,
      range: first && last && first !== last ? `${fmtDate(first)} to ${fmtDate(last)}` : fmtDate(first),
      kids: students.filter((st) => st.section_id === section.id),
    };
  });
  const totalCards = blocks.reduce((t, b) => t + b.kids.length, 0);
  const missingSheet = blocks.filter((b) => !b.hasSheet);
  const scopeLabel = sectionId === "all" ? `All sections (${chosen.length})`
    : chosen[0] ? `${chosen[0].className}-${chosen[0].name}` : "";

  const cardFor = (block: (typeof blocks)[number], st: Student) => (
    <article key={st.id} className="admit-card mx-auto w-full max-w-[820px] rounded-[14px] border-[3px] bg-white" style={{ borderColor: headerColor }}>
      <div className="flex items-center gap-3 px-4 py-2.5 text-white" style={{ background: headerColor }}>
        {brand.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logo} alt="" className="h-11 w-11 shrink-0 rounded-full bg-white object-contain" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[21px] leading-6 font-black">{school}</div>
          <div className="truncate text-[14px] leading-5 font-bold">{brand.campus}{exam ? ` · ${exam.name}` : ""}</div>
        </div>
        <div className="shrink-0 rounded-[10px] bg-white px-3 py-1.5 text-[17px] font-black" style={{ color: headerColor }}>ADMIT CARD</div>
      </div>

      <div className="flex gap-4 px-4 pt-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[24px] leading-7 font-black text-[#14213D]">{st.full_name}</div>
          {st.father_name && <div className="truncate text-[15px] font-bold text-[#475569]">Father: {st.father_name}</div>}
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[16px] font-black text-[#14213D]">
            <span>Class: {block.section.className}-{block.section.name}</span>
            <span>Roll No: {st.roll_no || "–"}</span>
            <span>Reg. No: {st.admission_no || "–"}</span>
            <span>Exam: {exam?.name}</span>
          </div>
          <div className="mt-1 text-[15px] font-bold text-[#475569]">Exam dates: {block.range}</div>
        </div>
        {st.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={st.photo_url} alt={st.full_name} className="h-[104px] w-[86px] shrink-0 rounded-[10px] border-2 border-[#CBD5E1] object-cover" />
        ) : (
          <div className="flex h-[104px] w-[86px] shrink-0 items-center justify-center rounded-[10px] border-2 border-dashed border-[#94A3B8] text-center text-[14px] font-black text-[#64748B]">Photo</div>
        )}
      </div>

      <div className="px-4 pt-2 pb-3">
        {block.dates.length ? (
          <div className="grid grid-cols-2 gap-x-5 gap-y-0.5 rounded-[10px] border-2 border-[#E2E8F0] px-3 py-2">
            {block.dates.map((d, i) => (
              <div key={`${d.subject}-${i}`} className="flex justify-between gap-2 text-[14px] font-bold text-[#14213D]">
                <span className="truncate">{d.subject}</span>
                <span className="shrink-0 text-[#475569]">{fmtDate(d.date)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-[10px] border-2 border-[#F97316] bg-[#FFF7ED] px-3 py-2 text-[15px] font-black text-[#7C2D12]">
            Date sheet is not saved for this section yet. Save it on the Date Sheet page, then print again.
          </p>
        )}
        {block.section.dateInstructions && (
          <p className="mt-1.5 truncate text-[13px] font-bold text-[#475569]">{block.section.dateInstructions}</p>
        )}
        <div className="mt-2 flex items-end justify-between gap-4 text-[13px] font-black text-[#475569]">
          <span>Bring this card on every exam day.</span>
          <span className="shrink-0 border-t-2 border-[#94A3B8] px-4 pt-0.5">Class Incharge</span>
          <span className="shrink-0 border-t-2 border-[#94A3B8] px-4 pt-0.5">Principal</span>
        </div>
      </div>
    </article>
  );

  return (
    <>
      <style>{PRINT_AREA_CSS + ADMIT_CSS}</style>
      <PageHead kick="Examination" title="Admit Cards" sub="Pick the exam, pick one section or all sections, print. Two cards on each A4 page.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
      </PageHead>

      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="admit-cards" />
        {!exams.length && <Empty>No exam yet. Make the date sheet first, then admit cards show here.</Empty>}
        {exam && !exam.sections.length && <Empty>This exam has no classes yet. Add classes on the Date Sheet page first.</Empty>}
        {exam && exam.sections.length > 0 && (
          <>
            <section className="rounded-[16px] border-2 border-[#14213D] bg-white p-4">
              <ExamSelectors
                base="/principal/exams/admit-cards"
                exams={exams.map((e) => ({ id: e.id, name: new RegExp(`\\b${e.year}\\b`).test(e.name) ? e.name : `${e.name} ${e.year}` }))}
                sections={exam.sections.map((s) => ({ id: s.id, name: `${s.className}-${s.name}` }))}
                examId={exam.id}
                sectionId={sectionId}
                allLabel={`All sections (${exam.sections.length})`}
              />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <PrintButton label={`Print ${totalCards} admit card${totalCards === 1 ? "" : "s"}`} className={`${bigBtn} bg-[#C2410C]`} />
                <Link href={`/principal/exams/date-sheet?exam=${exam.id}`} className={`${bigBtn} bg-[#7C3AED]`}>Check date sheet</Link>
              </div>
              <p className="mt-2 text-[15px] font-bold text-[#475569]">
                {exam.name} · {scopeLabel}: {totalCards} student{totalCards === 1 ? "" : "s"}, two cards per A4 page.
                Choose A4 portrait, margins None, background graphics ON.
              </p>
            </section>
            {missingSheet.length > 0 && (
              <div className="rounded-[16px] border-2 border-[#F97316] bg-[#FFF7ED] p-4 text-[16px] font-black text-[#7C2D12]">
                No date sheet saved for {missingSheet.map((b) => `${b.section.className}-${b.section.name}`).join(", ")}.
                Those cards show subjects with “Date not set”. Save the date sheet first for correct dates.
              </div>
            )}
          </>
        )}
      </div>

      {exam && chosen.length > 0 && (
        <div className="mt-4">
          <div id="print-area" className="flex flex-col gap-4">
            {blocks.map((block) => block.kids.map((st) => cardFor(block, st)))}
          </div>
          {!totalCards && <Empty>No students in {scopeLabel || "this section"}.</Empty>}
        </div>
      )}
    </>
  );
}
