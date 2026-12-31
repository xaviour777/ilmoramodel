import type { PGroup } from "./principal-nav";

// Director menu: the 8 V7 departments, solid colour per department.
// Every item links to a real existing page (verified in the app routes):
// Card Scan = staff gate scan, Certificates, Transport Live, Syllabus,
// Timetable and AI Paper Checker all exist, so they are listed here.
export const OWNER_GROUPS: PGroup[] = [
  { label: "Dashboard", color: "#2563EB", items: [
    { id: "o-home", href: "/owner", label: "Director Home", tile: "t-b", icon: "home" },
    { id: "o-campuses", href: "/owner/campuses", label: "Campuses", tile: "t-b", icon: "campus" },
  ] },
  { label: "Academics", color: "#7C3AED", items: [
    { id: "o-admissions", href: "/principal/admissions", label: "Admissions", tile: "t-p", icon: "adm", also: ["/owner/admissions"] },
    { id: "o-classes", href: "/principal/classes", label: "Classes & Sections", tile: "t-b", icon: "classes" },
    { id: "o-attendance", href: "/principal/attendance", label: "Attendance", tile: "t-o", icon: "att" },
    { id: "o-fee", href: "/accounts", label: "Fee", tile: "t-o", icon: "fees", also: ["/owner/revenue"] },
    { id: "o-timetable", href: "/principal/classes?tab=timetable", label: "Timetable", tile: "t-v", icon: "att" },
    { id: "o-academics", href: "/principal/exams", label: "Examination", tile: "t-v", icon: "exams", also: ["/owner/academics"] },
  ] },
  { label: "Students", color: "#0284C7", items: [
    { id: "o-students", href: "/principal/students", label: "Students", tile: "t-b", icon: "students" },
    { id: "o-syllabus", href: "/teacher/plans/syllabus", label: "Syllabus", tile: "t-v", icon: "classes", also: ["/teacher/plans"] },
    { id: "o-paper", href: "/teacher/paper-check", label: "AI Paper Checker", tile: "t-v", icon: "ai" },
    { id: "o-certs", href: "/principal/students/certificates", label: "Certificates", tile: "t-v", icon: "check2" },
  ] },
  { label: "Finance", color: "#16A34A", items: [
    { id: "o-revenue", href: "/owner/revenue", label: "Fees", tile: "t-o", icon: "fees", also: ["/accounts"] },
    { id: "o-expenses", href: "/owner/expenses", label: "Expenses", tile: "t-p", icon: "staff" },
    { id: "o-pl", href: "/owner/pl", label: "Profit and loss", tile: "t-v", icon: "pl" },
    { id: "o-approvals", href: "/owner/approvals", label: "Approvals", tile: "t-o", icon: "check2" },
  ] },
  { label: "Human Resources", color: "#F97316", items: [
    { id: "o-people", href: "/owner/people", label: "Staff & Payroll", tile: "t-g", icon: "students", also: ["/principal/staff"] },
    { id: "o-gate", href: "/principal/staff/gate", label: "Card Scan", tile: "t-o", icon: "att" },
  ] },
  { label: "Operations", color: "#0F766E", items: [
    { id: "o-transport", href: "/principal/care?tab=transport", label: "Transport Live", tile: "t-g", icon: "campus", also: ["/principal/care"] },
    { id: "o-campus", href: "/principal", label: "Open my campus", tile: "t-y", icon: "classes", also: ["/principal", "/settings"] },
  ] },
  { label: "Communication", color: "#DB2777", items: [
    { id: "o-wa", href: "/accounts/messages", label: "WhatsApp", tile: "t-g", icon: "notices", also: ["/whatsapp"] },
    { id: "o-notices", href: "/principal/notices", label: "Notices", tile: "t-p", icon: "notices" },
  ] },
  { label: "Administration", color: "#475569", items: [
    { id: "o-import", href: "/principal/import", label: "Import", tile: "t-g", icon: "fees" },
    { id: "o-reports", href: "/owner/reports", label: "Reports", tile: "t-v", icon: "reports" },
    { id: "o-billing", href: "/owner/billing", label: "Billing Admin", tile: "t-g", icon: "fees" },
    { id: "o-settings", href: "/owner/settings", label: "Settings", tile: "t-n", icon: "settings" },
  ] },
];
export const OWNER_TABS = ["o-home", "o-approvals", "o-revenue", "o-pl"];
