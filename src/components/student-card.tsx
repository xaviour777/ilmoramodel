/* eslint-disable @next/next/no-img-element -- student photos and the QR code are plain images on a print page */

// One student's ID card (credit-card size, 86 x 54 mm). Shared by the single
// card page (/print/id-card/[id]) and the bulk sheet (/print/id-cards) so the
// two always print the same card. The caller makes the QR code image.

export type StudentCardData = {
  fullName: string;
  fatherName: string | null;
  admissionNo: string | null;
  photoUrl: string | null;
  bloodGroup: string | null;
  /** e.g. "Class 5-A"; empty when the student has no section yet. */
  classLabel: string;
  emergencyPhone: string | null;
  schoolName: string | null;
  campusName: string | null;
  campusCity: string | null;
  logoUrl: string | null;
  /** School brand colour for the header band. */
  color: string;
  /** QR code as a data URL, made by the caller. */
  qr: string;
};

export function StudentCard({ card }: { card: StudentCardData }) {
  const color = card.color || "#16a34a";
  return (
    <div style={{ width: "86mm", height: "54mm", background: "#fff", borderRadius: "3mm", overflow: "hidden", border: "1px solid #ccc", fontFamily: "sans-serif", display: "flex", flexDirection: "column", breakInside: "avoid", pageBreakInside: "avoid", flex: "none" }}>
      <div style={{ background: color, color: "#fff", padding: "2mm 3mm", display: "flex", alignItems: "center", gap: "2mm" }}>
        {card.logoUrl && <img src={card.logoUrl} alt="" style={{ width: "7mm", height: "7mm", objectFit: "contain", background: "#fff", borderRadius: "1mm" }} />}
        <div><div style={{ fontWeight: 900, fontSize: "9pt" }}>{card.schoolName}</div><div style={{ fontSize: "6.5pt" }}>{card.campusName}{card.campusCity ? `, ${card.campusCity}` : ""} · STUDENT CARD</div></div>
      </div>
      <div style={{ display: "flex", gap: "3mm", padding: "2.5mm 3mm", flex: 1 }}>
        {card.photoUrl ? <img src={card.photoUrl} alt="" style={{ width: "20mm", height: "26mm", objectFit: "cover", border: "1px solid #ccc" }} /> : <div style={{ width: "20mm", height: "26mm", border: "1px dashed #999", fontSize: "7pt", display: "flex", alignItems: "center", justifyContent: "center" }}>Photo</div>}
        <div style={{ flex: 1, fontSize: "7.5pt", lineHeight: 1.45 }}>
          <div style={{ fontWeight: 900, fontSize: "9.5pt" }}>{card.fullName}</div>
          <div>ID: <b>{card.admissionNo}</b></div><div>Class: <b>{card.classLabel}</b></div>
          <div>Father: {card.fatherName ?? ""}</div>{card.bloodGroup && <div>Blood: {card.bloodGroup}</div>}{card.emergencyPhone && <div>Emergency: {card.emergencyPhone}</div>}
        </div>
        <img src={card.qr} alt="QR code" style={{ width: "15mm", height: "15mm", alignSelf: "flex-end" }} />
      </div>
    </div>
  );
}
