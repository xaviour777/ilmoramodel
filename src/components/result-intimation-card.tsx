// Result Intimation Card, matching the printed Model Science School card
// Shahid supplied: ornate navy border, logo left, pink school name, blue
// campus band, student photo on the right with the detail beside it,
// Detail of marks table, pink Percentage / Grade / Status bands, the
// Grade System table, the admin office note and two signature lines.
// One card fills an A4 page; compact cards print two on one A4 page.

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
  achievement: string;
  attendance: string;
  remarks: string;
  incompleteNote: string | null;
  draft: boolean;
  classIncharge: string;
};

const PINK = "#D6336C";
const BLUE = "#1B9BD8";
const NAVY = "#1B2A6B";

const GRADE_SYSTEM: [string, string, string][] = [
  ["A+", "90-100 %", "Outstanding"],
  ["A", "80-90 %", "Excellent"],
  ["B", "70-80 %", "Very Good"],
  ["C", "60-70 %", "Good"],
  ["D", "50-60 %", "Satisfactory"],
  ["E", "40-50 %", "Fair"],
];

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "S";
}

export function ResultIntimationCard({ d, compact = false }: { d: IntimationCardData; compact?: boolean }) {
  const u = compact ? 0.62 : 1; // scale unit so two cards fit one A4 page
  const mm = (n: number) => `${(n * u).toFixed(2)}mm`;
  const pt = (n: number) => `${(n * u).toFixed(2)}pt`;
  const cell = { border: `1px solid ${NAVY}`, padding: `${mm(1.4)} ${mm(2.4)}` } as const;
  const detailRow = (label: string, value: string) => (
    <div style={{ display: "flex", gap: mm(2), borderBottom: `1px solid #F3B8CE`, padding: `${mm(1.1)} 0`, fontSize: pt(11.5) }}>
      <span style={{ color: PINK, fontWeight: 800, minWidth: mm(34) }}>{label}:</span>
      <b style={{ color: "#14213D" }}>{value || "–"}</b>
    </div>
  );
  return (
    <section
      className="result-card"
      style={{
        position: "relative",
        width: "100%",
        maxWidth: compact ? "190mm" : "190mm",
        margin: "0 auto",
        background: "#fff",
        color: "#14213D",
        border: `${mm(2.2)} solid ${NAVY}`,
        outline: `${mm(0.7)} solid ${PINK}`,
        outlineOffset: `-${mm(3.4)}`,
        padding: `${mm(7)} ${mm(8)} ${mm(6)}`,
        fontFamily: "Georgia, 'Times New Roman', serif",
        printColorAdjust: "exact",
        WebkitPrintColorAdjust: "exact",
        boxSizing: "border-box",
      } as React.CSSProperties}
    >
      {d.draft && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
          <span style={{ fontSize: pt(72), fontWeight: 900, letterSpacing: "0.2em", color: "#DC2626", opacity: 0.14, transform: "rotate(-24deg)", fontFamily: "Arial, sans-serif" }}>DRAFT</span>
        </div>
      )}
      <div style={{ position: "relative" }}>
        {d.draft && (
          <div style={{ border: `${mm(0.9)} solid #DC2626`, color: "#DC2626", textAlign: "center", fontWeight: 900, fontSize: pt(12), padding: mm(1.6), marginBottom: mm(3), fontFamily: "Arial, sans-serif" }}>
            DRAFT — results are not published yet. Not for parents.
          </div>
        )}
        {/* Header: logo left, school name pink, campus on the blue band */}
        <div style={{ display: "flex", alignItems: "flex-start", gap: mm(4) }}>
          {d.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.logo} alt="" style={{ width: mm(26), height: mm(26), objectFit: "contain", flexShrink: 0 }} />
          ) : (
            <span style={{ width: mm(26), height: mm(26), flexShrink: 0, borderRadius: "50%", border: `${mm(1)} solid ${NAVY}`, color: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: pt(20), fontWeight: 900 }}>
              {(d.school || "M")[0]}
            </span>
          )}
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ color: PINK, fontSize: pt(30), lineHeight: 1.05, fontWeight: 900 }}>{d.school || "Model Science School"}</div>
            <div style={{ background: BLUE, color: "#fff", fontSize: pt(17), fontWeight: 900, padding: `${mm(0.8)} 0`, margin: `${mm(1.2)} ${mm(10)} 0` }}>
              {d.campus || "Ellah Abad"}
            </div>
            <div style={{ color: PINK, fontSize: pt(17), fontStyle: "italic", fontWeight: 700, marginTop: mm(2.2) }}>Result Intimation Card</div>
          </div>
          <span style={{ width: mm(26), flexShrink: 0 }} aria-hidden="true" />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", gap: mm(6), marginTop: mm(4), fontSize: pt(12.5), fontWeight: 800 }}>
          <span>Term: <span style={{ color: PINK }}>{d.term || "–"}</span></span>
          <span>Session: <span style={{ color: PINK }}>{d.session || "–"}</span></span>
        </div>

        {/* Student detail left, photo right */}
        <div style={{ display: "flex", gap: mm(6), marginTop: mm(2), alignItems: "flex-start" }}>
          <div style={{ flex: 1, border: `1px solid ${PINK}`, padding: `${mm(2)} ${mm(3.5)}` }}>
            {detailRow("Student Name", d.studentName)}
            {detailRow("Father Name", d.fatherName ?? "")}
            <div style={{ display: "flex", gap: mm(5) }}>
              <div style={{ flex: 1 }}>{detailRow("Class", d.className)}</div>
              <div style={{ flex: 1 }}>{detailRow("Section", d.sectionName)}</div>
              <div style={{ flex: 1 }}>{detailRow("Roll No", d.rollNo ?? "")}</div>
            </div>
            <div style={{ display: "flex", gap: mm(5) }}>
              <div style={{ flex: 1 }}>{detailRow("Campus", d.campus)}</div>
              <div style={{ flex: 1 }}>{detailRow("Student ID", d.studentId ?? "")}</div>
            </div>
            {detailRow("Achievement", d.achievement)}
            {detailRow("Attendance", d.attendance)}
          </div>
          <div style={{ flexShrink: 0, textAlign: "center" }}>
            {d.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.photoUrl} alt={d.studentName} style={{ width: mm(34), height: mm(42), objectFit: "cover", border: `${mm(0.8)} solid ${NAVY}`, display: "block" }} />
            ) : (
              <span style={{ width: mm(34), height: mm(42), border: `${mm(0.8)} solid ${NAVY}`, background: "#FDF2F7", color: PINK, display: "flex", alignItems: "center", justifyContent: "center", fontSize: pt(30), fontWeight: 900, fontFamily: "Arial, sans-serif" }}>
                {initials(d.studentName)}
              </span>
            )}
            <div style={{ fontSize: pt(9.5), fontWeight: 800, color: NAVY, marginTop: mm(1) }}>Student Photo</div>
          </div>
        </div>

        {d.incompleteNote && (
          <p style={{ border: `${mm(0.6)} solid #F97316`, padding: `${mm(1.6)} ${mm(3)}`, fontWeight: 800, fontSize: pt(11), margin: `${mm(3)} 0 0`, fontFamily: "Arial, sans-serif" }}>
            {d.incompleteNote}
          </p>
        )}

        {/* Detail of marks */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: mm(4), fontSize: pt(12.5) }}>
          <thead>
            <tr style={{ background: NAVY, color: "#fff" }}>
              <th style={{ ...cell, textAlign: "center", width: "12%" }}>Sr.</th>
              <th style={{ ...cell, textAlign: "left" }}>Subject</th>
              <th style={{ ...cell, textAlign: "center", width: "24%" }}>Max. Marks</th>
              <th style={{ ...cell, textAlign: "center", width: "26%" }}>Obtained Marks</th>
            </tr>
            <tr>
              <th colSpan={4} style={{ ...cell, background: "#E8ECFA", color: NAVY, textAlign: "center", fontSize: pt(12) }}>
                Detail of Marks Obtained by Candidate
              </th>
            </tr>
          </thead>
          <tbody>
            {d.subjects.map((s, i) => (
              <tr key={`${s.name}-${i}`}>
                <td style={{ ...cell, textAlign: "center", fontWeight: 800 }}>{i + 1}.</td>
                <td style={{ ...cell, color: PINK, fontWeight: 800 }}>{s.name}</td>
                <td style={{ ...cell, textAlign: "center" }}>{s.max}</td>
                <td style={{ ...cell, textAlign: "center", fontWeight: 900 }}>{s.obtained ?? "–"}</td>
              </tr>
            ))}
            <tr style={{ fontWeight: 900 }}>
              <td style={cell} />
              <td style={{ ...cell, color: PINK }}>Total</td>
              <td style={{ ...cell, textAlign: "center" }}>{d.totalMax}</td>
              <td style={{ ...cell, textAlign: "center" }}>{d.totalObtained ?? "–"}</td>
            </tr>
          </tbody>
        </table>

        {/* Percentage / Grade / Status pink bands */}
        <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: `${mm(1.6)} 0`, marginTop: mm(3.5), marginLeft: `-${mm(1.6)}`, marginRight: `-${mm(1.6)}`, fontSize: pt(13) }}>
          <tbody>
            <tr>
              {["Percentage", "Grade", "Status"].map((h) => (
                <th key={h} style={{ background: PINK, color: "#fff", padding: `${mm(1.6)} 0`, width: "33.33%" }}>{h}</th>
              ))}
            </tr>
            <tr>
              {[d.percentText, d.grade || "–", d.status || "–"].map((v, i) => (
                <td key={i} style={{ border: `1px solid ${PINK}`, textAlign: "center", fontWeight: 900, fontSize: pt(15), padding: `${mm(1.8)} 0` }}>{v}</td>
              ))}
            </tr>
          </tbody>
        </table>

        <p style={{ fontSize: pt(11.5), margin: `${mm(3)} 0 0` }}>
          <b style={{ color: PINK }}>Remarks:</b> {d.remarks}
        </p>

        {/* Grade system */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: mm(3.5), fontSize: pt(11.5) }}>
          <thead>
            <tr><th colSpan={3} style={{ background: PINK, color: "#fff", padding: `${mm(1.6)} 0`, fontSize: pt(13.5) }}>Grade System</th></tr>
          </thead>
          <tbody>
            {GRADE_SYSTEM.map(([g, range, word]) => (
              <tr key={g} style={g === d.grade ? { background: "#FDF2F7", fontWeight: 900 } : undefined}>
                <td style={{ ...cell, textAlign: "center", width: "22%", fontWeight: 800 }}>{g}</td>
                <td style={{ ...cell, textAlign: "center", width: "30%" }}>{range}</td>
                <td style={cell}>{word}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p style={{ fontSize: pt(10.5), lineHeight: 1.45, margin: `${mm(3.5)} 0 0`, color: "#1B4F9C" }}>
          <b style={{ color: PINK }}>Note: -</b> This result card is issued as a notice only and errors and omissions are accepted.
          If a candidate finds any discrepancy in the result card or desires correction in any of the particulars,
          he may contact the admin office.
        </p>

        <div style={{ display: "flex", justifyContent: "space-between", gap: mm(8), marginTop: mm(12), fontSize: pt(12.5), fontWeight: 800 }}>
          <span style={{ color: PINK }}>Class Incharge{d.classIncharge ? ` (${d.classIncharge})` : ""} <span style={{ color: "#14213D" }}>________________</span></span>
          <span style={{ color: PINK }}>Principal <span style={{ color: "#14213D" }}>________________</span></span>
        </div>
      </div>
    </section>
  );
}
