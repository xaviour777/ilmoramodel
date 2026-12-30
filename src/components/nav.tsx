"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

// also: other pages that belong under this entry, so it stays lit there
export type NavItem = { href: string; label: string; icon: IconName; also?: string[]; color?: string };

// the longest matching link is the current page
function currentOf(items: NavItem[], path: string) {
  return items
    .flatMap((i) => [i.href, ...(i.also ?? [])].map((p) => ({ owner: i.href, p })))
    .filter(({ p }) => path === p || path.startsWith(p + "/"))
    .sort((a, b) => b.p.length - a.p.length)[0]?.owner;
}

// bar: on a phone the menu is a bottom bar with the first four pages and "More" (the side list shows only on a computer)
export function Nav({ items, bar = false }: { items: NavItem[]; bar?: boolean }) {
  const path = usePathname();
  const current = currentOf(items, path);
  return (
    <>
    {bar && <BottomBar items={items} current={current} path={path} />}
    <nav aria-label="Main" className={bar ? "hidden flex-col gap-1.5 lg:flex" : "flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"}>
      {items.map((i) => {
        const I = Icon[i.icon];
        return (
          <Link key={i.href} href={i.href} className="nav-item" aria-current={i.href === current ? "page" : undefined} style={i.color ? { fontSize: 16, fontWeight: 800, whiteSpace: "nowrap" } : undefined}>
            {i.color ? <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] text-white" style={{ background: i.color }}><I /></span> : <I />}
            <span>{i.label}</span>
          </Link>
        );
      })}
    </nav>
    </>
  );
}

function BottomBar({ items, current, path }: { items: NavItem[]; current?: string; path: string }) {
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const main = items.slice(0, 4), rest = items.slice(4);
  const inMore = rest.some((i) => i.href === current);
  return (
    <>
      {more && (
        <div className="fixed inset-x-0 top-0 bottom-[76px] z-40 overflow-y-auto bg-[#f7f9fc] p-4 lg:hidden" role="dialog" aria-label="More pages">
          <div className="kick mt-1 mb-2">More</div>
          <div className="flex flex-col gap-1.5">
            {rest.map((i) => { const I = Icon[i.icon]; return (
              <Link key={i.href} href={i.href} className="nav-item" aria-current={i.href === current ? "page" : undefined} onClick={() => setMore(false)} style={i.color ? { fontSize: 16, fontWeight: 800, whiteSpace: "nowrap" } : undefined}>{i.color ? <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] text-white" style={{ background: i.color }}><I /></span> : <I />}<span>{i.label}</span></Link>
            ); })}
          </div>
        </div>
      )}
      <nav aria-label="Main" className="ilm-tabs lg:hidden">
        {main.map((i) => { const I = Icon[i.icon]; return (
          <Link key={i.href} href={i.href} className="ilm-tb" aria-current={!more && i.href === current ? "page" : undefined}>
            <span className="ic"><I size={22} /></span>{i.label}
          </Link>
        ); })}
        {rest.length > 0 && (
          <button type="button" className="ilm-tb" aria-expanded={more} aria-current={more || inMore ? "page" : undefined} onClick={() => setMore(!more)}>
            <span className="ic"><Icon.more size={22} /></span>More
          </button>
        )}
      </nav>
    </>
  );
}
