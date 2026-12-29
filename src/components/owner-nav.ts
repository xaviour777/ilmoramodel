import type { PGroup } from "./principal-nav";

// Director menu: department sections (V7), solid colour per department.
// Every item links to an existing page; Card Scan / Certificates are not
// built yet, so they are intentionally not listed (no dead links).
export const OWNER_GROUPS: PGroup[] = [
  { label: "Dashboard", color: "#2563EB", items: [
    { id: "o-home", href: "/owner", label: "Director Home", tile: "t-b", icon: "home" },
    { id: "o-campuses", href: "/owner/campuses", label: "Campuses", tile: "t-b", icon: "campus" },
  ] },
  { label: "Academics", color: "#7C3AED", items: [
    { id: "o-academics", href: "/owner/academics", label: "Academics & exams", tile: "t-v", icon: "exams" },
  ] },
  { label: "Students", color: "#0284C7", items: [
    { id: "o-admissions", href: "/owner/admissions", label: "Admissions", tile: "t-p", icon: "adm" },
  ] },
  { label: "Finance", color: "#16A34A", items: [
    { id: "o-revenue", href: "/owner/revenue", label: "Revenue and fees", tile: "t-o", icon: "fees" },
    { id: "o-expenses", href: "/owner/expenses", label: "Expenses and payroll", tile: "t-p", icon: "staff" },
    { id: "o-pl", href: "/owner/pl", label: "Profit and loss", tile: "t-v", icon: "pl" },
    { id: "o-approvals", href: "/owner/approvals", label: "Approvals", tile: "t-o", icon: "check2" },
  ] },
  { label: "Human Resources", color: "#F97316", items: [
    { id: "o-people", href: "/owner/people", label: "Principals and staff", tile: "t-g", icon: "students" },
  ] },
  { label: "Operations", color: "#0F766E", items: [
    { id: "o-campus", href: "/principal", label: "Open my campus", tile: "t-y", icon: "classes", also: ["/principal", "/accounts", "/settings"] },
  ] },
  { label: "Communication", color: "#DB2777", items: [
    { id: "o-wa", href: "/accounts/messages", label: "Messages & WhatsApp", tile: "t-g", icon: "notices", also: ["/whatsapp"] },
  ] },
  { label: "Administration", color: "#475569", items: [
    { id: "o-reports", href: "/owner/reports", label: "Reports", tile: "t-v", icon: "reports" },
    { id: "o-settings", href: "/owner/settings", label: "Group settings", tile: "t-n", icon: "settings" },
  ] },
];
export const OWNER_TABS = ["o-home", "o-approvals", "o-revenue", "o-pl"];
