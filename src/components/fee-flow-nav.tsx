import Link from "next/link";

// Finance simple (Shahid, 2027-01-02): only 4 big cards on top —
// Fee Charges, Generate Challan, Submit Fee, Fee Report. Everything
// else is a small link below. White premium cards, solid icon box.
const ITEMS = [
  { id: "charges", label: "Fee Charges", href: "/accounts/charges", colour: "#2563EB", sub: "Monthly, paper, exam, fine", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" },
  { id: "generate", label: "Generate Challan", href: "/accounts/generate", colour: "#7C3AED", sub: "Month, class, section", icon: "M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4" },
  { id: "submit", label: "Submit Fee", href: "/accounts?view=desk", colour: "#16A34A", sub: "Search, receive, receipt", icon: "M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.01M18 12h.01" },
  { id: "report", label: "Fee Report", href: "/accounts/reports", colour: "#DC2626", sub: "Submitted, pending, partial", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
] as const;
export type FeeFlowCurrent = (typeof ITEMS)[number]["id"];

export function FeeFlowNav({ current }: { current: FeeFlowCurrent }) {
  return (
    <nav aria-label="Fee flow" className="grid w-full grid-cols-2 gap-3.5 lg:grid-cols-4">
      {ITEMS.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}
          className="block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,0.10)] transition hover:-translate-y-0.5"
          style={{ borderTop: `7px solid ${t.colour}`, outline: t.id === current ? "4px solid #14213D" : undefined }}>
          <span className="flex h-[64px] w-[64px] items-center justify-center rounded-[18px]" style={{ background: t.colour }}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={t.icon} /></svg>
          </span>
          <span className="mt-3.5 block text-[19px] font-black text-[#14213D]">{t.label}</span>
          <span className="mt-1 block text-[12px] font-bold text-[#64748B]">{t.sub}</span>
        </Link>
      ))}
    </nav>
  );
}

// The older fee pages stay one tap away, small, under the four big cards.
export function FeeMoreLinks() {
  const links: [string, string][] = [
    ["Bulk fee entry", "/accounts/bulk-entry"], ["Discounts", "/accounts/discounts"],
    ["Children's fees", "/accounts/child-fees"], ["Defaulters", "/accounts/calls"],
    ["Outstanding", "/accounts/dues"], ["Expenses", "/accounts/expenses"],
    ["Online payments", "/accounts/online"], ["Old dues", "/accounts/old-dues"],
    ["Messages", "/accounts/messages"], ["Overview", "/accounts?view=overview"],
    ["Day close", "/accounts/day-close"], ["Forecast", "/accounts/forecast"],
  ];
  return (
    <nav aria-label="More fee pages" className="flex flex-wrap gap-1.5">
      {links.map(([label, href]) => (
        <Link key={href} href={href} className="inline-flex min-h-[38px] items-center rounded-full border-2 border-[#E2E8F0] bg-white px-3 text-[14px] font-black text-[#14213D]">{label}</Link>
      ))}
    </nav>
  );
}
