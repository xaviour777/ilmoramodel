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
};

const ALL = PRINCIPAL_GROUPS.flatMap((g) => g.items);

function currentId(path: string, all: PItem[] = ALL) {
  // the longest matching link is the current page
  return all.flatMap((i) => [i.href, ...(i.also ?? [])].map((p) => ({ id: i.id, p })))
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
  if (props.variant === "director") { const { variant: _v, ...rest } = props; return <DirectorSidebar {...rest} groups={props.groups ?? PRINCIPAL_GROUPS} />; }
  const { badges, school, logo, campus, year, name, role, initials, groups = PRINCIPAL_GROUPS } = props;
  const cur = currentId(usePathname(), groups.flatMap((g) => g.items));
  return (
    <nav aria-label="Main" className="ilm-side">
      <div className="flex items-center gap-2.5 px-1.5 pt-1 pb-3">
        {logo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={logo} alt="" className="h-[42px] w-[42px] flex-none rounded-[14px] object-contain" />
          : <div className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[14px] text-[22px] font-black text-white" style={{ background: "var(--brand, #16a34a)", boxShadow: "0 4px 0 var(--brand-lip, #15803d)" }}>{(school || "I")[0].toUpperCase()}</div>}
        <div className="min-w-0">
          <div className="truncate text-[18px] font-black" style={{ color: "var(--brand-lip, #15803d)" }}>{school}</div>
          <div className="truncate text-[12px] font-bold text-[#6b7280]">{[campus, year].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-1">
          <div className="ilm-grp">{g.label}</div>
          {g.items.map((i) => (
            <Link key={i.id} href={i.href} className="ilm-it" aria-current={i.id === cur ? "page" : undefined}>
              <span className={`ilm-tile ${i.tile}`}><Icon name={i.icon} /></span>
              <span className="truncate">{i.label}</span>
              {badges[i.id] > 0 && <span className="ilm-badge" aria-label={`${badges[i.id]} waiting`}>{fmt(badges[i.id])}</span>}
            </Link>
          ))}
        </div>
      ))}
      <Link href="/profile" className="mt-auto flex items-center gap-2.5 pt-4">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#dcfce7] font-black text-[#15803d]">{initials}</span>
        <span className="min-w-0"><span className="block truncate text-[14px] font-black text-[#1f2937]">{name}</span><span className="block text-[12px] font-bold text-[#6b7280]">{role}</span></span>
      </Link>
    </nav>
  );
}

