import Link from "next/link";

type Current = "overview" | "bulk" | "childfees" | "dues" | "desk" | "setup" | "old" | "online" | "messages" | "calls" | "forecast" | "close" | "expenses" | "salaries";

// The Fees menu entry: the four things the office does every day as tabs, the rest under "More".
// Fee reminders live under Messages, the late-payment forecast under Reports.
export function FeesTabs({ current, salaries }: { current: Current; salaries?: boolean }) {
  const main = [
    { id: "desk", label: "Collect fee", href: "/accounts" },
    { id: "bulk", label: "Bulk entry", href: "/accounts/bulk-entry" },
    { id: "childfees", label: "Children's fees", href: "/accounts/child-fees" },
    { id: "setup", label: "Challans", href: "/accounts/setup" },
    { id: "dues", label: "Outstanding", href: "/accounts/dues" },
  ];
  const more = [
    ...(salaries ? [] : [{ id: "overview", label: "Overview", href: "/accounts?view=overview" }]),
    { id: "old", label: "Old dues", href: "/accounts/old-dues" },
    { id: "online", label: "Online payments", href: "/accounts/online" },
    { id: "calls", label: "Defaulters", href: "/accounts/calls" },
    { id: "close", label: "Day close", href: "/accounts/day-close" },
    { id: "expenses", label: "Expenses", href: "/accounts/expenses" },
    ...(salaries ? [{ id: "salaries", label: "Salaries", href: "/principal/staff/salaries" }] : []),
  ];
  const inMore = more.find((t) => t.id === current);
  const tab = (t: { id: string; label: string; href: string }) => (
    <Link key={t.id} href={t.href} role="tab" aria-selected={t.id === current}
      className="inline-flex min-h-11 items-center rounded-xl border-2 bg-white px-4 text-sm font-black uppercase tracking-wide"
      style={t.id === current ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)", color: "var(--blue-ink)" } : { borderColor: "var(--line)" }}>
      {t.label}
    </Link>
  );
  return (
    <div className="flex flex-wrap items-start gap-2" role="tablist">
      {main.map(tab)}
      {inMore && tab(inMore)}
      <details className="relative">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-xl border-2 bg-white px-4 text-sm font-black uppercase tracking-wide" style={{ borderColor: "var(--line)" }}>
          More ▾
        </summary>
        <div className="absolute right-0 z-20 mt-1 flex min-w-48 flex-col rounded-xl border-2 bg-white p-1 shadow-lg" style={{ borderColor: "var(--line)" }}>
          {more.filter((t) => t.id !== current).map((t) => (
            <Link key={t.id} href={t.href} className="rounded-lg px-3 py-2 text-sm font-extrabold hover:bg-[var(--page)]">{t.label}</Link>
          ))}
        </div>
      </details>
    </div>
  );
}
