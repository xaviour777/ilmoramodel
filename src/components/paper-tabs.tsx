import { Tabs } from "./tabs";
import { moduleOn } from "@/lib/modules";

// Tests to scan, the question bank and board-style papers and the homework tutor report share the Papers & AI menu entry.
// The AI test maker tab shows only at schools with that premium module.
export async function PaperTabs({ current }: { current: "tests" | "maker" | "bank" | "papers" | "tutor" }) {
  const maker = await moduleOn("testmaker");
  return (
    <Tabs current={current} tabs={[
      { id: "tests", label: "Tests", href: "/teacher/paper-check" },
      ...(maker ? [{ id: "maker", label: "AI test maker", href: "/teacher/paper-check/maker" }] : []),
      { id: "bank", label: "Question bank", href: "/teacher/paper-check/bank" },
      { id: "papers", label: "Make a paper", href: "/teacher/paper-check/papers" },
      { id: "tutor", label: "Tutor report", href: "/teacher/tutor-report" },
    ]} />
  );
}
