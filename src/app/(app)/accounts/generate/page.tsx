import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { rupees, todayPK } from "@/lib/format";
import { FeeFlowNav, FeeMoreLinks } from "@/components/fee-flow-nav";
import { generateChallans } from "../actions";
import { loadDiscountSettings, ruleText } from "@/lib/discounts";

export const maxDuration = 60;
type Search = { month?: string; class_id?: string; section_id?: string; exam?: string; absent?: string; made?: string; repaired?: string; nofee?: string; error?: string };

export default async function GenerateChallanPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : todayPK().slice(0, 7);
  const billing = `${month}-01`;
  const [{ data: classes }, { data: sections }, { data: students }, { data: structures }, { data: heads }, { data: existing }] = await Promise.all([
    supabase.from("classes").select("id, name").order("sort"),
    supabase.from("sections").select("id, name, class_id").order("name"),
    supabase.from("students").select("id, full_name, family_id, section_id, monthly_fee_paisa").eq("status", "enrolled").limit(20000),
    supabase.from("fee_structures").select("class_id, fee_head_id, amount_paisa, monthly"),
    supabase.from("fee_heads").select("id, name"),
    supabase.from("invoices").select("id, family_id").eq("billing_month", billing).limit(20000),
  ]);
  const classOf = new Map((sections ?? []).map((s) => [s.id, s.class_id as string]));
  const inScope = (students ?? []).filter((s) => s.section_id
    && (!sp.class_id || classOf.get(s.section_id) === sp.class_id)
    && (!sp.section_id || s.section_id === sp.section_id));
  const examHead = (heads ?? []).find((h) => /exam/i.test(h.name));
  const absentHead = (heads ?? []).find((h) => /absent/i.test(h.name));
  const paperHead = (heads ?? []).find((h) => /paper/i.test(h.name));
  const structAmt = (classId: string, headId?: string) => Number((structures ?? []).find((x) => x.class_id === classId && x.fee_head_id === headId)?.amount_paisa ?? 0);
  // Preview estimate before anything is written: monthly + paper (+ exam if
  // ticked). Absent fine is counted at generate time from last month.
  let estimate = 0; let missing = 0;
  for (const s of inScope) {
    const cid = classOf.get(s.section_id!)!;
    const monthlyHeads = (structures ?? []).filter((x) => x.class_id === cid && x.monthly && x.fee_head_id !== paperHead?.id);
    const monthly = s.monthly_fee_paisa != null ? Number(s.monthly_fee_paisa)
      : monthlyHeads.reduce((t, x) => t + Number(x.amount_paisa), 0);
    if (!(monthly > 0)) missing++;
    estimate += monthly + structAmt(cid, paperHead?.id) + (sp.exam === "1" ? structAmt(cid, examHead?.id) : 0);
  }
  const families = new Set(inScope.map((s) => s.family_id));
  const already = new Set((existing ?? []).map((e) => e.family_id));
  const alreadyInScope = [...families].filter((f) => already.has(f)).length;
  const discountSettings = await loadDiscountSettings(supabase, me.campus_id);
  const inputCls = "min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]";
  const qs = (extra: Record<string, string>) => `/accounts/generate?${new URLSearchParams({ month, class_id: sp.class_id ?? "", section_id: sp.section_id ?? "", exam: sp.exam ?? "", absent: sp.absent ?? "", ...extra })}`;
  return (
    <>
      <div>
        <div className="text-[13px] font-black uppercase tracking-[0.14em] text-[#F59E0B]">Academics · Fee</div>
        <h1 className="text-[32px] font-black leading-[1.1] text-[#14213D]">Generate Challan</h1>
        <p className="text-base text-[#475569]">Preview pehle dekho, phir generate karo. Ek family ka ek month mein ek hi challan banta hai, duplicate kabhi nahi.</p>
      </div>
      <FeeFlowNav current="generate" />
      <FeeMoreLinks />
      {sp.error && <div className="rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.made && <div className="rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.made} challans completed{sp.repaired ? ` (${sp.repaired} unfinished finished)` : ""}.{sp.nofee ? ` ${sp.nofee} families have no fee set, no challan made for them.` : ""} <Link className="underline" href={`/print/challans?month=${month}`} target="_blank">Print challans</Link></div>}
      <form method="get" className="grid gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm md:grid-cols-4">
        <label className="text-[15px] font-extrabold text-[#14213D]">Month<input className={inputCls} type="month" name="month" defaultValue={month} /></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Class
          <select className={inputCls} name="class_id" defaultValue={sp.class_id ?? ""}><option value="">All classes</option>{(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Section
          <select className={inputCls} name="section_id" defaultValue={sp.section_id ?? ""}><option value="">All sections</option>{(sections ?? []).filter((s) => !sp.class_id || s.class_id === sp.class_id).map((s) => <option key={s.id} value={s.id}>{(classes ?? []).find((c) => c.id === s.class_id)?.name}-{s.name}</option>)}</select></label>
        <button type="submit" className="self-end inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#2563EB] px-5 text-[16px] font-black text-white">Show Preview</button>
        <label className="flex items-center gap-2 text-[15px] font-extrabold"><input type="checkbox" name="exam" value="1" defaultChecked={sp.exam === "1"} className="h-6 w-6" /> Add Exam Fee</label>
        <label className="flex items-center gap-2 text-[15px] font-extrabold"><input type="checkbox" name="absent" value="1" defaultChecked={sp.absent === "1"} className="h-6 w-6" /> Add Absent Fine (last month)</label>
      </form>
      <section className="rounded-2xl border-2 border-[#F59E0B] bg-[#FFFBEB] p-4">
        <h2 className="text-[19px] font-black text-[#14213D]">Preview — {month}</h2>
        <div className="mt-2 grid gap-2 text-[16px] font-extrabold text-[#14213D] md:grid-cols-2">
          <div>Students in scope: {inScope.length}</div>
          <div>Families (challans): {families.size}</div>
          <div>Already have this month challan: {alreadyInScope} families (skipped)</div>
          <div style={{ color: missing ? "#DC2626" : undefined }}>Fee missing: {missing} students</div>
          <div>Estimated total (before discounts{sp.absent === "1" ? " and absent fine" : ""}): {rupees(estimate)}</div>
          <div>Sibling discount: {ruleText(discountSettings.siblingRule)}</div>
        </div>
        {missing > 0 && <p className="mt-2 text-[15px] font-bold text-[#DC2626]">Pehle <Link className="underline" href="/accounts/charges">Fee Charges</Link> ya Children&apos;s fees mein in bachon ki fee set karo, warna in ka challan nahi banega.</p>}
      </section>
      <form action={generateChallans} className="grid gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm md:grid-cols-3">
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="class_id" value={sp.class_id ?? ""} />
        <input type="hidden" name="section_id" value={sp.section_id ?? ""} />
        <input type="hidden" name="return_to" value="/accounts/generate" />
        {sp.exam === "1" && <input type="hidden" name="include_exam" value="on" />}
        {sp.absent === "1" && <input type="hidden" name="include_absent" value="on" />}
        <label className="text-[15px] font-extrabold text-[#14213D]">Last date<input className={inputCls} type="date" name="due_on" defaultValue={`${month}-10`} required /></label>
        <label className="text-[15px] font-extrabold text-[#14213D]">Sibling discount
          <span className="flex gap-2">
            <select className={inputCls} name="sibling_mode" defaultValue={discountSettings.siblingRule.mode}><option value="percent">Percent %</option><option value="fixed">Fixed Rs</option></select>
            <input className={inputCls} type="number" name="sibling_amount" min={0} step="0.5" defaultValue={discountSettings.siblingRule.mode === "fixed" ? Math.round(discountSettings.siblingRule.fixedPaisa / 100) : discountSettings.siblingRule.percent} />
          </span></label>
        <button type="submit" className="self-end inline-flex min-h-[56px] items-center justify-center rounded-xl bg-[#7C3AED] px-6 text-[17px] font-black text-white">Generate Challans</button>
        <p className="text-[14px] font-bold text-[#64748B] md:col-span-3">Paid ya bana hua challan edit nahi hota. Dobara press karne se duplicate nahi banta, sirf reh gaye families complete hote hain. <Link className="underline" href={qs({})}>Preview refresh</Link></p>
      </form>
    </>
  );
}
