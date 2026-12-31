import Link from "next/link";

// Academics category: same 7 sub-categories in the sidebar and on top of every Academics screen.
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
  return (
    <nav aria-label="Academics" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
      {ACADEMICS.map((a) => (
        <Link key={a.id} href={a.href} aria-current={a.id === current ? "page" : undefined}
          className="flex min-h-[52px] items-center justify-center rounded-xl px-3 text-center text-[15px] font-black text-white"
          style={{ background: a.color, opacity: a.id === current ? 1 : 0.72, outline: a.id === current ? "3px solid #14213D" : "none", outlineOffset: 2 }}>
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
