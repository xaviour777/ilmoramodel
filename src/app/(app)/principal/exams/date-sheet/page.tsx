import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time } from "@/lib/format";
import { dayLabel } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, ExamChips, loadExams, EXAM_STATUS, PRINT_AREA_CSS } from "../examination";
import { sendDateSheet, savePaperSheet, saveExamNotes } from "../actions";

type Search = { exam?: string; cls?: string; saved?: string; error?: string };

// Date Sheet: one exam, papers by class with date and time. Print this page,
// open the notice board print, or send each family only its own papers.
export default async function DateSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  // Syllabus column arrives with migration 20261230000011; before it runs,
  // fall back to the old columns so the page never breaks.
  let papers: unknown[] = [];
  let notes = { instructions: "", parent_note: "" };
  if (exam) {
    const withSyllabus = await supabase.from("exam_papers")
      .select("id, class_id, paper_date, starts_at, ends_at, syllabus, classes(name, sort), subjects(name)")
      .eq("exam_id", exam.id).order("paper_date").order("starts_at");
    if (!withSyllabus.error) papers = withSyllabus.data ?? [];
    else {
      const plain = await supabase.from("exam_papers")
        .select("id, class_id, paper_date, starts_at, ends_at, classes(name, sort), subjects(name)")
        .eq("exam_id", exam.id).order("paper_date").order("starts_at");
      papers = plain.data ?? [];
    }
    const n = await supabase.from("exams").select("instructions, parent_note").eq("id", exam.id).maybeSingle();
    if (!n.error && n.data) notes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };
  }
  type P = { id: string; class_id: string; paper_date: string; starts_at: string | null; ends_at: string | null; syllabus?: string | null; classes: { name: string; sort: number }; subjects: { name: string } };
  const all = papers as P[];
  const classes = [...new Map(all.map((p) => [p.class_id, p.classes])).entries()].sort((a, b) => a[1].sort - b[1].sort);
  const shown = sp.cls ? all.filter((p) => p.class_id === sp.cls) : all;
  const byClass = classes
    .map(([id, c]) => ({ id, name: c.name, papers: shown.filter((p) => p.class_id === id) }))
    .filter((g) => g.papers.length);
  const cell = { border: "1px solid #94A3B8", padding: "8px 10px", textAlign: "left" as const };

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Date Sheet" sub="Pick the exam, check the papers, print it, and send it to parents.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && <Link href={`/print/date-sheet?exam=${exam.id}`} target="_blank" className="btn-ghost">Notice board print</Link>}
        {exam && sp.cls && <Link href={`/print/date-sheet?exam=${exam.id}&cls=${sp.cls}`} target="_blank" className="btn">Print this class sheet</Link>}
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="date-sheet" />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {sp.saved === "sheet" && <div className="notice-ok">Saved. Dates, times and syllabus are updated. Print it or send it to parents.</div>}
        {sp.saved === "notes" && <div className="notice-ok">Saved. Instructions and the parent note will print under the date sheet.</div>}
        {sp.saved && sp.saved !== "sheet" && sp.saved !== "notes" && <div className="notice-ok">Done. The date sheet was sent to parents on WhatsApp or SMS.</div>}
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then the date sheet shows here.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/date-sheet" />}
        {exam && classes.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Class">
            <Link href={`/principal/exams/date-sheet?exam=${exam.id}`} scroll={false}
              className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[16px] font-black ${!sp.cls ? "border-[#7C3AED] bg-[#7C3AED] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>All classes</Link>
            {classes.map(([id, c]) => (
              <Link key={id} href={`/principal/exams/date-sheet?exam=${exam.id}&cls=${id}`} scroll={false}
                className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-4 text-[16px] font-black ${sp.cls === id ? "border-[#7C3AED] bg-[#7C3AED] text-white shadow-[0_3px_0_#14213D]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>{c.name}</Link>
            ))}
          </div>
        )}
        {exam && all.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <form action={sendDateSheet}>
              <input type="hidden" name="exam_id" value={exam.id} />
              <input type="hidden" name="term_id" value={exam.term_id} />
              <input type="hidden" name="back_to" value={`/principal/exams/date-sheet?exam=${exam.id}`} />
              <button className="btn" type="submit">Send to parents on WhatsApp</button>
            </form>
            <span className="muted text-[14px] font-bold">Each family gets only the papers of its own children.</span>
          </div>
        )}
        {exam && shown.length > 0 && (
          <form action={savePaperSheet} className="card bg-white">
            <input type="hidden" name="exam_id" value={exam.id} /><input type="hidden" name="cls" value={sp.cls ?? ""} />
            <h2 className="h2">Edit date sheet{sp.cls ? "" : " (pick one class above to edit its papers)"}</h2>
            <p className="muted">Change any date or time, and write the syllabus for each paper exactly like the old printed sheet, for example Ch 04, 06, 07, 09. Then Save.</p>
            <div className="flex flex-col gap-3">
              {shown.map((p) => (
                <div key={p.id} className="grid items-end gap-2 rounded-xl border-2 border-[#E2E8F0] p-3 md:grid-cols-[1fr_170px_130px_130px_2fr]">
                  <input type="hidden" name="paper_id" value={p.id} />
                  <b>{p.classes.name} · {p.subjects.name}</b>
                  <label className="field">Date<input className="input" type="date" name={`date_${p.id}`} defaultValue={p.paper_date} /></label>
                  <label className="field">Starts<input className="input" type="time" name={`starts_${p.id}`} defaultValue={p.starts_at?.slice(0, 5) ?? ""} /></label>
                  <label className="field">Ends<input className="input" type="time" name={`ends_${p.id}`} defaultValue={p.ends_at?.slice(0, 5) ?? ""} /></label>
                  <label className="field">Syllabus<input className="input" name={`syllabus_${p.id}`} defaultValue={p.syllabus ?? ""} placeholder="Ch 04, 06, 07, 09" /></label>
                </div>
              ))}
            </div>
            <button className="btn mt-3" type="submit">Save date sheet</button>
          </form>
        )}
        {exam && (
          <form action={saveExamNotes} className="card bg-white">
            <input type="hidden" name="exam_id" value={exam.id} /><input type="hidden" name="cls" value={sp.cls ?? ""} />
            <h2 className="h2">Instructions and parent note</h2>
            <p className="muted">These print under the table, like the old sheet. One point per line.</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="field">Instruction for students<textarea className="input" name="instructions" rows={4} defaultValue={notes.instructions} placeholder={"Students must have all the material required for the examination. Borrowing is not allowed."} /></label>
              <label className="field">Dear parents<textarea className="input" name="parent_note" rows={4} defaultValue={notes.parent_note} placeholder={"Paper fund is 500 rupees. Please submit before the exam."} /></label>
            </div>
            <button className="btn mt-3" type="submit">Save instructions</button>
          </form>
        )}
      </div>
      {exam && (
        <section id="print-area" className="card bg-white">
          <div className="mb-4 text-center">
            <div className="text-[24px] font-black text-[#14213D]">{me.campus_name}</div>
            <div className="text-[20px] font-black text-[#7C3AED]">Date Sheet · {exam.name}</div>
            <div className="text-[15px] font-bold text-[#475569]">{EXAM_STATUS[exam.status] ?? exam.status}{exam.status === "draft" ? " — parents cannot see it until you publish the date sheet on the Exam steps page" : ""}</div>
          </div>
          {!all.length ? (
            <Empty>No papers on this date sheet yet. Make it in one tap on the Exam steps page, Date sheet step.</Empty>
          ) : (
            <div className="flex flex-col gap-5">
              {byClass.map((g) => (
                <div key={g.id}>
                  <div className="rounded-t-[12px] bg-[#7C3AED] px-4 py-2 text-[18px] font-black text-white">{g.name}</div>
                  <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 16 }}>
                    <thead>
                      <tr style={{ background: "#14213D", color: "#fff" }}>
                        <th style={cell}>Sr</th><th style={cell}>Date</th><th style={cell}>Subject</th><th style={cell}>Syllabus</th><th style={cell}>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.papers.map((p, i) => (
                        <tr key={p.id} style={{ background: i % 2 ? "#F5F3FF" : "#fff" }}>
                          <td style={cell}>{String(i + 1).padStart(2, "0")}</td>
                          <td style={{ ...cell, fontWeight: 900 }}>{dayLabel(p.paper_date)}</td>
                          <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                          <td style={cell}>{p.syllabus ?? ""}</td>
                          <td style={cell}>{time(p.starts_at)}{p.ends_at ? ` to ${time(p.ends_at)}` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
          {notes.instructions && <div className="mt-4"><b>Instruction for students:</b>{notes.instructions.split("\n").filter(Boolean).map((l, i) => <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>)}</div>}
          {notes.parent_note && <div className="mt-3"><b>Dear parents:</b>{notes.parent_note.split("\n").filter(Boolean).map((l, i) => <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>)}</div>}
          <p className="mt-4 text-[14px] font-bold text-[#475569]">Students must reach 15 minutes early with their admit card.</p>
        </section>
      )}
    </>
  );
}
