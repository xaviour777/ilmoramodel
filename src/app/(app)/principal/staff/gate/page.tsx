import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StaffTabs } from "@/components/staff-tabs";
import { shortDate, todayPK } from "@/lib/format";
import { DEFAULT_RULES, rulesSummary, type StaffRules } from "@/lib/payroll";
import { GateScanner } from "./gate-scanner";

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }) : "");

// Staff gate scan: the office phone scans staff QR cards for in and out times; late minutes follow the campus rules.
export default async function StaffGate() {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const today = todayPK();
  const [{ data: staff }, { data: marks }, { data: ruleRow }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, role, employee_code").in("role", ["principal", "teacher", "accountant"]).eq("is_active", true).order("full_name"),
    supabase.from("staff_attendance").select("profile_id, status, check_in, check_out, late_minutes").eq("date", today),
    supabase.from("staff_rules").select("*").eq("campus_id", me.campus_id).maybeSingle(),
  ]);
  const rules: StaffRules = { ...DEFAULT_RULES, ...(ruleRow ?? {}) };
  const by = new Map((marks ?? []).map((m) => [m.profile_id, m]));
  const list = (staff ?? []).map((s) => ({ ...s, m: by.get(s.id) }));
  const inNow = list.filter((s) => s.m?.check_in);
  const late = inNow.filter((s) => Number(s.m?.late_minutes) > 0);
  const notIn = list.filter((s) => !s.m?.check_in && !["absent", "leave"].includes(s.m?.status ?? ""));
  const isAdmin = me.role !== "accountant";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="v7-head">
          <div className="kick">People</div><h1 className="h1">Gate scan</h1>
          <p className="muted text-base">{shortDate(today)}: scan each staff card when they come in and when they leave.</p>
        </div>
        {isAdmin && <StaffTabs current="gate" />}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="tile"><span className="muted">In today</span><b>{inNow.length}</b><span className="muted text-xs">of {list.length}</span></div>
        <div className="tile"><span className="muted">Came late</span><b>{late.length}</b><span className="muted text-xs">{late.reduce((t, s) => t + Number(s.m?.late_minutes), 0)} min in all</span></div>
        <div className="tile"><span className="muted">Not in yet</span><b>{notIn.length}</b><span className="muted text-xs">no scan</span></div>
      </div>

      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <section className="card flex-1">
          <h2 className="h2">Scan a card</h2>
          <GateScanner />
          <p className="muted text-[13px]">{rulesSummary(rules)}. <Link href="/principal/staff/salaries#rules" className="underline">Change the rules</Link></p>
          <Link href="/print/staff-cards" target="_blank" className="btn-ghost self-start">Print all staff QR cards</Link>
        </section>

        <section className="card flex-[2]">
          <h2 className="h2">Today</h2>
          <table className="tbl">
            <thead><tr><th>Name</th><th>ID</th><th>In</th><th>Out</th><th>Late</th></tr></thead>
            <tbody>
              {[...inNow.sort((a, b) => String(a.m?.check_in).localeCompare(String(b.m?.check_in))), ...list.filter((s) => !s.m?.check_in)].map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/principal/staff/${s.id}`} className="hover:underline">{s.full_name}</Link></td>
                  <td className="muted">{s.employee_code ?? "—"}</td>
                  <td className="tabular-nums">{s.m?.check_in ? time(s.m.check_in) : s.m?.status === "leave" ? <span className="pill pill-orange">leave</span> : s.m?.status === "absent" ? <span className="pill pill-red">absent</span> : "—"}</td>
                  <td className="tabular-nums">{time(s.m?.check_out ?? null) || "—"}</td>
                  <td>{Number(s.m?.late_minutes) > 0 ? <span className="pill pill-orange">{s.m?.late_minutes} min</span> : s.m?.check_in ? <span className="pill pill-green">on time</span> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted text-[13px]">Absent or on leave? Mark it on the <Link href="/principal/staff" className="underline">Today</Link> tab. Marking someone L by hand counts as late with no minutes.</p>
        </section>
      </div>
    </>
  );
}
