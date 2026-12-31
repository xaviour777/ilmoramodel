"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";

export type MarkOption = { id: string; name: string };
export type MarkStudent = {
  id: string; name: string; roll: string | null;
  value: string; locked: boolean; focus?: boolean;
};
export type MissingSubject = { id: string; name: string; missing: number; href: string };

const selectCls = "min-h-[56px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";
const inputCls = "min-h-[52px] w-full rounded-[10px] border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-bold text-[#14213D]";
const bigBtn = "flex min-h-[58px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[17px] font-black text-white shadow-[0_4px_0_#14213D]";

// Approved subject-wise Marks Sheet: choose exam, class, section and
// subject; total marks stay in front of every student (28 / 30), A means
// absent, Enter moves to the next student. Saving writes the same marks
// table Result Cards read, so total, percentage, grade, position and the
// automatic remark update there for the same exam and section.
export function SubjectMarksEditor(props: {
  action: (formData: FormData) => Promise<void>;
  basePath: string;
  principal: boolean;
  exams: MarkOption[];
  classes: MarkOption[];
  sections: MarkOption[];
  subjects: MarkOption[];
  classSubjects: MarkOption[];
  terms: (MarkOption & { year: number })[];
  years: number[];
  examId: string;
  examName: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  subjectId: string;
  subjectName: string;
  testDate: string;
  totalMarks: number;
  bands: { grade: string; min: number }[];
  students: MarkStudent[];
  locked: boolean;
  saved: boolean;
  error: string;
  missingSubjects: MissingSubject[];
  missingTotal: number;
  allSubjectsHref: string;
  resultHref: string;
  importHref: string;
}) {
  const router = useRouter();
  const [newTest, setNewTest] = useState(false);
  const [newName, setNewName] = useState("");
  const [newYear, setNewYear] = useState(props.years[0] ?? new Date().getFullYear());
  const [newTerm, setNewTerm] = useState(props.terms[0]?.id ?? "");
  const [total, setTotal] = useState(props.totalMarks);
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(props.students.map((s) => [s.id, s.value])),
  );
  const filled = props.students.filter((s) => (values[s.id] ?? "").trim()).length;
  const gradeOf = (raw: string) => {
    const v = raw.trim();
    if (!v) return "—";
    if (v.toUpperCase() === "A") return "Absent";
    const n = Number(v);
    if (Number.isNaN(n) || total <= 0) return "Check";
    return [...props.bands].sort((a, b) => b.min - a.min)
      .find((b) => (n / total) * 100 >= b.min)?.grade ?? "F";
  };
  const go = (patch: Record<string, string>) => {
    const q = new URLSearchParams({
      exam: props.examId, cls: props.classId, section: props.sectionId, subject: props.subjectId,
      ...patch,
    });
    router.push(`${props.basePath}?${q.toString()}`);
  };
  const day = /^\d{4}-\d{2}-\d{2}$/.test(props.testDate)
    ? new Date(props.testDate + "T00:00:00Z").toLocaleDateString("en-GB", {
        weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      })
    : "";

  return (
    <form action={props.action} className="flex flex-col gap-4">
      <input type="hidden" name="exam_id" value={newTest ? "" : props.examId} />
      <input type="hidden" name="exam_name" value={newTest ? newName : ""} />
      <input type="hidden" name="exam_year" value={newTest ? newYear : ""} />
      <input type="hidden" name="term_id" value={newTest ? newTerm : ""} />
      <input type="hidden" name="class_id" value={props.classId} />
      <input type="hidden" name="section_id" value={props.sectionId} />
      <input type="hidden" name="subject_id" value={props.subjectId} />

      <section className="no-print grid gap-3 md:grid-cols-3">
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Exam
          <select aria-label="Exam" className={selectCls} value={newTest ? "__new" : props.examId}
            onChange={(e) => {
              if (e.target.value === "__new") { setNewTest(true); return; }
              setNewTest(false);
              go({ exam: e.target.value });
            }}>
            {props.exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            {props.principal && <option value="__new">+ New test / exam (write name)</option>}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Class
          <select aria-label="Class" className={selectCls} value={props.classId}
            onChange={(e) => go({ cls: e.target.value, section: "", subject: "" })}>
            {props.classes.map((c) => <option key={c.id} value={c.id}>Class: {c.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Section
          <select aria-label="Section" className={selectCls} value={props.sectionId}
            onChange={(e) => go({ section: e.target.value, subject: "" })}>
            {props.sections.map((s) => <option key={s.id} value={s.id}>Section: {s.name}</option>)}
          </select>
        </label>
      </section>

      {newTest && (
        <section className="no-print grid gap-3 rounded-[16px] border-2 border-[#2563EB] bg-[#EFF6FF] p-4 md:grid-cols-3">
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
              {props.terms.map((t) => <option key={t.id} value={t.id}>{t.name} {t.year}</option>)}
            </select>
          </label>
          <p className="text-[14px] font-bold text-[#475569] md:col-span-3">
            Saving makes this test with the year in its name, links this section, and puts these marks in Result Cards.
          </p>
        </section>
      )}

      <section className="no-print grid gap-3 md:grid-cols-3">
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Subject
          <select aria-label="Subject" className={`${selectCls} bg-[#DBEAFE]`} value={props.subjectId}
            onChange={(e) => go({ subject: e.target.value })}>
            {props.classSubjects.length > 0 && (
              <optgroup label="Class subjects">
                {props.classSubjects.map((s) => <option key={s.id} value={s.id}>Subject: {s.name}</option>)}
              </optgroup>
            )}
            {props.subjects.filter((s) => !props.classSubjects.some((x) => x.id === s.id)).length > 0 && (
              <optgroup label={props.principal ? "All subjects" : "My subjects"}>
                {props.subjects.filter((s) => !props.classSubjects.some((x) => x.id === s.id))
                  .map((s) => <option key={s.id} value={s.id}>Subject: {s.name}</option>)}
              </optgroup>
            )}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Test date{day ? ` · ${day}` : ""}
          <input aria-label="Test date" type="date" name="test_date" className={inputCls}
            defaultValue={props.testDate} disabled={!props.principal || props.locked} />
        </label>
        <label className="flex flex-col gap-1 text-[15px] font-black text-[#14213D]">Total marks
          <input aria-label="Total marks" type="number" name="total_marks" min={1} max={1000}
            className={`${inputCls} text-center text-[20px] font-black`} value={total}
            disabled={!props.principal || props.locked}
            onChange={(e) => setTotal(Number(e.target.value) || 0)} />
        </label>
      </section>

      {props.error && <div className="notice-bad no-print">{props.error}</div>}
      {props.saved && (
        <section className="no-print rounded-[16px] border-2 border-[#16A34A] bg-[#DCFCE7] p-4">
          <div className="text-[18px] font-black text-[#14532D]">
            Marks saved. They are now in Result Cards for {props.className}-{props.sectionName}: total, percentage, grade, position and remark update there.
          </div>
          {props.missingTotal > 0 ? (
            <p className="mt-1 text-[15px] font-bold text-[#7C2D12]">
              Still missing: {props.missingSubjects.map((s) => `${s.name} (${s.missing})`).join(", ")}.
              Missing subjects count as 0 until their marks are saved.
            </p>
          ) : (
            <p className="mt-1 text-[15px] font-bold text-[#14532D]">All subject marks are in for this section. Result cards are ready to check and publish.</p>
          )}
          {props.resultHref && (
            <Link href={props.resultHref} className={`${bigBtn} mt-3 bg-[#16A34A]`}>Go to Result Cards</Link>
          )}
        </section>
      )}
      {!props.saved && props.missingTotal > 0 && (
        <section className="no-print rounded-[16px] border-2 border-[#F97316] bg-[#FFF7ED] p-4">
          <div className="text-[17px] font-black text-[#7C2D12]">Missing subjects in this section</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {props.missingSubjects.map((s) => (
              <Link key={s.id} href={s.href}
                className="inline-flex min-h-[44px] items-center rounded-full border-2 border-[#F97316] bg-white px-3 text-[15px] font-black text-[#7C2D12]">
                {s.name}: {s.missing} missing
              </Link>
            ))}
          </div>
          <p className="mt-2 text-[14px] font-bold text-[#475569]">Tap a subject, add its marks and Save. Result Cards use every subject, so a missing subject counts as 0.</p>
        </section>
      )}

      <section id="print-area" className="rounded-[16px] border-2 border-[#14213D] bg-white p-4">
        <div className="mb-3 text-center">
          <div className="text-[24px] font-black text-[#14213D]">Model Science School &amp; College (Allahabad)</div>
          <div className="text-[19px] font-black text-[#2563EB]">
            Marks Sheet — {props.subjectName} · {props.className}-{props.sectionName}
          </div>
          <div className="text-[15px] font-black text-[#475569]">
            {newTest ? `${newName || "New test"} ${newYear}` : props.examName}
            {day ? ` · Test: ${day}` : " · Test date not set"}
          </div>
        </div>
        <div className="mb-3 rounded-[12px] bg-[#14213D] p-3 text-[17px] font-black text-white">
          Total marks: {total} · Teacher gives every student marks out of {total}
          <span className="float-right">{filled} of {props.students.length} filled</span>
        </div>
        {props.locked && (
          <p className="notice-bad mb-3">This section result is published, so its marks are locked. Unpublish this section on Result Cards to correct a mark. Other sections stay editable.</p>
        )}
        <div className="grid grid-cols-[44px_1fr_128px_72px] gap-2 border-b-2 border-[#14213D] pb-2 text-[13px] font-black text-[#475569]">
          <span>Roll</span><span>Student</span><span>Obtained / Total</span><span>Grade</span>
        </div>
        {props.students.map((s, i) => (
          <div key={s.id}
            className={`grid grid-cols-[44px_1fr_128px_72px] items-center gap-2 border-b border-[#E2E8F0] py-1.5 ${s.focus ? "rounded-[10px] border-2 border-[#F97316] bg-[#FFF7ED] px-1" : ""}`}>
            <span className="text-right text-[14px] font-black text-[#64748B]">{s.roll ?? i + 1}</span>
            <span className="min-w-0 truncate text-[16px] font-extrabold text-[#14213D]">{s.name}</span>
            <span className="flex items-center gap-1.5">
              <input type="hidden" name="student_id" value={s.id} />
              <input data-mark-input aria-label={`${s.name} marks out of ${total}`}
                className="min-h-[50px] w-[64px] rounded-[10px] border-2 border-[#94A3B8] bg-white px-1 text-center text-[18px] font-black text-[#14213D]"
                name={`m_${s.id}`} inputMode="decimal" autoComplete="off"
                placeholder="A"
                disabled={props.locked || s.locked}
                value={values[s.id] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [s.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const inputs = [...document.querySelectorAll<HTMLInputElement>("[data-mark-input]:not(:disabled)")];
                  const next = inputs[inputs.indexOf(e.currentTarget) + 1];
                  if (next) { next.focus(); next.select(); }
                }} />
              <b className="text-[16px] text-[#14213D]">/ {total}</b>
            </span>
            <b className="text-[16px] text-[#14213D]">{gradeOf(values[s.id] ?? "")}</b>
          </div>
        ))}
        {!props.students.length && <p className="py-4 text-[16px] font-bold text-[#475569]">No students in this section.</p>}
        <p className="mt-3 text-[14px] font-bold text-[#475569]">Type A for absent. Press Enter for the next student. Blank means not entered yet.</p>
      </section>

      <section className="no-print grid gap-3 md:grid-cols-3">
        {!props.locked && props.students.length > 0 ? (
          <button type="submit" className={`${bigBtn} bg-[#16A34A]`}>Save marks</button>
        ) : (
          <span className={`${bigBtn} bg-[#94A3B8]`}>Marks locked</span>
        )}
        <PrintButton label="Print subject sheet" className={`${bigBtn} bg-[#2563EB]`} />
        {props.allSubjectsHref ? (
          <Link href={props.allSubjectsHref} className={`${bigBtn} bg-[#7C3AED]`}>All subjects total</Link>
        ) : props.resultHref ? (
          <Link href={props.resultHref} className={`${bigBtn} bg-[#7C3AED]`}>Go to Result Cards</Link>
        ) : (
          <span className={`${bigBtn} bg-[#7C3AED]`}>Save goes to Result Cards</span>
        )}
      </section>
      {props.importHref && (
        <p className="no-print text-[15px] font-bold text-[#475569]">
          Whole class list in Excel? <Link href={props.importHref} className="font-black text-[#16A34A] underline">Import marks CSV</Link> — imported marks also go to the same Result Cards.
        </p>
      )}
    </form>
  );
}
