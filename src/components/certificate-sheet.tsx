import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { CertPage, type Design } from "@/components/letterhead";
import { CERT_TITLE, CERT_TITLE_UR, certText, fullDate, type CertKind } from "@/lib/certificates";

export type CertRow = { id: string; kind: string; serial_no: string; issued_on: string; snapshot: unknown; title: string | null; remark: string | null; dues_paisa: number };

// One student certificate page. An issued one keeps its serial, date, class and dues as they were that day,
// and its QR opens the public check page.
export async function CertificateSheet({ studentId, cert, type, design, lang, site }: {
  studentId: string; cert: CertRow | null; type: CertKind; design: Design; lang: "en" | "ur"; site: string;
}) {
  const sb = await createClient();
  const { data: s } = await sb.from("students").select("id, full_name, father_name, admission_no, date_of_birth, admitted_on, left_on, status, family_id, sections(name, classes(name)), campuses(name, city, principal_name, principal_signature_url, schools(name, logo_url, primary_color))").eq("id", studentId).maybeSingle();
  if (!s) return null;
  const sec = s.sections as unknown as { name: string; classes: { name: string } } | null;
  const camp = s.campuses as unknown as { name: string; city: string | null; principal_name: string | null; principal_signature_url: string | null; schools: { name: string; logo_url: string | null; primary_color: string | null } } | null;
  let owed = Number(cert?.dues_paisa ?? 0);
  if (!cert && s.family_id) {
    const { data: bal } = await sb.from("family_balances").select("balance_paisa").eq("family_id", s.family_id).maybeSingle();
    owed = Math.max(0, Number(bal?.balance_paisa ?? 0));
  }
  const today = cert?.issued_on ?? todayPK();
  const snap = (cert?.snapshot ?? null) as { class?: string | null; section?: string | null } | null;
  const cls = snap?.class ? `${snap.class} ${snap.section ?? ""}`.trim() : sec ? `${sec.classes.name} ${sec.name}` : "—";
  const lines = certText({
    kind: type, name: s.full_name, father: s.father_name, admissionNo: s.admission_no, cls, studying: s.status === "enrolled",
    admittedOn: s.admitted_on, until: s.left_on ?? today, dob: s.date_of_birth, owed, today, title: cert?.title, remark: cert?.remark,
  }, lang);
  const qr = await QRCode.toDataURL(cert ? `${site}/verify/cert/${cert.id}` : `${CERT_TITLE[type]}|${s.admission_no}|${s.full_name}|${today}`, { margin: 0, width: 140 });
  const ur = lang === "ur";
  const urFont = `"Noto Naskh Arabic", "Noto Nastaliq Urdu", serif`;
  const school = { name: camp?.schools.name ?? "", campus: camp?.name ?? "", city: camp?.city, logo: camp?.schools.logo_url, color: camp?.schools.primary_color ?? "#16a34a" };
  return (
    <div style={{ breakAfter: "page" }}>
      <CertPage design={design} school={school} title={ur ? CERT_TITLE_UR[type] : CERT_TITLE[type]}
        meta={<><span>No. {cert?.serial_no ?? "draft (not issued)"}</span><span>Date: {fullDate(today)}</span></>}
        footer={
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ textAlign: "center", fontSize: "8pt" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="" style={{ width: "24mm" }} />
              {cert && <div>Scan to check</div>}
            </div>
            <div style={{ textAlign: "center", fontSize: "11pt" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {camp?.principal_signature_url && <img src={camp.principal_signature_url} alt="" style={{ height: "16mm", width: "auto", display: "block", margin: "0 auto 1mm" }} />}
              <div style={{ borderTop: "1px solid #000", width: "60mm", paddingTop: 4 }}>{camp?.principal_name ? `${camp.principal_name} · ` : ""}{ur ? "پرنسپل · دستخط و مہر" : "Principal · signature & stamp"}</div>
            </div>
          </div>
        }>
        <div dir={ur ? "rtl" : "ltr"} style={ur ? { fontFamily: urFont, lineHeight: 2.2, textAlign: "right" } : undefined}>
          {lines.map((l, i) => <p key={i} style={{ margin: i ? "4mm 0 0" : 0 }}>{l}</p>)}
        </div>
      </CertPage>
    </div>
  );
}

export const NASKH_LINK = "https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;700&display=swap";
