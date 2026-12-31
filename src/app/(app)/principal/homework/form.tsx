"use client";

import { useMemo, useState } from "react";
import { assignHomework } from "./actions";

export type SectionOpt = { id: string; label: string; classId: string };
export type SubjectOpt = { sectionId: string; subjectId: string; name: string };

const input = "input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]";
const field = "field text-[15px] font-extrabold text-[#14213D]";

// Class -> section -> subject, then the homework. Subjects follow the section,
// so a teacher only sees subjects of the class they picked.
export function HomeworkForm({ sections, subjects, today }: { sections: SectionOpt[]; subjects: SubjectOpt[]; today: string }) {
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? "");
  const mine = useMemo(() => subjects.filter((s) => s.sectionId === sectionId), [subjects, sectionId]);
  const classLabel = sections.find((s) => s.id === sectionId)?.label ?? "";
  return (
    <form action={assignHomework} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm xl:w-[420px]">
      <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Give homework</h2>
      <p className="muted text-[15px]">Students and parents see it in their app. One WhatsApp per family when you tick the box.</p>
      <label className={field}>Class and section
        <select className={input} name="section_id" required value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className={field}>Subject
        <select className={input} name="subject_id" key={sectionId}>
          <option value="">No subject</option>
          {mine.map((s) => <option key={s.subjectId} value={s.subjectId}>{s.name}</option>)}
        </select>
      </label>
      {mine.length === 0 && <p className="muted text-[14px]">No subjects are set for {classLabel} yet. You can still give homework, or set subjects in Classes &amp; Sections.</p>}
      <label className={field}>Title
        <input className={input} name="title" required placeholder="Exercise 5.3, questions 1 to 10" />
      </label>
      <label className={field}>Instructions
        <textarea className={`${input} min-h-24 py-3`} name="instructions" placeholder="Solve in your copy. Show every step." />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={field}>Due date
          <input className={input} type="date" name="due_on" required min={today} defaultValue={today} />
        </label>
        <label className={field}>Marks
          <input className={input} type="number" name="total_marks" min={0} placeholder="10" />
        </label>
      </div>
      <label className={field}>Attach a file or photo (optional)
        <input className={`${input} py-2.5`} type="file" name="attachment" accept="image/*,.pdf,.doc,.docx" capture="environment" />
      </label>
      <p className="muted text-[13px]">Photo of the board, worksheet PDF or document, up to 10 MB. Parents open it from the homework.</p>
      <label className="flex items-center gap-2.5 text-[15px] font-extrabold text-[#14213D]">
        <input type="checkbox" name="notify_parents" defaultChecked className="h-7 w-7" /> Tell parents on WhatsApp
      </label>
      <button className="btn inline-flex min-h-[52px] w-full items-center justify-center rounded-xl px-5 text-[17px] font-extrabold" type="submit">
        Assign homework
      </button>
    </form>
  );
}
