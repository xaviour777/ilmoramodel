import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time } from "@/lib/format";
import { dayLabel } from "@/lib/exam-flow";
import { effectivePapers } from "@/lib/section-exam";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, loadExams, PRINT_AREA_CSS } from "../examination";
import {
  addSectionPaper, copyDateSheet, saveAutoSubjects, removeSectionPaper, saveExamNotes,
  savePaperSheet, sendDateSheet, setSectionDateSheetPublished,
} from "../actions";

type Search = { exam?: string; cls?: string; section?: string; saved?: string; error?: string };

const SCHOOL = "Model Science School & College (Allahabad)";
const selectCls = "min-h-[54px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";
const bigBtn = "flex min-h-[58px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[17px] font-black text-white shadow-[0_4px_0_#14213D]";

// Date Sheet, section by section:
// 1 Exam, 2 Class, 3 Section, 4 Papers, 5 Print / WhatsApp / Publish.
// Each section has its own papers, dates, times, syllabus and notes.
// A section with no own papers uses the shared class sheet until edited.
export default async function DateSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const classes = exam
    ? [...new Map(exam.sections.map((s) => [s.class_id, { id: s.class_id, name: s.className, sort: s.sort }])).values()]
        .sort((a, b) => a.sort - b.sort)
    : [];
  const section = exam?.sections.find((s) => s.id === sp.section)
    ?? exam?.sections.find((s) => s.class_id === sp.cls)
    ?? exam?.sections[0];
  const cls = classes.find((c) => c.id === section?.class_id) ?? classes[0];
  const sectionsOfClass = exam?.sections.filter((s) => s.class_id === cls?.id) ?? [];

  type P = {
    id: string; class_id: string; section_id: string | null; subject_id: string;
    paper_date: string; starts_at: string | null; ends_at: string | null;
    syllabus: string | null; subjects: { name: string };
  };
  let all: P[] = [];
  let notes = { instructions: "", parent_note: "" };
  if (exam) {
    const res = await supabase.from("exam_papers")
      .select("id, class_id, section_id, subject_id, paper_date, starts_at, ends_at, syllabus, subjects(name)")
      .eq("exam_id", exam.id).order("paper_date").order("starts_at");
    if (!res.error) all = (res.data ?? []) as unknown as P[];
    else {
      const plain = await supabase.from("exam_papers")
        .select("id, class_id, subject_id, paper_date, starts_at, ends_at, subjects(name)")
        .eq("exam_id", exam.id).order("paper_date").order("starts_at");
      all = ((plain.data ?? []) as unknown as Omit<P, "section_id" | "syllabus">[])
        .map((x) => ({ ...x, section_id: null, syllabus: null }));
    }
    const n = await supabase.from("exams").select("instructions, parent_note").eq("id", exam.id).maybeSingle();
    if (!n.error && n.data) notes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };
  }
  if (section?.dateInstructions || section?.dateParentNote) {
    notes = {
      instructions: section.dateInstructions ?? notes.instructions,
      parent_note: section.dateParentNote ?? notes.parent_note,
    };
  }
  const shown = exam && section ? effectivePapers(all, section.id, section.class_id) : [];
  const ownSheet = !!section && all.some((p) => p.section_id === section.id);
  const published = !!section?.dateSheetPublishedAt;
  const [{ data: subjects }, { data: classSubjects }] = await Promise.all([
    supabase.from("subjects").select("id, name").order("name"),
    section
      ? supabase.from("section_subjects").select("subject_id, subjects(name)").eq("section_id", section.id)
      : Promise.resolve({ data: [] }),
  ]);
  const autoSubjects = ((classSubjects ?? []) as unknown as { subject_id: string; subjects: { name: string } }[])
    .map((x) => ({ id: x.subject_id, name: x.subjects.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const base = exam && section ? `/principal/exams/date-sheet?exam=${exam.id}&section=${section.id}` : "/principal/exams/date-sheet";
  const cell = { border: "1px solid #94A3B8", padding: "8px 10px", textAlign: "left" as const };
  const savedNote = sp.saved === "sheet" ? "Saved. This section date sheet is updated. Other sections did not change."
    : sp.saved === "notes" ? "Saved. Instructions for this section will print under its date sheet."
    : sp.saved === "paper" ? "Paper saved on this section sheet."
    : sp.saved === "removed" ? "Paper removed from this section sheet."
    : sp.saved?.startsWith("copied-") ? `Copied ${sp.saved.slice(7)} papers to this section. Check dates, then publish.`
    : sp.saved === "date-published" ? "This section date sheet is published. Its parents can see it."
    : sp.saved === "date-unpublished" ? "This section date sheet is unpublished. Its parents cannot see it now."
    : sp.saved?.startsWith("sent-") ? "Date sheet sent to this section parents on WhatsApp or SMS."
    : sp.saved ? "Done." : "";

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Date Sheet" sub="Choose exam, class and section. Each section has its own date sheet.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="date-sheet" />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {savedNote && <div className="notice-ok">{savedNote}</div>}
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then the date sheet shows here.</Empty>}

        {exam && section && (
          <>
            <section className="grid gap-3 rounded-[16px] border-2 border-[#14213D] bg-white p-4 md:grid-cols-3">
              <form method="get" action="/principal/exams/date-sheet" className="flex flex-col gap-2">
                <label className="text-[16px] font-black" htmlFor="exam-select">1. Exam</label>
                <select id="exam-select" name="exam" defaultValue={exam.id} className={selectCls}>
                  {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
                <button className="btn-ghost" type="submit">Open exam</button>
              </form>
              <form method="get" action="/principal/exams/date-sheet" className="flex flex-col gap-2">
                <input type="hidden" name="exam" value={exam.id} />
                <label className="text-[16px] font-black" htmlFor="class-select">2. Class</label>
                <select id="class-select" name="cls" defaultValue={cls?.id} className={selectCls}>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button className="btn-ghost" type="submit">Open class</button>
              </form>
              <form method="get" action="/principal/exams/date-sheet" className="flex flex-col gap-2">
                <input type="hidden" name="exam" value={exam.id} />
                <label className="text-[16px] font-black" htmlFor="section-select">3. Section</label>
                <select id="section-select" name="section" defaultValue={section.id} className={selectCls}>
                  {sectionsOfClass.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.className}-{s.name}{s.dateSheetPublishedAt ? " (published)" : " (draft)"}
                    </option>
                  ))}
                </select>
                <button className="btn-ghost" type="submit">Open section</button>
              </form>
            </section>

            <div className={`rounded-[16px] border-2 p-4 text-[17px] font-black ${published ? "border-[#16A34A] bg-[#DCFCE7] text-[#14532D]" : "border-[#F97316] bg-[#FFF7ED] text-[#7C2D12]"}`}>
              {section.className}-{section.name}: {published
                ? "Date sheet Published. Parents of this section can see it."
                : "Date sheet Draft. Parents cannot see it until you publish this section."}
              {!ownSheet && shown.length > 0 && " This section is using the shared class sheet. Your first edit makes its own copy."}
            </div>

            <section className="grid gap-3 md:grid-cols-4">
              <form action={setSectionDateSheetPublished} className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                <input type="hidden" name="exam_id" value={exam.id} />
                <input type="hidden" name="section_id" value={section.id} />
                <input type="hidden" name="publish" value={published ? "0" : "1"} />
                <input type="hidden" name="back_to" value={base} />
                <button className={`${bigBtn} ${published ? "bg-[#64748B]" : "bg-[#16A34A]"}`} type="submit">
                  {published ? "Unpublish this section" : "Publish this section"}
                </button>
                <p className="mt-2 text-[14px] font-bold text-[#475569]">Only {section.className}-{section.name} changes.</p>
              </form>
              <div className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                <Link href={`/print/date-sheet?exam=${exam.id}&section=${section.id}`} target="_blank" className={`${bigBtn} bg-[#2563EB]`}>
                  Print this section
                </Link>
                <p className="mt-2 text-[14px] font-bold text-[#475569]">One sheet for {section.className}-{section.name}.</p>
              </div>
              <div className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                <Link href={`/print/date-sheet?exam=${exam.id}&all=1`} target="_blank" className={`${bigBtn} bg-[#7C3AED]`}>
                  Print all sections
                </Link>
                <p className="mt-2 text-[14px] font-bold text-[#475569]">Every section, one sheet per page.</p>
              </div>
              <form action={sendDateSheet} className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                <input type="hidden" name="exam_id" value={exam.id} />
                <input type="hidden" name="section_id" value={section.id} />
                <input type="hidden" name="back_to" value={base} />
                <button className={`${bigBtn} bg-[#0F766E]`} type="submit" disabled={!published}>
                  WhatsApp this section
                </button>
                <p className="mt-2 text-[14px] font-bold text-[#475569]">
                  {published ? "Only parents of this section get it." : "Publish this section first."}
                </p>
              </form>
            </section>

            <section className="card bg-white">
              <h2 className="h2">4. Papers for {section.className}-{section.name}</h2>
              <p className="muted">Change date, time or syllabus, then Save. Only this section changes.</p>
              {shown.length ? (
                <form action={savePaperSheet} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="exam_id" value={exam.id} />
                  <input type="hidden" name="section_id" value={section.id} />
                  <input type="hidden" name="back_to" value={base} />
                  {shown.map((p) => (
                    <div key={p.id} className="grid items-end gap-2 rounded-xl border-2 border-[#E2E8F0] p-3 md:grid-cols-[1fr_170px_130px_130px_2fr]">
                      <input type="hidden" name="paper_id" value={p.id} />
                      <b>{p.subjects.name}<span className="block text-[14px] font-black text-[#7C3AED]">{dayLabel(p.paper_date)}</span></b>
                      <label className="field">Date<input className="input" type="date" name={`date_${p.id}`} defaultValue={p.paper_date} /></label>
                      <label className="field">Starts<input className="input" type="time" name={`starts_${p.id}`} defaultValue={p.starts_at?.slice(0, 5) ?? ""} /></label>
                      <label className="field">Ends<input className="input" type="time" name={`ends_${p.id}`} defaultValue={p.ends_at?.slice(0, 5) ?? ""} /></label>
                      <label className="field">Syllabus<input className="input" name={`syllabus_${p.id}`} defaultValue={p.syllabus ?? ""} placeholder="Ch 04, 06, 07, 09" /></label>
                    </div>
                  ))}
                  <button className="btn self-start" type="submit">Save this section sheet</button>
                </form>
              ) : (
                autoSubjects.length ? (
                  <form action={saveAutoSubjects} className="mt-3 flex flex-col gap-3">
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="section_id" value={section.id} />
                    <input type="hidden" name="back_to" value={base} />
                    <p className="text-[16px] font-black text-[#14213D]">Subjects auto-picked from this class. Choose each paper date. Day comes automatically.</p>
                    {autoSubjects.map((x) => (
                      <div key={x.id} className="grid items-end gap-2 rounded-xl border-2 border-[#E2E8F0] p-3 md:grid-cols-[1fr_190px_2fr]">
                        <input type="hidden" name="subject_id" value={x.id} />
                        <b>{x.name}</b>
                        <label className="field">Date<input className="input" type="date" name={`date_${x.id}`} required /></label>
                        <label className="field">Syllabus<input className="input" name={`syllabus_${x.id}`} placeholder="Ch 04, 06, 07, 09" /></label>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="field">Starts<input className="input" type="time" name="starts_at" /></label>
                      <label className="field">Ends<input className="input" type="time" name="ends_at" /></label>
                      <button className="btn" type="submit">Save date sheet</button>
                    </div>
                  </form>
                ) : <Empty>No papers and no class subjects yet. Add a paper manually below, or copy another section sheet.</Empty>
              )}
              {shown.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {shown.map((p) => (
                    <form key={p.id} action={removeSectionPaper}>
                      <input type="hidden" name="exam_id" value={exam.id} />
                      <input type="hidden" name="section_id" value={section.id} />
                      <input type="hidden" name="subject_id" value={p.subject_id} />
                      <input type="hidden" name="back_to" value={base} />
                      <button className="btn-ghost" type="submit">Remove {p.subjects.name}</button>
                    </form>
                  ))}
                </div>
              )}
              <details className="mt-4 rounded-[14px] border-2 border-[#CBD5E1] p-3">
                <summary className="cursor-pointer text-[17px] font-black">Add a paper or copy another section</summary>
                <form action={addSectionPaper} className="mt-3 grid items-end gap-2 md:grid-cols-[1fr_170px_130px_130px_2fr_auto]">
                  <input type="hidden" name="exam_id" value={exam.id} />
                  <input type="hidden" name="section_id" value={section.id} />
                  <input type="hidden" name="back_to" value={base} />
                  <label className="field">Subject
                    <select className="input" name="subject_id" required>
                      {(subjects ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </label>
                  <label className="field">Date<input className="input" type="date" name="paper_date" required /></label>
                  <label className="field">Starts<input className="input" type="time" name="starts_at" /></label>
                  <label className="field">Ends<input className="input" type="time" name="ends_at" /></label>
                  <label className="field">Syllabus<input className="input" name="syllabus" placeholder="Ch 04, 06, 07, 09" /></label>
                  <button className="btn" type="submit">Add paper</button>
                </form>
                <form action={copyDateSheet} className="mt-4 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="exam_id" value={exam.id} />
                  <input type="hidden" name="section_id" value={section.id} />
                  <input type="hidden" name="back_to" value={base} />
                  <label className="field flex-1">Copy date sheet from another section
                    <select className="input" name="source_section" required>
                      {exam.sections.filter((s) => s.id !== section.id).map((s) => (
                        <option key={s.id} value={s.id}>{s.className}-{s.name}</option>
                      ))}
                    </select>
                  </label>
                  <button className="btn-ghost" type="submit">Copy to this section</button>
                </form>
                <p className="muted mt-2 text-[14px] font-bold">Copy replaces this section papers and instructions. Other sections do not change.</p>
              </details>
            </section>

            <form action={saveExamNotes} className="card bg-white">
              <input type="hidden" name="exam_id" value={exam.id} />
              <input type="hidden" name="section_id" value={section.id} />
              <input type="hidden" name="back_to" value={base} />
              <h2 className="h2">5. Instructions for this section</h2>
              <p className="muted">These print under this section sheet. One point per line.</p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="field">Instruction for students
                  <textarea className="input" name="instructions" rows={4} defaultValue={notes.instructions} />
                </label>
                <label className="field">Dear parents
                  <textarea className="input" name="parent_note" rows={4} defaultValue={notes.parent_note} />
                </label>
              </div>
              <button className="btn mt-3" type="submit">Save instructions</button>
            </form>
          </>
        )}
      </div>

      {exam && section && (
        <section id="print-area" className="card bg-white">
          <div className="mb-4 text-center">
            <div className="text-[28px] leading-tight font-black text-[#14213D]">{SCHOOL}</div>
            <div className="text-[17px] font-black text-[#475569]">{me.campus_name}</div>
            <div className="text-[22px] font-black text-[#7C3AED]">Date Sheet · {exam.name}</div>
            <div className="text-[17px] font-black text-[#14213D]">{section.className}-{section.name}</div>
            <div className="text-[14px] font-bold text-[#475569]">
              {published ? "Published" : "Draft — parents cannot see it until you publish this section"}
            </div>
          </div>
          {!shown.length ? (
            <Empty>No papers on this section date sheet yet.</Empty>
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
                    <td style={{ ...cell, fontWeight: 900 }}>{dayLabel(p.paper_date).split(" ").slice(0, 1).join(" ")}</td>
                    <td style={{ ...cell, fontWeight: 900 }}>{new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</td>
                    <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                    <td style={cell}>{p.syllabus ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {notes.instructions && (
            <div className="mt-4"><b>Instruction for students:</b>
              {notes.instructions.split("\n").filter(Boolean).map((l, i) => <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>)}
            </div>
          )}
          {notes.parent_note && (
            <div className="mt-3"><b>Dear parents:</b>
              {notes.parent_note.split("\n").filter(Boolean).map((l, i) => <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>)}
            </div>
          )}
          <span className="no-print"><PrintButton /></span>
        </section>
      )}
    </>
  );
}
