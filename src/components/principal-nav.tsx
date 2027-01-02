"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// Principal and owner menu: sidebar on desktop, bottom bar on phones
// (design/Sidebar.dc.html and design/Mobile.dc.html).
import { PRINCIPAL_GROUPS, type PGroup, type PItem } from "./principal-groups";
export type { PGroup, PItem };

const I: Record<string, string> = {
  home: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  att: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  notices: "M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8",
  classes: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  exams: "M9 3h6v4H9zM7 5H5v16h14V5h-2M9 12h6M9 16h4",
  ai: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z",
  students: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  staff: "M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18",
  adm: "M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 8v6M23 11h-6",
  fees: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4M17 14h.01",
  reports: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  more: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  campus: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6",
  check2: "M20 6L9 17l-5-5",
  pl: "M3 3v18h18M7 15l4-4 3 3 5-6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5M9 7h7",
  bus: "M4 16V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10M4 16h16M4 16v3M20 16v3M7 20h.01M17 20h.01M4 11h16",
  message: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z",
  plus: "M12 5v14M5 12h14",
};

const ALL = PRINCIPAL_GROUPS.flatMap((g) => g.items);

function currentId(path: string, all: PItem[] = ALL) {
  // the longest matching link is the current page
  return all.flatMap((i) => [i.href, ...(i.also ?? [])].map((p) => ({ id: i.id, p: p.split("?")[0] })))
    .filter(({ p }) => path === p || path.startsWith(p + "/"))
    .sort((a, b) => b.p.length - a.p.length)[0]?.id;
}

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={I[name] ?? I.more} />
    </svg>
  );
}

const fmt = (n: number) => (n > 999 ? "999+" : String(n));

export function PrincipalSidebar(props: {
  badges: Record<string, number>; school: string; logo?: string | null; campus: string; year?: string | null; name: string; role: string; initials: string; groups?: PGroup[]; variant?: "principal" | "director";
}) {
  // Principal and director share the solid navy department-accordion sidebar:
  // solid colour tiles, big icons/fonts, names on one line, menu search.
  const { variant, ...rest } = props;
  void variant;
  return <DirectorSidebar {...rest} groups={props.groups ?? PRINCIPAL_GROUPS} />;
}

// Desktop sidebar: Today on top, then School / People always open and More
// collapsed (secondary routes live there). Solid colour icon per item.
function DirectorSidebar({ badges, school, logo, campus, year, name, role, initials, groups }: {
  badges: Record<string, number>; school: string; logo?: string | null; campus: string; year?: string | null; name: string; role: string; initials: string; groups: PGroup[];
}) {
  const path = usePathname();
  const cur = currentId(path, groups.flatMap((g) => g.items));
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { if (groups.find((g) => g.label === "More")?.items.some((i) => i.id === cur)) setMoreOpen(true); }, [cur, groups]);
  const item = (i: PItem, groupColor?: string) => (
    <Link key={i.id} href={i.href} aria-current={i.id === cur ? "page" : undefined}
      className={`flex items-center gap-3 rounded-xl px-2 font-extrabold transition-colors ${i.secondary ? "min-h-[42px] text-[14px]" : "min-h-[50px] text-[16px]"} ${i.id === cur ? "bg-white text-[#14213D]" : "text-[#e2e8f0] hover:bg-[#1e293b] hover:text-white"}`}>
      <span className={`flex flex-none items-center justify-center rounded-[11px] text-white ${i.secondary ? "h-[30px] w-[30px]" : "h-[38px] w-[38px]"}`} style={{ background: i.color ?? groupColor ?? "#2563EB" }}><Icon name={i.icon} size={i.secondary ? 17 : 22} /></span>
      <span className="min-w-0 flex-1 whitespace-nowrap">{i.label}</span>
      {badges[i.id] > 0 && <span className="flex-none rounded-full bg-[#16A34A] px-2.5 py-0.5 text-[13px] font-black text-white" aria-label={`${badges[i.id]} waiting`}>{fmt(badges[i.id])}</span>}
    </Link>
  );
  return (
    <nav aria-label="Main" className="dir-side">
      <div className="flex items-center gap-3 px-1.5 pt-1 pb-3">
        {logo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={logo} alt="" className="h-[46px] w-[46px] flex-none rounded-[14px] object-contain" />
          : <div className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[14px] bg-[#2563EB] text-[24px] font-black text-white">{(school || "P")[0].toUpperCase()}</div>}
        <div className="min-w-0">
          <div className="truncate text-[19px] font-black text-white">{school}</div>
          <div className="truncate text-[13px] font-bold text-[#cbd5e1]">{[campus, year].filter(Boolean).join(" \u00b7 ")}</div>
        </div>
      </div>
      {groups.map((g) => g.label === "Today" ? (
        <div key={g.label} className="flex flex-col gap-1">{g.items.map((i) => item(i, g.color))}</div>
      ) : g.label === "More" ? (
        <div key={g.label} className="flex flex-col gap-1">
          <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}
            className="mt-3 flex min-h-[34px] w-full cursor-pointer items-center px-2 text-left">
            <span className="flex-1 text-[12px] font-black tracking-[0.14em] text-[#7DD3FC] uppercase">More</span>
            <span aria-hidden="true" className="text-[15px] font-black text-[#cbd5e1] transition-transform duration-200" style={{ transform: moreOpen ? "rotate(180deg)" : "none" }}>\u25be</span>
          </button>
          {g.items.filter((i) => !i.secondary).map((i) => item(i, g.color))}
          {moreOpen && g.items.filter((i) => i.secondary).map((i) => item(i, g.color))}
        </div>
      ) : (
        <div key={g.label} className="flex flex-col gap-1">
          <div className="mt-3 px-2 pt-1 pb-0.5 text-[12px] font-black tracking-[0.14em] text-[#7DD3FC] uppercase">{g.label}</div>
          {g.items.map((i) => item(i, g.color))}
        </div>
      ))}
      <Link href="/profile" className="mt-auto flex items-center gap-3 px-1.5 pt-4">
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#16A34A] text-[16px] font-black text-white">{initials}</span>
        <span className="min-w-0"><span className="block truncate text-[15px] font-black text-white">{name}</span><span className="block text-[13px] font-bold text-[#cbd5e1]">{role}</span></span>
      </Link>
    </nav>
  );
}

