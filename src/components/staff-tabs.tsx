import { UnderTabs } from "./classes-tabs";

// Staff (design/Staff.dc.html): today, reports, gate scan (QR in/out), the monthly salaries page and lesson observations.
export function StaffTabs({ current }: { current: "staff" | "reports" | "salaries" | "observe" | "bulk" | "gate" }) {
  return (
    <UnderTabs current={current} tabs={[
      { id: "staff", label: "Today", href: "/principal/staff" },
      { id: "reports", label: "Reports", href: "/principal/staff?tab=reports" },
      { id: "gate", label: "Gate scan", href: "/principal/staff/gate" },
      { id: "bulk", label: "Add many", href: "/principal/staff/bulk" },
      { id: "salaries", label: "Salaries & payroll", href: "/principal/staff/salaries" },
      { id: "observe", label: "Lesson observation", href: "/principal/staff/observe" },
    ]} />
  );
}
