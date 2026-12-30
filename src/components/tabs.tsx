import Link from "next/link";

export function Tabs({ tabs, current }: { tabs: { href: string; label: string; id: string }[]; current: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="tablist">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} role="tab" aria-selected={t.id === current}
          className="inline-flex min-h-[50px] items-center rounded-[13px] border-2 bg-white px-5 text-[16px] font-black"
          style={t.id === current ? { borderColor: "#14213D", background: "#14213D", color: "#ffffff", boxShadow: "0 3px 0 #020617" } : { borderColor: "#94A3B8", color: "#14213D", boxShadow: "0 3px 0 #94A3B8" }}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}
