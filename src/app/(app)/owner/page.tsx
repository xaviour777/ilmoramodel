import Link from "next/link";
import { requireRole } from "@/lib/me";
import { insights, loadGroup, pc, qs, range, rs, score, type CampusRow, type OwnerSearch } from "@/lib/owner";
import { HBars, Notes } from "@/components/owner-ui";
import { decideApproval } from "./actions";
import { LiveClock, TaskList, type DirectorTask } from "@/components/director-fx";
import { todayPK } from "@/lib/format";
import { TodayStrip } from "@/components/today-strip";

type Search = OwnerSearch & { s?: string; saved?: string; error?: string };
const SORTS = [["score", "Score"], ["profit", "Profit"], ["students", "Students"], ["fees", "Fee collection"]] as const;
const KIND: Record<string, [string, string]> = { payroll: ["B", "t-b"], concession: ["F", "t-o"], expense: ["E", "t-v"], hiring: ["H", "t-g"], fee_change: ["%", "t-p"], other: ["?", "t-n"] };
const KPI_COLORS = ["#2563EB", "#0284C7", "#F97316", "#16A34A", "#16A34A", "#DC2626", "#D97706", "#16A34A", "#DB2777", "#0F766E"];

// One V7 KPI card: white background, solid colour top border, big number.
function Kpi({ label, value, sub, color, href }: { label: string; value: string; sub: string; color: string; href?: string }) {
  const inner = (
    <>
      <div className="text-[12px] font-black uppercase tracking-[0.06em] text-[#6b7280]">{label}</div>
      <div className="my-0.5 text-[30px] font-black leading-tight tabular-nums text-[#14213D]">{value}</div>
      <div className="text-[13px] font-bold leading-snug text-[#6b7280]">{sub}</div>
    </>
  );
  const cls = "block rounded-[18px] border-2 border-[#e5e7eb] bg-white px-4 py-3.5 transition-transform hover:-translate-y-0.5";
  const style = { borderTop: `6px solid ${color}` };
  return href ? <Link href={href} className={cls} style={style}>{inner}</Link> : <div className={cls} style={style}>{inner}</div>;
}

function Row({ title, sub, pill, color, href }: { title: string; sub: string; pill: string; color: string; href: string }) {
  return (
    <Link href={href} className="flex min-h-[54px] items-center gap-3 border-t-2 border-[#f1f5f9] py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold text-[#14213D]">{title}</span>
        <span className="block text-[13px] font-bold text-[#6b7280]">{sub}</span>
      </span>
      <span className="flex-none rounded-full px-3 py-1 text-[12px] font-black text-white" style={{ background: color }}>{pill}</span>
    </Link>
  );
}

