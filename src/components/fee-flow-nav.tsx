import Link from "next/link";

// Approved fee flow (Shahid, 2026-12-31): Charges -> Generate Challan ->
// Submit Fee -> Fee Report. Four big solid buttons, nothing else on top.
const ITEMS = [
  { id: "charges", label: "Fee Charges", href: "/accounts/charges", colour: "#2563EB" },
  { id: "generate", label: "Generate Challan", href: "/accounts/generate", colour: "#7C3AED" },
  { id: "submit", label: "Submit Fee", href: "/accounts?view=desk", colour: "#16A34A" },
  { id: "report", label: "Fee Report", href: "/accounts/reports", colour: "#DB2777" },
] as const;
export type FeeFlowCurrent = (typeof ITEMS)[number]["id"];

export function FeeFlowNav({ current }: { current: FeeFlowCurrent }) {
  return (
    <nav aria-label="Fee flow" className="grid w-full gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
      {ITEMS.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}
          className="flex min-h-[56px] items-center justify-center rounded-2xl px-3 text-center text-[17px] font-black text-white"
          style={{ background: t.colour, outline: t.id === current ? "4px solid #14213D" : undefined, outlineOffset: 2 }}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

// The older fee pages stay one tap away, small, under the four big buttons.
export function FeeMoreLinks() {
  const links: [string, string][] = [
    ["Children's fees", "/accounts/child-fees"], ["Discounts", "/accounts/discounts"],
    ["Bulk fee entry", "/accounts/bulk-entry"], ["Online payments", "/accounts/online"],
    ["Outstanding", "/accounts/dues"], ["Defaulters", "/accounts/calls"],
    ["Old dues", "/accounts/old-dues"], ["Messages", "/accounts/messages"],
    ["Overview", "/accounts?view=overview"], ["Day close", "/accounts/day-close"],
    ["Expenses", "/accounts/expenses"], ["Forecast", "/accounts/forecast"],
  ];
  return (
    <nav aria-label="More fee pages" className="flex flex-wrap gap-1.5">
      {links.map(([label, href]) => (
        <Link key={href} href={href} className="inline-flex min-h-[38px] items-center rounded-full border-2 border-[#E2E8F0] bg-white px-3 text-[14px] font-black text-[#14213D]">{label}</Link>
      ))}
    </nav>
  );
}
