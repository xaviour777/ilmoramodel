"use client";

import { useRouter } from "next/navigation";

const selectCls = "min-h-[54px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";

// Result Cards selectors open at once when changed. No Open buttons.
export function ResultSelectors(props: {
  exams: { id: string; name: string }[];
  sections: { id: string; name: string }[];
  examId: string;
  sectionId: string;
}) {
  const router = useRouter();
  return (
    <>
      <label className="flex flex-col gap-2 text-[16px] font-black text-[#14213D]">Exam
        <select aria-label="Exam" className={selectCls} value={props.examId}
          onChange={(e) => router.push(`/principal/exams/result-card?exam=${e.target.value}`)}>
          {props.exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </label>
      <label className="mt-4 flex flex-col gap-2 text-[16px] font-black text-[#14213D]">Class and section
        <select aria-label="Class and section" className={selectCls} value={props.sectionId}
          onChange={(e) => router.push(`/principal/exams/result-card?exam=${props.examId}&section=${e.target.value}`)}>
          {props.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
    </>
  );
}
