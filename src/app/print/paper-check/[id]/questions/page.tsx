import { notFound } from "next/navigation";
import { requireRole } from "@/lib/me";
import { loadTest, maxMarksOf, testLabel } from "@/lib/paper-check/data";
import { OPTION_LETTERS } from "@/lib/paper-check/layout";
import { PrintButton } from "../print-button";
import { isVersionB, versionBKey, versionBQuestions } from "@/lib/paper-check/versions";

const PRINT_CSS = `@page { size: A4; margin: 0; } @media print { .no-print { display: none !important; } .print-root { padding: 0 !important; background: #fff !important; } .sheet { box-shadow: none !important; margin: 0 !important; } }`;

// The question paper that goes with the answer sheets: MCQs with their options, then the written questions.
// Students mark MCQ answers on their own answer sheet, so one paper can be shared or printed for each.
export default async function PrintQuestionPaper({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; key?: string }> }) {
  await requireRole("teacher", "principal", "owner");
  const { id } = await params;
  const sp = await searchParams;
  const test = await loadTest(id);
  if (!test) notFound();
  // AI test maker: version B has its MCQs and options shuffled; ?key=1 prints the answer key for teachers
  const b = sp.v === "B" && isVersionB(test.maker?.b) ? test.maker!.b! : null;
  const mcqs = b ? versionBQuestions(test.mcq_questions, b) : test.mcq_questions;
  const keyLetters = b ? versionBKey(test.mcq_key, b) : test.mcq_key;
  const showKey = sp.key === "1";
  const version = test.maker?.versions ? (b ? " · Version B" : " · Version A") : "";
  const urdu = test.maker?.language ? test.maker.language === "ur" : /[؀-ۿ]/.test(JSON.stringify(test.mcq_questions) + JSON.stringify(test.questions));

  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "210mm" }}>
        <div className="text-sm">Question paper. Students fill MCQ bubbles on their answer sheet and write the answers in its boxes.</div>
        <PrintButton />
      </div>
      <div className="sheet mx-auto bg-white text-black shadow" dir={urdu ? "rtl" : "ltr"}
        style={{ width: "210mm", minHeight: "297mm", padding: "14mm 16mm", fontSize: "11.5pt", lineHeight: 1.45 }}>
        <div style={{ textAlign: "center", borderBottom: "2px solid #000", paddingBottom: "3mm", marginBottom: "4mm" }}>
          <div style={{ fontSize: "15pt", fontWeight: 800 }}>{showKey ? "Answer key · " : ""}{test.title}{version}</div>
          <div>{testLabel(test)} · {test.test_date} · Total marks {maxMarksOf(test)}{test.maker?.minutes ? ` · Time ${test.maker.minutes} min` : ""}</div>
        </div>
        {mcqs.length > 0 && (
          <>
            <div style={{ fontWeight: 800, marginBottom: "2mm" }}>Section A: MCQs ({mcqs.length} × {Number(test.mcq_marks_each)} marks). Fill the right bubble on your answer sheet.</div>
            <ol style={{ paddingInlineStart: "6mm", marginBottom: "5mm" }}>
              {mcqs.map((m, i) => (
                <li key={i} style={{ marginBottom: "2.5mm", breakInside: "avoid" }}>
                  <div>{m.q}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "2mm 8mm" }}>
                    {m.options.map((o, k) => <span key={k} style={showKey && keyLetters[i] === OPTION_LETTERS.at(k) ? { fontWeight: 800, textDecoration: "underline" } : undefined}>({OPTION_LETTERS.at(k)}) {o}</span>)}
                  </div>
                  {showKey && <div style={{ fontWeight: 800 }}>Answer: {keyLetters[i]}</div>}
                </li>
              ))}
            </ol>
          </>
        )}
        {test.questions.length > 0 && (
          <>
            <div style={{ fontWeight: 800, marginBottom: "2mm" }}>Section B: Written questions. Write each answer in its box on the answer sheet.</div>
            <ol style={{ paddingInlineStart: "6mm" }}>
              {test.questions.map((q) => (
                <li key={q.no} style={{ marginBottom: "2.5mm", breakInside: "avoid" }}>
                  {q.prompt} <b>({q.maxMarks} marks)</b>
                  {showKey && (
                    <div style={{ fontSize: "10pt", marginTop: "1mm" }}>
                      <div><b>Marking points:</b> {q.rubric.map((r) => `${r.point} (${r.marks})`).join(", ")}</div>
                      {q.modelAnswer && <div style={{ whiteSpace: "pre-wrap" }}><b>Model answer:</b> {q.modelAnswer}</div>}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
