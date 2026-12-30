import Link from "next/link";

// Building blocks for the principal pages (design/ilmora.css).

export function PageHead({ kick, title, sub, children }: { kick: React.ReactNode; title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="v7-head flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="kick">{kick}</div>
        <h1 className="h1 mt-1">{title}</h1>
        {sub && <p className="muted mt-2 text-[16px]">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </header>
  );
}

export function Stats({ children, min = 170 }: { children: React.ReactNode; min?: number }) {
  return <section className="v7-stats grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>{children}</section>;
}

export function Stat({ label, value, sub, tone, warn, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string; warn?: boolean; href?: string }) {
  const body = (
    <>
      <div className="kick">{label}</div>
      <div className="mt-2 text-[34px] leading-10 font-black tabular-nums text-[#14213D]" style={tone ? { color: tone } : undefined}>{value}</div>
      {sub && <div className="muted text-[14px]">{sub}</div>}
    </>
  );
  const style = warn ? { borderTopColor: "#F97316", borderColor: "#F97316" } : undefined;
  return href ? <Link href={href} className="card block" style={style}>{body}</Link> : <div className="card" style={style}>{body}</div>;
}

// Link chips that work as filters or period pickers (Today / Week / Month ...).
export function Chips({ items, current, label }: { items: { id: string; label: string; href: string }[]; current: string; label?: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {items.map((i) => (
        <Link key={i.id} href={i.href} aria-current={i.id === current ? "true" : undefined} scroll={false}
          className={`v7-chip inline-flex min-h-[50px] items-center rounded-[13px] border-2 px-5 text-[16px] font-black whitespace-nowrap ${i.id === current
            ? "border-[#14213D] bg-[#14213D] text-white shadow-[0_3px_0_#020617]" : "border-[#94A3B8] bg-white text-[#14213D] shadow-[0_3px_0_#94A3B8]"}`}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

// Dark "insight" card. Text is worked out from the page's own numbers, so it says so.
export function Insight({ title = "Insight", children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[16px] border-t-[7px] border-t-[#F97316] bg-[#14213D] p-5 text-[16px] leading-[25px] font-bold text-white shadow-[0_4px_0_#020617]">
      <span className="text-[13px] font-black tracking-[.12em] text-[#FDBA74] uppercase">{title} · from your data</span>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[16px] border-2 border-dashed border-[#94A3B8] bg-white px-5 py-8 text-center text-[16px] font-extrabold text-[#475569]">{children}</p>;
}

export function Bar({ value, color = "#16a34a" }: { value: number; color?: string }) {
  return <div className="h-4 overflow-hidden rounded-full bg-[#E2E8F0]"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, background: color }} /></div>;
}

export function Row({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-3 border-t-2 border-[#E2E8F0] py-3.5 text-[16px] ${className}`}>{children}</div>;
}

// Simple vertical bars, CSS only.
export function Bars({ bars, height = 180, unit = "" }: { bars: { label: string; value: number; color?: string; note?: string }[]; height?: number; unit?: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div>
      <div className="flex items-end gap-2 border-b-2 border-[#e5e7eb] sm:gap-3.5" style={{ height }} role="img" aria-label={bars.map((b) => `${b.label} ${b.note ?? b.value + unit}`).join(", ")}>
        {bars.map((b) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[13px] font-black whitespace-nowrap text-[#14213D]">{b.note ?? `${b.value}${unit}`}</span>
            <div className="w-full max-w-[60px] rounded-t-[10px] rounded-b-[4px]" style={{ height: `${(b.value / max) * 82}%`, minHeight: b.value ? 4 : 0, background: b.color ?? "#16a34a" }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-2 sm:gap-3.5">{bars.map((b) => <span key={b.label} className="flex-1 truncate text-center text-[14px] font-extrabold text-[#475569]">{b.label}</span>)}</div>
    </div>
  );
}
