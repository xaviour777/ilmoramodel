import { Tabs } from "./tabs";

// The fee desk, fee setup with monthly challans, and reminders share the Fees menu entry;
// the accounts office also reaches staff salaries from here. Fee reminders live under Messages,
// the late-payment forecast under Reports.
export function FeesTabs({ current, salaries }: { current: "overview" | "dues" | "desk" | "setup" | "old" | "online" | "messages" | "calls" | "forecast" | "close" | "expenses" | "salaries"; salaries?: boolean }) {
  return (
    <Tabs current={current} tabs={[
      ...(salaries ? [] : [{ id: "overview", label: "Overview", href: "/accounts?view=overview" }]),
      { id: "desk", label: salaries ? "Fee desk" : "Collect at desk", href: salaries ? "/accounts" : "/accounts?view=desk" },
      { id: "dues", label: "Outstanding", href: "/accounts/dues" },
      { id: "setup", label: "Fees and challans", href: "/accounts/setup" },
      { id: "old", label: "Old dues", href: "/accounts/old-dues" },
      { id: "online", label: "Online payments", href: "/accounts/online" },
      { id: "calls", label: "Defaulters", href: "/accounts/calls" },
      { id: "close", label: "Day close", href: "/accounts/day-close" },
      { id: "expenses", label: "Expenses", href: "/accounts/expenses" },
      ...(salaries ? [{ id: "salaries", label: "Salaries", href: "/principal/staff/salaries" }] : []),
    ]} />
  );
}
