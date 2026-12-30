import Link from "next/link";

type Current = "overview" | "bulk" | "childfees" | "discounts" | "dues" | "desk" | "setup" | "old" | "online" | "messages" | "calls" | "forecast" | "close" | "expenses" | "salaries";

type Item = { id: Current; label: string; href: string; detail: string };
type Group = { title: string; icon: string; colour: string; items: Item[] };

// Fee desk organized in four clear groups (Shahid, 2026-12-30): set up, collect, dues, reports.
// Nothing hides under a More dropdown; every fee page is one clear tap away.
export function FeesTabs({ current, salaries }: { current: Current; salaries?: boolean }) {
  const groups: Group[] = [
    {
      title: "Set up fees", icon: "⚙", colour: "#2563EB",
      items: [
        { id: "childfees", label: "Children's fees", href: "/accounts/child-fees", detail: "Fee for every class and child" },
        { id: "discounts", label: "Discounts", href: "/accounts/discounts", detail: "Class fees, sibling and family %" },
        { id: "setup", label: "Challans", href: "/accounts/setup", detail: "Make this month challans" },
      ],
    },
    {
      title: "Collect", icon: "💵", colour: "#16A34A",
      items: [
        { id: "desk", label: "Collect fee", href: "/accounts", detail: "One family at the counter" },
        { id: "bulk", label: "Bulk fee entry", href: "/accounts/bulk-entry", detail: "Many payments, class by class" },
        { id: "online", label: "Online payments", href: "/accounts/online", detail: "JazzCash and Easypaisa" },
      ],
    },
    {
      title: "Dues", icon: "⚠", colour: "#DC2626",
      items: [
        { id: "dues", label: "Outstanding", href: "/accounts/dues", detail: "Families who still owe" },
        { id: "calls", label: "Defaulters", href: "/accounts/calls", detail: "Call list and promises" },
        { id: "old", label: "Old dues", href: "/accounts/old-dues", detail: "Dues from before" },
        { id: "messages", label: "Messages", href: "/accounts/messages", detail: "Receipts and reminders" },
      ],
    },
    {
      title: "Reports", icon: "📊", colour: "#7C3AED",
      items: [
        ...(salaries ? [] : [{ id: "overview" as Current, label: "Overview", href: "/accounts?view=overview", detail: "Money report for the school" }]),
        { id: "close", label: "Day close", href: "/accounts/day-close", detail: "Close the counter for today" },
        { id: "expenses", label: "Expenses", href: "/accounts/expenses", detail: "Money going out" },
        { id: "forecast", label: "Forecast", href: "/accounts/forecast", detail: "Late payment warning" },
        ...(salaries ? [{ id: "salaries" as Current, label: "Salaries", href: "/principal/staff/salaries", detail: "Salary sheet and payslips" }] : []),
      ],
    },
  ];
  return (
    <nav aria-label="Fee desk" className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))" }}>
      {groups.map((g) => (
        <section key={g.title} className="rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm" style={{ borderTop: `6px solid ${g.colour}` }}>
          <h2 className="mb-2 flex items-center gap-2 text-[17px] font-black uppercase tracking-wide" style={{ color: g.colour }}>
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl text-[18px] text-white" style={{ background: g.colour }}>{g.icon}</span>
            {g.title}
          </h2>
          <div className="flex flex-col gap-1.5">
            {g.items.map((t) => {
              const active = t.id === current;
              return (
                <Link key={t.id} href={t.href} aria-current={active ? "page" : undefined}
                  className="flex min-h-[52px] items-center justify-between gap-2 rounded-xl border-2 px-3 py-2"
                  style={active
                    ? { borderColor: g.colour, background: g.colour, color: "#ffffff" }
                    : { borderColor: "#E2E8F0", background: "#ffffff", color: "#14213D" }}>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-black leading-tight">{t.label}</span>
                    <span className="block text-[13px] font-bold leading-tight" style={{ color: active ? "#ffffff" : "#64748B" }}>{t.detail}</span>
                  </span>
                  <span aria-hidden className="flex-none text-[18px] font-black">›</span>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </nav>
  );
}
