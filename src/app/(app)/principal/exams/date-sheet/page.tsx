import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { effectivePapers } from "@/lib/section-exam";
import { Empty, PageHead } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, loadExams, PRINT_AREA_CSS } from "../examination";
import { copyDateSheet, setSectionDateSheetPublished } from "../actions";
import { DateSheetEditor, type SheetRow } from "./editor";

type Search = { exam?: string; term?: string; cls?: string; section?: string; saved?: string; error?: string };

const SCHOOL = "Model Science School & College (Allahabad)";

// Smooth Date Sheet (Shahid approved preview):
// 1. Choose class, 2. Add papers, 3. Print.
// Exam dropdown is the term, Class shows ALL classes, Section can be one
// section or "All sections same". No Open buttons. Saving a class with
// no exam yet makes the term exam, links its sections and papers.
export default async function DateSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [exams, termsRes, classesRes, sectionsRes, subjectsRes] = await Promise.all([
    loadExams(supabase),
    supabase.from("terms")
      .select("id, name, starts_on, ends_on, academic_sessions!inner(is_current)")
      .eq("academic_sessions.is_current", true).order("sort"),
    supabase.from("classes").select("id, name, sort").order("sort"),
    supabase.from("sections").select("id, name, class_id").order("name"),
    supabase.from("subjects").select("id, name").order("name"),
  ]);
  const terms = termsRes.data ?? [];
  const classes = classesRes.data ?? [];
  const allSections = sectionsRes.data ?? [];
  const subjects = subjectsRes.data ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

  const examByParam = exams.find((e) => e.id === sp.exam);
  const term = terms.find((t) => t.id === sp.term)
    ?? terms.find((t) => t.id === examByParam?.term_id)
    ?? terms.find((t) => t.starts_on <= today && t.ends_on >= today)
    ?? terms[0];
  const termExams = exams.filter((e) => e.term_id === term?.id);
  const sectionByParam = allSections.find((s) => s.id === sp.section);
  const cls = classes.find((c) => c.id === sp.cls)
    ?? classes.find((c) => c.id === sectionByParam?.class_id)
    ?? classes.find((c) => c.id === examByParam?.sections[0]?.class_id)
    ?? classes.find((c) => termExams.some((e) => e.sections.some((s) => s.class_id === c.id)))
    ?? classes[0];
  const sectionsOfClass = allSections.filter((s) => s.class_id === cls?.id);
  // Exam of this term that already holds this class, else the term exam.
  const exam = (examByParam && examByParam.term_id === term?.id ? examByParam : undefined)
    ?? termExams.find((e) => e.sections.some((s) => s.class_id === cls?.id))
    ?? termExams[0];
  const sectionId = sp.section === "all"
    ? "all"
    : sectionsOfClass.find((s) => s.id === sp.section)?.id
      ?? sectionsOfClass.find((s) => exam?.sections.some((x) => x.id === s.id))?.id
      ?? sectionsOfClass[0]?.id
      ?? "all";
  const section = sectionsOfClass.find((s) => s.id === sectionId);
  const examSection = exam?.sections.find((s) => s.id === sectionId);
  const published = sectionId === "all"
    ? sectionsOfClass.length > 0 && sectionsOfClass.every(
        (s) => exam?.sections.find((x) => x.id === s.id)?.dateSheetPublishedAt)
    : !!examSection?.dateSheetPublishedAt;

  type P = {
    id: string; class_id: string; section_id: string | null; subject_id: string;
    paper_date: string; syllabus: string | null; subjects: { name: string };
  };
  let all: P[] = [];
  let notes = { instructions: "", parent_note: "" };
  if (exam) {
    const res = await supabase.from("exam_papers")
      .select("id, class_id, section_id, subject_id, paper_date, syllabus, subjects(name)")
      .eq("exam_id", exam.id).order("paper_date");
    if (!res.error) all = (res.data ?? []) as unknown as P[];
    else {
      const plain = await supabase.from("exam_papers")
        .select("id, class_id, subject_id, paper_date, subjects(name)")
        .eq("exam_id", exam.id).order("paper_date");
      all = ((plain.data ?? []) as unknown as Omit<P, "section_id" | "syllabus">[])
        .map((x) => ({ ...x, section_id: null, syllabus: null }));
    }
    const n = await supabase.from("exams").select("instructions, parent_note").eq("id", exam.id).maybeSingle();
    if (!n.error && n.data) notes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };
  }
  if (examSection?.dateInstructions || examSection?.dateParentNote) {
    notes = {
      instructions: examSection.dateInstructions ?? notes.instructions,
      parent_note: examSection.dateParentNote ?? notes.parent_note,
    };
  }

  const shown = !exam || !cls ? []
    : sectionId === "all"
      ? (all.filter((p) => !p.section_id && p.class_id === cls.id).length
          ? all.filter((p) => !p.section_id && p.class_id === cls.id)
          : sectionsOfClass[0] ? effectivePapers(all, sectionsOfClass[0].id, cls.id) : [])
      : effectivePapers(all, sectionId, cls.id);

  // Subjects auto-picked from the class (this section, or the whole class).
  const autoSectionIds = sectionId === "all" ? sectionsOfClass.map((s) => s.id) : [sectionId];
  const { data: classSubjects } = autoSectionIds.length
    ? await supabase.from("section_subjects").select("subject_id").in("section_id", autoSectionIds)
    : { data: [] as { subject_id: string }[] };
  const autoSubjectIds = [...new Set((classSubjects ?? []).map((x) => x.subject_id))];
  const rows: SheetRow[] = shown.length
    ? shown.map((p) => ({ subject_id: p.subject_id, date: p.paper_date, syllabus: p.syllabus ?? "" }))
    : autoSubjectIds.length
      ? subjects.filter((s) => autoSubjectIds.includes(s.id))
          .map((s) => ({ subject_id: s.id, date: "", syllabus: "" }))
      : [{ subject_id: "", date: "", syllabus: "" }];

  const base = `/principal/exams/date-sheet?term=${term?.id ?? ""}&cls=${cls?.id ?? ""}&section=${sectionId}`;
  const printHref = exam && cls
    ? sectionId === "all"
      ? `/print/date-sheet?exam=${exam.id}&cls=${cls.id}`
      : `/print/date-sheet?exam=${exam.id}&section=${sectionId}`
    : "";
  const sheetName = cls ? (sectionId === "all" ? `${cls.name} (all sections)` : `${cls.name}-${section?.name ?? ""}`) : "";
  const cell = { border: "1px solid #94A3B8", padding: "8px 10px", textAlign: "left" as const };
  const savedNote = sp.saved === "sheet" ? `Saved. ${sheetName} date sheet is ready. Print it or WhatsApp parents.`
    : sp.saved === "date-published" ? "Published. Parents of this section can see the date sheet."
    : sp.saved === "date-unpublished" ? "Unpublished. Parents cannot see this date sheet now."
    : sp.saved?.startsWith("copied-") ? `Copied ${sp.saved.slice(7)} papers. Check dates, then Save.`
    : sp.saved?.startsWith("sent-") ? "Date sheet sent to parents on WhatsApp or SMS."
    : sp.saved ? "Done." : "";

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Date Sheet" sub="1. Choose class  →  2. Add papers  →  3. Print" />
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="date-sheet" />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {savedNote && <div className="notice-ok">{savedNote}</div>}
        {!terms.length && <Empty>No terms in this session yet. Set up the session and terms in Settings first.</Empty>}
        {term && !classes.length && <Empty>No classes yet. Add classes first, then make the date sheet here.</Empty>}

        {term && cls && (
          <>
            <div className={`rounded-[16px] border-2 p-4 text-[17px] font-black ${published ? "border-[#16A34A] bg-[#DCFCE7] text-[#14532D]" : "border-[#F97316] bg-[#FFF7ED] text-[#7C2D12]"}`}>
              {sheetName}: {shown.length
                ? published
                  ? "Date sheet Published. Parents can see it."
                  : "Date sheet saved as Draft. WhatsApp parents publishes and sends it."
                : "No date sheet yet. Subjects are picked from the class — choose dates and Save."}
            </div>

            {sectionsOfClass.length ? (
              <DateSheetEditor
                key={`${term.id}|${cls.id}|${sectionId}|${exam?.id ?? "new"}|${shown.map((p) => p.id).join(",")}`}
                terms={terms.map((t) => ({ id: t.id, name: t.name }))}
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                sections={sectionsOfClass.map((s) => ({ id: s.id, name: s.name }))}
                subjects={subjects}
                autoSubjectIds={autoSubjectIds}
                termId={term.id}
                classId={cls.id}
                sectionId={sectionId}
                examId={exam?.id ?? ""}
                rows={rows}
                instructions={notes.instructions}
                parentNote={notes.parent_note}
                printHref={shown.length ? printHref : ""}
              />
            ) : (
              <Empty>{cls.name} has no sections yet. Add a section on Classes, then make its date sheet here.</Empty>
            )}

            {exam && sectionId !== "all" && shown.length > 0 && (
              <details className="rounded-[14px] border-2 border-[#CBD5E1] bg-white p-3">
                <summary className="cursor-pointer text-[16px] font-black">More: publish or copy</summary>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <form action={setSectionDateSheetPublished}>
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="section_id" value={sectionId} />
                    <input type="hidden" name="publish" value={published ? "0" : "1"} />
                    <input type="hidden" name="back_to" value={`${base}&exam=${exam.id}`} />
                    <button className="btn-ghost" type="submit">
                      {published ? "Unpublish this section" : "Publish this section"}
                    </button>
                  </form>
                  <form action={copyDateSheet} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="section_id" value={sectionId} />
                    <input type="hidden" name="back_to" value={`${base}&exam=${exam.id}`} />
                    <label className="field">Copy from another section
                      <select className="input" name="source_section" required>
                        {exam.sections.filter((s) => s.id !== sectionId).map((s) => (
                          <option key={s.id} value={s.id}>{s.className}-{s.name}</option>
                        ))}
                      </select>
                    </label>
                    <button className="btn-ghost" type="submit">Copy to this section</button>
                  </form>
                  <Link href={`/print/date-sheet?exam=${exam.id}&all=1`} target="_blank" className="btn-ghost">
                    Print all sections
                  </Link>
                </div>
              </details>
            )}
          </>
        )}
      </div>

      {cls && (
        <section id="print-area" className="card bg-white">
          <div className="mb-4 text-center">
            <div className="text-[28px] leading-tight font-black text-[#14213D]">{SCHOOL}</div>
            <div className="text-[17px] font-black text-[#475569]">{me.campus_name}</div>
            <div className="text-[22px] font-black text-[#7C3AED]">
              Date Sheet{exam ? ` · ${exam.name}` : term ? ` · ${term.name} Exam` : ""}
            </div>
            <div className="text-[17px] font-black text-[#14213D]">{sheetName}</div>
          </div>
          {!shown.length ? (
            <Empty>No papers saved yet. Choose dates above and Save date sheet.</Empty>
          ) : (
            <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 16 }}>
              <thead>
                <tr style={{ background: "#14213D", color: "#fff" }}>
                  <th style={cell}>Day</th><th style={cell}>Date</th><th style={cell}>Subject</th><th style={cell}>Syllabus</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p, i) => (
                  <tr key={p.id} style={{ background: i % 2 ? "#F5F3FF" : "#fff" }}>
                    <td style={{ ...cell, fontWeight: 900 }}>
                      {new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}
                    </td>
                    <td style={{ ...cell, fontWeight: 900 }}>
                      {new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
                    </td>
                    <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                    <td style={cell}>{p.syllabus ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {notes.instructions && (
            <div className="mt-4"><b>Instruction for students:</b>
              {notes.instructions.split("\n").filter(Boolean).map((l, i) => (
                <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>
              ))}
            </div>
          )}
          {notes.parent_note && (
            <div className="mt-3"><b>Dear parents:</b>
              {notes.parent_note.split("\n").filter(Boolean).map((l, i) => (
                <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>
              ))}
            </div>
          )}
          <span className="no-print"><PrintButton /></span>
        </section>
      )}
    </>
  );
}
