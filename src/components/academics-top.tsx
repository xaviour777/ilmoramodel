// Academics sub-categories live in the sidebar only. No top button row.
export const ACADEMICS = [
  { id: "admissions", href: "/principal/admissions", label: "Admissions", color: "#2563EB" },
  { id: "classes", href: "/principal/classes", label: "Classes & Sections", color: "#7C3AED" },
  { id: "attendance", href: "/principal/attendance", label: "Attendance", color: "#16A34A" },
  { id: "fee", href: "/accounts", label: "Fee", color: "#F59E0B" },
  { id: "timetable", href: "/principal/classes?tab=timetable", label: "Timetable", color: "#DB2777" },
  { id: "homework", href: "/principal/homework", label: "Homework & Syllabus", color: "#16A34A" },
  { id: "examination", href: "/principal/exams", label: "Examination", color: "#0891B2" },
] as const;

export function AcademicsTop({ current }: { current: string }) {
  void current;
  return null;
}