// Director Home (V7): 10 KPI cards, tasks with ring, comparison, money,
// heatmap, academics, staff, transport, admissions, WhatsApp, AI brief.
// Every number is real: group numbers come from the owner RPCs; campus-only
// numbers (staff scan, van trips, syllabus, fee split) are labelled with
// the signed-in campus name because row security scopes them to that campus.
export default async function OwnerHome({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("owner");
  const sp = await searchParams;
  const g = await loadGroup(sp);
  const { supabase, all, sel, sum } = g;
  const one = g.camp === "all" ? null : g.camp;
  const today = todayPK();
  const month = range("month");
  const tomorrow = new Date(new Date(today + "T00:00:00Z").getTime() + 86400000).toISOString().slice(0, 10);
  const [{ data: months }, { data: heads }, { data: approvals }, { data: checklist }, { data: nextPay },
    { data: todayRows }, { data: monthRows }, { data: staffAtt }, { data: payToday }, { data: vansOpen },
    { count: admProcess }, { count: leavePending }, { data: lessons }, { data: academics }, { data: sched }] = await Promise.all([
    supabase.rpc("owner_months", { p_campus: one, p_months: 6 }),
    supabase.rpc("owner_expense_heads", { p_from: g.from, p_to: g.to }),
    supabase.from("approvals").select("id, kind, title, detail, amount_paisa, monthly, created_at, campus_id, profiles!approvals_requested_by_fkey(full_name)").eq("status", "pending").order("created_at"),
    supabase.from("campus_checklist").select("id, campus_id, item, status, note, sort").order("sort"),
    supabase.from("salary_payments").select("net_paisa, month, campus_id").eq("status", "due"),
    supabase.rpc("owner_campuses", { p_from: today, p_to: today }),
    supabase.rpc("owner_campuses", { p_from: month.from, p_to: month.to }),
    supabase.from("staff_attendance").select("status").eq("campus_id", me.campus_id).eq("date", today),
    supabase.from("payments").select("mode, amount_paisa").eq("campus_id", me.campus_id).gte("received_at", `${today}T00:00:00+05:00`).lt("received_at", `${tomorrow}T00:00:00+05:00`),
    supabase.from("van_trips").select("id").eq("campus_id", me.campus_id).eq("date", today).eq("status", "open"),
    supabase.from("admissions").select("id", { count: "exact", head: true }).eq("campus_id", me.campus_id).in("status", ["inquiry", "test", "offered"]),
    supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("syllabus_lessons").select("done_on, planned_on").eq("campus_id", me.campus_id).limit(5000),
    supabase.rpc("owner_academics", { p_from: g.from, p_to: g.to }),
    supabase.from("report_schedules").select("id"),
  ]);
  const inSel = (rows: unknown) => ((rows ?? []) as CampusRow[]).map(score).filter((c) => g.camp === "all" || c.id === g.camp);
  const todaySel = inSel(todayRows), monthSel = inSel(monthRows);
  const sumOf = (rows: ReturnType<typeof inSel>, f: (c: (typeof rows)[number]) => number) => rows.reduce((t, c) => t + (Number(f(c)) || 0), 0);
  const students = sum((c) => c.students), collected = sum((c) => c.collected);
  const costs = sum((c) => c.costs), profit = collected - costs;
  const outstanding = sum((c) => c.outstanding), owing = sum((c) => c.owing_families);
  const payroll = sum((c) => c.payroll);
  const scope = g.camp === "all" ? "all campuses" : (sel[0]?.name ?? "this campus");
  const periodLabel = g.period === "today" ? "today" : g.period === "month" ? "this month" : g.period === "week" ? "this week" : g.period === "term" ? "this term" : "this year";
  const scored = sel.filter((c) => c.score != null);
  const health = scored.length ? Math.round(scored.reduce((t, c) => t + (c.score ?? 0), 0) / scored.length) : null;
  const attPresentToday = sumOf(todaySel, (c) => c.att_present), attMarkedToday = sumOf(todaySel, (c) => c.att_marked);
  const feesToday = sumOf(todaySel, (c) => c.collected);
  const feesMonth = sumOf(monthSel, (c) => c.collected), billedMonth = sumOf(monthSel, (c) => c.billed);
  const own = all.find((c) => c.id === me.campus_id);
  const ownName = me.campus_name || own?.name || "your campus";
  const ownStaff = own?.staff ?? 0;
  const staffRows = (staffAtt ?? []) as { status: string }[];
  const staffPresent = staffRows.filter((r) => r.status === "present" || r.status === "late").length;
  const split = { cash: 0, jazzcash: 0, easypaisa: 0 } as Record<string, number>;
  for (const p of (payToday ?? []) as { mode: string; amount_paisa: number }[]) if (p.mode in split) split[p.mode] += Number(p.amount_paisa);
  const vans = (vansOpen ?? []).length;
  const lessonRows = (lessons ?? []) as { done_on: string | null; planned_on: string }[];
  const lessonsDone = lessonRows.filter((l) => l.done_on).length;
  const lessonsBehind = lessonRows.filter((l) => !l.done_on && l.planned_on < today).length;
  const syllabusPct = lessonRows.length ? lessonsDone / lessonRows.length : null;
  const ids = new Set(sel.map((c) => c.id));
  const due = (nextPay ?? []).filter((p) => ids.has(p.campus_id)).reduce((t, p) => t + Number(p.net_paisa), 0);
  const pending = (approvals ?? []).length;
  const joined = sum((c) => c.joined);
  const sortKey: Record<string, (c: (typeof all)[number]) => number> = { score: (c) => c.score ?? -1, profit: (c) => c.profit, students: (c) => c.students, fees: (c) => c.colRate ?? -1 };
  const sort = sortKey[sp.s ?? ""] ? sp.s! : "score";
  const rows = [...all].sort((a, b) => sortKey[sort](b) - sortKey[sort](a));
  type M = { month: string; collected: number; expenses: number; payroll: number };
  const M = (months ?? []) as M[];
  const mx = Math.max(1, ...M.flatMap((m) => [Number(m.collected), Number(m.expenses) + Number(m.payroll)]));
  const headSum = new Map<string, number>();
  for (const h of (heads ?? []) as { campus_id: string; head: string; amount: number }[]) if (ids.has(h.campus_id)) headSum.set(h.head, (headSum.get(h.head) ?? 0) + Number(h.amount));
  if (payroll) headSum.set("Salaries", (headSum.get("Salaries") ?? 0) + payroll);
  const headTotal = [...headSum.values()].reduce((a, b) => a + b, 0);
  const yearCash = M.reduce((t, m) => t + Number(m.collected) - Number(m.expenses) - Number(m.payroll), 0);
  const name = new Map(all.map((c) => [c.id, c.name]));
  const opening = all.filter((c) => c.status === "opening");
  const dateLabel = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const A = (academics ?? { sections: [] }) as { sections: { campus_id: string; section: string; avg: number; weak: string }[] };
  const heat = A.sections.filter((x) => ids.has(x.campus_id)).sort((a, b) => b.avg - a.avg);
  const weakest = [...heat].sort((a, b) => a.avg - b.avg).slice(0, 2);
  const brief: string[] = [];
  if (!attMarkedToday && students > 0) brief.push(`Attendance has not been marked yet today (${scope}), so the health score and students present will update once marking starts.`);
  if (!staffRows.length && ownStaff > 0) brief.push(`Staff attendance at ${ownName} is not marked yet: 0 of ${ownStaff} staff.`);
  if (!billedMonth) brief.push("This month challans are still pending, which is why fees this month may show low.");
  if (pending) brief.push(`${pending} decision${pending === 1 ? "" : "s"} waiting for your approval.`);
  brief.push(...insights(sel));

  const tasks: DirectorTask[] = [];
  if (pending) tasks.push({ title: `${pending} decision${pending === 1 ? "" : "s"} waiting for your approval`, sub: "Principals send requests above their limit here", pill: "Decide now", color: "#DC2626", href: "/owner/approvals" });
  if (!attMarkedToday && students > 0) tasks.push({ title: "Mark student attendance", sub: `Not marked yet today · ${scope}`, pill: "Urgent", color: "#DC2626", href: "/principal/attendance" });
  if (!staffRows.length && ownStaff > 0) tasks.push({ title: "Mark staff attendance", sub: `${ownStaff} staff at ${ownName} not marked yet`, pill: "Urgent", color: "#D97706", href: "/principal/staff/gate" });
  if (!billedMonth) tasks.push({ title: "Create this month challans", sub: "No challans billed this month yet", pill: "Pending", color: "#D97706", href: "/accounts" });
  if (owing > 0) tasks.push({ title: `Fee follow-up: ${owing} families owe ${rs(outstanding)}`, sub: `Outstanding · ${scope}`, pill: "Today", color: "#2563EB", href: "/owner/revenue" });
  if (due > 0) tasks.push({ title: `Salaries still to pay: ${rs(due)}`, sub: "Payroll due · advances auto-deducted", pill: "Payroll", color: "#7C3AED", href: "/owner/expenses" });
  if ((admProcess ?? 0) > 0) tasks.push({ title: `${admProcess} admissions in process`, sub: `Enquiry to admitted · ${ownName}`, pill: "Today", color: "#DB2777", href: "/owner/admissions" });
  if (!tasks.length) tasks.push({ title: "No decision is waiting for you", sub: "Approvals, attendance and fees are clear right now", pill: "All clear", color: "#16A34A", href: "/owner/approvals" });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick">{dateLabel}</div>
          <h1 className="h1">Director Home</h1>
          <p className="muted text-base">Assalam-o-Alaikum, {me.full_name.split(" ")[0]} sahib · {all.length} campuses · {students.toLocaleString()} students · {pending ? `${pending} waiting for your approval` : "nothing waiting for you"}</p>
        </div>
        <div className="flex flex-wrap gap-2"><LiveClock /><Link className="btn-ghost" href="/owner/reports">Download board report</Link><Link className="btn" href="/owner/campuses?new=1">Add a campus</Link></div>
      </div>
      <TodayStrip me={me} />
      {g.error && <div className="notice-bad">{g.error}</div>}
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Saved.</div>}

      {/* Campus chips + Today / This month toggle (V7) */}
      <div className="flex flex-wrap items-center gap-2">
        {[{ id: "all", name: "All campuses" }, ...all].map((c) => (
          <Link key={c.id} href={"/owner" + qs(sp, { c: c.id })} aria-current={g.camp === c.id ? "page" : undefined}
            className="rounded-full border-2 px-4 py-2 text-[15px] font-extrabold whitespace-nowrap"
            style={g.camp === c.id ? { background: "#14213D", borderColor: "#14213D", color: "#ffffff" } : { background: "#ffffff", borderColor: "#e5e7eb", color: "#14213D" }}>{c.name}</Link>
        ))}
        <span className="flex-1" />
        <span className="inline-flex rounded-full border-2 border-[#e5e7eb] bg-white p-1">
          {([["today", "Today"], ["month", "This month"]] as const).map(([id, label]) => (
            <Link key={id} href={"/owner" + qs(sp, { p: id })} aria-current={g.period === id ? "page" : undefined}
              className="rounded-full px-4 py-1.5 text-[15px] font-extrabold whitespace-nowrap"
              style={g.period === id ? { background: "#2563EB", color: "#ffffff" } : { color: "#6b7280" }}>{label}</Link>
          ))}
        </span>
      </div>

      {/* 10 KPI cards, 2 rows on wide screens: white, solid colour top border */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="Key numbers">
        <Kpi label="School health score" color={KPI_COLORS[0]}
          value={health == null ? "— /100" : `${health} /100`}
          sub={health == null ? "Appears once records build up" : attMarkedToday ? `Average of ${scored.length} scored campus${scored.length === 1 ? "" : "es"} · ${scope}` : "Attendance not marked yet today"} />
        <Kpi label="Students present" color={KPI_COLORS[1]} href="/principal/attendance"
          value={attMarkedToday ? attPresentToday.toLocaleString() : "—"}
          sub={attMarkedToday ? `${attMarkedToday.toLocaleString()} marked today · ${students.toLocaleString()} students · ${scope}` : `Not marked yet today · ${students.toLocaleString()} students · ${scope}`} />
        <Kpi label="Staff present" color={KPI_COLORS[2]} href="/principal/staff/gate"
          value={staffRows.length ? `${staffPresent} / ${ownStaff}` : `— / ${ownStaff}`}
          sub={staffRows.length ? `${ownName} · card scan and manual marking` : `${ownName} · not marked yet`} />
        <Kpi label="Fees today" color={KPI_COLORS[3]} href="/owner/revenue"
          value={rs(feesToday)}
          sub={`Cash ${rs(split.cash)} · JazzCash ${rs(split.jazzcash)} · Easypaisa ${rs(split.easypaisa)} (${ownName} split)`} />
        <Kpi label="Fees this month" color={KPI_COLORS[4]} href="/owner/revenue"
          value={rs(feesMonth)}
          sub={billedMonth ? `${pc(Math.min(1, feesMonth / billedMonth))} of ${rs(billedMonth)} billed · ${scope}` : `Challans still pending · ${scope}`} />
        <Kpi label="Outstanding" color={KPI_COLORS[5]} href="/owner/revenue"
          value={rs(outstanding)} sub={`${owing} families · ${scope}`} />
        <Kpi label="Expenses" color={KPI_COLORS[6]} href="/owner/expenses"
          value={rs(costs)} sub={`Including salaries ${rs(payroll)} · ${periodLabel} · ${scope}`} />
        <Kpi label="Profit" color={KPI_COLORS[7]} href="/owner/pl"
          value={rs(profit)} sub={`${collected ? `Margin ${pc(profit / collected)} · ` : ""}${periodLabel} · ${scope}`} />
        <Kpi label="Admissions" color={KPI_COLORS[8]} href="/owner/admissions"
          value={String(admProcess ?? 0)} sub={`In process at ${ownName} · ${joined} joined ${periodLabel} (${scope})`} />
        <Kpi label="Vans live" color={KPI_COLORS[9]} href="/principal/care?tab=transport"
          value={vans ? String(vans) : "Map"} sub={vans ? `Trips open now at ${ownName} · open live map` : `No trip open at ${ownName} · open live map`} />
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr] xl:items-start">
        <section className="card"><TaskList tasks={tasks.slice(0, 5)} /></section>
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="h2">Campus comparison</h2>
            <div className="flex flex-wrap gap-1.5">{SORTS.map(([id, l]) => <Link key={id} href={"/owner" + qs(sp, {}) + `&s=${id}`} className={`pill ${sort === id ? "pill-blue" : "pill-gray"}`}>{l}</Link>)}</div></div>
          <div className="overflow-x-auto"><table className="tbl min-w-[760px]">
            <thead><tr><th>Campus</th><th>Students</th><th>Attendance</th><th>Fee collected</th><th>Result</th><th>Profit</th><th>Score</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id}><td className="font-black">{c.name}<div className="muted text-xs font-bold">{c.principal ?? "No principal"}</div></td>
                <td>{c.students || "—"}</td><td>{pc(c.att, 1)}</td><td>{c.collected ? rs(c.collected) : "—"}</td><td>{pc(c.results)}</td>
                <td className="font-black" style={{ color: c.profit < 0 ? "#b91c1c" : "#15803d" }}>{c.collected || c.costs ? rs(c.profit) : "—"}</td>
                <td className="text-lg font-black">{c.score ?? "—"}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="muted text-xs">Score = results 30% + attendance 20% + fee collection 20% + profit margin 20% + parent satisfaction 10%. Parts with no records yet are left out. Money and attendance follow the period above ({periodLabel}).</p>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <section className="card">
          <h2 className="h2">Money in and out · last 6 months · {scope}</h2>
          <div className="flex gap-3 text-xs font-black"><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#2563EB]" />Fees collected</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#16A34A]" />Expenses and salaries</span></div>
          {M.every((m) => !Number(m.collected) && !Number(m.expenses) && !Number(m.payroll)) ? <p className="muted">No money records in the last six months.</p> : (
            <div className="flex h-48 items-end gap-3">
              {M.map((m) => { const out = Number(m.expenses) + Number(m.payroll); return (
                <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                  <div className="flex h-40 w-full items-end justify-center gap-1">
                    <i title={rs(Number(m.collected))} className="block w-1/3 rounded-t-md bg-[#2563EB]" style={{ height: `${(Number(m.collected) / mx) * 100}%` }} />
                    <i title={rs(out)} className="block w-1/3 rounded-t-md bg-[#16A34A]" style={{ height: `${(out / mx) * 100}%` }} />
                  </div>
                  <span className="text-[11px] font-black">{new Date(m.month).toLocaleDateString("en-GB", { month: "short" })}</span>
                  <span className="text-[10px] font-bold" style={{ color: Number(m.collected) - out < 0 ? "#b91c1c" : "#15803d" }}>{rs(Number(m.collected) - out)}</span>
                </div>); })}
            </div>
          )}
          <div className="mt-3 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-[14px] border-2 border-[#e5e7eb] bg-white p-2.5"><b className="block text-[17px]">{rs(split.cash)}</b><span className="text-[12px] font-bold text-[#6b7280]">Cash today · {ownName}</span></div>
            <div className="rounded-[14px] border-2 border-[#e5e7eb] bg-white p-2.5"><b className="block text-[17px]">{rs(split.jazzcash)}</b><span className="text-[12px] font-bold text-[#6b7280]">JazzCash today · {ownName}</span></div>
            <div className="rounded-[14px] border-2 border-[#e5e7eb] bg-white p-2.5"><b className="block text-[17px]">{rs(split.easypaisa)}</b><span className="text-[12px] font-bold text-[#6b7280]">Easypaisa today · {ownName}</span></div>
          </div>
        </section>
        <section className="card">
          <h2 className="h2">Where the money goes · {periodLabel}</h2>
          <HBars items={[...headSum].sort((a, b) => b[1] - a[1]).map(([n, v]) => ({ n, v, label: `${rs(v)} · ${pc(v / headTotal)}`, c: n === "Salaries" ? "#0ea5e9" : "#7c3aed" }))} empty="No expenses recorded in this period." />
          <div className="rounded-xl border-2 border-[#bbf7d0] bg-white p-3 text-sm font-bold">
            Net cash, last 6 months: <b>{rs(yearCash)}</b>. Salaries still to pay: <b>{rs(due)}</b>{due && yearCash > 0 ? ` · covers ${(yearCash / due).toFixed(1)}× the next payroll.` : "."}
            <div className="muted mt-1 text-xs">Bank balances are not recorded in the app; this is fees collected minus spending.</div>
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <div className="flex items-center justify-between gap-2"><h2 className="h2">Class heatmap</h2><Link href="/owner/academics" className="eyebrow">Open academics ›</Link></div>
          <p className="muted text-[14px] font-bold">Every section with marks, one colour by result average. Green is strong, red needs attention.</p>
          {heat.length === 0 ? <p className="muted font-bold">No marks entered yet, so there is no heatmap to show.</p> : (
            <>
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(82px, 1fr))" }}>
                {heat.map((s) => (
                  <div key={s.campus_id + s.section} className="rounded-[14px] p-2.5 text-white"
                    style={{ background: s.avg >= 0.9 ? "#16A34A" : s.avg >= 0.8 ? "#0284C7" : s.avg >= 0.7 ? "#B45309" : "#DC2626" }}
                    title={`${name.get(s.campus_id) ?? ""} · weakest in ${s.weak}`}>
                    <b className="block text-[15px] leading-tight">{s.section}</b>
                    <span className="text-[13px] font-extrabold">{pc(s.avg)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-[12px] font-black">
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#16A34A]" />90%+</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#0284C7]" />80–89%</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#B45309]" />70–79%</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#DC2626]" />Below 70%</span>
              </div>
              {weakest.length > 0 && <p className="mt-2 text-[14px] font-bold">Weakest sections: {weakest.map((s) => `${s.section} (${pc(s.avg)}, weakest in ${s.weak})`).join(" · ")}</p>}
            </>
          )}
        </section>
        <section className="card">
          <h2 className="h2">Academics</h2>
          <Row href="/teacher/plans/syllabus" color="#7C3AED" pill={syllabusPct == null ? "Open" : pc(syllabusPct)}
            title="Syllabus progress"
            sub={lessonRows.length ? `${lessonsDone} of ${lessonRows.length} lessons done at ${ownName}${lessonsBehind ? ` · ${lessonsBehind} planned lessons behind` : ""}` : `No syllabus plan lessons yet at ${ownName}`} />
          <Row href="/principal/classes?tab=timetable" color="#2563EB" pill="Open" title="Timetable" sub="All sections · clash check · bell timings" />
          <Row href="/teacher/paper-check" color="#DB2777" pill="Open" title="AI Paper Checker" sub="Photo to AI marks, teacher approves" />
          <Row href="/principal/students/certificates" color="#D97706" pill="Open" title="Certificates" sub="Position, attendance, character, school leaving" />
          <Row href="/owner/academics" color="#0284C7" pill="Open" title="Exams and results" sub="Subject averages and weakest sections by campus" />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <h2 className="h2">Staff &amp; payroll</h2>
          <Row href="/principal/staff/gate" color={staffRows.length ? "#16A34A" : "#DC2626"} pill={staffRows.length ? `${staffPresent} / ${ownStaff}` : "Not marked"}
            title="Card-scan attendance" sub={`Staff card QR at the gate, or manual marking · ${ownName}`} />
          <Row href="/owner/people" color={(leavePending ?? 0) ? "#D97706" : "#16A34A"} pill={(leavePending ?? 0) ? `${leavePending} waiting` : "None"}
            title="Leave requests" sub="Waiting for approval" />
          <Row href="/owner/expenses" color="#2563EB" pill={due ? rs(due) : "Live"} title="Salaries" sub="Monthly payroll, advances auto-deducted, payslips" />
        </section>
        <section className="card">
          <h2 className="h2">Transport live</h2>
          <Row href="/principal/care?tab=transport" color="#0F766E" pill={vans ? `${vans} live` : "Map"}
            title="Live van map" sub={`Parents see only their own child van, only during the trip · ${ownName}`} />
          <Row href="/principal/care?tab=transport" color="#475569" pill="Driver phone" title="Driver trip board" sub="Start trip, picked and dropped per child, end trip" />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <h2 className="h2">Admissions &amp; messages</h2>
          <Row href="/owner/admissions" color="#DB2777" pill={String(admProcess ?? 0)} title="Admissions in process" sub={`Enquiry to visit to test to admitted · ${ownName}`} />
          <Row href="/accounts/messages" color="#16A34A" pill="Open" title="Messages &amp; WhatsApp" sub="Absent messages, fee reminders and parent replies" />
          <Row href="/principal/notices" color="#2563EB" pill="Open" title="Notices" sub="School notices to parents and staff" />
        </section>
        <section className="card">
          <h2 className="h2">WhatsApp reports</h2>
          <p className="muted text-[14px] font-bold">The report should come to the director, with no need to open the dashboard. Automatic sending is not switched on yet, so these are planned, not live. {(sched ?? []).length ? `${(sched ?? []).length} report schedule${(sched ?? []).length === 1 ? "" : "s"} saved.` : "No report schedule saved yet."}</p>
          <Row href="/owner/reports" color="#475569" pill="Planned" title="Morning report · 8:00 AM" sub="Attendance, staff, today tasks, all campuses" />
          <Row href="/owner/reports" color="#475569" pill="Planned" title="Evening report · 3:00 PM" sub="Fees collected, messages sent, van trips, tomorrow tasks" />
          <Row href="/owner/reports" color="#475569" pill="Planned" title="Friday comparison" sub="Which campus and class is ahead or falling behind" />
          <Row href="/accounts/messages" color="#16A34A" pill="Open" title="Open WhatsApp messages" sub="Send and read parent messages now" />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <div className="flex items-center justify-between"><h2 className="h2">Waiting for your approval</h2><span className={`pill ${pending ? "pill-red" : "pill-green"}`}>{pending} waiting</span></div>
          {pending === 0 && <p className="muted">Nothing waiting. Principals send requests above their limit from their app.</p>}
          {((approvals ?? []) as unknown as { id: string; kind: string; title: string; detail: string | null; amount_paisa: number | null; monthly: boolean; campus_id: string | null; profiles: { full_name: string } | null }[]).map((a) => (
            <form key={a.id} action={decideApproval} className="flex flex-wrap items-center gap-2.5 border-t-2 py-2.5" style={{ borderColor: "#f1f5f9" }}>
              <input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value={"/owner" + qs(sp, {})} />
              <span className={`ilm-tile ${(KIND[a.kind] ?? KIND.other)[1]}`}>{(KIND[a.kind] ?? KIND.other)[0]}</span>
              <div className="min-w-40 flex-1"><div className="font-black">{a.title}</div><div className="muted text-xs">{a.campus_id ? name.get(a.campus_id) : "All campuses"} · {a.profiles?.full_name ?? ""}{a.detail ? ` · ${a.detail}` : ""}</div></div>
              {a.amount_paisa != null && <b className="tabular-nums">{rs(a.amount_paisa)}{a.monthly ? "/mo" : ""}</b>}
              <button className="btn-ghost min-h-10 px-3 text-sm" name="decision" value="decline" type="submit">Decline</button>
              <button className="btn min-h-10 px-3 text-sm" name="decision" value="approve" type="submit">Approve</button>
            </form>
          ))}
          <Link href="/owner/approvals" className="eyebrow">All approvals and the log ›</Link>
        </section>
        <Notes title="Prinqo AI · Director brief" items={[...new Set(brief)].slice(0, 6)} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <h2 className="h2">Principals scorecard</h2>
          {all.filter((c) => c.principal).map((c) => (
            <div key={c.id} className="flex items-center gap-2.5 py-1.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0284C7] text-xs font-black text-white">{c.principal!.split(" ").filter((w) => !/^dr\.?$/i.test(w)).map((w) => w[0]).slice(0, 2).join("")}</span>
              <div className="min-w-0 flex-1"><div className="truncate font-black">{c.principal}</div><div className="muted text-xs">{c.name} · fees {pc(c.colRate)} · attendance {pc(c.att)}</div></div>
              <b className="text-lg">{c.score ?? "—"}</b>
            </div>
          ))}
          {!all.some((c) => c.principal) && <p className="muted">No principals linked to campuses yet.</p>}
        </section>
        <section className="card">
          {opening.length === 0 ? <><h2 className="h2">New campus</h2><p className="muted">No campus is opening. Add one in Campuses to get a readiness checklist.</p></> : opening.map((c) => (
            <div key={c.id} className="flex flex-col gap-1.5">
              <h2 className="h2">New campus · {c.name}</h2><div className="muted text-sm">{c.opened_on ? `Opens ${new Date(c.opened_on).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}` : "Opening date not set"}</div>
              {(checklist ?? []).filter((x) => x.campus_id === c.id).map((x) => (
                <div key={x.id} className="flex justify-between gap-2 text-sm font-bold"><span>{x.item}</span><span className={`pill ${x.status === "done" ? "pill-green" : x.status === "doing" ? "pill-orange" : "pill-gray"}`}>{x.note || x.status}</span></div>
              ))}
              <div className="flex justify-between text-sm font-bold"><span>Admissions</span><span>{c.joined} of {c.target ?? "—"}</span></div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
