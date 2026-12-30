"use client";

import { useMemo, useState } from "react";
import { importMarks } from "../actions";
import { importTemplate, matchImport, type ImportStudent, type ImportSubject } from "@/lib/marks-import";

// Step 1 template, step 2 paste or upload, step 3 preview with red errors,
// step 4 confirm. Only clean lines save; red lines stay out until fixed.
export function ImportForm({ examId, examName, sectionId, sectionLabel, totalMarks, students, subjects, locked }: {
  examId: string; examName: string; sectionId: string; sectionLabel: string;
  totalMarks: number; students: ImportStudent[]; subjects: ImportSubject[]; locked: boolean;
}) {
  const [text, setText] = useState("");
  const result = useMemo(
    () => (text.trim() ? matchImport(text, students, subjects, totalMarks) : null),
    [text, students, subjects, totalMarks],
  );
  const download = () => {
    const blob = new Blob([importTemplate(students, subjects)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marks-${sectionLabel.replace(/[^A-Za-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const readFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then(setText);
  };
  const cell = { border: "1px solid #94A3B8", padding: "6px 8px", textAlign: "center" as const };

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3" style={{ borderTop: "8px solid #2563EB" }}>
        <h2 className="h2">1. Get the list ready</h2>
        <p className="text-[16px] font-bold text-[#334155]">
          {sectionLabel} has {students.length} students. Subjects: {subjects.map((s) => s.name).join(", ")}.
          Each subject is out of {totalMarks}, so the total is out of {totalMarks * subjects.length}.
          Type A for absent. The Total column is optional — it is checked against the subject marks.
          Short subject names work too: math, eng, wau. Extra columns like percent and position are ignored.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={download}>Download template (CSV)</button>
          <span className="self-center text-[15px] font-bold text-[#475569]">Roll and name are already filled. Type the marks in Excel, save, then upload below. Or paste straight from Excel.</span>
        </div>
      </section>

      <section className="card flex flex-col gap-3" style={{ borderTop: "8px solid #F97316" }}>
        <h2 className="h2">2. Paste the marks, or choose the file</h2>
        {locked && (
          <p className="notice-bad">Results for {examName} are published, so marks are locked. Unlock the exam on the Exam steps page, Result step, before importing.</p>
        )}
        <label className="field">CSV file
          <input className="input" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} />
        </label>
        <label className="field">Or paste here (first row: Roll, Name, {subjects.map((s) => s.name).join(", ")}, Total)
          <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={"Roll,Name," + subjects.map((s) => s.name).join(",") + ",Total"} />
        </label>
      </section>

      {result && (
        <section className="card flex flex-col gap-3" style={{ borderTop: "8px solid #16A34A" }}>
          <h2 className="h2">3. Check the preview</h2>
          <div className="flex flex-wrap gap-2 text-[16px] font-black">
            <span className="rounded-[12px] bg-[#16A34A] px-4 py-2 text-white">{result.okRows} students ready</span>
            <span className="rounded-[12px] bg-[#2563EB] px-4 py-2 text-white">{result.marksToSave} marks will save</span>
            {result.errorRows > 0 && <span className="rounded-[12px] bg-[#DC2626] px-4 py-2 text-white">{result.errorRows} lines have a problem</span>}
            {result.missingStudents.length > 0
              ? <span className="rounded-[12px] bg-[#DC2626] px-4 py-2 text-white">{result.missingStudents.length} students of this class are not in the list</span>
              : <span className="rounded-[12px] bg-[#16A34A] px-4 py-2 text-white">Every student of this class is in the list</span>}
          </div>
          {result.headerErrors.map((e) => <p key={e} className="notice-bad">{e}</p>)}
          {result.missingStudents.length > 0 && (
            <p className="notice-bad">Missing from the list: {result.missingStudents.map((s) => `${s.roll_no ? `roll ${s.roll_no} ` : ""}${s.full_name}`).join(", ")}. Their marks stay empty until a line for them is added.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 15 }}>
              <thead>
                <tr style={{ background: "#14213D", color: "#fff" }}>
                  <th style={cell}>Line</th><th style={cell}>Roll</th>
                  <th style={{ ...cell, textAlign: "left" }}>Name on list</th>
                  <th style={{ ...cell, textAlign: "left" }}>Matched student</th>
                  {result.subjectsUsed.map((s) => <th key={s.id} style={cell}>{s.name}</th>)}
                  <th style={cell}>Total</th>
                  <th style={{ ...cell, textAlign: "left" }}>Problem</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const bad = r.errors.length > 0 || !r.studentId;
                  const bySubject = new Map(r.cells.map((c) => [c.subjectId, c]));
                  return (
                    <tr key={r.line} style={{ background: bad ? "#FEE2E2" : r.warnings.length ? "#FEF3C7" : "#F0FDF4" }}>
                      <td style={cell}>{r.line}</td>
                      <td style={cell}>{r.roll || "–"}</td>
                      <td style={{ ...cell, textAlign: "left", fontWeight: 800 }}>{r.name || "–"}</td>
                      <td style={{ ...cell, textAlign: "left", fontWeight: 800 }}>{r.studentName || "Not matched"}</td>
                      {result.subjectsUsed.map((s) => {
                        const c = bySubject.get(s.id);
                        return <td key={s.id} style={{ ...cell, fontWeight: 700 }}>{c ? (c.absent ? "A" : c.obtained) : "–"}</td>;
                      })}
                      <td style={{ ...cell, fontWeight: 900 }}>{r.cells.length ? r.total : "–"}{r.sheetTotal !== null && r.sheetTotal !== r.total ? ` (list: ${r.sheetTotal})` : ""}</td>
                      <td style={{ ...cell, textAlign: "left", fontWeight: 800, color: bad ? "#B91C1C" : "#166534" }}>
                        {bad ? r.errors.join(" ") : r.warnings.length ? r.warnings.join(" ") : "Ready"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[15px] font-bold text-[#475569]">
            Red lines do not save. Fix them in the list above and the preview updates at once.
            Saving the same file again is safe — marks are updated, never doubled.
          </p>
          <form action={importMarks}>
            <input type="hidden" name="exam_id" value={examId} />
            <input type="hidden" name="section_id" value={sectionId} />
            <input type="hidden" name="csv" value={text} />
            <button className="btn" type="submit" disabled={locked || result.okRows === 0}>
              4. Save {result.marksToSave} marks for {result.okRows} students
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
