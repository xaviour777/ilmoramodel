import { notFound } from "next/navigation";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StaffCardView, type CardPerson } from "@/components/staff-card";
import { PrintButton } from "../../paper-check/[id]/print-button";

// A staff member's ID card (credit-card size).
export default async function StaffCard({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("principal", "owner");
  const { id } = await params;
  const sb = await createClient();
  const { data: p } = await sb.from("profiles").select("id, full_name, role, phone, employee_code, avatar_url, campuses(name, city, schools(name, logo_url, primary_color))").eq("id", id).maybeSingle();
  if (!p) notFound();
  const camp = p.campuses as unknown as { name: string; city: string | null; schools: { name: string; primary_color: string | null } } | null;
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } }`}</style>
      <div className="no-print mb-4 flex justify-center"><PrintButton /></div>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <StaffCardView p={p as CardPerson} s={{ school: camp?.schools.name ?? "", campus: camp?.name ?? "", city: camp?.city ?? null, color: camp?.schools.primary_color ?? "#16a34a" }} />
      </div>
    </div>
  );
}
