import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time } from "@/lib/format";
import { dayLabel } from "@/lib/exam-flow";
import { effectivePapers } from "@/lib/section-exam";
import { PrintButton } from "../paper-check/[id]/print-button";

const PRINT_CSS = `@page { size: A4 landscape; margin: 10mm; } @media print { .no-print { display: none !important; } .print-root { padding: 0 !important; background: #fff !important; } .sheet { box-shadow: none !important; margin: 0 !important; break-after: page; page-break-after: always; } .sheet:last-child { break-after: auto; page-break-after: auto; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;
const SCHOOL = "Model Science School & College (Allahabad)";

type P = {
  class_id: string; section_id: string | null; subject_id: string;
  paper_date: string; starts_at: string | null; ends_at: string | null;
  syllabus: string | null; classes: { name: string; sort: number }; subjects: { name: string };
};
type Sec = {
  id: string; name: string; class_id: string;
  classes: { name: string; sort: number };
  dateSheetPublishedAt: string | null;
  instructions: string; parentNote: string;
};

// Prints:
//  ?exam=&section=  one section sheet
//  ?exam=&all=1     every section, one sheet per page (staff)
//  ?exam=&cls=      old class link, first section of that class
//  ?exam=           notice board, classes across (staff)
export default async function DateSheetPrint({
  searchParams,
}: {
  searchParams: Promise<{ exam?: string; cls?: string; section?: string; all?: string }>;
}) {
  const me = await requireRole("principal", "owner", "accountant", "teacher", "parent", "student");
  const { exam: id, cls, section: sectionParam, all } = await searchParams;
  const supabase = await createClient();
  const [{ data: exam }, { data: campus }] = await Promise.all([
    supabase.from("exams").select("name, status").eq("id", id ?? "").maybeSingle(),
    supabase.from("campuses").select("name, schools(name, logo_url)").eq("id", me.campus_id).maybeSingle(),
  ]);
  if (!exam) return <p style={{ padding: 24 }}>Choose an exam from Exams first.</p>;
  const family = me.role === "parent" || me.role === "student";
  if (family && all === "1") return <p style={{ padding: 24 }}>Print your own child date sheet from the app.</p>;

  // Sections of this exam, with publish state and own instructions.
  let sections: Sec[] = [];
  const secRes = await supabase.from("exam_sections")
    .select("section_id, date_sheet_published_at, date_instructions, date_parent_note, sections(id, name, class_id, classes(name, sort))")
    .eq("exam_id", id ?? "");
  if (!secRes.error) {
    type Raw = {
      date_sheet_published_at: string | null; date_instructions: string | null; date_parent_note: string | null;
      sections: { id: string; name: string; class_id: string; classes: { name: string; sort: number } };
    };
    sections = ((secRes.data ?? []) as unknown as Raw[]).map((x) => ({
      id: x.sections.id, name: x.sections.name, class_id: x.sections.class_id, classes: x.sections.classes,
      dateSheetPublishedAt: x.date_sheet_published_at,
      instructions: x.date_instructions ?? "", parentNote: x.date_parent_note ?? "",
    }));
  } else {
    const plain = await supabase.from("exam_sections")
      .select("section_id, sections(id, name, class_id, classes(name, sort))").eq("exam_id", id ?? "");
    type Raw = { sections: { id: string; name: string; class_id: string; classes: { name: string; sort: number } } };
    sections = ((plain.data ?? []) as unknown as Raw[]).map((x) => ({
      id: x.sections.id, name: x.sections.name, class_id: x.sections.class_id, classes: x.sections.classes,
      dateSheetPublishedAt: exam.status !== "draft" ? "published" : null,
      instructions: "", parentNote: "",
    }));
  }
  sections.sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));

  let list: P[] = [];
  const res = await supabase.from("exam_papers")
    .select("class_id, section_id, subject_id, paper_date, starts_at, ends_at, syllabus, classes(name, sort), subjects(name)")
    .eq("exam_id", id ?? "").order("paper_date").order("starts_at");
  if (!res.error) list = (res.data ?? []) as unknown as P[];
  else {
    const plain = await supabase.from("exam_papers")
      .select("class_id, subject_id, paper_date, starts_at, ends_at, classes(name, sort), subjects(name)")
      .eq("exam_id", id ?? "").order("paper_date").order("starts_at");
    list = ((plain.data ?? []) as unknown as Omit<P, "section_id" | "syllabus">[])
      .map((x) => ({ ...x, section_id: null, syllabus: null }));
  }
  let examNotes = { instructions: "", parent_note: "" };
  const n = await supabase.from("exams").select("instructions, parent_note").eq("id", id ?? "").maybeSingle();
  if (!n.error && n.data) examNotes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };

  const school = campus?.schools as unknown as { name: string; logo_url: string | null } | null;
  const schoolName = school?.name?.trim() ? school.name : SCHOOL;
  const cell = { border: "1.5px solid #14213D", padding: "2.5mm 3mm", textAlign: "left" as const, verticalAlign: "top" as const };
  const head = { ...cell, background: "#14213D", color: "#fff", fontWeight: 800 };

  const header = (right: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: "4mm", background: "#14213D", color: "#fff", padding: "4mm 5mm", borderBottom: "2.5mm solid #7F1D2D", marginBottom: "4mm" }}>
      {school?.logo_url && <img src={school.logo_url} alt="" style={{ height: "16mm", background: "#fff", borderRadius: "2mm", padding: "1mm" }} />}
      <div style={{ flex: 1, textAlign: "center" }}>
        <div style={{ fontSize: "20pt", fontWeight: 900, letterSpacing: "0.3px", lineHeight: 1.1 }}>{schoolName}</div>
        <div style={{ fontSize: "12pt", fontWeight: 800, marginTop: "1mm" }}>{campus?.name ?? me.campus_name}</div>
      </div>
      <div style={{ textAlign: "right", fontWeight: 900, fontSize: "14pt", maxWidth: "60mm" }}>{right}</div>
    </div>
  );
  const notesBlock = (instructions: string, parentNote: string) => (
    <div style={{ display: "flex", gap: "8mm", marginTop: "5mm", fontSize: "10.5pt" }}>
      <div style={{ flex: 1 }}>
        <b>Instruction for students:</b>
        {(instructions ? instructions.split("\n").filter(Boolean) : ["Students must reach 15 minutes early with their admit card."])
          .map((l, i) => <p key={i} style={{ margin: "1mm 0" }}>• {l}</p>)}
      </div>
      {parentNote && (
        <div style={{ flex: 1 }}>
          <b>Dear parents:</b>
          {parentNote.split("\n").filter(Boolean).map((l, i) => <p key={i} style={{ margin: "1mm 0" }}>• {l}</p>)}
        </div>
      )}
      <div style={{ alignSelf: "flex-end", whiteSpace: "nowrap" }}>Principal: ____________________</div>
    </div>
  );
  const sheetFor = (sec: Sec) => {
    const mine = effectivePapers(list, sec.id, sec.class_id);
    return (
      <div key={sec.id} className="sheet mx-auto bg-white text-black shadow" style={{ width: "297mm", minHeight: "190mm", padding: "8mm 10mm", fontSize: "11.5pt", marginBottom: "8mm" }}>
        {header(`Date Sheet · ${exam.name}`)}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "3mm" }}>
          <div style={{ fontSize: "16pt", fontWeight: 900 }}>Class: {sec.classes.name}-{sec.name}</div>
          <div style={{ fontSize: "13pt", fontWeight: 800, color: "#7F1D2D" }}>{exam.name} · Syllabus</div>
        </div>
        {!mine.length ? <p>No papers on this section date sheet yet.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...head, width: "35mm" }}>Day</th>
                <th style={{ ...head, width: "45mm" }}>Date</th>
                <th style={{ ...head, width: "65mm" }}>Subject</th>
                <th style={head}>Syllabus</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((p, i) => (
                <tr key={i} style={{ background: i % 2 ? "#F1F5F9" : "#fff" }}>
                  <td style={{ ...cell, fontWeight: 900, whiteSpace: "nowrap" }}>{new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}</td>
                  <td style={{ ...cell, fontWeight: 800, whiteSpace: "nowrap" }}>{new Date(p.paper_date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</td>
                  <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                  <td style={cell}>{p.syllabus ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {notesBlock(sec.instructions || examNotes.instructions, sec.parentNote || examNotes.parent_note)}
      </div>
    );
  };
  const shell = (title: string, body: React.ReactNode) => (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "297mm" }}>
        <div className="text-sm">{title} A4 landscape. Margins None, Background graphics ON.</div>
        <PrintButton />
      </div>
      {body}
    </div>
  );

  if (all === "1") {
    if (!sections.length) return <p style={{ padding: 24 }}>This exam has no sections yet.</p>;
    return shell(`Date sheets, all ${sections.length} sections.`, <>{sections.map(sheetFor)}</>);
  }
  const chosen = sections.find((s) => s.id === sectionParam)
    ?? sections.find((s) => s.class_id === cls);
  if (sectionParam || cls) {
    if (!chosen) return <p style={{ padding: 24 }}>That section is not in this exam.</p>;
    if (family && !chosen.dateSheetPublishedAt) {
      return <p style={{ padding: 24 }}>The date sheet for this section is not published yet. The school will put it out soon.</p>;
    }
    return shell(`Date sheet · ${chosen.classes.name}-${chosen.name}.`, sheetFor(chosen));
  }
  if (family) return <p style={{ padding: 24 }}>Print your own child date sheet from the app.</p>;

  // Notice board: shared class papers, dates down the side, classes across.
  const shared = list.filter((p) => !p.section_id);
  const classes = [...new Map(shared.map((p) => [p.class_id, p.classes])).entries()].sort((a, b) => a[1].sort - b[1].sort);
  const dates = [...new Set(shared.map((p) => p.paper_date))].sort();
  const at = new Map(shared.map((p) => [`${p.paper_date}|${p.class_id}`, p]));
  const times = [...new Set(shared.filter((p) => p.starts_at).map((p) => `${time(p.starts_at)} to ${time(p.ends_at)}`))];
  return shell("Date sheet, notice board.", (
    <div className="sheet mx-auto bg-white text-black shadow" style={{ width: "297mm", minHeight: "190mm", padding: "8mm 10mm", fontSize: "11.5pt" }}>
      {header(`Date Sheet · ${exam.name}`)}
      {!shared.length ? <p>No shared class papers. Print all sections for section sheets.</p> : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr><th style={head}>Date</th>{classes.map(([cid, c]) => <th key={cid} style={{ ...head, textAlign: "center" }}>{c.name}</th>)}</tr>
          </thead>
          <tbody>
            {dates.map((d, i) => (
              <tr key={d} style={{ background: i % 2 ? "#F1F5F9" : "#fff" }}>
                <td style={{ ...cell, fontWeight: 800, whiteSpace: "nowrap" }}>{dayLabel(d)}</td>
                {classes.map(([cid]) => (
                  <td key={cid} style={{ ...cell, textAlign: "center", fontWeight: 700 }}>
                    {at.get(`${d}|${cid}`)?.subjects.name ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {times.length === 1 && <p style={{ marginTop: "3mm", fontWeight: 800 }}>Time: {times[0]}</p>}
      {notesBlock(examNotes.instructions, examNotes.parent_note)}
    </div>
  ));
}
