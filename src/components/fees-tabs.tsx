import Link from "next/link";
import { FeeFlowNav, type FeeFlowCurrent } from "./fee-flow-nav";

type Current = "overview" | "bulk" | "childfees" | "discounts" | "dues" | "desk" | "setup" | "old" | "online" | "messages" | "calls" | "forecast" | "close" | "expenses" | "salaries";

// Finance simple (Shahid, 2027-01-02): the four complex category boxes
// are gone from every fee screen. Only the 4 big cards stay on top;
// bulk entry, discounts, defaulters, expenses and the rest are small
// links below. Every old page is still one tap away.
const FLOW_OF: Partial<Record<Current, FeeFlowCurrent>> = {
  childfees: "charges", discounts: "charges", setup: "generate",
  desk: "submit", bulk: "submit", online: "submit",
  dues: "report", calls: "report", old: "report", messages: "report",
  overview: "report", close: "report", expenses: "report", forecast: "report",
};

export function FeesTabs({ current, salaries }: { current: Current; salaries?: boolean; compact?: boolean }) {
  const links: [Current, string, string][] = [
    ["bulk", "Bulk fee entry", "/accounts/bulk-entry"],
    ["discounts", "Discounts", "/accounts/discounts"],
    ["childfees", "Children's fees", "/accounts/child-fees"],
    ["calls", "Defaulters", "/accounts/calls"],
    ["dues", "Outstanding", "/accounts/dues"],
    ["expenses", "Expenses", "/accounts/expenses"],
    ["online", "Online payments", "/accounts/online"],
    ["setup", "Challans", "/accounts/setup"],
    ["old", "Old dues", "/accounts/old-dues"],
    ["messages", "Messages", "/accounts/messages"],
    ["overview", "Overview", "/accounts?view=overview"],
    ["close", "Day close", "/accounts/day-close"],
    ["forecast", "Forecast", "/accounts/forecast"],
    ...(salaries ? [["salaries", "Salaries", "/principal/staff/salaries"] as [Current, string, string]] : []),
  ];
  return (
    <div className="flex w-full flex-col gap-3">
      <FeeFlowNav current={FLOW_OF[current] ?? "submit"} />
      <nav aria-label="More fee pages" className="flex flex-wrap gap-1.5">
        {links.map(([id, label, href]) => (
          <Link key={href} href={href} aria-current={id === current ? "page" : undefined}
            className="inline-flex min-h-[38px] items-center rounded-full border-2 px-3 text-[14px] font-black"
            style={id === current
              ? { borderColor: "#14213D", background: "#14213D", color: "#ffffff" }
              : { borderColor: "#E2E8F0", background: "#ffffff", color: "#14213D" }}>
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
