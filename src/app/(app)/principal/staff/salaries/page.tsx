import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StaffTabs } from "@/components/staff-tabs";
import { FeesTabs } from "@/components/fees-tabs";
import { SendButton } from "@/components/send-button";
import { mobilePK } from "@/lib/messages";
import { rupees, todayPK } from "@/lib/format";
import { DEFAULT_RULES, LATE_RULE, PAY_MODE, rulesSummary, slipText, type StaffRules } from "@/lib/payroll";
import { headers } from "next/headers";
import { makeSalarySheet, paySalary, saveStaffRules, updateSalary } from "../actions";

type Row = {
  id: string; profile_id: string; basic_paisa: number; allowance_paisa: number; bonus_paisa: number; absent_days: number;
  absence_cut_paisa: number; other_cut_paisa: number; advance_cut_paisa: number; net_paisa: number; status: string;
  late_days: number; late_minutes: number; late_cut_paisa: number; leave_days: number; leave_cut_paisa: number;
  paid_on: string | null; pay_mode: string | null; reference: string | null; note: string | null;
  profiles: { full_name: string; phone: string | null; role: string } | null;
};
const rs = (p: number) => String(Math.round(Number(p) / 100));

// The month's salary sheet: make it from each person's salary, absences and advances, adjust, then pay.
export default async function SalariesPage({ searchParams }: { searchParams: Promise<{ month?: string; saved?: string; error?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const supabase = await createClient();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : todayPK().slice(0, 7);
  const [{ data }, { data: details }, { data: ruleRow }] = await Promise.all([
    supabase.from("salary_payments").select("*, profiles!salary_payments_profile_id_fkey(full_name, phone, role)").eq("month", `${month}-01`),
    supabase.from("staff_details").select("profile_id, account_no, wallet_no, bank_name"),
    supabase.from("staff_rules").select("*").eq("campus_id", me.campus_id).maybeSingle(),
  ]);
  const rules: StaffRules = { ...DEFAULT_RULES, ...(ruleRow ?? {}) };
  const h = await headers();
  const site = `https://${h.get("x-school-domain") ?? h.get("host") ?? ""}`;
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => (a.profiles?.full_name ?? "").localeCompare(b.profiles?.full_name ?? ""));
  const det = new Map((details ?? []).map((d) => [d.profile_id, d]));
  const total = rows.reduce((t, r) => t + Number(r.net_paisa), 0);
  const paid = rows.filter((r) => r.status === "paid").reduce((t, r) => t + Number(r.net_paisa), 0);
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const made = sp.saved?.startsWith("made-") ? sp.saved.slice(5) : null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="v7-head">
          <div className="kick">People</div><h1 className="h1">Salaries</h1>
          <p className="muted text-base">{monthName}: make the sheet, check it, pay, and send each person their payslip.</p>
        </div>
        {me.role !== "accountant" ? <StaffTabs current="salaries" /> : <FeesTabs current="salaries" salaries />}
      </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {made ? <div className="notice-ok">{made} salaries made. Check them below.</div> : sp.saved === "rules" ? <div className="notice-ok">Late and leave rules saved. They apply to salaries you make from now on.</div> : sp.saved && <div className="notice-ok">Saved.</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="tile"><span className="muted">Salaries this month</span><b>{rupees(total)}</b><span className="muted text-xs">{rows.length} people</span></div>
        <div className="tile"><span className="muted">Paid</span><b>{rupees(paid)}</b><span className="muted text-xs">{rows.filter((r) => r.status === "paid").length} people</span></div>
        <div className="tile"><span className="muted">Still to pay</span><b>{rupees(total - paid)}</b><span className="muted text-xs">{rows.filter((r) => r.status !== "paid").length} people</span></div>
        <div className="tile"><span className="muted">Late and leave cuts</span><b>{rupees(rows.reduce((t, r) => t + Number(r.late_cut_paisa ?? 0) + Number(r.leave_cut_paisa ?? 0), 0))}</b><span className="muted text-xs">advances back {rupees(rows.reduce((t, r) => t + Number(r.advance_cut_paisa), 0))}</span></div>
      </div>

      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <section className="card flex-[3]">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <form className="flex items-end gap-2">
              <label className="field">Month<input className="input" type="month" name="month" defaultValue={month} /></label>
              <button className="btn-ghost" type="submit">Show</button>
            </form>
            {rows.length > 0 && <Link href={`/print/payslip/sheet?month=${month}`} target="_blank" className="eyebrow">Print salary sheet</Link>}
          </div>
          {rows.length === 0 && <p className="muted">No salaries for {monthName} yet. Make them with the button on the right.</p>}
          {rows.map((r) => {
            const d = det.get(r.profile_id);
            const phone = mobilePK(r.profiles?.phone ?? "");
            const slip = slipText(r, r.profiles?.full_name ?? "", me.campus_name, monthName, `${site}/print/payslip/${r.id}`);
            return (
              <div key={r.id} className="flex flex-col gap-2 rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/principal/staff/${r.profile_id}`} className="font-black hover:underline">{r.profiles?.full_name}</Link>
                  <span className="flex items-center gap-2 font-black tabular-nums">{rupees(Number(r.net_paisa))}
                    <span className={`pill ${r.status === "paid" ? "pill-green" : "pill-orange"}`}>{r.status === "paid" ? "paid" : "due"}</span></span>
                </div>
                <div className="muted text-xs">
                  Basic {rupees(Number(r.basic_paisa))} + allowances {rupees(Number(r.allowance_paisa))}
                  {r.absent_days ? ` · ${r.absent_days} absent days${Number(r.absence_cut_paisa) ? ` (-${rupees(Number(r.absence_cut_paisa))})` : ""}` : ""}
                  {Number(r.late_days) ? ` · late ${r.late_days} times${Number(r.late_minutes) ? `, ${r.late_minutes} min` : ""}${Number(r.late_cut_paisa) ? ` (-${rupees(Number(r.late_cut_paisa))})` : ""}` : ""}
                  {Number(r.leave_cut_paisa) ? ` · ${r.leave_days} extra leave days (-${rupees(Number(r.leave_cut_paisa))})` : ""}
                  {d?.account_no ? ` · ${d.bank_name ?? "Bank"} ${d.account_no}` : d?.wallet_no ? ` · wallet ${d.wallet_no}` : ""}
                </div>
                {r.status !== "paid" ? (
                  <>
                    <form action={updateSalary} className="grid items-end gap-2 md:grid-cols-[repeat(4,minmax(0,7rem))_1fr_auto]">
                      <input type="hidden" name="salary_id" value={r.id} /><input type="hidden" name="month" value={month} />
                      <label className="field text-xs">Bonus<input className="input min-h-[48px] py-1 text-sm" name="bonus" inputMode="numeric" defaultValue={rs(r.bonus_paisa)} /></label>
                      <label className="field text-xs">Late cut<input className="input min-h-[48px] py-1 text-sm" name="late_cut" inputMode="numeric" defaultValue={rs(r.late_cut_paisa ?? 0)} /></label>
                      <label className="field text-xs">Advance cut<input className="input min-h-[48px] py-1 text-sm" name="advance_cut" inputMode="numeric" defaultValue={rs(r.advance_cut_paisa)} /></label>
                      <label className="field text-xs">Other cut<input className="input min-h-[48px] py-1 text-sm" name="other_cut" inputMode="numeric" defaultValue={rs(r.other_cut_paisa)} /></label>
                      <label className="field text-xs">Note<input className="input min-h-[48px] py-1 text-sm" name="note" defaultValue={r.note ?? ""} /></label>
                      <div className="flex gap-2">
                        <button className="btn-ghost min-h-[48px] px-3 text-sm" type="submit">Update</button>
                        <button className="muted text-xs underline" type="submit" name="remove" value="1">Remove</button>
                      </div>
                    </form>
                    <form action={paySalary} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="salary_id" value={r.id} /><input type="hidden" name="month" value={month} />
                      <select className="input min-h-[48px] w-40 py-1 text-sm" name="pay_mode" defaultValue={r.pay_mode ?? "bank"} aria-label="Paid by">
                        {Object.entries(PAY_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <input className="input min-h-[48px] flex-1 py-1 text-sm" name="reference" placeholder="Bank / wallet transaction ID" aria-label="Reference" />
                      <input className="input min-h-[48px] w-40 py-1 text-sm" type="date" name="paid_on" defaultValue={todayPK()} aria-label="Paid on" />
                      <button className="btn min-h-[48px] px-4 text-sm" type="submit">Mark paid</button>
                    </form>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      <span className="muted flex-1 text-xs">Check the slip before paying:</span>
                      <Link href={`/print/payslip/${r.id}`} target="_blank" className="btn-ghost min-h-[48px] px-3 text-sm">Print slip</Link>
                      {phone && <SendButton channel="whatsapp" phone={phone} body={slip} kind="payslip" label="Slip on WhatsApp" />}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    <span className="flex-1">Paid by {PAY_MODE[r.pay_mode ?? "cash"]}{r.reference ? ` · ${r.reference}` : ""}</span>
                    <Link href={`/print/payslip/${r.id}`} target="_blank" className="btn-ghost min-h-[48px] px-3 text-sm">Print payslip</Link>
                    {phone && <SendButton channel="whatsapp" phone={phone} body={slip} kind="payslip" label="Payslip on WhatsApp" />}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        <div className="flex flex-1 flex-col gap-5">
          <form action={makeSalarySheet} className="card">
            <h2 className="h2">Make {monthName}&apos;s salaries</h2>
            <input type="hidden" name="month" value={month} />
            <p className="muted">Total pay minus absent days, extra leave, late cuts and the advance that is due. Uses each person&apos;s salary from their staff record and the month&apos;s staff attendance.</p>
            <p className="text-sm font-bold">{rulesSummary(rules)}</p>
            <button className="btn" type="submit">Make salaries</button>
            <p className="muted">People who already have this month&apos;s salary are skipped (remove one to make it again). Anyone without a salary set is left out: open their name on Staff.</p>
          </form>

          <form action={saveStaffRules} className="card" id="rules">
            <h2 className="h2">Late and leave rules</h2>
            <input type="hidden" name="month" value={month} />
            <p className="muted text-[13px]">Late minutes come from the <Link href="/principal/staff/gate" className="underline">Gate scan</Link> (staff QR card). One day&apos;s pay = basic ÷ 30.</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="field text-xs">School starts at<input className="input" type="time" name="starts_at" defaultValue={rules.starts_at.slice(0, 5)} /></label>
              <label className="field text-xs">Late after (minutes)<input className="input" name="grace_minutes" inputMode="numeric" defaultValue={rules.grace_minutes} /></label>
            </div>
            <label className="field text-xs">Late cut
              <select className="input" name="late_rule" defaultValue={rules.late_rule}>
                {Object.entries(LATE_RULE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="field text-xs">Rs a minute / Rs a late<input className="input" name="late_amount" inputMode="numeric" defaultValue={rs(rules.late_amount_paisa)} /></label>
              <label className="field text-xs">Lates = one day&apos;s pay<input className="input" name="lates_per_day" inputMode="numeric" defaultValue={rules.lates_per_day} /></label>
              <label className="field text-xs">Half day cut if late (min)<input className="input" name="half_day_minutes" inputMode="numeric" placeholder="off" defaultValue={rules.half_day_minutes ?? ""} /></label>
              <label className="field text-xs">Free leave days a month<input className="input" name="paid_leaves" inputMode="numeric" defaultValue={rules.paid_leaves} /></label>
            </div>
            <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="cut_absent" className="h-5 w-5" defaultChecked={rules.cut_absent} /> Cut absent days (basic ÷ 30 a day)</label>
            <button className="btn-ghost" type="submit">Save rules</button>
            <p className="muted text-[13px]">Example: starts 08:00, late after 10 min, Rs 10 a minute. In at 08:25 = 25 min late = Rs 250 cut. You can lower or forgive a late cut on each salary before paying.</p>
          </form>
        </div>
      </div>
    </>
  );
}
