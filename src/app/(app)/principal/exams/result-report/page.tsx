import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { printSchool } from "@/lib/print-school";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, loadExams, loadSheet, PRINT_AREA_CSS, type SheetRow } from "../examination";
import { ExamSelectors } from "../exam-selectors";

type Search = { exam?: string; section?: string };

// Result Report: one exam, one section or all sections. Pass %, strong
// and weak subject, top students and subject averages, from the same
// marks the Result Cards read. Nothing here changes marks or cards.
// Pass is 40% or more, the same line as the Result Card. Pass % counts
// only students with complete marks; incomplete students are shown
// separately so the number never hides missing marks.
const REPORT_CSS = `@media print {
  @page { size: A4 portrait; margin: 10mm; }
  #print-area { position: absolute; left: 0; top: 0; width: 100%; }
  .report-box, .report-row { break-inside: avoid; page-break-inside: avoid; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .report-box *, .report-row * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}`;

const bigBtn = "flex min-h-[64px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[19px] font-black text-white shadow-[0_4px_0_#14213D]";
const PASS_LINE = 0.4;

type Scored = SheetRow & { sectionLabel: string; subjectCount: number };
const statusOf = (r: Scored) =>
  r.entered === 0 ? "none" : r.entered < r.subjectCount ? "incomplete" : r.percent >= PASS_LINE ? "passed" : "failed";

function summarise(rows: Scored[]) {
  const passed = rows.filter((r) => statusOf(r) === "passed").length;
  const failed = rows.filter((r) => statusOf(r) === "failed").length;
  const incomplete = rows.filter((r) => statusOf(r) === "incomplete").length;
  const none = rows.filter((r) => statusOf(r) === "none").length;
  const complete = passed + failed;
  const withMarks = rows.filter((r) => r.entered > 0);
  return {
    students: rows.length, passed, failed, incomplete, none, complete,
    passPercent: complete ? passed / complete : null,
    averagePercent: withMarks.length ? withMarks.reduce((t, r) => t + r.percent, 0) / withMarks.length : null,
  };
}

