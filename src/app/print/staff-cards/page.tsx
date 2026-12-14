import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StaffCardView, type CardPerson } from "@/components/staff-card";
import { PrintButton } from "../paper-check/[id]/print-button";

// Every active staff card on the campus, 10 to an A4 page, for the gate scan.
export default async function StaffCards() {
  const me = await requireRole("principal", "owner", "accountant");
  const sb = await createClient();
  const [{ data: people }, { data: camp }] = await Promise.all([
    sb.from("profiles").select("id, full_name, role, phone, employee_code, avatar_url").in("role", ["principal", "teacher", "accountant"]).eq("is_active", true).order("full_name"),
    sb.from("campuses").select("name, city, schools(name, primary_color)").eq("id", me.campus_id).maybeSingle(),
  ]);
  const school = camp?.schools as unknown as { name: string; primary_color: string | null } | null;
  const s = { school: school?.name ?? "", campus: camp?.name ?? me.campus_name, city: camp?.city ?? null, color: school?.primary_color ?? "#16a34a" };
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <style>{`@page { size: A4; margin: 10mm; } @media print { .no-print { display: none !important; } body, .wrap { background: #fff !important; padding: 0 !important; } }`}</style>
      <div className="no-print mb-4 flex items-center justify-center gap-4"><span className="text-sm">{(people ?? []).length} staff cards · cut along the edges</span><PrintButton /></div>
      <div className="wrap" style={{ display: "grid", gridTemplateColumns: "repeat(2, 86mm)", gap: "4mm", justifyContent: "center" }}>
        {(people ?? []).map((p) => <StaffCardView key={p.id} p={p as CardPerson} s={s} />)}
      </div>
    </div>
  );
}
