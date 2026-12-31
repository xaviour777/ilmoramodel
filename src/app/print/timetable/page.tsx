import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { time } from "@/lib/format";
import { DAYS, gridShape, liveWeek, publishedWeek } from "@/lib/timetable";
import { PrintButton } from "../paper-check/[id]/print-button";

const PRINT_CSS = `@page { size: A4 landscape; margin: 10mm; } @media print { .no-print { display: none !important; } .print-root { padding: 0 !important; background: #fff !important; } .sheet { box-shadow: none !important; margin: 0 !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;

// One class timetable for the classroom wall or the parent file.
// Staff print the live week; parents and students get the published week.
export default async function TimetablePrint({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant", "teacher", "parent", "student");
  const { section: sectionId } = await searchParams;
  const supabase = await createClient();
  const [{ data: section }, { data: campus }] = await Promise.all([
    supabase.from("sections").select("id, name, classes(name)").eq("id", sectionId ?? "").maybeSingle(),
    supabase.from("campuses").select("name, schools(name, logo_url)").eq("id", me.campus_id).maybeSingle(),
  ]);
  if (!section) return <p style={{ padding: 24 }}>Choose a class from Classes, Timetable first.</p>;
  const staff = ["principal", "owner", "accountant", "teacher"].includes(me.role);
  const cells = staff ? await liveWeek(supabase, { section: section.id }) : (await publishedWeek(supabase, section.id))?.cells ?? [];
  const { periods, days, at } = gridShape(cells);
  const school = campus?.schools as unknown as { name: string; logo_url: string | null } | null;
  const sec = section as unknown as { name: string; classes: { name: string } };
  const cell = { border: "1.5px solid #14213D", padding: "2.5mm 2mm", textAlign: "center" as const, verticalAlign: "middle" as const };
  const head = { ...cell, background: "#14213D", color: "#fff", fontWeight: 800 };

  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "297mm" }}>
        <div className="text-sm">Class timetable. A4 landscape. Margins None, Background graphics ON.</div>
        <PrintButton />
      </div>
      <div className="sheet mx-auto bg-white text-black shadow" style={{ width: "297mm", minHeight: "190mm", padding: "8mm 10mm", fontSize: "11.5pt" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "4mm", background: "#14213D", color: "#fff", padding: "4mm 5mm", borderBottom: "2.5mm solid #7F1D2D", marginBottom: "4mm" }}>
          {school?.logo_url && <img src={school.logo_url} alt="" style={{ height: "16mm", background: "#fff", borderRadius: "2mm", padding: "1mm" }} />}
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontSize: "18pt", fontWeight: 900 }}>{school?.name?.trim() ? school.name : "Model Science School & College (Allahabad)"}</div>
            <div style={{ fontWeight: 700 }}>{campus?.name}</div>
          </div>
          <div style={{ textAlign: "right", fontWeight: 900, fontSize: "13pt" }}>Class Timetable</div>
        </div>
        <div style={{ fontSize: "15pt", fontWeight: 900, marginBottom: "3mm" }}>Class: {sec.classes.name}-{sec.name}</div>
        {!periods.length ? <p>No timetable published for this class yet.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={head}>Period</th>
                {days.map((d) => <th key={d.n} style={head}>{DAYS[d.n - 1] === "Mon" ? "Monday" : DAYS[d.n - 1] === "Tue" ? "Tuesday" : DAYS[d.n - 1] === "Wed" ? "Wednesday" : DAYS[d.n - 1] === "Thu" ? "Thursday" : DAYS[d.n - 1] === "Fri" ? "Friday" : "Saturday"}</th>)}
              </tr>
            </thead>
            <tbody>
              {periods.map((p, i) => (
                <tr key={p.sort} style={{ background: i % 2 ? "#F1F5F9" : "#fff" }}>
                  <td style={{ ...cell, fontWeight: 800, whiteSpace: "nowrap" }}>{p.period}<div style={{ fontWeight: 700, fontSize: "10pt" }}>{time(p.starts_at)} to {time(p.ends_at)}</div></td>
                  {days.map((d) => {
                    const c = at.get(`${d.n}-${p.sort}`);
                    return (
                      <td key={d.n} style={cell}>
                        {c ? <><b>{c.subject}</b>{c.teacher && <div style={{ fontSize: "10pt" }}>{c.teacher}</div>}</> : "Free"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: "6mm", fontSize: "10.5pt" }}>
          <span>Students must reach school on time with books for the day.</span>
          <span>Principal: ____________________</span>
        </div>
      </div>
    </div>
  );
}
