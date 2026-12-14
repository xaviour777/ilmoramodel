import Link from "next/link";

// Four looks for certificates and letters the office prints: the school picks one on the print page.
export const DESIGNS = [
  { id: "classic", label: "Classic" },
  { id: "modern", label: "Modern" },
  { id: "royal", label: "Royal" },
  { id: "simple", label: "Simple letter" },
] as const;
export type Design = (typeof DESIGNS)[number]["id"];
export const pickDesign = (v: string | undefined, fallback: Design = "classic"): Design =>
  (DESIGNS.some((d) => d.id === v) ? v : fallback) as Design;

export type School = { name: string; campus: string; city?: string | null; logo?: string | null; color?: string | null };

// The design picker above the page (not printed). `href` builds the link for one design.
export function DesignPicker({ current, href }: { current: Design; href: (d: Design) => string }) {
  return (
    <div className="no-print flex flex-wrap items-center justify-center gap-2" style={{ fontFamily: "system-ui, sans-serif" }}>
      <span className="text-sm font-bold">Design:</span>
      {DESIGNS.map((d) => (
        <Link key={d.id} href={href(d.id)} className={`pill ${d.id === current ? "pill-blue" : "pill-gray"}`}>{d.label}</Link>
      ))}
    </div>
  );
}

function Logo({ s, size }: { s: School; size: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return s.logo ? <img src={s.logo} alt="" style={{ height: size, width: "auto" }} /> : null;
}

// One A4 page in the chosen design: school name and logo on top, the title, then the body.
// `footer` sits at the bottom (signature, QR code).
export function CertPage({ design, school, title, meta, children, footer }: {
  design: Design; school: School; title: string; meta?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const c = school.color || "#14532d";
  const place = `${school.campus}${school.city ? `, ${school.city}` : ""}`;
  const page: React.CSSProperties = { width: "210mm", minHeight: "297mm", margin: "0 auto", background: "#fff", boxSizing: "border-box", color: "#111" };
  const body = (font: string, align: "justify" | "left" = "justify") => (
    <>
      {meta && <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10pt", marginTop: "8mm", fontFamily: font }}>{meta}</div>}
      <div style={{ fontSize: "13pt", lineHeight: 2, marginTop: "10mm", textAlign: align, fontFamily: font }}>{children}</div>
      <div style={{ marginTop: "auto", paddingTop: "14mm", fontFamily: font }}>{footer}</div>
    </>
  );

  if (design === "modern") {
    return (
      <div style={{ ...page, display: "flex", flexDirection: "column" }}>
        <div style={{ background: c, color: "#fff", padding: "10mm 16mm", display: "flex", alignItems: "center", gap: "6mm" }}>
          {school.logo && <div style={{ background: "#fff", borderRadius: "4mm", padding: "2mm" }}><Logo s={school} size="20mm" /></div>}
          <div style={{ fontFamily: "Arial, sans-serif" }}>
            <div style={{ fontSize: "22pt", fontWeight: 900, lineHeight: 1.1 }}>{school.name}</div>
            <div style={{ fontSize: "11pt", opacity: 0.9 }}>{place}</div>
          </div>
        </div>
        <div style={{ height: "3mm", background: `linear-gradient(90deg, ${c}, #f3b94b)` }} />
        <div style={{ padding: "12mm 18mm 16mm", display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ fontFamily: "Arial, sans-serif", fontSize: "20pt", fontWeight: 900, color: c, letterSpacing: "0.5px", textTransform: "uppercase" }}>{title}</div>
          <div style={{ width: "30mm", height: "1.2mm", background: c, marginTop: "2mm" }} />
          {body("Arial, sans-serif")}
        </div>
        <div style={{ height: "6mm", background: c }} />
      </div>
    );
  }

  if (design === "royal") {
    const gold = "#b08d2c";
    return (
      <div style={{ ...page, padding: "10mm" }}>
        <div style={{ border: `5mm solid ${c}`, padding: "2mm", minHeight: "277mm", boxSizing: "border-box" }}>
          <div style={{ border: `1.2mm solid ${gold}`, minHeight: "265mm", padding: "12mm 14mm", boxSizing: "border-box", display: "flex", flexDirection: "column", position: "relative",
            backgroundImage: `radial-gradient(circle at 50% 45%, ${c}0d 0, transparent 60%)` }}>
            {["0 0", "0 auto", "auto 0", "auto auto"].map((pos, i) => (
              <span key={i} aria-hidden="true" style={{ position: "absolute", width: "12mm", height: "12mm", border: `1.2mm solid ${gold}`, borderRadius: "50%",
                top: pos.startsWith("0") ? "-6mm" : undefined, bottom: pos.startsWith("auto") ? "-6mm" : undefined,
                left: pos.endsWith(" 0") ? "-6mm" : undefined, right: pos.endsWith("auto") ? "-6mm" : undefined, background: "#fff" }} />
            ))}
            <div style={{ textAlign: "center", fontFamily: "Georgia, serif" }}>
              <div style={{ display: "flex", justifyContent: "center" }}><Logo s={school} size="24mm" /></div>
              <div style={{ fontSize: "24pt", fontWeight: 900, color: c, marginTop: "2mm" }}>{school.name}</div>
              <div style={{ fontSize: "11pt", color: "#444" }}>{place}</div>
              <div style={{ display: "inline-block", marginTop: "10mm", padding: "2mm 10mm", border: `0.6mm solid ${gold}`, borderRadius: "20mm", fontSize: "18pt", fontStyle: "italic", color: gold, fontWeight: 700 }}>{title}</div>
            </div>
            {body("Georgia, serif")}
          </div>
        </div>
      </div>
    );
  }

  if (design === "simple") {
    return (
      <div style={{ ...page, padding: "16mm 20mm", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "5mm", borderBottom: `1mm solid ${c}`, paddingBottom: "4mm", fontFamily: "Arial, sans-serif" }}>
          <Logo s={school} size="18mm" />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "19pt", fontWeight: 900, color: c }}>{school.name}</div>
            <div style={{ fontSize: "10pt", color: "#444" }}>{place}</div>
          </div>
        </div>
        <div style={{ textAlign: "center", fontSize: "15pt", fontWeight: 800, marginTop: "10mm", textDecoration: "underline", fontFamily: "Arial, sans-serif" }}>{title}</div>
        {body("Arial, sans-serif", "left")}
      </div>
    );
  }

  // classic: double border, serif
  return (
    <div style={{ ...page, padding: "18mm", fontFamily: "Georgia, serif" }}>
      <div style={{ border: `3px double ${c}`, padding: "14mm", minHeight: "255mm", display: "flex", flexDirection: "column" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}><Logo s={school} size="22mm" /></div>
          <div style={{ fontSize: "22pt", fontWeight: 900, color: c }}>{school.name}</div>
          <div style={{ fontSize: "11pt" }}>{place}</div>
          <div style={{ fontSize: "18pt", fontWeight: 700, marginTop: "12mm", textDecoration: "underline" }}>{title}</div>
        </div>
        {body("Georgia, serif")}
      </div>
    </div>
  );
}

// School name, logo and colour for print headers (challans, receipts, report cards, payslips).
export function PrintHeader({ school, right }: { school: School; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "3mm" }}>
      <Logo s={school} size="11mm" />
      <div style={{ flex: 1, lineHeight: 1.2 }}>
        <b style={{ fontSize: "14px", color: school.color || undefined }}>{school.name}</b>
        <div style={{ fontSize: "11px" }}>{school.campus}</div>
      </div>
      {right}
    </div>
  );
}
