import Link from "next/link";

export type SettingsSection = "school" | "year" | "roles" | "pay" | "rules" | "msg" | "connect" | "ai" | "aifeatures" | "modules" | "profile";

// One clear category list for every settings page. Pick a category on the left,
// change one section at a time. Colours are solid, text is big and plain.
const CATS: { id: string; label: string; desc: string; href: string; color: string; icon: string; badge?: string }[] = [
  { id: "school", label: "School & Campus", desc: "School name, campus, city and board", href: "/settings?s=school", color: "#14213D", icon: "M3 21h18 M5 21V8l7-5 7 5v13 M9 21v-6h6v6" },
  { id: "year", label: "School Year & Terms", desc: "Session, terms, grades and promotion", href: "/settings/year", color: "#F97316", icon: "M5 5h14v16H5z M5 10h14 M8 3v4 M16 3v4", badge: "Start here" },
  { id: "roles", label: "People & Permissions", desc: "Who can log in and what they can do", href: "/settings?s=roles", color: "#7C3AED", icon: "M16 19c0-2-1.8-3-4-3s-4 1-4 3 M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M17.5 5.5a3 3 0 0 1 0 5.5 M18.5 13.8c1.5.5 2.5 1.6 2.5 3.2" },
  { id: "pay", label: "Fees & Payments", desc: "JazzCash, Easypaisa and cash at the desk", href: "/settings?s=pay", color: "#16A34A", icon: "M3 7h18v12H3z M3 7l3-3h12v3 M16 13h2" },
  { id: "rules", label: "Attendance & Grading", desc: "Absence flags and grade scales", href: "/settings?s=rules", color: "#0284C7", icon: "M7 4h10v17H7z M9 4a3 3 0 0 1 6 0 M9.5 14l2 2 3.5-4" },
  { id: "msg", label: "WhatsApp & SMS", desc: "Messages to parents and absent alerts", href: "/settings?s=msg", color: "#0F766E", icon: "M4 5h16v11H9l-5 4z M8 9h8 M8 12.5h5" },
  { id: "ai", label: "AI", desc: "AI key, daily budget and AI features", href: "/settings/ai", color: "#DB2777", icon: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" },
  { id: "modules", label: "Modules", desc: "Extra parts of the app, on or off", href: "/settings/modules", color: "#2563EB", icon: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z" },
  { id: "profile", label: "My Profile", desc: "Your photo, password and record", href: "/profile", color: "#475569", icon: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21c0-3.5 3.6-5.5 8-5.5s8 2 8 5.5" },
];

export function SettingsTabs({ current }: { current: SettingsSection }) {
  const active = current === "connect" ? "msg" : current === "aifeatures" ? "ai" : current;
  return (
    <nav aria-label="Settings categories" className="min-w-0 flex-[1_1_260px] lg:sticky lg:top-4 lg:max-w-[300px]">
      <div className="kick mb-2 px-1">Settings categories</div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {CATS.map((c) => {
          const on = c.id === active;
          return (
            <Link key={c.id} href={c.href} aria-current={on ? "page" : undefined}
              className="flex min-h-[64px] items-center gap-3 rounded-[14px] border-2 bg-white px-3.5 py-2.5"
              style={on
                ? { borderColor: c.color, background: c.color, color: "#ffffff", boxShadow: `0 3px 0 ${c.color}` }
                : { borderColor: c.id === "year" ? c.color : "#CBD5E1", color: "#14213D", boxShadow: "0 3px 0 #CBD5E1" }}>
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[12px]" style={{ background: on ? "#ffffff" : c.color, color: on ? c.color : "#ffffff" }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={c.icon} /></svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-[16px] leading-tight font-black">{c.label}
                  {c.badge && <span className="rounded-full px-2 py-0.5 text-[11px] font-black" style={{ background: on ? "#ffffff" : "#F97316", color: on ? "#F97316" : "#ffffff" }}>{c.badge}</span>}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug font-semibold" style={on ? { color: "#ffffff" } : { color: "#475569" }}>{c.desc}</span>
              </span>
              <span aria-hidden="true" className="text-[18px] font-black">&rsaquo;</span>
            </Link>
          );
        })}
      </div>
      <p className="muted mt-3 px-1 text-[13px]">One section at a time. Save before you move to the next category.</p>
    </nav>
  );
}
