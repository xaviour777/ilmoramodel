// Principal menu: Today, then School / People / More. Secondary routes stay
// reachable inside More so no page or permission is lost in the cleanup.
export type PItem = { id: string; href: string; label: string; tile: string; icon: string; color?: string; secondary?: boolean; also?: string[] };
export type PGroup = { label: string; color?: string; items: PItem[] };

export const PRINCIPAL_GROUPS: PGroup[] = [
  { label: "Today", color: "#2563EB", items: [
    { id: "home", href: "/principal", label: "Today", tile: "t-b", icon: "home", color: "#2563EB" },
  ] },
  { label: "School", color: "#7C3AED", items: [
    { id: "adm", href: "/principal/admissions", label: "Admissions", tile: "t-p", icon: "adm", color: "#2563EB" },
    { id: "classes", href: "/principal/classes", label: "Classes", tile: "t-b", icon: "classes", color: "#7C3AED" },
    { id: "att", href: "/principal/attendance", label: "Attendance", tile: "t-g", icon: "att", color: "#16A34A" },
    { id: "fees", href: "/accounts", label: "Fee", tile: "t-o", icon: "fees", color: "#F59E0B" },
    { id: "timetable", href: "/principal/classes?tab=timetable", label: "Timetable", tile: "t-b", icon: "clock", color: "#0891B2" },
    { id: "homework", href: "/principal/homework", label: "Homework", tile: "t-p", icon: "book", color: "#DB2777", also: ["/teacher/homework", "/teacher/plans"] },
    { id: "exams", href: "/principal/exams", label: "Examination", tile: "t-v", icon: "exams", color: "#DC2626", also: ["/teacher/paper-check", "/teacher/tutor-report"] },
  ] },
  { label: "People", color: "#0284C7", items: [
    { id: "students", href: "/principal/students", label: "Students", tile: "t-b", icon: "students", color: "#0284C7" },
    { id: "staff", href: "/principal/staff", label: "Staff", tile: "t-p", icon: "staff", color: "#DB2777" },
  ] },
  { label: "More", color: "#475569", items: [
    { id: "wa", href: "/accounts/messages", label: "Messages", tile: "t-g", icon: "message", color: "#0F766E", also: ["/whatsapp"] },
    { id: "care", href: "/principal/care?tab=transport", label: "Transport", tile: "t-o", icon: "bus", color: "#F97316", also: ["/principal/care"] },
    { id: "settings", href: "/settings", label: "Settings", tile: "t-n", icon: "settings", color: "#475569", also: ["/profile"] },
    { id: "notices", href: "/principal/notices", label: "Notices & holidays", tile: "t-p", icon: "notices", secondary: true },
    { id: "reports", href: "/principal/reports", label: "Reports", tile: "t-v", icon: "reports", secondary: true },
    { id: "certs", href: "/principal/students/certificates", label: "Certificates", tile: "t-y", icon: "exams", secondary: true },
    { id: "salaries", href: "/principal/staff/salaries", label: "Salaries", tile: "t-o", icon: "fees", secondary: true },
    { id: "bulk", href: "/accounts/bulk-entry", label: "Bulk fee entry", tile: "t-g", icon: "fees", secondary: true },
    { id: "dues", href: "/accounts/dues", label: "Outstanding", tile: "t-p", icon: "reports", secondary: true },
    { id: "ask", href: "/principal/approvals", label: "Ask the owner", tile: "t-o", icon: "staff", secondary: true },
    { id: "ai", href: "/principal/ai", label: "AI assistant", tile: "t-v", icon: "ai", secondary: true },
    { id: "import", href: "/principal/import", label: "Import", tile: "t-g", icon: "fees", secondary: true },
    { id: "feedback", href: "/feedback", label: "Suggestions", tile: "t-b", icon: "notices", secondary: true },
  ] },
];
