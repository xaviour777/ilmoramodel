import Link from "next/link";
import { PERIODS, qs, type OwnerSearch, type Scored } from "@/lib/owner";

// Campus and period filter shared by every owner screen.
export function OwnerFilter({ base, sp, all, camp, period }: { base: string; sp: OwnerSearch; all: Scored[]; camp: string; period: string }) {
  return (
    <div className="card flex-row flex-wrap items-center gap-2.5 py-4">
      <span className="kick mr-1">Show</span>
      {[{ id: "all", name: "All campuses" }, ...all].map((c) => (
        <Link key={c.id} href={base + qs(sp, { c: c.id })} className={`pill ${camp === c.id ? "pill-blue" : "pill-gray"}`}>{c.name}</Link>
      ))}
      <span className="mx-1 hidden h-6 w-px bg-[#e5e7eb] sm:block" />
      {PERIODS.map((p) => <Link key={p.id} href={base + qs(sp, { p: p.id })} className={`pill ${period === p.id ? "pill-purple" : "pill-gray"}`}>{p.label}</Link>)}
    </div>
  );
}

export function Kpis({ items }: { items: { l: string; v: React.ReactNode; n?: React.ReactNode; c?: string }[] }) {
  return (
    <div className="v7-stats grid grid-cols-2 gap-4 md:grid-cols-4">
      {items.map((k, i) => (
        <div key={k.l} className="rounded-2xl border-2 bg-white px-5 py-4 shadow-[0_3px_0_#CBD5E1] transition-transform hover:-translate-y-0.5" style={{ borderColor: "#CBD5E1", borderTop: `7px solid ${["#2563EB", "#16A34A", "#F97316", "#7C3AED", "#0284C7", "#DB2777", "#0F766E", "#14213D"][i % 8]}` }}>
          <div className="text-[13px] font-black uppercase tracking-[.1em] text-[#2563EB]">{k.l}</div>
          <div className="mt-1 text-[34px] leading-10 font-black tabular-nums" style={{ color: k.c ?? "#14213D" }}>{k.v}</div>
          {k.n && <div className="text-[14px] font-bold text-[#475569]">{k.n}</div>}
        </div>
      ))}
    </div>
  );
}

// Horizontal bars (CSS only).
export function HBars({ items, empty }: { items: { n: string; v: number; label: string; c?: string }[]; empty?: string }) {
  if (!items.length) return <p className="muted">{empty ?? "No data yet."}</p>;
  const mx = Math.max(1, ...items.map((i) => Math.abs(i.v)));
  return (
    <div className="flex flex-col">
      {items.map((i) => (
        <div key={i.n} className="flex items-center gap-3 py-2 text-[15px] font-extrabold text-[#14213D]">
          <span className="w-32 shrink-0 truncate">{i.n}</span>
          <span className="h-4 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]"><i className="block h-full rounded-full" style={{ width: `${Math.round((Math.abs(i.v) / mx) * 100)}%`, background: i.c ?? (i.v < 0 ? "#ef4444" : "#0ea5e9") }} /></span>
          <span className="w-28 shrink-0 text-right tabular-nums">{i.label}</span>
        </div>
      ))}
    </div>
  );
}

export function OwnerHead({ group, title, sub, children }: { group: string; title: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className="v7-head flex flex-wrap items-end justify-between gap-4">
      <div><div className="kick">{group}</div><h1 className="h1 mt-1">{title}</h1><p className="muted mt-2 text-[16px]">{sub}</p></div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Notes({ title = "AI · what needs you", items }: { title?: string; items: string[] }) {
  return (
    <section className="card" style={{ background: "#14213D", borderColor: "#14213D", color: "#ffffff" }}>
      <h2 className="h2" style={{ color: "#FDBA74" }}>{title}</h2>
      {items.length ? <ul className="flex list-disc flex-col gap-2 pl-5 text-[16px] font-bold">{items.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm font-bold opacity-80">Nothing stands out yet. Notes appear as records build up.</p>}
    </section>
  );
}

export const STATUS_TAG: Record<string, string> = { running: "pill-green", opening: "pill-purple" };
