import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { printSchool } from "@/lib/print-school";
import { examCompleteness } from "@/lib/marks-guard";
import { PageHead, Empty } from "@/components/ilm";
import { ResultIntimationCard } from "@/components/result-intimation-card";
import { AutoPrint, PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { setExamStatus, unlockExamMarks } from "../../actions";
import { saveResultRemark } from "../actions";
import { ExaminationCards, loadExams, loadSheet, PRINT_AREA_CSS } from "../examination";
import { ResultSelectors } from "./selectors";

type Search = { exam?: string; section?: string; student?: string; all?: string; q?: string; print?: string; saved?: string; error?: string };

// Automatic remark by overall grade. A saved student or class remark
// overrides this. Boundaries: A+ 90+, A 80+, B 70+, C 60+, D 50+, E 40+, F below 40.
const remarkFor = (percent: number) =>
  percent >= 0.9 ? "Outstanding performance! Keep up the exceptional dedication and hard work."
  : percent >= 0.8 ? "Excellent work and consistent effort. Keep aiming even higher."
  : percent >= 0.7 ? "Good effort and steady progress. With a little more focus, can achieve top grades."
  : percent >= 0.6 ? "Satisfactory performance. Needs regular revision and more concentration in class."
  : percent >= 0.5 ? "Needs improvement. Daily practice and extra attention at home are recommended."
  : percent >= 0.4 ? "Below expectations. Requires serious effort, regular study habits, and guidance."
  : "Unsatisfactory performance. Immediate attention and a parent-teacher meeting are required.";

// Printed card follows the school Result Intimation Card template: photo on
// the right, father name, achievement, grade system, admin office note.
// Print all: one card per A4 page. Single print: only the selected student.
const BATCH_CSS = `@media print {
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; }
  #print-area { position: absolute; left: 0; top: 0; width: 210mm; gap: 0 !important; }
  .result-card { width: 190mm !important; height: 277mm; margin: 10mm auto !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .result-card:last-child { break-after: auto; page-break-after: auto; }
  .result-card * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}`;

const bigBtn = "flex min-h-[64px] w-full items-center justify-center rounded-[14px] px-4 text-center text-[19px] font-black text-white shadow-[0_4px_0_#14213D]";
const selectCls = "min-h-[54px] w-full rounded-[12px] border-2 border-[#94A3B8] bg-white px-3 text-[17px] font-black text-[#14213D]";

export default async function ResultCardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const all = sp.all === "1";
  const row = sheet?.rows.find((r) => r.student.id === sp.student) ?? sheet?.rows[0];
  const published = !!section?.resultPublishedAt;
  const brand = await printSchool(me.campus_name);
  const completeness = exam && section && !published ? await examCompleteness(supabase, exam.id, section.id) : null;
  const q = (sp.q ?? "").trim().toLowerCase();
  const listed = (sheet?.rows ?? []).filter((r) =>
    !q || r.student.full_name.toLowerCase().includes(q) || String(r.student.roll_no ?? "").toLowerCase().includes(q));

  let termName = "";
  let sessionName = "";
  const attendance = new Map<string, string>();
  if (exam && section && sheet?.rows.length) {
    const { data: term } = await supabase.from("terms")
      .select("name, academic_sessions(name, starts_on, ends_on)").eq("id", exam.term_id).maybeSingle();
    const t = term as unknown as { name: string; academic_sessions: { name: string; starts_on: string; ends_on: string } } | null;
    termName = t?.name ?? "";
    sessionName = t?.academic_sessions?.name ?? "";
    const session = t?.academic_sessions;
    if (session) {
      const att = await fetchAll<{ student_id: string; status: string }>((a, b) =>
        supabase.from("attendance").select("student_id, status").eq("section_id", section.id)
          .gte("date", session.starts_on).lte("date", session.ends_on).order("id").range(a, b) as unknown as PromiseLike<{ data: { student_id: string; status: string }[] | null; error: unknown }>);
      for (const r of sheet.rows) {
        const mine = att.filter((x) => x.student_id === r.student.id);
        if (mine.length) {
          const present = mine.filter((x) => x.status === "present" || x.status === "late").length;
          attendance.set(r.student.id, `${present} of ${mine.length} days (${pct(present / mine.length)})`);
        }
      }
    }
  }
  const remarksByStudent = new Map<string, string>();
  let classRemark = "";
  if (exam && section) {
    const { data: savedRemarks } = await supabase.from("result_remarks")
      .select("student_id, remark").eq("exam_id", exam.id).eq("section_id", section.id);
    for (const r of (savedRemarks ?? []) as { student_id: string | null; remark: string }[]) {
      if (r.student_id) remarksByStudent.set(r.student_id, r.remark);
      else classRemark = r.remark;
    }
  }
  const shown = all ? sheet?.rows ?? [] : row ? [row] : [];
  const base = exam && section ? `/principal/exams/result-card?exam=${exam.id}&section=${section.id}` : "";
  const studentBase = row ? `${base}&student=${row.student.id}` : base;
  const savedNote = sp.saved === "remark" ? "Remarks saved. The card below shows them."
    : sp.saved === "marks" ? "Marks saved. Total, percentage, grade and position are updated on the card."
    : sp.saved === "status" ? "This section result is published. Its marks are locked. Other sections stay draft."
    : sp.saved === "unlocked" ? "This section result is unpublished and its marks are unlocked. Other sections did not change."
    : sp.saved ? "Saved." : "";

  const cardFor = (r: NonNullable<typeof row>) => {
    const incomplete = r.entered < (sheet?.subjects.length ?? 0);
    const achievement = r.position
      ? `${ordinal(r.position)} position in class of ${sheet?.rows.length ?? 0}${r.position <= 3 ? " — excellent achievement" : ""}`
      : "–";
    return (
      <ResultIntimationCard key={r.student.id} d={{
        school: brand.name || "Model Science School",
        campus: brand.campus,
        logo: brand.logo ?? null,
        term: termName || exam?.name || "",
        session: sessionName,
        studentName: r.student.full_name,
        fatherName: r.student.father_name,
        className: section?.className ?? "",
        sectionName: section?.name ?? "",
        rollNo: r.student.roll_no,
        studentId: r.student.admission_no,
        photoUrl: r.student.photo_url,
        subjects: (sheet?.subjects ?? []).map((s, i) => ({ name: s.name, max: exam?.total_marks ?? 0, obtained: r.cells[i] })),
        totalObtained: r.entered ? r.total : null,
        totalMax: r.outOf,
        percentText: r.entered ? `${(r.percent * 100).toFixed(2)}%` : "–",
        position: r.position ? ordinal(r.position) : "–",
        grade: r.grade,
        status: !r.entered ? "–" : incomplete ? "Incomplete" : r.percent >= 0.4 ? "Passed" : "Failed",
        achievement,
        attendance: attendance.get(r.student.id) ?? "–",
        remarks: remarksByStudent.get(r.student.id) || classRemark || (r.entered ? remarkFor(r.percent) : "No marks entered yet."),
        incompleteNote: incomplete ? `Incomplete result: ${r.entered} of ${sheet?.subjects.length ?? 0} subject marks entered. Missing subjects count as 0.` : null,
        draft: !published,
        classIncharge: "",
      }} />
    );
  };

  const remarksBox = exam && section && sheet ? (
    <details className="no-print rounded-[16px] border-2 border-[#CBD5E1] bg-white p-4">
      <summary className="cursor-pointer text-[18px] font-black text-[#14213D]">Remarks (optional)</summary>
      <p className="mt-2 text-[15px] font-bold text-[#475569]">Leave blank to use the automatic remark for the grade. A student remark replaces the class remark for that child only.</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <form action={saveResultRemark} className="flex flex-col gap-2">
          <input type="hidden" name="exam_id" value={exam.id} />
          <input type="hidden" name="section_id" value={section.id} />
          <input type="hidden" name="back_to" value={all ? `${base}&all=1` : studentBase} />
          <label className="text-[16px] font-black" htmlFor="class-remark">Class remark for {section.className}-{section.name}</label>
          <textarea id="class-remark" name="remark" defaultValue={classRemark} rows={3} maxLength={300} className="rounded-[12px] border-2 border-[#94A3B8] p-3 text-[16px] font-bold" placeholder="Leave blank for the automatic grade remark." />
          <button className="btn-ghost" type="submit">Save class remark</button>
        </form>
        {!all && row && (
          <form action={saveResultRemark} className="flex flex-col gap-2">
            <input type="hidden" name="exam_id" value={exam.id} />
            <input type="hidden" name="section_id" value={section.id} />
            <input type="hidden" name="student_id" value={row.student.id} />
            <input type="hidden" name="back_to" value={studentBase} />
            <label className="text-[16px] font-black" htmlFor="student-remark">Remark for {row.student.full_name}</label>
            <textarea id="student-remark" name="remark" defaultValue={remarksByStudent.get(row.student.id) ?? ""} rows={3} maxLength={300} className="rounded-[12px] border-2 border-[#94A3B8] p-3 text-[16px] font-bold" placeholder={row.entered ? remarkFor(row.percent) : "No marks entered yet."} />
            <button className="btn-ghost" type="submit">Save student remark</button>
          </form>
        )}
      </div>
    </details>
  ) : null;

  return (
    <>
      <style>{PRINT_AREA_CSS + BATCH_CSS}</style>
      {sp.print === "1" && !all && row && <AutoPrint />}
      <PageHead kick="Examination" title="Result Cards" sub="Pick a class, pick a student, print the card. First Term light blue, Mid Term light cream, Final Term white.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
      </PageHead>

      <div className="no-print"><ExaminationCards current="result-card" /></div>
      <div className="no-print flex flex-col gap-4">
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page, then result cards show here.</Empty>}
        {savedNote && <p className="rounded-[13px] border-2 border-[#16A34A] bg-[#DCFCE7] p-3 text-[16px] font-black text-[#14532D]">{savedNote}</p>}
        {sp.error && <p className="rounded-[13px] border-2 border-[#DC2626] bg-[#FEE2E2] p-3 text-[16px] font-black text-[#7F1D1D]">{sp.error}</p>}

        {exam && (
          <>
            <div className={`rounded-[16px] border-2 p-4 text-[18px] font-black ${published ? "border-[#16A34A] bg-[#DCFCE7] text-[#14532D]" : "border-[#F97316] bg-[#FFF7ED] text-[#7C2D12]"}`}>
              {exam.name}{section ? ` · ${section.className}-${section.name}` : ""}: {published
                ? "This section is Published. Its marks are locked and its parents can see the result. Other sections stay as they are."
                : "This section is Draft, not published yet. Its cards are marked DRAFT and its marks can still be edited. Publishing it will not publish other sections."}
            </div>

            {sheet && section && sheet.subjects.some((sub, i) => sheet.rows.some((r) => r.cells[i] === null)) && (
              <div className="rounded-[16px] border-2 border-[#F97316] bg-[#FFF7ED] p-4">
                <div className="text-[17px] font-black text-[#7C2D12]">Missing subjects in this section</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {sheet.subjects.map((sub, i) => {
                    const missing = sheet.rows.filter((r) => r.cells[i] === null).length;
                    if (!missing) return null;
                    return (
                      <Link key={sub.id}
                        href={`/principal/exams/marks-sheet?exam=${exam.id}&cls=${section.class_id}&section=${section.id}&subject=${sub.id}`}
                        className="inline-flex min-h-[44px] items-center rounded-full border-2 border-[#F97316] bg-white px-3 text-[15px] font-black text-[#7C2D12]">
                        {sub.name}: {missing} missing — add marks
                      </Link>
                    );
                  })}
                </div>
                <p className="mt-2 text-[14px] font-bold text-[#475569]">Save each subject on the Marks Sheet, then come back here. Missing subjects count as 0 until saved.</p>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                {published ? (
                  <>
                    <div className={`${bigBtn} bg-[#16A34A]`}>Published, marks locked</div>
                    <p className="mt-2 text-[15px] font-bold text-[#475569]">To correct a mark, unpublish this section first. Other sections do not change.</p>
                    <form action={unlockExamMarks} className="mt-2 flex flex-col gap-2">
                      <input type="hidden" name="exam_id" value={exam.id} />
                      <input type="hidden" name="section_id" value={section?.id ?? ""} />
                      <input type="hidden" name="back_to" value={all ? `${base}&all=1` : studentBase} />
                      <label className="flex items-start gap-2 text-[15px] font-bold text-[#7F1D1D]">
                        <input type="checkbox" name="confirm_unlock" value="1" required className="mt-1 h-5 w-5" />
                        <span>Unpublish this section and unlock its marks.</span>
                      </label>
                      <button className="btn-ghost" type="submit">Unpublish this section</button>
                    </form>
                  </>
                ) : (
                  <form action={setExamStatus} className="flex flex-col gap-2">
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="term_id" value={exam.term_id} />
                    <input type="hidden" name="status" value="results" />
                    <input type="hidden" name="section_id" value={section?.id ?? ""} />
                    <input type="hidden" name="back_to" value={all ? `${base}&all=1` : studentBase} />
                    <button className={`${bigBtn} bg-[#16A34A]`} type="submit">Publish this section</button>
                    {completeness && completeness.missing > 0 && (
                      <label className="flex items-start gap-2 rounded-[12px] border-2 border-[#F97316] bg-[#FFF7ED] p-3 text-[15px] font-bold text-[#7C2D12]">
                        <input type="checkbox" name="confirm_incomplete" value="1" required className="mt-1 h-5 w-5" />
                        <span>{completeness.missing} of {completeness.need} marks are still missing in this section. Publish this section incomplete anyway. Missing subjects count as 0.</span>
                      </label>
                    )}
                    <p className="text-[15px] font-bold text-[#475569]">Only this section publishes. Its marks lock and its parents can see the result.</p>
                  </form>
                )}
              </div>

              <div className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                {all ? (
                  <>
                    <PrintButton label={`Print all ${sheet?.rows.length ?? 0} cards`} className={`${bigBtn} bg-[#2563EB]`} />
                    <p className="mt-2 text-[15px] font-bold text-[#475569]">One card on each A4 page. Choose A4 portrait, margins None, background graphics ON.</p>
                    <Link href={studentBase} className="btn-ghost mt-2">Back to one student</Link>
                  </>
                ) : (
                  <>
                    <Link href={`${base}&all=1`} className={`${bigBtn} bg-[#2563EB]`}>Print all cards ({sheet?.rows.length ?? 0})</Link>
                    <p className="mt-2 text-[15px] font-bold text-[#475569]">Every student of {section ? `${section.className}-${section.name}` : "this class"}, one card per A4 page.</p>
                  </>
                )}
              </div>

              <div className="rounded-[16px] border-2 border-[#14213D] bg-white p-3">
                <Link href={`/principal/exams/whatsapp?exam=${exam.id}${section ? `&section=${section.id}` : ""}`} className={`${bigBtn} bg-[#0F766E]`}>WhatsApp results</Link>
                <p className="mt-2 text-[15px] font-bold text-[#475569]">{published ? "Send this section parents their own child result. Test one first." : "Publish this section first, then send on WhatsApp."}</p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Link href={`/principal/exams/admit-cards?exam=${exam.id}${section ? `&section=${section.id}` : ""}`} className={`${bigBtn} bg-[#C2410C]`}>
                Admit Cards{section ? ` — ${section.className}-${section.name} or all` : ""}
              </Link>
              <Link href={`/principal/exams/result-report?exam=${exam.id}${section ? `&section=${section.id}` : ""}`} className={`${bigBtn} bg-[#0F766E]`}>
                Result Report{section ? ` — ${section.className}-${section.name} pass %` : ""}
              </Link>
            </div>
          </>
        )}
      </div>

      {exam && section && sheet && all && (
        <div className="mt-4 flex flex-col gap-4">
          <p className="no-print text-[17px] font-black text-[#14213D]">
            {sheet.rows.length} cards for {section.className}-{section.name}, one card on each A4 page ({sheet.rows.length} pages).
          </p>
          {remarksBox}
          <div id="print-area" className="flex flex-col gap-4">{shown.map(cardFor)}</div>
          {!shown.length && <Empty>No students in this section.</Empty>}
        </div>
      )}

      {exam && section && sheet && !all && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[380px_1fr]">
          <section className="no-print rounded-[16px] border-2 border-[#14213D] bg-white p-4">
            <ResultSelectors
              exams={exams.map((e) => ({ id: e.id, name: new RegExp(`\\b${e.year}\\b`).test(e.name) ? e.name : `${e.name} ${e.year}` }))}
              sections={exam.sections.map((s) => ({ id: s.id, name: `${s.className}-${s.name}${s.resultPublishedAt ? " (published)" : " (draft)"}` }))}
              examId={exam.id}
              sectionId={section.id}
            />
            <form method="get" action="/principal/exams/result-card" className="mt-4 flex flex-col gap-2">
              <input type="hidden" name="exam" value={exam.id} />
              <input type="hidden" name="section" value={section.id} />
              <label className="text-[16px] font-black text-[#14213D]" htmlFor="student-search">Search student by name or roll</label>
              <input id="student-search" name="q" defaultValue={sp.q ?? ""} autoComplete="off" placeholder="Type name or roll number" className={selectCls} />
              <div className="flex gap-2">
                <button className="btn-ghost flex-1" type="submit">Search</button>
                {q && <Link href={base} className="btn-ghost flex-1 text-center">Show all</Link>}
              </div>
            </form>
            <p className="mt-4 text-[16px] font-black text-[#14213D]">{listed.length} of {sheet.rows.length} students, {section.className}-{section.name}</p>
            <div className="mt-2 max-h-[560px] overflow-y-auto rounded-[12px] border-2 border-[#E2E8F0]">
              {listed.map((r) => (
                <div key={r.student.id} className={`flex items-center gap-2 border-b-2 border-[#E2E8F0] p-2 ${r.student.id === row?.student.id ? "bg-[#DCFCE7]" : "bg-white"}`}>
                  <Link href={`${base}&student=${r.student.id}${q ? `&q=${encodeURIComponent(sp.q ?? "")}` : ""}`} scroll={false} className="min-w-0 flex-1">
                    <span className="block truncate text-[17px] font-black text-[#14213D]">{r.student.roll_no ? `${r.student.roll_no}. ` : ""}{r.student.full_name}</span>
                    <span className="block text-[15px] font-bold text-[#475569]">
                      {r.entered ? `${r.total}/${r.outOf} · ${pct(r.percent, 1)}${r.grade ? ` · Grade ${r.grade}` : ""}${r.position ? ` · ${ordinal(r.position)}` : ""}` : "No marks entered"}
                    </span>
                  </Link>
                  <Link href={`${base}&student=${r.student.id}&print=1`} className="shrink-0 rounded-[10px] bg-[#2563EB] px-3 py-2 text-[15px] font-black text-white">Print</Link>
                </div>
              ))}
              {!listed.length && <p className="p-3 text-[16px] font-bold text-[#475569]">No student matches this search.</p>}
            </div>
          </section>

          <section className="flex min-w-0 flex-col gap-4">
            {row ? (
              <>
                <div className="no-print rounded-[16px] border-2 border-[#14213D] bg-white p-4">
                  <h2 className="text-[24px] font-black text-[#14213D]">{row.student.roll_no ? `${row.student.roll_no}. ` : ""}{row.student.full_name}</h2>
                  <p className="mt-1 text-[17px] font-bold text-[#334155]">
                    {row.entered
                      ? `Total ${row.total}/${row.outOf} · ${pct(row.percent, 1)}${row.grade ? ` · Grade ${row.grade}` : ""}${row.position ? ` · ${ordinal(row.position)} position` : ""}`
                      : "No marks entered yet for this student."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <span className="min-w-[220px] flex-1"><PrintButton label="Print this card" className={`${bigBtn} bg-[#2563EB]`} /></span>
                    <Link href={`/principal/exams/marks-sheet?exam=${exam.id}&cls=${section.class_id}&section=${section.id}&student=${row.student.id}`}
                      className={`${bigBtn} min-w-[220px] flex-1 ${published ? "bg-[#64748B]" : "bg-[#F97316]"}`}>
                      {published ? "Marks locked, view marks" : "Edit marks"}
                    </Link>
                  </div>
                  <p className="mt-2 text-[15px] font-bold text-[#475569]">
                    {published
                      ? "This section is published, so its marks cannot be changed. Unpublish this section above to correct a mark."
                      : "Edit marks opens the subject-wise Marks Sheet for this exam and class. Save there, then Go to Result Cards: total, percentage, grade, position and remark update here."}
                  </p>
                  <Link href={`/print/report-card/${row.student.id}`} target="_blank" className="btn-ghost mt-2">Full session report card</Link>
                </div>
                {remarksBox}
                <div className="overflow-x-auto">
                  <div id="print-area" className="flex flex-col gap-4">{shown.map(cardFor)}</div>
                </div>
              </>
            ) : <Empty>No students in this section.</Empty>}
          </section>
        </div>
      )}
      {exam && !section && <Empty>This exam has no classes yet. Add classes on the Exam steps page.</Empty>}
    </>
  );
}
