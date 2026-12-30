import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { rupees, todayPK } from "@/lib/format";
import { addFeeHead, generateChallans, saveFeeStructure } from "../actions";
import { loadDiscountSettings, ruleText } from "@/lib/discounts";

// making a month's challans for a big school can take longer than the default limit
export const maxDuration = 60;

type Search = { saved?: string; error?: string; made?: string; month?: string; repaired?: string; nofee?: string };

export default async function FeeSetupPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();
  const [{ data: classes }, { data: heads }, { data: structures }, { data: months }] = await Promise.all([
    supabase.from("classes").select("id, name").order("sort"),
    supabase.from("fee_heads").select("id, name, priority").order("priority"),
    supabase.from("fee_structures").select("class_id, fee_head_id, amount_paisa, monthly"),
    supabase.from("invoices").select("billing_month").order("billing_month", { ascending: false }).limit(2000),
  ]);
  const amount = (c: string, h: string) => (structures ?? []).find((s) => s.class_id === c && s.fee_head_id === h);
  const monthlyHead = (h: string) => (structures ?? []).filter((s) => s.fee_head_id === h).every((s) => s.monthly);
  // challans made per month, newest first
  const perMonth = new Map<string, number>();
  for (const m of months ?? []) perMonth.set(m.billing_month, (perMonth.get(m.billing_month) ?? 0) + 1);
  const nextMonth = today.slice(0, 7);
  const admin = me.role !== "accountant";
  const discountSettings = await loadDiscountSettings(supabase, me.campus_id);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#F97316] pl-3">Fees and challans</h1>
          <p className="muted text-base">Set each class&apos;s fee once, then make every family&apos;s challan for the month with one button.</p>
        </div>
        <FeesTabs current="setup" salaries={me.role === "accountant"} />
      </div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Saved.</div>}
      {sp.made && (
        <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">
          {sp.made} challans completed{sp.repaired ? ` (${sp.repaired} unfinished challans from an earlier run were finished)` : ""}.
          {sp.nofee ? ` ${sp.nofee} ${Number(sp.nofee) === 1 ? "family has" : "families have"} no fee set yet, so no challan was made for them.` : ""}{" "}
          <Link href={`/print/challans?month=${sp.month}`} target="_blank" className="underline">Print them</Link> or send reminders from Fee reminders.
        </div>
      )}

      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <form action={saveFeeStructure} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm flex-[2]" data-guide="fees">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Fee for each class (Rs)</h2>
          <div className="overflow-x-auto">
            <table className="tbl w-full text-[15px]">
              <thead>
                <tr><th scope="col">Class</th>{(heads ?? []).map((h) => <th key={h.id} scope="col">{h.name}</th>)}</tr>
              </thead>
              <tbody>
                {(classes ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap">{c.name}</td>
                    {(heads ?? []).map((h) => (
                      <td key={h.id}>
                        <input className="input min-h-[48px] rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-10 w-28 py-1 text-[15px]" name={`fee:${c.id}:${h.id}`} inputMode="numeric"
                          defaultValue={amount(c.id, h.id) ? Math.round(Number(amount(c.id, h.id)!.amount_paisa) / 100) : ""} aria-label={`${h.name} for ${c.name}`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <fieldset className="field text-[15px] font-extrabold text-[#14213D]">
            <legend className="mb-1.5">Charged every month (untick for once-a-year heads like admission or annual fund)</legend>
            <div className="flex flex-wrap gap-2">
              {(heads ?? []).map((h) => (
                <label key={h.id} className="flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-[15px]" style={{ borderColor: "var(--line)" }}>
                  <input type="checkbox" name={`monthly:${h.id}`} defaultChecked={monthlyHead(h.id)} /> {h.name}
                </label>
              ))}
            </div>
          </fieldset>
          <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-start" type="submit">Save fees</button>
          <p className="muted">Leave a box empty when that class doesn&apos;t pay that head.</p>
        </form>

        <div className="flex flex-1 flex-col gap-5">
          <form action={generateChallans} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm" data-guide="a-challans">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Make this month&apos;s challans</h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="field text-[15px] font-extrabold text-[#14213D]">Month<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="month" name="month" defaultValue={nextMonth} required /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Last date<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="date" name="due_on" defaultValue={`${nextMonth}-10`} required /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Sibling discount kind
                <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="sibling_mode" defaultValue={discountSettings.siblingRule.mode}>
                  <option value="percent">Percent %</option>
                  <option value="fixed">Fixed Rs per extra child</option>
                </select>
              </label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Sibling amount<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="sibling_amount" min={0} step="0.5" defaultValue={discountSettings.siblingRule.mode === "fixed" ? Math.round(discountSettings.siblingRule.fixedPaisa / 100) : discountSettings.siblingRule.percent} /></label>
            </div>
            <label className="flex items-center gap-2.5 text-[15px] font-extrabold"><input type="checkbox" name="one_time" className="h-7 w-7" /> Also add once-a-year heads this month</label>
            <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Make challans</button>
            <p className="muted">Unpaid dues from earlier months show on the new challan by themselves. Families who already have this month&apos;s challan are skipped; an unfinished challan (made but with no charges) is completed. The sibling discount starts at the saved school discount from Discounts (now {ruleText(discountSettings.siblingRule)}); typing another amount changes this run only, and a family with its own sibling discount keeps theirs. Family discount and custom fees from Discounts are added by themselves. The sibling concession goes to the second child onwards, in admission-date order. Pressing this twice never charges a family twice.</p>
          </form>

          <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Challans made</h2>
            {perMonth.size === 0 && <p className="muted">None yet.</p>}
            {[...perMonth.entries()].slice(0, 6).map(([m, n]) => (
              <div key={m} className="flex items-center justify-between gap-2 font-extrabold">
                <span>{new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })} · {n} families</span>
                <Link href={`/print/challans?month=${m.slice(0, 7)}`} target="_blank" className="eyebrow text-[14px] font-extrabold text-[#475569]">Print</Link>
              </div>
            ))}
          </section>

          {admin && (
            <form action={addFeeHead} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#475569] shadow-sm">
              <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Fee heads</h2>
              <div className="flex flex-wrap gap-1.5">{(heads ?? []).map((h) => <span key={h.id} className="pill pill-gray inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black bg-[#475569] text-white">{h.name}</span>)}</div>
              <div className="flex gap-2"><input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="name" required placeholder="Transport, Admission fee" aria-label="New fee head" /><button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" type="submit">Add</button></div>
            </form>
          )}
          <p className="muted">Total of one family with one child in the top class: {rupees((structures ?? []).filter((s) => s.class_id === (classes ?? []).at(-1)?.id && s.monthly).reduce((t, s) => t + Number(s.amount_paisa), 0))} a month.</p>
        </div>
      </div>
    </>
  );
}