// Director sidebar (V7): solid navy, department accordion, big icons/fonts,
// solid colour per department, menu search. No gradients.
function DirectorSidebar({ badges, school, logo, campus, year, name, role, initials, groups }: {
  badges: Record<string, number>; school: string; logo?: string | null; campus: string; year?: string | null; name: string; role: string; initials: string; groups: PGroup[];
}) {
  const path = usePathname();
  const cur = currentId(path, groups.flatMap((g) => g.items));
  const curGroup = groups.find((g) => g.items.some((i) => i.id === cur))?.label;
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { setOpen(curGroup ?? groups[0]?.label ?? null); }, [curGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = q.trim().toLowerCase();
  const shown = query
    ? groups.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(query) || g.label.toLowerCase().includes(query)) })).filter((g) => g.items.length)
    : groups;
  return (
    <nav aria-label="Main" className="dir-side">
      <div className="flex items-center gap-3 px-1.5 pt-1 pb-3">
        {logo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={logo} alt="" className="h-[46px] w-[46px] flex-none rounded-[14px] object-contain" />
          : <div className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[14px] bg-[#2563EB] text-[24px] font-black text-white">{(school || "P")[0].toUpperCase()}</div>}
        <div className="min-w-0">
          <div className="truncate text-[19px] font-black text-white">{school}</div>
          <div className="truncate text-[13px] font-bold text-[#cbd5e1]">{[campus, year].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search menu..." aria-label="Search menu"
        className="mb-3 min-h-[46px] w-full rounded-xl border-2 border-[#334155] bg-[#1e293b] px-3.5 text-[15px] font-bold text-white outline-none placeholder:text-[#94a3b8] focus:border-[#2563EB]" />
      {shown.length === 0 && <p className="px-2 py-3 text-[14px] font-bold text-[#cbd5e1]">No menu item matches &quot;{q}&quot;.</p>}
      {shown.map((g) => {
        const isOpen = !!query || open === g.label;
        const color = g.color ?? "#2563EB";
        return (
          <div key={g.label} className="flex flex-col gap-1">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen && !query ? null : g.label)}
              className="flex min-h-[50px] w-full cursor-pointer items-center gap-3 rounded-xl px-2 text-left hover:bg-[#1e293b]">
              <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px] text-white" style={{ background: color }}>
                <Icon name={g.items[0]?.icon ?? "more"} size={22} />
              </span>
              <span className="flex-1 text-[13px] font-black tracking-[0.08em] whitespace-nowrap text-white uppercase">{g.label}</span>
              <span aria-hidden="true" className="text-[16px] font-black text-[#cbd5e1] transition-transform duration-200" style={{ transform: isOpen ? "rotate(180deg)" : "none" }}>▾</span>
            </button>
            <div className="grid transition-all duration-200" style={{ gridTemplateRows: isOpen ? "1fr" : "0fr", opacity: isOpen ? 1 : 0 }}>
              <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
                {g.items.map((i) => (
                  <Link key={i.id} href={i.href} aria-current={i.id === cur ? "page" : undefined}
                    className={`flex min-h-[50px] items-center gap-3 rounded-xl px-2 text-[16px] font-extrabold transition-colors ${i.id === cur ? "bg-white text-[#14213D]" : "text-[#e2e8f0] hover:bg-[#1e293b] hover:text-white"}`}>
                    <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px] text-white" style={{ background: color }}><Icon name={i.icon} size={22} /></span>
                    <span className="min-w-0 flex-1 truncate">{i.label}</span>
                    {badges[i.id] > 0 && <span className="flex-none rounded-full bg-[#16A34A] px-2.5 py-0.5 text-[13px] font-black text-white" aria-label={`${badges[i.id]} waiting`}>{fmt(badges[i.id])}</span>}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <Link href="/profile" className="mt-auto flex items-center gap-3 px-1.5 pt-4">
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#16A34A] text-[16px] font-black text-white">{initials}</span>
        <span className="min-w-0"><span className="block truncate text-[15px] font-black text-white">{name}</span><span className="block text-[13px] font-bold text-[#cbd5e1]">{role}</span></span>
      </Link>
    </nav>
  );
}

const TABS = ["home", "classes", "exams", "staff"];

export function PrincipalBottomBar({ badges, groups = PRINCIPAL_GROUPS, tabs = TABS }: { badges: Record<string, number>; groups?: PGroup[]; tabs?: string[] }) {
  const path = usePathname();
  const ALL = groups.flatMap((g) => g.items);
  const TABS = tabs;
  const cur = currentId(path, ALL);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const inMore = !!cur && !TABS.includes(cur);
  const moreBadge = ALL.filter((i) => !TABS.includes(i.id)).reduce((t, i) => t + (badges[i.id] > 0 ? 1 : 0), 0);
  return (
    <>
      {more && (
        <div className="fixed inset-x-0 top-0 bottom-[76px] z-40 overflow-y-auto bg-[#f7f9fc] p-4" role="dialog" aria-label="All pages">
          {groups.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="kick mt-1 mb-2">{g.label}</div>
              <div className="grid grid-cols-3 gap-2.5">
                {g.items.map((i) => (
                  <Link key={i.id} href={i.href} className="ilm-mi" onClick={() => setMore(false)}>
                    <span className={`ilm-tile ${i.tile}`} style={{ width: 44, height: 44, borderRadius: 14 }}><Icon name={i.icon} size={22} /></span>
                    {i.label}
                    {badges[i.id] > 0 && <span className="ilm-badge">{fmt(badges[i.id])}</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <nav aria-label="Main" className="ilm-tabs lg:hidden">
        {TABS.map((id) => {
          const i = ALL.find((x) => x.id === id)!;
          const on = !more && cur === id;
          return (
            <Link key={id} href={i.href} className="ilm-tb" aria-current={on ? "page" : undefined}>
              <span className="ic"><Icon name={i.icon} size={22} />{badges[id] > 0 && <span className="ilm-badge">{fmt(badges[id])}</span>}</span>
              {id === "staff" ? "Staff" : i.label.split(" ")[0]}
            </Link>
          );
        })}
        <button type="button" className="ilm-tb" aria-expanded={more} aria-current={more || inMore ? "page" : undefined} onClick={() => setMore(!more)}>
          <span className="ic"><Icon name="more" size={22} />{moreBadge > 0 && !more && <span className="ilm-badge">{moreBadge}</span>}</span>
          More
        </button>
      </nav>
    </>
  );
}
