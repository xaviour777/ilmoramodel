import Link from "next/link";

// Tabs under Classes (design/Classes.dc.html): Classes, Timetable, Bell timings, plus board registration.
// Classes (design/Classes.dc.html): six tabs. Bell timings and board registration sit under Timetable.
const TABS = [
  { id: "sections", label: "Sections", href: "/principal/classes" },
  { id: "rooms", label: "Classrooms", href: "/principal/classes?tab=rooms" },
  { id: "bells", label: "Bell timings", href: "/principal/classes?tab=bells" },
  { id: "promote", label: "Promotion", href: "/principal/classes?tab=promote" },
  { id: "move", label: "Move a student", href: "/principal/classes?tab=move" },
  { id: "gaps", label: "Gaps and checks", href: "/principal/classes?tab=gaps" },
  { id: "classes", label: "Set up classes", href: "/principal/classes?tab=classes" },
];

export function ClassesTabs({ current }: { current: string }) {
  const id = current === "timings" ? "bells" : current === "board" || current === "timetable" || current === "kpi" ? "sections" : current;
  return <UnderTabs tabs={TABS} current={id} />;
}

export function UnderTabs({ tabs, current }: { tabs: { id: string; label: string; href: string }[]; current: string }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Sections of this page">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}
          className={`inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-5 text-[16px] font-black ${t.id === current ? "border-[#14213D] bg-[#14213D] text-white shadow-[0_3px_0_#020617]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
