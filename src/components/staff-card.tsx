import QRCode from "qrcode";

const ROLE: Record<string, string> = { owner: "Owner", principal: "Principal", accountant: "Accounts", teacher: "Teacher" };
export type CardPerson = { id: string; full_name: string; role: string; phone: string | null; employee_code: string | null; avatar_url: string | null };
export type CardSchool = { school: string; campus: string; city: string | null; color: string };

// A staff ID card (credit-card size). The QR is "ID|Name"; the gate scan reads the ID part.
export async function StaffCardView({ p, s }: { p: CardPerson; s: CardSchool }) {
  const qr = await QRCode.toDataURL(`${p.employee_code ?? p.id}|${p.full_name}`, { margin: 0, width: 160 });
  return (
    <div style={{ width: "86mm", height: "54mm", background: "#fff", borderRadius: "3mm", overflow: "hidden", border: "1px solid #ccc", fontFamily: "sans-serif", display: "flex", flexDirection: "column", breakInside: "avoid" }}>
      <div style={{ background: s.color, color: "#fff", padding: "2mm 3mm" }}>
        <div style={{ fontWeight: 900, fontSize: "9pt" }}>{s.school}</div><div style={{ fontSize: "6.5pt" }}>{s.campus}{s.city ? `, ${s.city}` : ""} · STAFF CARD</div>
      </div>
      <div style={{ display: "flex", gap: "3mm", padding: "2.5mm 3mm", flex: 1 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.avatar_url ? <img src={p.avatar_url} alt="" style={{ width: "20mm", height: "25mm", objectFit: "cover", borderRadius: "1.5mm" }} /> : <div style={{ width: "20mm", height: "25mm", background: "#eee", borderRadius: "1.5mm" }} />}
        <div style={{ flex: 1, fontSize: "7.5pt", lineHeight: 1.5 }}>
          <div style={{ fontWeight: 900, fontSize: "10pt" }}>{p.full_name}</div>
          <div>{ROLE[p.role] ?? p.role}</div>
          <div>ID: <b>{p.employee_code ?? "—"}</b></div>
          {p.phone && <div>Phone: {p.phone}</div>}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="" style={{ width: "20mm", height: "20mm", alignSelf: "flex-end" }} />
      </div>
    </div>
  );
}
