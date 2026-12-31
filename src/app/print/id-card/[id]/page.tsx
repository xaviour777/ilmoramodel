import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StudentCard } from "@/components/student-card";
import { PrintButton } from "../../paper-check/[id]/print-button";

// A student's ID card (credit-card size), for the family or the office.
// The card itself is shared with the bulk sheet at /print/id-cards.
export default async function IdCard({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("principal", "owner", "accountant", "teacher", "parent", "student");
  const { id } = await params;
  const supabase = await createClient();
  const { data: st } = await supabase.from("students").select("id, full_name, father_name, admission_no, photo_url, blood_group, sections(name, classes(name)), families(phone), campuses(name, city, schools(name, logo_url, primary_color))").eq("id", id).maybeSingle();
  if (!st) notFound();
  const sec = st.sections as unknown as { name: string; classes: { name: string } } | null;
  const camp = st.campuses as unknown as { name: string; city: string | null; schools: { name: string; logo_url: string | null; primary_color: string | null } } | null;
  const fam = st.families as unknown as { phone: string | null } | null;
  const qr = await QRCode.toDataURL(`${st.admission_no}|${st.full_name}`, { margin: 0, width: 120 });
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } }`}</style>
      <div className="no-print mb-4 flex justify-center"><PrintButton /></div>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <StudentCard card={{
          fullName: st.full_name,
          fatherName: st.father_name,
          admissionNo: st.admission_no,
          photoUrl: st.photo_url,
          bloodGroup: st.blood_group,
          classLabel: sec ? `${sec.classes.name}-${sec.name}` : "",
          emergencyPhone: fam?.phone ?? null,
          schoolName: camp?.schools.name ?? null,
          campusName: camp?.name ?? null,
          campusCity: camp?.city ?? null,
          logoUrl: camp?.schools.logo_url ?? null,
          color: camp?.schools.primary_color ?? "#16a34a",
          qr,
        }} />
      </div>
    </div>
  );
}