export default async function ResultReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sectionId = !exam ? ""
    : sp.section === "all" ? "all"
    : exam.sections.find((s) => s.id === sp.section)?.id ?? exam.sections[0]?.id ?? "";
  const chosen = !exam ? [] : sectionId === "all" ? exam.sections : exam.sections.filter((s) => s.id === sectionId);
  const brand = await printSchool(me.campus_name);
  const school = brand.name || "Model Science School";
  const scopeLabel = sectionId === "all" ? `All sections (${chosen.length})`
    : chosen[0] ? `${chosen[0].className}-${chosen[0].name}` : "";
  const publishedCount = chosen.filter((s) => s.resultPublishedAt).length;

  const sheets = exam && chosen.length
    ? await Promise.all(chosen.map(async (section) => ({ section, sheet: await loadSheet(supabase, exam, section.id) })))
    : [];
  const rows: Scored[] = sheets.flatMap(({ section, sheet }) =>
    sheet.rows.map((r) => ({ ...r, sectionLabel: `${section.className}-${section.name}`, subjectCount: sheet.subjects.length })));
  const sum = summarise(rows);

  // Subject averages by subject name, so All sections joins the same
  // subject across classes. Absent counts as 0; missing is not counted.
  const bySubject = new Map<string, { name: string; sum: number; entered: number; absent: number }>();
  for (const { sheet } of sheets) {
    sheet.subjects.forEach((sub, i) => {
      const key = sub.name.trim().toLowerCase();
      const agg = bySubject.get(key) ?? { name: sub.name, sum: 0, entered: 0, absent: 0 };
      for (const r of sheet.rows) {
        const cell = r.cells[i];
        if (cell === null || cell === undefined) continue;
        agg.entered++;
        if (cell === "A") agg.absent++;
        else agg.sum += cell;
      }
      bySubject.set(key, agg);
    });
  }
  const subjectAverages = [...bySubject.values()]
    .map((a) => ({ ...a, average: a.entered ? a.sum / a.entered : null, averagePercent: a.entered && exam ? a.sum / a.entered / exam.total_marks : null }))
    .sort((a, b) => (b.averagePercent ?? -1) - (a.averagePercent ?? -1) || a.name.localeCompare(b.name));
  const scoredSubjects = subjectAverages.filter((a) => a.averagePercent !== null);
  const strong = scoredSubjects[0];
  const weak = scoredSubjects.length > 1 ? scoredSubjects[scoredSubjects.length - 1] : undefined;

  const top = rows.filter((r) => r.entered > 0)
    .sort((a, b) => b.percent - a.percent || b.total - a.total || a.student.full_name.localeCompare(b.student.full_name))
    .slice(0, 10);
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

  const statBox = (label: string, value: string, color: string, sub: string) => (
    <div className="report-box rounded-[14px] p-4 text-white" style={{ background: color }}>
      <div className="text-[15px] font-black">{label}</div>
      <div className="text-[34px] leading-10 font-black">{value}</div>
      <div className="text-[14px] font-bold">{sub}</div>
    </div>
  );

  return (
    <>
      <style>{PRINT_AREA_CSS + REPORT_CSS}</style>
      <PageHead kick="Examination" title="Result Report" sub="Pick the exam and section. Pass %, strong and weak subjects, top students, subject averages.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
      </PageHead>

      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="result-report" />
        {!exams.length && <Empty>No exam yet. Add marks on the Marks Sheet first, then the report shows here.</Empty>}
        {exam && !exam.sections.length && <Empty>This exam has no classes yet. Add classes on the Date Sheet page first.</Empty>}
        {exam && exam.sections.length > 0 && (
          <section className="rounded-[16px] border-2 border-[#14213D] bg-white p-4">
            <ExamSelectors
              base="/principal/exams/result-report"
              exams={exams.map((e) => ({ id: e.id, name: new RegExp(`\\b${e.year}\\b`).test(e.name) ? e.name : `${e.name} ${e.year}` }))}
              sections={exam.sections.map((s) => ({ id: s.id, name: `${s.className}-${s.name}${s.resultPublishedAt ? " (published)" : " (draft)"}` }))}
              examId={exam.id}
              sectionId={sectionId}
              allLabel={`All sections (${exam.sections.length})`}
            />
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <PrintButton label="Print report" className={`${bigBtn} bg-[#0F766E]`} />
              <Link href={`/principal/exams/result-card?exam=${exam.id}${sectionId !== "all" ? `&section=${sectionId}` : ""}`} className={`${bigBtn} bg-[#16A34A]`}>Result Cards</Link>
              <Link href={`/principal/exams/admit-cards?exam=${exam.id}&section=${sectionId}`} className={`${bigBtn} bg-[#C2410C]`}>Admit Cards</Link>
            </div>
            <p className="mt-2 text-[15px] font-bold text-[#475569]">
              Pass is 40% or more. Pass % counts students with complete marks only; incomplete students are counted separately below.
            </p>
          </section>
        )}
      </div>

      {exam && chosen.length > 0 && (
        <div id="print-area" className="mt-4 flex flex-col gap-4">
          <header className="report-box rounded-[16px] p-4 text-white" style={{ background: brand.color || "#14213D" }}>
            <div className="flex items-center gap-3">
              {brand.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brand.logo} alt="" className="h-12 w-12 shrink-0 rounded-full bg-white object-contain" />
              ) : null}
              <div className="min-w-0">
                <div className="truncate text-[24px] leading-7 font-black">{school}</div>
                <div className="truncate text-[15px] font-bold">{brand.campus} · Result Report · {today}</div>
              </div>
            </div>
            <div className="mt-2 text-[20px] font-black">{exam.name} · {scopeLabel}</div>
            <div className="text-[15px] font-bold">
              {publishedCount === chosen.length
                ? "Published result."
                : publishedCount === 0
                  ? "Draft — not published yet. Marks can still change."
                  : `Draft in part — ${publishedCount} of ${chosen.length} sections published. Marks can still change.`}
            </div>
          </header>

          {!rows.length ? <Empty>No students in {scopeLabel}.</Empty> : (
            <>
              <section className="grid grid-cols-2 gap-3 lg:grid-cols-5 print:grid-cols-5" aria-label="Result summary">
                {statBox("Students", String(sum.students), "#14213D", `${sum.complete} with complete marks`)}
                {statBox("Pass %", sum.passPercent === null ? "–" : pct(sum.passPercent, 1), "#16A34A", "of complete results")}
                {statBox("Passed", String(sum.passed), "#2563EB", "40% or more")}
                {statBox("Failed", String(sum.failed), "#DC2626", "below 40%")}
                {statBox("Incomplete", String(sum.incomplete + sum.none), "#C2410C", `${sum.incomplete} partial · ${sum.none} no marks`)}
              </section>

              <section className="grid gap-3 md:grid-cols-3 print:grid-cols-3" aria-label="Strong and weak subjects">
                <div className="report-box rounded-[16px] border-2 border-[#16A34A] bg-[#DCFCE7] p-4">
                  <div className="text-[15px] font-black text-[#14532D]">Strongest subject</div>
                  <div className="text-[26px] leading-8 font-black text-[#14532D]">{strong ? strong.name : "–"}</div>
                  <div className="text-[15px] font-bold text-[#14532D]">
                    {strong && strong.averagePercent !== null ? `Average ${pct(strong.averagePercent, 1)} · ${strong.average?.toFixed(1)} of ${exam.total_marks}` : "No marks entered yet."}
                  </div>
                </div>
                <div className="report-box rounded-[16px] border-2 border-[#DC2626] bg-[#FEE2E2] p-4">
                  <div className="text-[15px] font-black text-[#7F1D1D]">Weakest subject</div>
                  <div className="text-[26px] leading-8 font-black text-[#7F1D1D]">{weak ? weak.name : "–"}</div>
                  <div className="text-[15px] font-bold text-[#7F1D1D]">
                    {weak && weak.averagePercent !== null ? `Average ${pct(weak.averagePercent, 1)} · ${weak.average?.toFixed(1)} of ${exam.total_marks}` : "Only one subject has marks."}
                  </div>
                </div>
                <div className="report-box rounded-[16px] border-2 border-[#14213D] bg-white p-4">
                  <div className="text-[15px] font-black text-[#475569]">Class average</div>
                  <div className="text-[26px] leading-8 font-black text-[#14213D]">{sum.averagePercent === null ? "–" : pct(sum.averagePercent, 1)}</div>
                  <div className="text-[15px] font-bold text-[#475569]">Average of students with marks. Missing subjects count as 0.</div>
                </div>
              </section>

              <section className="report-box rounded-[16px] border-2 border-[#14213D] bg-white p-4" aria-label="Top students">
                <h2 className="text-[22px] font-black text-[#14213D]">Top students</h2>
                {top.length ? (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse text-left">
                      <thead>
                        <tr className="border-b-2 border-[#14213D] text-[15px] font-black text-[#475569]">
                          <th className="py-2 pr-3">Position</th><th className="py-2 pr-3">Student</th>
                          <th className="py-2 pr-3">Class</th><th className="py-2 pr-3">Total</th>
                          <th className="py-2 pr-3">%</th><th className="py-2">Grade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {top.map((r, i) => (
                          <tr key={r.student.id} className="report-row border-b border-[#E2E8F0] text-[16px] font-bold text-[#14213D]">
                            <td className="py-2 pr-3 font-black">{ordinal(i + 1)}</td>
                            <td className="py-2 pr-3 font-black">{r.student.roll_no ? `${r.student.roll_no}. ` : ""}{r.student.full_name}</td>
                            <td className="py-2 pr-3">{r.sectionLabel}</td>
                            <td className="py-2 pr-3">{r.total}/{r.outOf}</td>
                            <td className="py-2 pr-3 font-black">{pct(r.percent, 1)}</td>
                            <td className="py-2">{r.grade || "–"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="mt-2 text-[16px] font-bold text-[#475569]">No marks entered yet.</p>}
              </section>

              <section className="report-box rounded-[16px] border-2 border-[#14213D] bg-white p-4" aria-label="Subject averages">
                <h2 className="text-[22px] font-black text-[#14213D]">Subject averages</h2>
                <p className="text-[15px] font-bold text-[#475569]">Highest first. Absent counts as 0. Missing marks are not counted.</p>
                {subjectAverages.length ? (
                  <div className="mt-3 flex flex-col gap-2">
                    {subjectAverages.map((a) => (
                      <div key={a.name} className="report-row grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <span className="text-[17px] font-black text-[#14213D]">{a.name}</span>
                          <span className="text-[14px] font-bold text-[#475569]"> · {a.entered} entered{a.absent ? ` · ${a.absent} absent` : ""}</span>
                        </div>
                        <div className="text-[17px] font-black text-[#14213D]">
                          {a.average === null ? "No marks" : `${a.average.toFixed(1)}/${exam.total_marks} · ${pct(a.averagePercent ?? 0, 1)}`}
                        </div>
                        <div className="col-span-2 h-3 overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, (a.averagePercent ?? 0) * 100))}%`, background: a === strong ? "#16A34A" : a === weak ? "#DC2626" : "#2563EB" }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <p className="mt-2 text-[16px] font-bold text-[#475569]">No subjects for this section yet.</p>}
              </section>

              {sectionId === "all" && sheets.length > 1 && (
                <section className="report-box rounded-[16px] border-2 border-[#14213D] bg-white p-4" aria-label="Section results">
                  <h2 className="text-[22px] font-black text-[#14213D]">Every section</h2>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left">
                      <thead>
                        <tr className="border-b-2 border-[#14213D] text-[15px] font-black text-[#475569]">
                          <th className="py-2 pr-3">Class and section</th><th className="py-2 pr-3">Students</th>
                          <th className="py-2 pr-3">Passed</th><th className="py-2 pr-3">Failed</th>
                          <th className="py-2 pr-3">Incomplete</th><th className="py-2 pr-3">Pass %</th><th className="py-2">Average</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sheets.map(({ section, sheet }) => {
                          const s = summarise(sheet.rows.map((r) => ({ ...r, sectionLabel: `${section.className}-${section.name}`, subjectCount: sheet.subjects.length })));
                          return (
                            <tr key={section.id} className="report-row border-b border-[#E2E8F0] text-[16px] font-bold text-[#14213D]">
                              <td className="py-2 pr-3 font-black">{section.className}-{section.name}{section.resultPublishedAt ? "" : " (draft)"}</td>
                              <td className="py-2 pr-3">{s.students}</td>
                              <td className="py-2 pr-3">{s.passed}</td>
                              <td className="py-2 pr-3">{s.failed}</td>
                              <td className="py-2 pr-3">{s.incomplete + s.none}</td>
                              <td className="py-2 pr-3 font-black">{s.passPercent === null ? "–" : pct(s.passPercent, 1)}</td>
                              <td className="py-2">{s.averagePercent === null ? "–" : pct(s.averagePercent, 1)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
