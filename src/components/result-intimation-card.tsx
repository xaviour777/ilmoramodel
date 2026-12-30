// Exact result card template supplied by Shahid: Model Science School and
// College (Allahabad), navy and maroon double border, compact top-left
// logo and title, student photo on the right, Subject / Max / Obtained /
// Grade marks table, Percentage / Position / Grade summary, remarks and
// Class Teacher / Controller / Principal signatures.
// Term themes: First light blue, Mid/Second light cream, Final white.

export type IntimationSubject = { name: string; max: number; obtained: number | "A" | null };

export type IntimationCardData = {
  school: string;
  campus: string;
  logo: string | null;
  term: string;
  session: string;
  studentName: string;
  fatherName: string | null;
  className: string;
  sectionName: string;
  rollNo: string | null;
  studentId: string | null;
  photoUrl: string | null;
  subjects: IntimationSubject[];
  totalObtained: number | null;
  totalMax: number;
  percentText: string;
  grade: string;
  status: string;
  position?: string;
  achievement: string;
  attendance: string;
  remarks: string;
  incompleteNote: string | null;
  draft: boolean;
  classIncharge: string;
};

const NAVY = "#102a4e";
const MAROON = "#7b1123";

const THEMES = {
  first: { label: "First Term", title: "FIRST TERM EXAMINATION REPORT CARD", cardBg: "#eef6ff", remarksBg: "#e0efff" },
  mid: { label: "Mid Term", title: "MID TERM EXAMINATION REPORT CARD", cardBg: "#fef9e7", remarksBg: "#fdf1c7" },
  second: { label: "Second Term", title: "SECOND TERM EXAMINATION REPORT CARD", cardBg: "#fef9e7", remarksBg: "#fdf1c7" },
  final: { label: "Final Term", title: "FINAL TERM EXAMINATION REPORT CARD", cardBg: "#ffffff", remarksBg: "#fdf2f4" },
} as const;

function themeFor(term: string) {
  const t = term.toLowerCase();
  if (t.includes("first") || t.includes("1st")) return THEMES.first;
  if (t.includes("second") || t.includes("2nd")) return THEMES.second;
  if (t.includes("mid")) return THEMES.mid;
  return THEMES.final;
}

function gradeForPercent(percent: number) {
  if (percent >= 90) return "A+";
  if (percent >= 80) return "A";
  if (percent >= 70) return "B";
  if (percent >= 60) return "C";
  if (percent >= 50) return "D";
  if (percent >= 40) return "E";
  return "F";
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "S";
}

