import type { PGroup } from "./principal-groups";

// Director menu: same Today / School / People / More shape as principal.
// Director-only routes (approvals, expenses, P&L, billing, campuses) stay
// reachable as secondary items inside More.
export const OWNER_GROUPS: PGroup[] = [
  { label: "Today", color: "#2563EB", items: [
    { id: "o-home", href: "/owner", label: "Today", tile: "t-b", icon: "home", color: "#2563EB" },
  ] },
  { label: "School", color: "#7C3AED", items: [
    { id: "o-admissions", href: "/principal/admissions", label: "Admissions", tile: "t-p", icon: "adm", color: "#2563EB", also: ["/owner/admissions"] },
    { id: "o-classes", href: "/principal/classes", label: "Classes", tile: "t-b", icon: "classes", color: "#7C3AED" },
    { id: "o-attendance", href: "/principal/attendance", label: "Attendance", tile: "t-g", icon: "att", color: "#16A34A" },
    { id: "o-fee", href: "/accounts", label: "Fee", tile: "t-o", icon: "fees", color: "#F59E0B" },
    { id: "o-timetable", href: "/principal/classes?tab=timetable", label: "Timetable", tile: "t-b", icon: "clock", color: "#0891B2" },
    { id: "o-homework", href: "/principal/homework", label: "Homework", tile: "t-p", icon: "book", color: "#DB2777", also: ["/teacher/plans"] },
    { id: "o-academics", href: "/principal/exams", label: "Examination", tile: "t-v", icon: "exams", color: "#DC2626", also: ["/owner/academics"] },
  ] },
  { label: "People", color: "#0284C7", items: [
    { id: "o-students", href: "/principal/students", label: "Students", tile: "t-b", icon: "students", color: "#0284C7" },
    { id: "o-people", href: "/owner/people", label: "Staff", tile: "t-p", icon: "staff", color: "#DB2777", also: ["/principal/staff"] },
  ] },
  { label: "More", color: "#475569", items: [
    { id: "o-wa", href: "/accounts/messages", label: "Messages", tile: "t-g", icon: "message", color: "#0F766E", also: ["/whatsapp"] },
    { id: "o-transport", href: "/principal/care?tab=transport", label: "Transport", tile: "t-o", icon: "bus", color: "#F97316", also: ["/principal/care"] },
    { id: "o-settings", href: "/owner/settings", label: "Settings", tile: "t-n", icon: "settings", color: "#475569" },
    { id: "o-approvals", href: "/owner/approvals", label: "Approvals", tile: "t-o", icon: "check2", secondary: true },
    { id: "o-campuses", href: "/owner/campuses", label: "Campuses", tile: "t-b", icon: "campus", secondary: true },
    { id: "o-revenue", href: "/owner/revenue", label: "Fee revenue", tile: "t-o", icon: "fees", secondary: true },
    { id: "o-expenses", href: "/owner/expenses", label: "Expenses", tile: "t-p", icon: "staff", secondary: true },
    { id: "o-pl", href: "/owner/pl", label: "Profit and loss", tile: "t-v", icon: "pl", secondary: true },
    { id: "o-billing", href: "/owner/billing", label: "Billing Admin", tile: "t-g", icon: "fees", secondary: true },
    { id: "o-reports", href: "/owner/reports", label: "Reports", tile: "t-v", icon: "reports", secondary: true },
    { id: "o-gate", href: "/principal/staff/gate", label: "Card Scan", tile: "t-o", icon: "att", secondary: true },
    { id: "o-syllabus", href: "/teacher/plans/syllabus", label: "Syllabus", tile: "t-v", icon: "book", secondary: true },
    { id: "o-paper", href: "/teacher/paper-check", label: "AI Paper Checker", tile: "t-v", icon: "ai", secondary: true },
    { id: "o-certs", href: "/principal/students/certificates", label: "Certificates", tile: "t-v", icon: "check2", secondary: true },
    { id: "o-notices", href: "/principal/notices", label: "Notices", tile: "t-p", icon: "notices", secondary: true },
    { id: "o-import", href: "/principal/import", label: "Import", tile: "t-g", icon: "fees", secondary: true },
    { id: "o-campus", href: "/principal", label: "Open my campus", tile: "t-y", icon: "classes", secondary: true },
  ] },
];
export const OWNER_TABS = ["o-home", "o-students", "o-people"];
