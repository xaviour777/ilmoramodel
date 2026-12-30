import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time } from "@/lib/format";
import { dayLabel } from "@/lib/exam-flow";
import { PrintButton } from "../paper-check/[id]/print-button";

const PRINT_CSS = `@page { size: A4 landscape; margin: 10mm; } @media print { .no-print { display: none !important; } .print-root { padding: 0 !important; background: #fff !important; } .sheet { box-shadow: none !important; margin: 0 !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;

type P = { class_id: string; paper_date: string; starts_at: string | null; ends_at: string | null; syllabus?: string | null; classes: { name: string; sort: number }; subjects: { name: string } };

// Two prints from one page:
//  ?exam=            notice board: dates down the side, classes across.
//  ?exam=&cls=       one class sheet like the old printed syllabus sheet:
//                    Sr / Date / Day | Books | Syllabus, instructions below.
export default async function DateSheetPrint({ searchParams }: { searchParams: Promise<{ exam?: string; cls?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant", "teacher", "parent", "student");
  const { exam: id, cls } = await searchParams;
  const supabase = await createClient();
  const [{ data: exam }, { data: campus }] = await Promise.all([
    supabase.from("exams").select("name, status").eq("id", id ?? "").maybeSingle(),
    supabase.from("campuses").select("name, schools(name, logo_url)").eq("id", me.campus_id).maybeSingle(),
  ]);
  if (!exam) return <p style={{ padding: 24 }}>Choose an exam from Exams first.</p>;
  if ((me.role === "parent" || me.role === "student") && exam.status === "draft")
    return <p style={{ padding: 24 }}>The date sheet is not published yet. The school will put it out soon.</p>;

  let list: P[] = [];
  const withSyllabus = await supabase.from("exam_papers")
    .select("class_id, paper_date, starts_at, ends_at, syllabus, classes(name, sort), subjects(name)")
    .eq("exam_id", id ?? "").order("paper_date").order("starts_at");
  if (!withSyllabus.error) list = (withSyllabus.data ?? []) as unknown as P[];
  else {
    const plain = await supabase.from("exam_papers")
      .select("class_id, paper_date, starts_at, ends_at, classes(name, sort), subjects(name)")
      .eq("exam_id", id ?? "").order("paper_date").order("starts_at");
    list = (plain.data ?? []) as unknown as P[];
  }
  let notes = { instructions: "", parent_note: "" };
  const n = await supabase.from("exams").select("instructions, parent_note").eq("id", id ?? "").maybeSingle();
  if (!n.error && n.data) notes = { instructions: n.data.instructions ?? "", parent_note: n.data.parent_note ?? "" };

  const school = campus?.schools as unknown as { name: string; logo_url: string | null } | null;
  const cell = { border: "1.5px solid #14213D", padding: "2.5mm 3mm", textAlign: "left" as const, verticalAlign: "top" as const };
  const head = { ...cell, background: "#14213D", color: "#fff", fontWeight: 800 };
  const header = (right: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: "4mm", background: "#14213D", color: "#fff", padding: "4mm 5mm", borderBottom: "2.5mm solid #7F1D2D", marginBottom: "4mm" }}>
      {school?.logo_url && <img src={school.logo_url} alt="" style={{ height: "16mm", background: "#fff", borderRadius: "2mm", padding: "1mm" }} />}
      <div style={{ flex: 1, textAlign: "center" }}>
        <div style={{ fontSize: "18pt", fontWeight: 900, letterSpacing: "0.5px" }}>{(school?.name ?? "").toUpperCase()}</div>
        <div style={{ fontWeight: 700 }}>{campus?.name}</div>
      </div>
      <div style={{ textAlign: "right", fontWeight: 900, fontSize: "13pt", maxWidth: "55mm" }}>{right}</div>
    </div>
  );
  const notesBlock = (
    <div style={{ display: "flex", gap: "8mm", marginTop: "5mm", fontSize: "10.5pt" }}>
      <div style={{ flex: 1 }}>
        <b>Instruction for students:</b>
        {(notes.instructions ? notes.instructions.split("\n").filter(Boolean) : ["Students must reach 15 minutes early with their admit card."]).map((l, i) => <p key={i} style={{ margin: "1mm 0" }}>• {l}</p>)}
      </div>
      {notes.parent_note && (
        <div style={{ flex: 1 }}>
          <b>Dear parents:</b>
          {notes.parent_note.split("\n").filter(Boolean).map((l, i) => <p key={i} style={{ margin: "1mm 0" }}>• {l}</p>)}
        </div>
      )}
      <div style={{ alignSelf: "flex-end", whiteSpace: "nowrap" }}>Principal: ____________________</div>
    </div>
  );
  const shell = (title: string, body: React.ReactNode) => (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "297mm" }}>
        <div className="text-sm">{title} A4 landscape. Margins None, Background graphics ON.</div>
        <PrintButton />
      </div>
      <div className="sheet mx-auto bg-white text-black shadow" style={{ width: "297mm", minHeight: "190mm", padding: "8mm 10mm", fontSize: "11.5pt" }}>{body}</div>
    </div>
  );

  if (cls) {
    const mine = list.filter((p) => p.class_id === cls);
    const className = mine[0]?.classes.name ?? "";
    return shell(`Date sheet · ${className}.`, (
      <>
        {header(`${exam.name} Syllabus`)}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "3mm" }}>
          <div style={{ fontSize: "15pt", fontWeight: 900 }}>Class: {className}</div>
          <div style={{ fontSize: "13pt", fontWeight: 800, color: "#7F1D2D" }}>Syllabus</div>
        </div>
        {!mine.length ? <p>No papers on this date sheet yet.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={{ ...head, width: "12mm" }}>Sr</th><th style={{ ...head, width: "42mm" }}>Date</th><th style={{ ...head, width: "55mm" }}>Books</th><th style={head}>Syllabus</th><th style={{ ...head, width: "38mm" }}>Time</th></tr></thead>
            <tbody>
              {mine.map((p, i) => (
                <tr key={i} style={{ background: i % 2 ? "#F1F5F9" : "#fff" }}>
                  <td style={{ ...cell, fontWeight: 800 }}>{String(i + 1).padStart(2, "0")}</td>
                  <td style={{ ...cell, fontWeight: 800, whiteSpace: "nowrap" }}>{dayLabel(p.paper_date)}</td>
                  <td style={{ ...cell, fontWeight: 800 }}>{p.subjects.name}</td>
                  <td style={cell}>{p.syllabus ?? ""}</td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>{time(p.starts_at)}{p.ends_at ? ` to ${time(p.ends_at)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {notesBlock}
      </>
    ));
  }

  const classes = [...new Map(list.map((p) => [p.class_id, p.classes])).entries()].sort((a, b) => a[1].sort - b[1].sort);
  const dates = [...new Set(list.map((p) => p.paper_date))].sort();
  const at = new Map(list.map((p) => [`${p.paper_date}|${p.class_id}`, p]));
  const times = [...new Set(list.filter((p) => p.starts_at).map((p) => `${time(p.starts_at)} to ${time(p.ends_at)}`))];
  return shell("Date sheet, notice board.", (
    <>
      {header(`Date Sheet · ${exam.name}`)}
      {!list.length ? <p>No papers on the date sheet yet.</p> : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={head}>Date</th>{classes.map(([cid, c]) => <th key={cid} style={{ ...head, textAlign: "center" }}>{c.name}</th>)}</tr></thead>
          <tbody>
            {dates.map((d, i) => (
              <tr key={d} style={{ background: i % 2 ? "#F1F5F9" : "#fff" }}>
                <td style={{ ...cell, fontWeight: 800, whiteSpace: "nowrap" }}>{dayLabel(d)}</td>
                {classes.map(([cid]) => <td key={cid} style={{ ...cell, textAlign: "center", fontWeight: 700 }}>{at.get(`${d}|${cid}`)?.subjects.name ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {times.length === 1 && <p style={{ marginTop: "3mm", fontWeight: 800 }}>Time: {times[0]}</p>}
      {notesBlock}
    </>
  ));
}
