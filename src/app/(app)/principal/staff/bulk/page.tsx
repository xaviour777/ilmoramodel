import { headers } from "next/headers";
import { requireRole } from "@/lib/me";
import { getSchoolBranding } from "@/lib/branding";
import { StaffTabs } from "@/components/staff-tabs";
import { StaffBulk } from "@/components/staff-bulk";

// Staff → Add many: the whole staff list in one go, with class teachers and logins.
export default async function StaffBulkPage() {
  const me = await requireRole("principal", "owner");
  const [brand, h] = await Promise.all([getSchoolBranding(), headers()]);
  const site = h.get("x-school-domain") || h.get("host") || "";
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick">Staff</div><h1 className="h1">Add many staff</h1>
          <p className="muted text-base">Add all your teachers in one go for {me.campus_name}. Class teachers get their class, and everyone gets a login slip.</p>
        </div>
        <StaffTabs current="bulk" />
      </div>
      <StaffBulk school={brand?.name ?? me.campus_name} site={site} />
    </>
  );
}
