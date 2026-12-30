import { requireRole } from "@/lib/me";
import { Scanner } from "./scanner";
import { AttendanceTabs } from "@/components/attendance-tabs";

export default async function Scan() {
  await requireRole("teacher", "principal", "owner");
  return (
    <>
      <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#F97316] pl-3">Scan cards</h1><p className="muted text-base">Scan each student&apos;s ID card at the door. Anyone not scanned stays unmarked until you mark the class.</p></div>
      <AttendanceTabs current="scan" />
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm"><Scanner /></section>
    </>
  );
}
