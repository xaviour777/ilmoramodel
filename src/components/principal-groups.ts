// The principal's menu, kept out of the client component so server code can filter it.
export type PItem = { id: string; href: string; label: string; tile: string; icon: string; also?: string[] };
export type PGroup = { label: string; color?: string; items: PItem[] };

export const PRINCIPAL_GROUPS: PGroup[] = [
  { label: "Dashboard", color: "#2563EB", items: [
    { id: "home", href: "/principal", label: "Home", tile: "t-g", icon: "home" },
  ] },
  { label: "Academics", color: "#7C3AED", items: [
    { id: "adm", href: "/principal/admissions", label: "Admissions", tile: "t-p", icon: "adm" },
    { id: "classes", href: "/principal/classes", label: "Classes & Sections", tile: "t-b", icon: "classes" },
    { id: "att", href: "/principal/attendance", label: "Attendance", tile: "t-o", icon: "att" },
    { id: "fees", href: "/accounts", label: "Fee", tile: "t-o", icon: "fees" },
    { id: "timetable", href: "/principal/classes?tab=timetable", label: "Timetable", tile: "t-v", icon: "att" },
    { id: "homework", href: "/principal/homework", label: "Homework & Syllabus", tile: "t-g", icon: "classes", also: ["/teacher/homework", "/teacher/plans"] },
    { id: "exams", href: "/principal/exams", label: "Examination", tile: "t-v", icon: "exams", also: ["/teacher/paper-check", "/teacher/tutor-report"] },
  ] },
  { label: "Students", color: "#0284C7", items: [
    { id: "students", href: "/principal/students", label: "Students", tile: "t-g", icon: "students" },
    { id: "certs", href: "/principal/students/certificates", label: "Certificates", tile: "t-y", icon: "exams" },
    { id: "ai", href: "/principal/ai", label: "AI assistant", tile: "t-v", icon: "ai" },
  ] },
  { label: "Finance", color: "#16A34A", items: [
    { id: "bulk", href: "/accounts/bulk-entry", label: "Bulk fee entry", tile: "t-g", icon: "fees" },
    { id: "dues", href: "/accounts/dues", label: "Outstanding", tile: "t-p", icon: "reports" },
    { id: "reports", href: "/principal/reports", label: "Reports", tile: "t-v", icon: "reports" },
  ] },
  { label: "Human Resources", color: "#DB2777", items: [
    { id: "staff", href: "/principal/staff", label: "Staff & pay", tile: "t-b", icon: "staff" },
    { id: "salaries", href: "/principal/staff/salaries", label: "Salaries", tile: "t-o", icon: "fees" },
  ] },
  { label: "Operations", color: "#F97316", items: [
    { id: "care", href: "/principal/care", label: "Complaints & transport", tile: "t-y", icon: "staff" },
    { id: "ask", href: "/principal/approvals", label: "Ask the owner", tile: "t-o", icon: "staff" },
  ] },
  { label: "Communication", color: "#0F766E", items: [
    { id: "wa", href: "/accounts/messages", label: "Messages", tile: "t-g", icon: "notices", also: ["/whatsapp"] },
    { id: "notices", href: "/principal/notices", label: "Notices & holidays", tile: "t-p", icon: "notices" },
  ] },
  { label: "Administration", color: "#475569", items: [
    { id: "import", href: "/principal/import", label: "Import", tile: "t-g", icon: "fees" },
    { id: "settings", href: "/settings", label: "Settings", tile: "t-n", icon: "settings", also: ["/profile"] },
    { id: "feedback", href: "/feedback", label: "Suggestions", tile: "t-b", icon: "notices" },
  ] },
];
