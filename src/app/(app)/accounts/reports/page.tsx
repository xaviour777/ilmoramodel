import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { rupees, todayPK } from "@/lib/format";
import { FeeFlowNav, FeeMoreLinks } from "@/components/fee-flow-nav";
import { PrintButton } from "@/components/print-button";
import { loadFeeReport } from "@/lib/fee-report";

type Search = { tab?: string; period?: string; campus_id?: string; class_id?: string; month?: string };
const TABS = [["submitted", "Submitted", "#16A34A"], ["pending", "Pending", "#DC2626"], ["partial", "Partial Paid", "#F59E0B"]] as const;

export default async function FeeReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const tab = TABS.some(([t]) => t === sp.tab) ? sp.tab! : "submitted";
  const period = ["daily", "weekly", "monthly"].includes(sp.period ?? "") ? sp.period! : "daily";
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : todayPK().slice(0, 7);
  const supabase = await createClient();
  const [{ data: campuses }, { data: classes }] = await Promise.all([
    supabase.from("campuses").select("id, name").order("name"),
    supabase.from("classes").select("id, name").order("sort"),
  ]);
  const campusId = (campuses ?? []).some((c) => c.id === sp.campus_id) ? sp.campus_id! : me.campus_id;
  const { rows, range } = await loadFeeReport({ tab, period, campusId, classId: sp.class_id ?? "", month });
  const totalReceived = rows.reduce((t, r) => t + r.received, 0);
  const totalBalance = rows.reduce((t, r) => t + r.balance, 0);
  const inputCls = "min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]";
  const qs = (extra: Record<string, string>) => `/accounts/reports?${new URLSearchParams({ tab, period, campus_id: campusId, class_id: sp.class_id ?? "", month, ...extra })}`;
  const csvQs = new URLSearchParams({ tab, period, campus_id: campusId, class_id: sp.class_id ?? "", month });
  return (
    <>
      <div>
        <div className="text-[13px] font-black uppercase tracking-[0.14em] text-[#F59E0B]">Academics · Fee</div>
        <h1 className="text-[32px] font-black leading-[1.1] text-[#14213D]">Fee Report</h1>
        <p className="text-base text-[#475569]">Kin ki fee jama ho gayi, kin ki pending hai, kin ki partial hai — campus aur class ke hisaab se.</p>
      </div>
      <FeeFlowNav current="report" />
      <FeeMoreLinks />
      <nav aria-label="Fee lists" className="grid gap-2 md:grid-cols-3">
        {TABS.map(([id, label, colour]) => (
          <Link key={id} href={qs({ tab: id })} aria-current={tab === id ? "page" : undefined}
            className="flex min-h-[56px] items-center justify-center rounded-2xl px-3 text-[17px] font-black text-white"
            style={{ background: colour, outline: tab === id ? "4px solid #14213D" : undefined, outlineOffset: 2 }}>{label}</Link>
        ))}
      </nav>
      <form method="get" className="grid gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm md:grid-cols-5">
        <input type="hidden" name="tab" value={tab} />
        <label className="text-[15px] font-extrabold text-[#14213D]">Period
          <select className={inputCls} name="period" defaultValue={period}>
            <option value="daily">Daily: Today</option><option value="weekly">Weekly: Last 7 days</option><option value="monthly">Monthly</option>
          </select></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Month<input className={inputCls} type="month" name="month" defaultValue={month} /></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Campus
          <select className={inputCls} name="campus_id" defaultValue={campusId}>{(campuses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Class
          <select className={inputCls} name="class_id" defaultValue={sp.class_id ?? ""}><option value="">All classes</option>{(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <button type="submit" className="self-end inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#2563EB] px-5 text-[16px] font-black text-white">Show List</button>
      </form>
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[20px] font-black text-[#14213D]">{TABS.find(([t]) => t === tab)?.[1]} · {range.label} · {rows.length} rows</h2>
          <div className="flex gap-2">
            <PrintButton />
            <a href={`/accounts/reports/csv?${csvQs}`} className="inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#7C3AED] px-6 text-[16px] font-black text-white">Download Excel (CSV)</a>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[16px] font-black text-[#14213D]">
          <span>Received: {rupees(totalReceived)}</span><span>Balance: {rupees(totalBalance)}</span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead><tr className="text-left text-[#475569]">
              <th className="p-2">Student</th><th className="p-2">Class-Section</th><th className="p-2">Challan No</th>
              <th className="p-2">Total</th><th className="p-2">Received</th><th className="p-2">Balance</th>
              <th className="p-2">Date</th><th className="p-2">Method</th><th className="p-2">Received by</th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-[#E2E8F0] font-bold text-[#14213D]">
                  <td className="p-2">{r.student}<span className="block text-[13px] text-[#64748B]">{r.family}</span></td>
                  <td className="p-2">{r.classSection}</td><td className="p-2">{r.challanNo}</td>
                  <td className="p-2 tabular-nums">{rupees(r.total)}</td>
                  <td className="p-2 tabular-nums">{rupees(r.received)}</td>
                  <td className="p-2 tabular-nums">{rupees(r.balance)}</td>
                  <td className="p-2">{r.date}</td><td className="p-2">{r.method}</td><td className="p-2">{r.receivedBy}</td>
                </tr>
              ))}
              {!rows.length && <tr><td className="p-3 font-bold text-[#64748B]" colSpan={9}>Is list mein abhi koi row nahi hai.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