function fmt(n: number | "A" | null) {
  if (n === null) return "–";
  if (n === "A") return "A";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function ResultIntimationCard({ d }: { d: IntimationCardData; compact?: boolean }) {
  const theme = themeFor(d.term);
  const sessionYear = d.session.match(/\d{4}/)?.[0] ?? d.session;
  const title = `${theme.title}${sessionYear ? ` ${sessionYear}` : ""}`;
  const schoolTitle = /model science/i.test(d.school) ? "Model Science School & College" : d.school || "Model Science School & College";
  const place = d.campus.includes(",") ? d.campus.split(",").pop()?.trim() : "Allahabad";
  const cell = { border: `1.5px solid ${NAVY}`, padding: "2.4mm 3mm" } as const;
  const label = { color: MAROON, fontWeight: 600, whiteSpace: "nowrap" as const, padding: "1.3mm 1mm", borderBottom: "1px solid #d1d5db", width: "30mm" };
  const value = { color: "#111827", padding: "1.3mm 1mm", borderBottom: "1px solid #d1d5db" };

  return (
    <section
      className="result-card"
      style={{
        position: "relative",
        width: "190mm",
        maxWidth: "100%",
        minHeight: "277mm",
        margin: "0 auto",
        background: theme.cardBg,
        color: "#111827",
        border: `4px solid ${NAVY}`,
        padding: "5px",
        fontFamily: "Segoe UI, Arial, sans-serif",
        printColorAdjust: "exact",
        WebkitPrintColorAdjust: "exact",
        boxSizing: "border-box",
      } as React.CSSProperties}
    >
      <div style={{ border: `2px solid ${MAROON}`, minHeight: "269mm", padding: "6mm 7mm 7mm", display: "flex", flexDirection: "column", boxSizing: "border-box", position: "relative" }}>
        {d.draft && (
          <>
            <div aria-hidden="true" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 2 }}>
              <span style={{ fontSize: "72pt", fontWeight: 900, letterSpacing: "0.2em", color: "#DC2626", opacity: 0.13, transform: "rotate(-24deg)" }}>DRAFT</span>
            </div>
            <div style={{ border: "2px solid #DC2626", color: "#DC2626", textAlign: "center", fontWeight: 900, fontSize: "12pt", padding: "2mm", marginBottom: "4mm", position: "relative", zIndex: 3 }}>
              DRAFT — results are not published yet. Not for parents.
            </div>
          </>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: "4mm" }}>
          {d.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.logo} alt="" style={{ height: "22mm", width: "22mm", objectFit: "contain", flexShrink: 0 }} />
          ) : (
            <span style={{ width: "20mm", height: "20mm", borderRadius: "50%", border: `2mm solid ${MAROON}`, color: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: "9pt", textAlign: "center", background: "#fff", flexShrink: 0 }}>
              MSSC<br />KASUR
            </span>
          )}
          <span style={{ width: "2px", height: "18mm", background: NAVY, flexShrink: 0 }} aria-hidden="true" />
          <div>
            <div style={{ color: NAVY, fontSize: "24pt", lineHeight: 1.08, fontWeight: 800 }}>
              {schoolTitle.replace(" & College", "")}<br />&amp; College
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "3mm", marginTop: "1mm", color: NAVY, fontSize: "14pt", fontWeight: 700 }}>
              <span style={{ height: "2px", width: "12mm", background: MAROON }} aria-hidden="true" />
              ({place || "Allahabad"})
              <span style={{ height: "2px", width: "12mm", background: MAROON }} aria-hidden="true" />
            </div>
          </div>
        </div>

        <h2 style={{ textAlign: "center", fontFamily: "Georgia, Times New Roman, serif", color: MAROON, fontSize: "20pt", lineHeight: 1.2, fontWeight: 700, letterSpacing: "0.4px", margin: "10mm 0 8mm" }}>
          {title}
        </h2>

        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "Georgia, Times New Roman, serif", fontSize: "14pt", fontWeight: 700, color: MAROON, marginBottom: "2mm" }}>
          <span>Term: <span style={{ color: "#111827", fontWeight: 600 }}>{theme.label}</span></span>
          <span>Session: <span style={{ color: "#111827", fontWeight: 600 }}>{sessionYear || "–"}</span></span>
        </div>

        <div style={{ border: `2px solid ${MAROON}`, background: "#fff", padding: "3mm 4mm", display: "flex", gap: "5mm", marginBottom: "6mm" }}>
          <table style={{ flex: 1, borderCollapse: "collapse", fontFamily: "Georgia, Times New Roman, serif", fontSize: "12.5pt" }}>
            <tbody>
              <tr><td style={label}>Student Name:</td><td style={value} colSpan={5}>{d.studentName || "–"}</td></tr>
              <tr><td style={label}>Father Name:</td><td style={value} colSpan={5}>{d.fatherName || "–"}</td></tr>
              <tr>
                <td style={label}>Class:</td><td style={value}>{d.className || "–"}</td>
                <td style={{ ...label, width: "22mm" }}>Section:</td><td style={value}>{d.sectionName || "–"}</td>
                <td style={{ ...label, width: "24mm" }}>Roll No:</td><td style={value}>{d.rollNo || "–"}</td>
              </tr>
              <tr>
                <td style={label}>Campus:</td><td style={value} colSpan={3}>{d.campus || "–"}</td>
                <td style={{ ...value, textAlign: "right", fontWeight: 700 }} colSpan={2}>{d.studentId || ""}</td>
              </tr>
              <tr><td style={label}>Achievement:</td><td style={value} colSpan={5}>{d.achievement || "–"}</td></tr>
              <tr><td style={{ ...label, borderBottom: "none" }}>Attendance:</td><td style={{ ...value, borderBottom: "none" }} colSpan={5}>{d.attendance || "–"}</td></tr>
            </tbody>
          </table>
          <div style={{ width: "32mm", height: "37mm", border: `2px solid ${MAROON}`, overflow: "hidden", flexShrink: 0, background: "#f9fafb", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {d.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.photoUrl} alt={d.studentName} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            ) : (
              <span style={{ color: NAVY, fontSize: "28pt", fontWeight: 900 }}>{initials(d.studentName)}</span>
            )}
          </div>
        </div>

        {d.incompleteNote && (
          <p style={{ border: "1.5px solid #F97316", background: "#fff", padding: "2.5mm 3mm", fontWeight: 800, fontSize: "11pt", margin: "0 0 4mm" }}>
            {d.incompleteNote}
          </p>
        )}

        <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff", marginBottom: "5mm" }}>
          <thead>
            <tr style={{ background: NAVY, color: "#fff" }}>
              <th style={{ ...cell, textAlign: "left", width: "34%", fontSize: "15pt" }}>Subject</th>
              <th style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>Max</th>
              <th style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>Obtained</th>
              <th style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>Grade</th>
            </tr>
          </thead>
          <tbody>
            {d.subjects.map((s, i) => (
              <tr key={`${s.name}-${i}`}>
                <td style={{ ...cell, fontSize: "15pt" }}>{s.name}</td>
                <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>{fmt(s.max)}</td>
                <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>{fmt(s.obtained)}</td>
                <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>
                  {typeof s.obtained === "number" && s.max > 0 ? gradeForPercent((s.obtained / s.max) * 100) : "–"}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ background: NAVY, color: "#fff", fontWeight: 700 }}>
              <td style={{ ...cell, fontSize: "15pt" }}>Grand Total</td>
              <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>{fmt(d.totalMax)}</td>
              <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>{fmt(d.totalObtained)}</td>
              <td style={{ ...cell, textAlign: "center", fontSize: "15pt" }}>{d.grade || "–"}</td>
            </tr>
          </tfoot>
        </table>

        <div style={{ border: `1.5px solid ${NAVY}`, background: "#fff", padding: "3mm 5mm", display: "flex", justifyContent: "space-between", gap: "5mm", fontSize: "15pt", marginBottom: "4mm" }}>
          <span>Percentage: <strong>{d.percentText || "–"}</strong></span>
          <span>Position: <strong>{d.position || "–"}</strong></span>
          <span>Grade: <strong>{d.grade || "–"}</strong></span>
        </div>

        <div style={{ border: `1.5px solid ${NAVY}`, background: theme.remarksBg, padding: "3mm 4mm", fontSize: "14pt", marginBottom: "12mm" }}>
          <strong>Remarks:</strong> {d.remarks}
        </div>

        <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", gap: "8mm", padding: "0 3mm 2mm" }}>
          {["Class Teacher", "Controller", "Principal"].map((role) => (
            <div key={role} style={{ width: "48mm", textAlign: "center", borderTop: "1.5px solid #111827", paddingTop: "2mm", fontSize: "13pt" }}>
              {role}{role === "Class Teacher" && d.classIncharge ? <div style={{ fontSize: "10pt", color: "#374151" }}>{d.classIncharge}</div> : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
