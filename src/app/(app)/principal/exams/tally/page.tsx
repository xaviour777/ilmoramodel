import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { parseGrid } from "@/lib/marks-import";
import { PageHead, Empty } from "@/components/ilm";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet, EXAM_STATUS } from "../examination";

type Search = { exam?: string; section?: string; saved?: string; sheet?: string };

// Tally check: the class list against the marks list, before publishing.
// Missing marks, extra names, duplicates, absent children and totals that
// do not add up are all counted in big numbers, then listed by name.
export default async function TallyPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const rows = sheet?.rows ?? [];
  const subjects = sheet?.subjects ?? [];

  // Extra marks: saved for this exam, but the child is not in this section
  // now, or the subject is not one of this section subjects.
  type Extra = { student_id: string; subject_id: string; obtained: number | null; is_absent: boolean; students: { full_name: string; section_id: string | null; status: string } | null; subjects: { name: string } };
  const allMarks = exam ? await fetchAll<Extra>((a, b) =>
    supabase.from("marks").select("student_id, subject_id, obtained, is_absent, students(full_name, section_id, status), subjects(name)")
      .eq("exam_id", exam.id).order("id").range(a, b) as unknown as PromiseLike<{ data: Extra[] | null; error: unknown }>) : [];
  const inClass = new Set(rows.map((r) => r.student.id));
  const subjectIds = new Set(subjects.map((s) => s.id));
  const extra = section ? allMarks.filter((m) =>
    (m.students?.section_id === section.id && !subjectIds.has(m.subject_id)) ||
    (inClass.has(m.student_id) && !subjectIds.has(m.subject_id))) : [];

  const complete = rows.filter((r) => subjects.length && r.entered === subjects.length);
  const partial = rows.filter((r) => r.entered > 0 && r.entered < subjects.length);
  const none = rows.filter((r) => r.entered === 0);
  const absentCells = rows.reduce((t, r) => t + r.cells.filter((c) => c === "A").length, 0);
  const missingCells = rows.reduce((t, r) => t + (subjects.length - r.entered), 0);
  const dupRolls = [...rows.reduce((m, r) => {
    if (r.student.roll_no) m.set(r.student.roll_no, [...(m.get(r.student.roll_no) ?? []), r.student.full_name]);
    return m;
  }, new Map<string, string[]>())].filter(([, names]) => names.length > 1);
  const dupNames = [...rows.reduce((m, r) => {
    const k = r.student.full_name.trim().toLowerCase();
    return m.set(k, [...(m.get(k) ?? []), r.student.full_name]);
  }, new Map<string, string[]>())].filter(([, names]) => names.length > 1);

  // Optional: paste Roll,Name,Total from the handwritten sheet and compare.
  const sheetRows = sp.sheet ? parseGrid(sp.sheet) : [];
  const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const head = (sheetRows[0] ?? []).map(norm);
  const hasHead = head.some((h) => ["roll", "name", "total"].includes(h));
  const body = hasHead ? sheetRows.slice(1) : sheetRows;
  const totalCol = hasHead ? head.findIndex((h) => h === "total") : 2;
  const rollCol = hasHead ? head.findIndex((h) => h === "roll" || h === "rollno") : 0;
  const nameCol = hasHead ? head.findIndex((h) => h === "name" || h === "student") : 1;
  const mismatches: string[] = [];
  const sheetNames = new Set<string>();
  for (const cells of body) {
    const roll = rollCol >= 0 ? cells[rollCol] ?? "" : "";
    const name = nameCol >= 0 ? cells[nameCol] ?? "" : "";
    const totalRaw = totalCol >= 0 ? cells[totalCol] ?? "" : "";
    if (!roll && !name) continue;
    const row = rows.find((r) => (roll && norm(r.student.roll_no ?? "") === norm(roll)) || (name && norm(r.student.full_name) === norm(name)));
    if (!row) { mismatches.push(`On the handwritten list but not in this class: ${[roll && `roll ${roll}`, name].filter(Boolean).join(" ")}.`); continue; }
    sheetNames.add(row.student.id);
    const t = Number(totalRaw);
    if (totalRaw && !Number.isNaN(t) && t !== row.total) {
      mismatches.push(`${row.student.full_name}: handwritten total ${t}, marks in the app add up to ${row.total}.`);
    }
  }
  const notOnSheet = sp.sheet ? rows.filter((r) => !sheetNames.has(r.student.id)) : [];

  const imported = sp.saved?.startsWith("imported-") ? sp.saved.split("-").slice(1).map(Number) : null;
  const big = (label: string, value: number, color: string) => (
    <div className="rounded-[16px] p-4 text-center text-white" style={{ background: color }}>
      <div className="text-[36px] leading-10 font-black">{value}</div>
      <div className="text-[15px] font-black">{label}</div>
    </div>
  );
  const cell = { border: "1px solid #94A3B8", padding: "6px 8px", textAlign: "center" as const };
  const list = (title: string, color: string, items: string[], emptyText: string) => (
    <section className="card" style={{ borderTop: `8px solid ${color}` }}>
      <h2 className="h2">{title} ({items.length})</h2>
      {items.length ? (
        <ul className="mt-2 flex flex-col gap-1 text-[16px] font-bold text-[#14213D]">
          {items.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      ) : <p className="mt-1 text-[16px] font-bold text-[#166534]">{emptyText}</p>}
    </section>
  );

  return (
    <>
      <PageHead kick="Examination" title="Tally check" sub="Class list against marks list. Fix every red count before you publish.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && <Link href={`/principal/exams/import?exam=${exam.id}&section=${section.id}`} className="btn-ghost">Import marks</Link>}
        {exam && section && <Link href={`/principal/exams/marks-sheet?exam=${exam.id}&section=${section.id}`} className="btn-ghost">Marks sheet</Link>}
      </PageHead>
      <div className="flex flex-col gap-4">
        <ExaminationCards />
        {imported && (
          <div className="notice-ok">
            Import saved: {imported[1]} marks for {imported[0]} students{imported[2] ? `, ${imported[2]} lines were left out because of a problem` : ""}.
            Now check the tally below.
          </div>
        )}
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page first.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/tally" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/tally" />}
        {exam && section && sheet && (
          <>
            <p className="text-[17px] font-black text-[#14213D]">
              {exam.name} · {section.className}-{section.name} · {EXAM_STATUS[exam.status] ?? exam.status} ·
              {" "}{subjects.length} subjects, each out of {exam.total_marks}, total out of {exam.total_marks * subjects.length}
            </p>
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
              {big("students in class", rows.length, "#14213D")}
              {big("complete results", complete.length, "#16A34A")}
              {big("partly entered", partial.length, "#F97316")}
              {big("no marks at all", none.length, none.length ? "#DC2626" : "#16A34A")}
              {big("marks still missing", missingCells, missingCells ? "#DC2626" : "#16A34A")}
              {big("absent marks (A)", absentCells, "#7C3AED")}
              {big("extra marks", extra.length, extra.length ? "#DC2626" : "#16A34A")}
              {big("duplicate roll or name", dupRolls.length + dupNames.length, dupRolls.length + dupNames.length ? "#DC2626" : "#16A34A")}
            </div>
            {missingCells === 0 && rows.length > 0 && !extra.length && (
              <div className="notice-ok">Tally is clean: every child in the class has every subject mark. You can publish from the Exam steps page, Result step.</div>
            )}
            {list("No marks yet", "#DC2626",
              none.map((r) => `${r.student.roll_no ? `${r.student.roll_no}. ` : ""}${r.student.full_name}`),
              "Every child has at least one mark.")}
            {list("Partly entered — missing subjects count as 0", "#F97316",
              partial.map((r) => `${r.student.full_name}: ${subjects.filter((s, i) => r.cells[i] === null).map((s) => s.name).join(", ")} missing (${r.entered} of ${subjects.length} in)`),
              "No partly entered results.")}
            {list("Absent", "#7C3AED",
              rows.flatMap((r) => subjects.filter((s, i) => r.cells[i] === "A").map((s) => `${r.student.full_name}: absent in ${s.name}`)),
              "No absent marks.")}
            {list("Extra marks — subject not in this class list", "#DC2626",
              extra.map((m) => `${m.students?.full_name ?? "Unknown"}: ${m.subjects.name} ${m.is_absent ? "A" : m.obtained ?? ""} (not counted in totals)`),
              "No extra marks.")}
            {list("Duplicates in the class list", "#DC2626",
              [...dupRolls.map(([roll, names]) => `Roll ${roll}: ${names.join(", ")}`),
               ...dupNames.map(([, names]) => `Same name: ${names.join(", ")} (use roll numbers when importing)`)],
              "No duplicate roll numbers or names.")}

            <section className="card" style={{ borderTop: "8px solid #2563EB" }}>
              <h2 className="h2">Compare with the handwritten sheet</h2>
              <p className="mt-1 text-[15px] font-bold text-[#475569]">
                Paste Roll, Name, Total from the paper sheet. Totals that do not match, names not in the class,
                and class children missing from the sheet are listed.
              </p>
              <form className="mt-3 flex flex-col gap-2">
                <input type="hidden" name="exam" value={exam.id} />
                <input type="hidden" name="section" value={section.id} />
                <textarea className="input" name="sheet" rows={6} defaultValue={sp.sheet ?? ""} placeholder={"Roll,Name,Total\n1,Child Name,132"} />
                <button className="btn self-start" type="submit">Compare totals</button>
              </form>
              {sp.sheet && (
                <div className="mt-3 flex flex-col gap-1 text-[16px] font-bold">
                  {mismatches.length ? mismatches.map((x, i) => <p key={i} className="text-[#B91C1C]">{x}</p>)
                    : <p className="text-[#166534]">Every total on the handwritten sheet matches the app.</p>}
                  {notOnSheet.length > 0 && (
                    <p className="text-[#B91C1C]">In the class but not on the handwritten sheet ({notOnSheet.length}): {notOnSheet.map((r) => r.student.full_name).join(", ")}.</p>
                  )}
                </div>
              )}
            </section>

            <section className="card overflow-x-auto bg-white">
              <h2 className="h2">Totals worked out again</h2>
              <table className="mt-2 w-full" style={{ borderCollapse: "collapse", fontSize: 15 }}>
                <thead>
                  <tr style={{ background: "#14213D", color: "#fff" }}>
                    <th style={cell}>Roll</th>
                    <th style={{ ...cell, textAlign: "left" }}>Student</th>
                    {subjects.map((s) => <th key={s.id} style={cell}>{s.name}</th>)}
                    <th style={cell}>Total</th><th style={cell}>%</th><th style={cell}>Grade</th><th style={cell}>Position</th><th style={cell}>Check</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const flag = r.entered === 0 ? "No marks" : r.entered < subjects.length ? "Incomplete" : r.cells.includes("A") ? "Absent subject" : "OK";
                    return (
                      <tr key={r.student.id} style={{ background: flag === "OK" ? (i % 2 ? "#F0FDF4" : "#fff") : "#FEF3C7" }}>
                        <td style={cell}>{r.student.roll_no ?? i + 1}</td>
                        <td style={{ ...cell, textAlign: "left", fontWeight: 800 }}>{r.student.full_name}</td>
                        {r.cells.map((c, j) => <td key={j} style={{ ...cell, fontWeight: 700 }}>{c ?? "–"}</td>)}
                        <td style={{ ...cell, fontWeight: 900 }}>{r.entered ? `${r.total}/${r.outOf}` : "–"}</td>
                        <td style={{ ...cell, fontWeight: 900 }}>{r.entered ? pct(r.percent, 1) : "–"}</td>
                        <td style={{ ...cell, fontWeight: 900 }}>{r.grade || "–"}</td>
                        <td style={{ ...cell, fontWeight: 900 }}>{r.position ? ordinal(r.position) : "–"}</td>
                        <td style={{ ...cell, fontWeight: 900, color: flag === "OK" ? "#166534" : "#B91C1C" }}>{flag}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rows.length && <Empty>No students in this section.</Empty>}
            </section>
          </>
        )}
      </div>
    </>
  );
}
