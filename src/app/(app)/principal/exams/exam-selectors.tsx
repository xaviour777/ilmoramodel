"use client";

import { useRouter } from "next/navigation";

const selectCls = "min-h-[54px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";

// Exam + class-section selectors for Admit Cards and Result Report.
// They open at once when changed. No Open buttons. "all" means every
// section of the exam.
export function ExamSelectors(props: {
  base: string;
  exams: { id: string; name: string }[];
  sections: { id: string; name: string }[];
  examId: string;
  sectionId: string;
  allLabel: string;
}) {
  const router = useRouter();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="flex flex-col gap-2 text-[16px] font-black text-[#14213D]">Exam
        <select aria-label="Exam" className={selectCls} value={props.examId}
          onChange={(e) => router.push(`${props.base}?exam=${e.target.value}${props.sectionId === "all" ? "&section=all" : ""}`)}>
          {props.exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-[16px] font-black text-[#14213D]">Class and section
        <select aria-label="Class and section" className={selectCls} value={props.sectionId}
          onChange={(e) => router.push(`${props.base}?exam=${props.examId}&section=${e.target.value}`)}>
          <option value="all">{props.allLabel}</option>
          {props.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
    </div>
  );
}