const TABS = ["home", "students", "staff"];

// Phone bottom bar, app style: Today, Students, Add, Staff, More.
// Add opens a sheet (New Admission, Submit Fee, Give Homework); More opens
// every remaining page grouped School / People / More.
export function PrincipalBottomBar({ badges, groups = PRINCIPAL_GROUPS, tabs = TABS }: { badges: Record<string, number>; groups?: PGroup[]; tabs?: string[] }) {
  const path = usePathname();
  const ALL = groups.flatMap((g) => g.items);
  const cur = currentId(path, ALL);
  const [sheet, setSheet] = useState<null | "add" | "more">(null);
  useEffect(() => setSheet(null), [path]);
  const tabItems = tabs.map((id) => ALL.find((x) => x.id === id)).filter((x): x is PItem => !!x);
  const inMore = !!cur && !tabs.includes(cur);
  const moreBadge = ALL.filter((i) => !tabs.includes(i.id)).reduce((t, i) => t + (badges[i.id] > 0 ? 1 : 0), 0);
  const find = (...ids: string[]) => ALL.find((i) => ids.includes(i.id));
  const addActions = [
    { label: "New Admission", sub: "Photo, fee, roll auto", icon: "adm", color: "#2563EB", href: "/principal/admissions?view=new" },
    { label: "Submit Fee", sub: "Search, receive, receipt", icon: "fees", color: "#F59E0B", href: "/accounts?view=desk" },
    { label: "Give Homework", sub: "Class, subject, due date", icon: "book", color: "#DB2777", href: find("homework", "o-homework")?.href ?? "/principal/homework" },
  ];
  const tab = (i: PItem, label: string) => (
    <Link key={i.id} href={i.href} className="ilm-tb" aria-current={!sheet && cur === i.id ? "page" : undefined}>
      <span className="ic"><Icon name={i.icon} size={22} />{badges[i.id] > 0 && <span className="ilm-badge">{fmt(badges[i.id])}</span>}</span>
      {label}
    </Link>
  );
  return (
    <>
      {sheet === "add" && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" role="dialog" aria-label="Add" onClick={() => setSheet(null)}>
          <div className="absolute inset-x-0 bottom-[84px] mx-3 rounded-[24px] bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 text-[18px] font-black text-[#14213D]">Add</div>
            <div className="flex flex-col gap-2.5">
              {addActions.map((a) => (
                <Link key={a.label} href={a.href} onClick={() => setSheet(null)} className="flex min-h-[64px] items-center gap-3 rounded-2xl border-2 border-[#E5E7EB] px-3">
                  <span className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[14px] text-white" style={{ background: a.color }}><Icon name={a.icon} size={24} /></span>
                  <span><span className="block text-[16px] font-black text-[#14213D]">{a.label}</span><span className="block text-[12px] font-bold text-[#64748B]">{a.sub}</span></span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
      {sheet === "more" && (
        <div className="fixed inset-x-0 top-0 bottom-[76px] z-40 overflow-y-auto bg-[#f7f9fc] p-4 lg:hidden" role="dialog" aria-label="All pages">
          {groups.filter((g) => g.label !== "Today").map((g) => {
            const items = g.items.filter((i) => !tabs.includes(i.id));
            if (!items.length) return null;
            return (
              <div key={g.label} className="mb-3">
                <div className="kick mt-1 mb-2">{g.label}</div>
                <div className="grid grid-cols-3 gap-2.5">
                  {items.map((i) => (
                    <Link key={i.id} href={i.href} className="ilm-mi" onClick={() => setSheet(null)}>
                      <span className="flex items-center justify-center text-white" style={{ width: 44, height: 44, borderRadius: 14, background: i.color ?? g.color ?? "#475569" }}><Icon name={i.icon} size={22} /></span>
                      {i.label}
                      {badges[i.id] > 0 && <span className="ilm-badge">{fmt(badges[i.id])}</span>}
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <nav aria-label="Main" className="ilm-tabs lg:hidden">
        {tabItems[0] && tab(tabItems[0], "Today")}
        {tabItems[1] && tab(tabItems[1], "Students")}
        <button type="button" className="ilm-tb" aria-expanded={sheet === "add"} onClick={() => setSheet(sheet === "add" ? null : "add")}>
          <span className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-[#2563EB] text-white shadow-md"><Icon name="plus" size={24} /></span>
          Add
        </button>
        {tabItems[2] && tab(tabItems[2], "Staff")}
        <button type="button" className="ilm-tb" aria-expanded={sheet === "more"} aria-current={sheet === "more" || inMore ? "page" : undefined} onClick={() => setSheet(sheet === "more" ? null : "more")}>
          <span className="ic"><Icon name="more" size={22} />{moreBadge > 0 && sheet !== "more" && <span className="ilm-badge">{moreBadge}</span>}</span>
          More
        </button>
      </nav>
    </>
  );
}
