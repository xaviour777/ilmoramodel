"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveAndSendDateSheet, saveSmoothDateSheet } from "../actions";

export type SheetRow = { subject_id: string; date: string; syllabus: string };
type Opt = { id: string; name: string };

const selectCls = "min-h-[56px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";
const inputCls = "min-h-[52px] w-full rounded-[10px] border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-bold text-[#14213D]";
const bigBtn = "flex min-h-[58px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[17px] font-black text-white shadow-[0_4px_0_#14213D]";

const dayName = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })
    : "";

// Smooth date sheet, exactly the approved preview:
// 1 Choose class, 2 Add papers, 3 Print. No Open buttons — changing a
// dropdown opens that sheet at once. Subjects auto-pick from the class,
// any subject can be added or removed, day comes from the date.
export function DateSheetEditor(props: {
  terms: (Opt & { year: number })[];
  exams: { id: string; name: string; termId: string; year: number }[];
  years: number[];
  classes: Opt[];
  sections: Opt[];
  subjects: Opt[];
  autoSubjectIds: string[];
  termId: string;
  classId: string;
  sectionId: string; // section id, or "all" for all sections same
  examId: string;
  rows: SheetRow[];
  instructions: string;
  parentNote: string;
  printHref: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<(SheetRow & { key: number; newName: string })[]>(
    props.rows.map((r, i) => ({ ...r, key: i, newName: "" })),
  );
  const [newTest, setNewTest] = useState(false);
  const [newName, setNewName] = useState("");
  const [newYear, setNewYear] = useState(props.years[0] ?? new Date().getFullYear());
  const [newTerm, setNewTerm] = useState(props.termId);
  const go = (term: string, cls: string, section: string, exam = props.examId) =>
    router.push(`/principal/exams/date-sheet?term=${term}&cls=${cls}&section=${section}${exam ? `&exam=${exam}` : ""}`);
  const examValue = newTest ? "__new" : props.examId || `term:${props.termId}`;
  const withYear = (name: string, year: number) =>
    new RegExp(`\\b${year}\\b`).test(name) ? name : `${name} ${year}`;
  const set = (key: number, patch: Partial<SheetRow & { newName: string }>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = () => {
    const used = new Set(rows.map((r) => r.subject_id));
    const next = props.autoSubjectIds.find((id) => !used.has(id)) ?? "";
    setRows((rs) => [...rs, { key: Math.max(0, ...rs.map((r) => r.key)) + 1, subject_id: next, date: "", syllabus: "", newName: "" }]);
  };
  const auto = props.subjects.filter((s) => props.autoSubjectIds.includes(s.id));
  const rest = props.subjects.filter((s) => !props.autoSubjectIds.includes(s.id));

  return (
    <form action={saveSmoothDateSheet} className="flex flex-col gap-4">
      <input type="hidden" name="term_id" value={newTest ? newTerm : props.termId} />
      <input type="hidden" name="class_id" value={props.classId} />
      <input type="hidden" name="section_id" value={props.sectionId} />
      <input type="hidden" name="exam_id" value={newTest ? "" : props.examId} />
      <input type="hidden" name="exam_name" value={newTest ? newName : ""} />
      <input type="hidden" name="exam_year" value={newTest ? newYear : ""} />

      <section className="grid gap-3 md:grid-cols-3">
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Exam
          <select aria-label="Exam" className={selectCls} value={examValue}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__new") { setNewTest(true); return; }
              setNewTest(false);
              if (v.startsWith("term:")) go(v.slice(5), props.classId, props.sectionId, "");
              else {
                const ex = props.exams.find((x) => x.id === v);
                go(ex?.termId ?? props.termId, props.classId, props.sectionId, v);
              }
            }}>
            {props.terms.map((t) => {
              const ex = props.exams.find((x) => x.termId === t.id && /exam/i.test(x.name));
              return ex
                ? <option key={t.id} value={ex.id}>{withYear(ex.name, ex.year)}</option>
                : <option key={t.id} value={`term:${t.id}`}>{withYear(/exam$/i.test(t.name) ? t.name : `${t.name} Exam`, t.year)}</option>;
            })}
            {props.exams.filter((x) => !/exam/i.test(x.name)).map((x) => (
              <option key={x.id} value={x.id}>{withYear(x.name, x.year)}</option>
            ))}
            <option value="__new">+ New test / exam (write name)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Class
          <select aria-label="Class" className={selectCls} value={props.classId}
            onChange={(e) => go(props.termId, e.target.value, "first")}>
            {props.classes.map((c) => <option key={c.id} value={c.id}>Class: {c.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Section
          <select aria-label="Section" className={selectCls} value={props.sectionId}
            onChange={(e) => go(props.termId, props.classId, e.target.value)}>
            {props.sections.map((s) => <option key={s.id} value={s.id}>Section: {s.name}</option>)}
            <option value="all">All sections same</option>
          </select>
        </label>
      </section>

      {newTest && (
        <section className="grid gap-3 rounded-[16px] border-2 border-[#7C3AED] bg-[#F5F3FF] p-4 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Test / exam name
            <input aria-label="Test name" className={inputCls} placeholder="Monthly Test September"
              value={newName} onChange={(e) => setNewName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Year
            <select aria-label="Year" className={selectCls} value={newYear}
              onChange={(e) => setNewYear(Number(e.target.value))}>
              {props.years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Term
            <select aria-label="Term" className={selectCls} value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}>
              {props.terms.filter((t, i, a) => a.findIndex((x) => x.name === t.name) === i)
                .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <p className="text-[14px] font-bold text-[#475569] md:col-span-3">
            Saving makes this test with the year in its name, for example Monthly Test September {newYear}. Next year can be picked here too.
          </p>
        </section>
      )}

      <section className="rounded-[16px] border-2 border-[#14213D] bg-white p-4">
        <div className="mb-2 hidden grid-cols-[1.2fr_1fr_1.4fr_48px] gap-2 text-[13px] font-black text-[#475569] md:grid">
          <span>Subject</span><span>Date</span><span>Syllabus</span><span />
        </div>
        <div className="flex flex-col gap-2">
          {rows.map((r) => (
            <div key={r.key} className="grid grid-cols-[1fr_48px] items-start gap-2 md:grid-cols-[1.2fr_1fr_1.4fr_48px]">
              <div className="flex flex-col gap-2">
                <select aria-label="Subject" name="row_subject" className={inputCls} value={r.subject_id}
                  onChange={(e) => set(r.key, { subject_id: e.target.value })}>
                  <option value="">Choose subject</option>
                  {auto.length > 0 && (
                    <optgroup label="Class subjects">
                      {auto.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </optgroup>
                  )}
                  {rest.length > 0 && (
                    <optgroup label="All subjects">
                      {rest.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </optgroup>
                  )}
                  <option value="__new">+ New subject</option>
                </select>
                {r.subject_id === "__new" && (
                  <input aria-label="New subject name" name="row_new" className={inputCls} placeholder="Write subject name"
                    value={r.newName} onChange={(e) => set(r.key, { newName: e.target.value })} />
                )}
                {r.subject_id !== "__new" && <input type="hidden" name="row_new" value="" />}
              </div>
              <div className="col-span-2 md:col-span-1">
                <input aria-label="Paper date" type="date" name="row_date" className={inputCls} value={r.date}
                  onChange={(e) => set(r.key, { date: e.target.value })} />
                {dayName(r.date) && <div className="mt-1 text-[14px] font-black text-[#7C3AED]">{dayName(r.date)}</div>}
              </div>
              <input aria-label="Syllabus" name="row_syllabus" className={`${inputCls} col-span-2 md:col-span-1`}
                placeholder="Chapter 1" value={r.syllabus}
                onChange={(e) => set(r.key, { syllabus: e.target.value })} />
              <button type="button" aria-label="Remove subject"
                className="row-start-1 min-h-[52px] rounded-[10px] bg-[#FEE2E2] text-[22px] font-black text-[#B91C1C] md:col-start-4"
                onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                ×
              </button>
            </div>
          ))}
          {rows.length === 0 && <p className="text-[16px] font-bold text-[#475569]">No subjects yet. Tap Add subject.</p>}
        </div>
        <button type="button" onClick={addRow}
          className="mt-3 min-h-[54px] w-full rounded-[12px] border-2 border-dashed border-[#7C3AED] bg-[#F5F3FF] text-[17px] font-black text-[#5B21B6]">
          + Add subject
        </button>

        <details className="mt-4 rounded-[12px] border-2 border-[#E2E8F0] p-3">
          <summary className="cursor-pointer text-[16px] font-black">Instructions for parents (optional)</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="field">Instruction for students
              <textarea className="input" name="instructions" rows={3} defaultValue={props.instructions} />
            </label>
            <label className="field">Dear parents
              <textarea className="input" name="parent_note" rows={3} defaultValue={props.parentNote} />
            </label>
          </div>
        </details>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <button type="submit" className={`${bigBtn} bg-[#16A34A]`}>Save date sheet</button>
          {props.printHref ? (
            <Link href={props.printHref} target="_blank" className={`${bigBtn} bg-[#2563EB]`}>Print</Link>
          ) : (
            <span className={`${bigBtn} bg-[#94A3B8]`}>Save first, then print</span>
          )}
          <button type="submit" formAction={saveAndSendDateSheet} className={`${bigBtn} bg-[#047857]`}>
            WhatsApp parents
          </button>
        </div>
        <p className="mt-2 text-[14px] font-bold text-[#475569]">
          WhatsApp saves and publishes this sheet, then shows how many parents will get it. Nothing sends until you tap Send there.
        </p>
      </section>
    </form>
  );
}
