import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { effectivePapers } from "@/lib/section-exam";
import { Empty, PageHead } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, loadExams, PRINT_AREA_CSS } from "../examination";
import { copyDateSheet, sendDateSheet, setSectionDateSheetPublished } from "../actions";
import { familiesByIds } from "@/lib/outbox";
import { loadMessagingConfig, readyChannels } from "@/lib/deliver";
import { mobilePK } from "@/lib/messages";
import { dayLabel } from "@/lib/exam-flow";
import { DateSheetEditor, type SheetRow } from "./editor";

type Search = { exam?: string; term?: string; cls?: string; section?: string; saved?: string; error?: string; wa?: string };

const SCHOOL = "Model Science School & College (Allahabad)";

// Smooth Date Sheet (Shahid approved preview):
// 1. Choose class, 2. Add papers, 3. Print.
// Exam dropdown is the term, Class shows ALL classes, Section can be one
// section or "All sections same". No Open buttons. Saving a class with
// no exam yet makes the term exam, links its sections and papers.
export default async function DateSheetPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [exams, termsRes, classesRes, sectionsRes, subjectsRes] = await Promise.all([
    loadExams(supabase),
    supabase.from("terms")
      .select("id, name, starts_on, ends_on, academic_sessions(is_current)")
      .order("starts_on"),
    supabase.from("classes").select("id, name, sort").order("sort"),
    supabase.from("sections").select("id, name, class_id").order("name"),
    supabase.from("subjects").select("id, name").order("name"),
  ]);
  type TermRow = { id: string; name: string; starts_on: string; ends_on: string; academic_sessions: { is_current: boolean } | { is_current: boolean }[] | null };
  const termRows = (termsRes.data ?? []) as unknown as TermRow[];
  const isCurrentTerm = (t: TermRow) => Array.isArray(t.academic_sessions)
    ? !!t.academic_sessions[0]?.is_current : !!t.academic_sessions?.is_current;
  const terms = termRows.map((t) => ({ ...t, year: Number(String(t.starts_on).slice(0, 4)), current: isCurrentTerm(t) }));
  const classes = classesRes.data ?? [];
  const allSections = sectionsRes.data ?? [];
  const subjects = subjectsRes.data ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

  const examByParam = exams.find((e) => e.id === sp.exam);
  const term = terms.find((t) => t.id === sp.term)
    ?? terms.find((t) => t.id === examByParam?.term_id)
    ?? terms.find((t) => t.current && t.starts_on <= today && t.ends_on >= today)
    ?? terms.find((t) => t.current)
    ?? terms[0];
  const thisYear = Number(today.slice(0, 4));
  const years = [...new Set([...terms.map((t) => t.year), thisYear, thisYear + 1, thisYear + 2])].sort();
  const termYearOf = (termId: string) => terms.find((t) => t.id === termId)?.year ?? thisYear;
  const termExams = exams.filter((e) => e.term_id === term?.id);
  const sectionByParam = allSections.find((s) => s.id === sp.section);
  const cls = classes.find((c) => c.id === sp.cls)
    ?? classes.find((c) => c.id === sectionByParam?.class_id)
    ?? classes.find((c) => c.id === examByParam?.sections[0]?.class_id)
    ?? classes.find((c) => termExams.some((e) => e.sections.some((s) => s.class_id === c.id)))
    ?? classes[0];
  const sectionsOfClass = allSections.filter((s) => s.class_id === cls?.id);
  // Exam of this term that already holds this class, else the term exam.
  const exam = (examByParam && examByParam.term_id === term?.id ? examByParam : undefined)
    ?? termExams.find((e) => e.sections.some((s) => s.class_id === cls?.id))
    ?? termExams[0];
  const sectionId = sp.section === "all"
    ? "all"
    : sectionsOfClass.find((s) => s.id === sp.section)?.id
      ?? sectionsOfClass.find((s) => exam?.sections.some((x) => x.id === s.id))?.id
      ?? sectionsOfClass[0]?.id
      ?? "all";
  const section = sectionsOfClass.find((s) => s.id === sectionId);
  const examSection = exam?.sections.find((s) => s.id === sectionId);
  const published = sectionId === "all"
    ? sectionsOfClass.length > 0 && sectionsOfClass.every(
        (s) => exam?.sections.find((x) => x.id === s.id)?.dateSheetPublishedAt)
    : !!examSection?.dateSheetPublishedAt;

  type P = {
    id: string; class_id: string; section_id: string | null; subject_id: string;
    paper_date: string; syllabus: string | null; subjects: { name: string };
  };
  let all: P[] = [];
  let notes = { instructions: "", parent_note: "" };
  if (exam) {
    const res = await supabase.from("exam_papers")
      .select("id, class_id, section_id, subject_id, paper_date, syllabus, subjects(name)")
      .eq("exam_id", exam.id).order("paper_date");
    if (!res.error) all = (res.data ?? []) as unknown as P[];
    else {
      const plain = await supabase.from("exam_papers")
        .select("id, class_id, subject_id, paper_date, subjects(name)")
        .eq("exam_id", exam.id).order("paper_date");
      all = ((plain.data ?? []) as unknown as Omit<P, "section_id" | "syllabus">[])
        .map((x) => ({ ...x, section_id: null, syllabus: null }));
    }
    const n = await supabase.from("exams").select("instructions, parent_note").eq("id", exam.id).maybeSingle();
    if (!n.error && n.data) notes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };
  }
  if (examSection?.dateInstructions || examSection?.dateParentNote) {
    notes = {
      instructions: examSection.dateInstructions ?? notes.instructions,
      parent_note: examSection.dateParentNote ?? notes.parent_note,
    };
  }

  const shown = !exam || !cls ? []
    : sectionId === "all"
      ? (all.filter((p) => !p.section_id && p.class_id === cls.id).length
          ? all.filter((p) => !p.section_id && p.class_id === cls.id)
          : sectionsOfClass[0] ? effectivePapers(all, sectionsOfClass[0].id, cls.id) : [])
      : effectivePapers(all, sectionId, cls.id);

  // Subjects auto-picked from the class (this section, or the whole class).
  const autoSectionIds = sectionId === "all" ? sectionsOfClass.map((s) => s.id) : [sectionId];
  const { data: classSubjects } = autoSectionIds.length
    ? await supabase.from("section_subjects").select("subject_id").in("section_id", autoSectionIds)
    : { data: [] as { subject_id: string }[] };
  const autoSubjectIds = [...new Set((classSubjects ?? []).map((x) => x.subject_id))];
  const rows: SheetRow[] = shown.length
    ? shown.map((p) => ({ subject_id: p.subject_id, date: p.paper_date, syllabus: p.syllabus ?? "" }))
    : autoSubjectIds.length
      ? subjects.filter((s) => autoSubjectIds.includes(s.id))
          .map((s) => ({ subject_id: s.id, date: "", syllabus: "" }))
      : [{ subject_id: "", date: "", syllabus: "" }];

  const base = `/principal/exams/date-sheet?term=${term?.id ?? ""}&cls=${cls?.id ?? ""}&section=${sectionId}`;
  const printHref = exam && cls
    ? sectionId === "all"
      ? `/print/date-sheet?exam=${exam.id}&cls=${cls.id}`
      : `/print/date-sheet?exam=${exam.id}&section=${sectionId}`
    : "";
  const sheetName = cls ? (sectionId === "all" ? `${cls.name} (all sections)` : `${cls.name}-${section?.name ?? ""}`) : "";
  const cell = { border: "1px solid #94A3B8", padding: "8px 10px", textAlign: "left" as const };
  const sentParts = sp.saved?.startsWith("sent-") ? sp.saved.slice(5).split("-").map(Number) : null;
  const savedNote = sp.saved === "sheet" ? `Saved. ${sheetName} date sheet is ready. Print it or WhatsApp parents.`
    : sp.saved === "wa-confirm" ? "Saved and published. Check the WhatsApp box below, then tap Send."
    : sp.saved?.startsWith("copied-") ? `Copied ${sp.saved.slice(7)} papers. Check dates, then Save.`
    : sentParts ? `WhatsApp result: ${sentParts[2] ?? 0} sent, ${sentParts[3] ?? 0} failed, ${sentParts[4] ?? 0} still queued, ${sentParts[1] ?? 0} parents had no mobile number. Per-parent status is in the WhatsApp box below.`
    : "";

  // WhatsApp confirm box: who will get it, what it says, and whether
  // WhatsApp (Meta Business API or a connected number) is ready. Shown
  // after WhatsApp parents saves + publishes, and again with the result.
  let waBox: {
    parents: number; withNumber: number; noNumber: number; preview: string;
    ready: boolean; via: string;
    status: { name: string; status: string; error: string | null }[];
  } | null = null;
  if ((sp.wa === "confirm" || sp.wa === "result") && exam && cls && shown.length) {
    const targetSectionIds = sectionId === "all" ? sectionsOfClass.map((x) => x.id) : [sectionId];
    const { data: kids } = await supabase.from("students")
      .select("id, full_name, family_id, section_id").eq("status", "enrolled")
      .in("section_id", targetSectionIds.length ? targetSectionIds : ["00000000-0000-0000-0000-000000000000"]);
    const familyIds = [...new Set((kids ?? []).map((k) => k.family_id))];
    const families = await familiesByIds(supabase, familyIds);
    const withNumber = families.filter((f) => mobilePK(f.reminder_phone) ?? mobilePK(f.phone)).length;
    const firstKid = (kids ?? [])[0];
    const preview = [
      `${me.campus_name}: ${exam.name} date sheet`,
      firstKid ? `\n${firstKid.full_name} (${sheetName})\n${shown.map((x) => `${dayLabel(x.paper_date)}: ${x.subjects.name}${x.syllabus ? ` — Syllabus: ${x.syllabus}` : ""}`).join("\n")}` : "",
      "\nPlease make sure your child comes on time. Fees must be clear for the admit card.",
    ].join("\n");
    const config = await loadMessagingConfig(supabase);
    const metaReady = !!(config?.whatsapp_enabled && config.whatsapp_phone_number_id && config.whatsapp_token);
    const qrReady = (config?.qr_numbers?.length ?? 0) > 0;
    const status: { name: string; status: string; error: string | null }[] = [];
    if (sp.wa === "result" && familyIds.length) {
      const { data: msgs } = await supabase.from("messages")
        .select("family_id, status, error, created_at")
        .in("family_id", familyIds.slice(0, 150)).eq("kind", "notice")
        .ilike("body", `%${exam.name} date sheet%`)
        .order("created_at", { ascending: false }).limit(300);
      const nameOf = new Map(families.map((f) => [f.id, f.name]));
      const seenFam = new Set<string>();
      for (const m of msgs ?? []) {
        if (seenFam.has(m.family_id)) continue;
        seenFam.add(m.family_id);
        status.push({ name: nameOf.get(m.family_id) ?? "Parent", status: m.status, error: m.error });
      }
    }
    waBox = {
      parents: families.length, withNumber, noNumber: families.length - withNumber,
      preview, ready: readyChannels(config).includes("whatsapp"),
      via: metaReady ? "Meta WhatsApp Business API" : qrReady ? "connected WhatsApp number" : "",
      status,
    };
  }

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Date Sheet" sub="1. Choose class  →  2. Add papers  →  3. Print" />
      <div className="no-print flex flex-col gap-4">
        <ExaminationCards current="date-sheet" />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {savedNote && <div className="notice-ok">{savedNote}</div>}
        {!terms.length && <Empty>No terms in this session yet. Set up the session and terms in Settings first.</Empty>}
        {term && !classes.length && <Empty>No classes yet. Add classes first, then make the date sheet here.</Empty>}

        {term && cls && (
          <>
            <div className={`rounded-[16px] border-2 p-4 text-[17px] font-black ${published ? "border-[#16A34A] bg-[#DCFCE7] text-[#14532D]" : "border-[#F97316] bg-[#FFF7ED] text-[#7C2D12]"}`}>
              {sheetName}: {shown.length
                ? published
                  ? "Date sheet Published. Parents can see it."
                  : "Date sheet saved as Draft. WhatsApp parents publishes and sends it."
                : "No date sheet yet. Subjects are picked from the class — choose dates and Save."}
            </div>

            {sectionsOfClass.length ? (
              <DateSheetEditor
                key={`${term.id}|${cls.id}|${sectionId}|${exam?.id ?? "new"}|${shown.map((p) => p.id).join(",")}`}
                terms={terms.filter((t) => t.current || t.id === term.id).map((t) => ({ id: t.id, name: t.name, year: t.year }))}
                exams={exams.map((e) => ({ id: e.id, name: e.name, termId: e.term_id, year: termYearOf(e.term_id) }))}
                years={years}
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                sections={sectionsOfClass.map((s) => ({ id: s.id, name: s.name }))}
                subjects={subjects}
                autoSubjectIds={autoSubjectIds}
                termId={term.id}
                classId={cls.id}
                sectionId={sectionId}
                examId={exam?.id ?? ""}
                rows={rows}
                instructions={notes.instructions}
                parentNote={notes.parent_note}
                printHref={shown.length ? printHref : ""}
              />
            ) : (
              <Empty>{cls.name} has no sections yet. Add a section on Classes, then make its date sheet here.</Empty>
            )}

            {waBox && exam && (
              <section className="rounded-[16px] border-2 border-[#047857] bg-[#ECFDF5] p-4">
                <h2 className="text-[20px] font-black text-[#064E3B]">WhatsApp parents — {sheetName}</h2>
                <p className="mt-1 text-[16px] font-bold text-[#14213D]">
                  {waBox.parents} parents · {waBox.withNumber} with a WhatsApp number · {waBox.noNumber} with no mobile number (they will not get it)
                </p>
                <p className="mt-1 text-[15px] font-bold text-[#475569]">Each family gets only its own child papers. Message preview:</p>
                <pre className="mt-2 whitespace-pre-wrap rounded-[12px] border-2 border-[#A7F3D0] bg-white p-3 text-[15px] font-bold text-[#14213D]">{waBox.preview}</pre>
                {waBox.ready ? (
                  <>
                    <p className="mt-2 text-[15px] font-black text-[#047857]">WhatsApp is ready ({waBox.via}).</p>
                    <form action={sendDateSheet} className="mt-3">
                      <input type="hidden" name="exam_id" value={exam.id} />
                      <input type="hidden" name="class_id" value={cls.id} />
                      {sectionId !== "all" && <input type="hidden" name="section_id" value={sectionId} />}
                      <input type="hidden" name="back_to" value={`${base}&exam=${exam.id}&wa=result`} />
                      <button type="submit" className="min-h-[58px] w-full rounded-[14px] bg-[#047857] px-4 text-[18px] font-black text-white shadow-[0_4px_0_#14213D]">
                        Send to {waBox.withNumber} parents on WhatsApp
                      </button>
                    </form>
                  </>
                ) : (
                  <p className="mt-2 rounded-[12px] border-2 border-[#F97316] bg-[#FFF7ED] p-3 text-[16px] font-black text-[#7C2D12]">
                    WhatsApp is not set up yet, so nothing can be sent. Connect the school WhatsApp in Settings (Meta Business API: phone number ID and token, with an approved template), then tap WhatsApp parents again. The date sheet is published, so parents can already see it in their app.
                  </p>
                )}
                {waBox.status.length > 0 && (
                  <div className="mt-3">
                    <h3 className="text-[16px] font-black">Per-parent status</h3>
                    <ul className="mt-1 flex flex-col gap-1">
                      {waBox.status.map((x, i) => (
                        <li key={i} className="rounded-[10px] bg-white px-3 py-2 text-[15px] font-bold text-[#14213D]">
                          {x.name} — {x.status === "sent" ? "Sent" : x.status === "failed" ? `Failed${x.error ? `: ${x.error}` : ""}` : "Queued, not sent yet"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {exam && sectionId !== "all" && shown.length > 0 && (
              <details className="rounded-[14px] border-2 border-[#CBD5E1] bg-white p-3">
                <summary className="cursor-pointer text-[16px] font-black">More: publish or copy</summary>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <form action={setSectionDateSheetPublished}>
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="section_id" value={sectionId} />
                    <input type="hidden" name="publish" value={published ? "0" : "1"} />
                    <input type="hidden" name="back_to" value={`${base}&exam=${exam.id}`} />
                    <button className="btn-ghost" type="submit">
                      {published ? "Unpublish this section" : "Publish this section"}
                    </button>
                  </form>
                  <form action={copyDateSheet} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="exam_id" value={exam.id} />
                    <input type="hidden" name="section_id" value={sectionId} />
                    <input type="hidden" name="back_to" value={`${base}&exam=${exam.id}`} />
                    <label className="field">Copy from another section
                      <select className="input" name="source_section" required defaultValue="">
                        <option value="" disabled>Choose class-section</option>
                        {classes.map((c) => {
                          const secs = allSections.filter((x) => x.class_id === c.id && x.id !== sectionId);
                          if (!secs.length) return null;
                          return (
                            <optgroup key={c.id} label={c.name}>
                              {secs.map((x) => <option key={x.id} value={x.id}>{c.name}-{x.name}</option>)}
                            </optgroup>
                          );
                        })}
                      </select>
                    </label>
                    <button className="btn-ghost" type="submit">Copy to this section</button>
                  </form>
                  <Link href={`/print/date-sheet?exam=${exam.id}&all=1`} target="_blank" className="btn-ghost">
                    Print all sections
                  </Link>
                </div>
              </details>
            )}
          </>
        )}
      </div>

      {cls && (
        <section id="print-area" className="card bg-white">
          <div className="mb-4 text-center">
            <div className="text-[28px] leading-tight font-black text-[#14213D]">{SCHOOL}</div>
            <div className="text-[17px] font-black text-[#475569]">{me.campus_name}</div>
            <div className="text-[22px] font-black text-[#7C3AED]">
              Date Sheet{exam ? ` · ${exam.name}` : term ? ` · ${term.name} Exam` : ""}
            </div>
            <div className="text-[17px] font-black text-[#14213D]">{sheetName}</div>
          </div>
          {!shown.length ? (
            <Empty>No papers saved yet. Choose dates above and Save date sheet.</Empty>
          ) : (
            <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 16 }}>
              <thead>
                <tr style={{ background: "#14213D", color: "#fff" }}>
                  <th style={cell}>Day</th><th style={cell}>Date</th><th style={cell}>Subject</th><th style={cell}>Syllabus</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p, i) => (
                  <tr key={p.id} style={{ background: i % 2 ? "#F5F3FF" : "#fff" }}>
                    <td style={{ ...cell, fontWeight: 900 }}>
                      {new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}
                    </td>
                    <td style={{ ...cell, fontWeight: 900 }}>
                      {new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
                    </td>
                    <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                    <td style={cell}>{p.syllabus ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {notes.instructions && (
            <div className="mt-4"><b>Instruction for students:</b>
              {notes.instructions.split("\n").filter(Boolean).map((l, i) => (
                <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>
              ))}
            </div>
          )}
          {notes.parent_note && (
            <div className="mt-3"><b>Dear parents:</b>
              {notes.parent_note.split("\n").filter(Boolean).map((l, i) => (
                <p key={i} className="text-[14px] font-bold text-[#334155]">• {l}</p>
              ))}
            </div>
          )}
          <span className="no-print"><PrintButton /></span>
        </section>
      )}
    </>
  );
}
