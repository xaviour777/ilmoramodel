/* eslint-disable @next/next/no-img-element -- school logo from the school record */
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct, rupees, todayPK } from "@/lib/format";
import { printSchool } from "@/lib/print-school";
import {
  classSectionLabel, enrichAttendance, fetchStudents, loadListContext, parentPhone,
  parseIds, parseReport, reportLabel, sectionLabel, STATUS_LABEL, type StudentRow,
} from "@/lib/student-lists";
import { AutoPrint, PrintButton } from "../paper-check/[id]/print-button";

type Search = {
  f?: string; q?: string; class?: string; section?: string; sel?: string;
  phone?: string; order?: string; auto?: string;
};

const MAX_ROWS = 5000;
const longDate = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// A printable student list with the same filters as the Students page:
// a section list (roll order), a whole class, a report (fee due, absent
// often, below 50%, left, struck off, passed out) or the ticked students.
// Phone numbers are on it unless phone=0, for lists that leave the office.
export default async function PrintStudentList({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const ctx = await loadListContext(supabase);
  const sel = parseIds([sp.sel]);
  const report = parseReport(sp.f);
  const section = ctx.sections.find((s) => s.id === sp.section);
  const className = ctx.sections.find((s) => s.classId === sp.class)?.className;
  const showPhone = sp.phone !== "0";
  const sectionList = !!section && !sel.length;

  const all = await fetchStudents(supabase, ctx, sel.length
    ? { ids: sel, order: sp.order === "roll" ? "roll" : "name" }
    : {
        q: sp.q, classId: sp.class, sectionId: sp.section, report,
        order: sp.order === "roll" || section || sp.class ? "roll" : "name",
      });
  const rows = all.slice(0, MAX_ROWS);
  if (!sectionList) await enrichAttendance(supabase, rows);
  const school = await printSchool(me.campus_name);
  const color = school.color ?? "#14213D";

  const title = sel.length ? "Selected students"
    : sp.section === "none" ? "Students with no class yet"
    : section ? `Class ${sectionLabel(section)} student list`
    : sp.class && className ? `Class ${className} student list`
    : report === "all" ? "All enrolled students" : `${reportLabel(report)} report`;
  const feeFamilies = new Map<string, number>();
  for (const r of rows) if (r.familyId && r.feeDuePaisa > 0) feeFamilies.set(r.familyId, r.feeDuePaisa);
  const feeTotal = [...feeFamilies.values()].reduce((t, v) => t + v, 0);

  const extraHead = report === "absent" && !sel.length ? "Absences (3 weeks)"
    : report === "low" && !sel.length ? "Average"
    : report !== "all" && !sel.length && !sectionList ? "Status" : null;
  const extraCell = (r: StudentRow) =>
    extraHead === "Absences (3 weeks)" ? String(r.absencesRecent)
    : extraHead === "Average" ? (r.average == null ? "—" : pct(r.average))
    : extraHead === "Status" ? `${STATUS_LABEL[r.status] ?? r.status}${r.leftOn ? ` since ${longDate(r.leftOn)}` : ""}` : "";

  const th: React.CSSProperties = { border: "1px solid #94A3B8", background: "#E2E8F0", padding: "5px 7px", textAlign: "left", fontSize: "10pt" };
  const td: React.CSSProperties = { border: "1px solid #CBD5E1", padding: "4px 7px", fontSize: "10.5pt", verticalAlign: "top" };
  const num: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <div style={{ background: "#E5E7EB", minHeight: "100vh", padding: 24, fontFamily: "sans-serif", color: "#111827" }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .sheet { box-shadow: none !important; margin: 0 !important; width: auto !important; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; }
        }
        @page { margin: 12mm; }
      `}</style>
      {sp.auto === "1" && <AutoPrint />}
      <div className="no-print" style={{ display: "flex", justifyContent: "center", gap: 12, marginBottom: 16 }}>
        <PrintButton label="Print this list" />
      </div>

      <div className="sheet" style={{ background: "#fff", maxWidth: "210mm", margin: "0 auto", padding: "14mm 12mm", boxShadow: "0 2px 12px rgba(0,0,0,.18)" }}>
        <header style={{ display: "flex", alignItems: "center", gap: 12, borderBottom: `3px solid ${color}`, paddingBottom: 10 }}>
          {school.logo && <img src={school.logo} alt="" style={{ width: 52, height: 52, objectFit: "contain" }} />}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "17pt", fontWeight: 900, color }}>{school.name || me.campus_name}</div>
            <div style={{ fontSize: "10.5pt", color: "#475569" }}>
              {me.campus_name}{school.city ? `, ${school.city}` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: "10.5pt", color: "#475569" }}>{longDate(todayPK())}</div>
        </header>

        <h1 style={{ fontSize: "15pt", fontWeight: 900, margin: "14px 0 2px" }}>{title}</h1>
        <p style={{ fontSize: "10.5pt", color: "#475569", margin: "0 0 12px" }}>
          {all.length} student{all.length === 1 ? "" : "s"}
          {sp.q ? ` matching "${sp.q}"` : ""}
          {feeFamilies.size ? ` · ${feeFamilies.size} famil${feeFamilies.size === 1 ? "y" : "ies"} with fee due, ${rupees(feeTotal)} in total` : ""}
          {!showPhone ? " · phone numbers left out" : ""}
          {all.length > MAX_ROWS ? ` · showing the first ${MAX_ROWS}, narrow the list to print the rest` : ""}
        </p>

        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 34 }}>No</th>
              <th style={th}>Roll</th>
              <th style={th}>Reg No</th>
              <th style={th}>Student</th>
              <th style={th}>Father</th>
              {!sectionList && <th style={th}>Class</th>}
              {showPhone && <th style={th}>Parent phone</th>}
              {!sectionList && <th style={{ ...th, textAlign: "right" }}>Attend.</th>}
              <th style={{ ...th, textAlign: "right" }}>Fee due</th>
              {extraHead && <th style={th}>{extraHead}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <td style={num}>{i + 1}</td>
                <td style={td}>{r.rollNo ?? "—"}</td>
                <td style={td}>{r.regNo ?? "—"}</td>
                <td style={{ ...td, fontWeight: 700 }}>{r.fullName}</td>
                <td style={td}>{r.fatherName ?? "—"}</td>
                {!sectionList && <td style={td}>{classSectionLabel(r)}</td>}
                {showPhone && <td style={{ ...td, whiteSpace: "nowrap" }}>{parentPhone(r) ?? "—"}</td>}
                {!sectionList && <td style={num}>{r.attendanceRate == null ? "—" : pct(r.attendanceRate)}</td>}
                <td style={num}>{r.feeDuePaisa ? rupees(r.feeDuePaisa) : "—"}</td>
                {extraHead && <td style={td}>{extraCell(r)}</td>}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td style={{ ...td, textAlign: "center", padding: 18 }} colSpan={10}>No student matches this list.</td></tr>
            )}
          </tbody>
        </table>

        <p style={{ fontSize: "9.5pt", color: "#64748B", marginTop: 10 }}>
          Fee due is the family balance, so brothers and sisters show the same amount.
          {!sectionList ? " Attendance is the last 30 days." : ""}
        </p>
        <footer style={{ display: "flex", gap: 32, marginTop: 36, fontSize: "10.5pt", color: "#334155" }}>
          <span style={{ flex: 1, borderTop: "1px solid #94A3B8", paddingTop: 5 }}>Prepared by</span>
          {sectionList && <span style={{ flex: 1, borderTop: "1px solid #94A3B8", paddingTop: 5 }}>Class teacher</span>}
          <span style={{ flex: 1, borderTop: "1px solid #94A3B8", paddingTop: 5 }}>Principal</span>
        </footer>
      </div>
    </div>
  );
}
