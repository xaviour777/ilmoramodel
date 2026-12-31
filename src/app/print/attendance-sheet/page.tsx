import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "../paper-check/[id]/print-button";

const PRINT_CSS = `@page { size: A4 landscape; margin: 8mm; } @media print { .no-print { display: none !important; } .print-root { padding: 0 !important; background: #fff !important; } .sheet { box-shadow: none !important; margin: 0 !important; width: 100% !important; } }`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LETTER: Record<string, string> = { present: "P", late: "P", absent: "A", leave: "L" };

// Monthly attendance sheet print: school name on top, Roll, Reg No, Student,
// 1-31 P/A/L, totals and %. NO phone number.
export default async function AttendanceSheetPrint({ searchParams }: { searchParams: Promise<{ section?: string; month?: string; year?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant", "teacher");
  const sp = await searchParams;
  const supabase = await createClient();
  const now = new Date();
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : now.getFullYear();
  const month = Math.min(12, Math.max(1, Number(sp.month) || now.getMonth() + 1));
  const mm = String(month).padStart(2, "0");
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = `${year}-${mm}-01`;
  const last = `${year}-${mm}-${String(daysInMonth).padStart(2, "0")}`;

  const [{ data: sec }, { data: campus }] = await Promise.all([
    supabase.from("sections").select("id, name, classes(name, program), profiles!sections_class_teacher_id_fkey(full_name)").eq("id", sp.section ?? "").maybeSingle(),
    supabase.from("campuses").select("name, schools(name, logo_url)").eq("id", me.campus_id).maybeSingle(),
  ]);
  if (!sec) return <p style={{ padding: 24 }}>Choose a class and section from Attendance first.</p>;
  const cls = sec.classes as unknown as { name: string; program: string | null };
  const teacher = (sec.profiles as unknown as { full_name: string } | null)?.full_name;
  const school = campus?.schools as unknown as { name: string; logo_url: string | null } | null;

  const [{ data: kids }, { data: att }, { data: hols }] = await Promise.all([
    supabase.from("students").select("id, full_name, roll_no, admission_no")
      .eq("section_id", sec.id).eq("status", "enrolled").order("roll_no").order("full_name"),
    supabase.from("attendance").select("student_id, date, status").eq("section_id", sec.id).gte("date", first).lte("date", last),
    supabase.from("holidays").select("starts_on, ends_on").lte("starts_on", last).gte("ends_on", first),
  ]);
  const mark = new Map((att ?? []).map((a) => [`${a.student_id}|${a.date}`, a.status]));
  const holiday = new Set<string>();
  for (const h of hols ?? []) for (let d = h.starts_on; d <= h.ends_on; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) holiday.add(d);
  const dates = Array.from({ length: daysInMonth }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, "0")}`);
  const cell = { border: "1px solid #000", padding: "1.2mm 0.6mm", textAlign: "center" as const, fontSize: "8.5pt" };
  const left = { ...cell, textAlign: "left" as const, padding: "1.2mm 2mm" };

  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "297mm" }}>
        <div className="text-sm">Attendance sheet · {cls.name}-{sec.name} · {MONTHS[month - 1]} {year}. A4 landscape.</div>
        <PrintButton />
      </div>
      <div className="sheet mx-auto bg-white text-black shadow" style={{ width: "297mm", minHeight: "190mm", padding: "8mm 10mm" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "4mm", borderBottom: "2px solid #000", paddingBottom: "3mm", marginBottom: "4mm" }}>
          {school?.logo_url && <img src={school.logo_url} alt="" style={{ height: "16mm" }} />}
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontSize: "17pt", fontWeight: 800 }}>{school?.name ?? "Model Science School & College (Allahabad)"}</div>
            <div style={{ fontWeight: 700 }}>{campus?.name}</div>
            <div style={{ fontSize: "14pt", fontWeight: 800, marginTop: "1mm" }}>
              Attendance Sheet · {cls.name}{cls.program ? ` ${cls.program}` : ""}-{sec.name} · {MONTHS[month - 1]} {year}
            </div>
            {teacher && <div style={{ fontSize: "10pt" }}>Class teacher: {teacher}</div>}
          </div>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...cell, background: "#f1f5f9" }}>Roll</th>
              <th style={{ ...cell, background: "#f1f5f9" }}>Reg No</th>
              <th style={{ ...left, background: "#f1f5f9" }}>Student</th>
              {dates.map((d) => {
                const sun = new Date(d + "T00:00:00Z").getUTCDay() === 0;
                return <th key={d} style={{ ...cell, background: sun || holiday.has(d) ? "#e2e8f0" : "#f1f5f9" }}>{Number(d.slice(8))}</th>;
              })}
              <th style={{ ...cell, background: "#f1f5f9" }}>P</th>
              <th style={{ ...cell, background: "#f1f5f9" }}>A</th>
              <th style={{ ...cell, background: "#f1f5f9" }}>L</th>
              <th style={{ ...cell, background: "#f1f5f9" }}>%</th>
            </tr>
          </thead>
          <tbody>
            {(kids ?? []).map((k) => {
              let p = 0, a = 0, l = 0;
              for (const d of dates) { const s = mark.get(`${k.id}|${d}`); if (s === "present" || s === "late") p++; else if (s === "absent") a++; else if (s === "leave") l++; }
              return (
                <tr key={k.id}>
                  <td style={cell}>{k.roll_no ?? "—"}</td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>{k.admission_no ?? "—"}</td>
                  <td style={{ ...left, whiteSpace: "nowrap" }}><b>{k.full_name}</b></td>
                  {dates.map((d) => {
                    const s = mark.get(`${k.id}|${d}`);
                    const sun = new Date(d + "T00:00:00Z").getUTCDay() === 0;
                    return <td key={d} style={{ ...cell, fontWeight: 800, background: sun || holiday.has(d) ? "#f8fafc" : undefined }}>{s ? LETTER[s] : "—"}</td>;
                  })}
                  <td style={{ ...cell, fontWeight: 800 }}>{p}</td>
                  <td style={{ ...cell, fontWeight: 800 }}>{a}</td>
                  <td style={{ ...cell, fontWeight: 800 }}>{l}</td>
                  <td style={{ ...cell, fontWeight: 800 }}>{p + a + l ? `${Math.round((p / (p + a + l)) * 100)}%` : "—"}</td>
                </tr>
              );
            })}
            {(kids ?? []).length === 0 && <tr><td colSpan={dates.length + 7} style={left}>No students in this section yet.</td></tr>}
          </tbody>
        </table>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: "6mm", fontSize: "10pt" }}>
          <span>P = Present · A = Absent · L = Leave</span>
          <span>Class teacher: ____________________</span>
          <span>Principal: ____________________</span>
        </div>
      </div>
    </div>
  );
}
