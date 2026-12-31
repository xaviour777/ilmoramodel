import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeeFlowNav, FeeMoreLinks } from "@/components/fee-flow-nav";
import { saveFeeCharges } from "../actions";
import { FEE_CHARGES } from "@/lib/fee-charges";
const HINTS: Record<string,string> = { monthly: "Play-Class 4 Rs.1,800 · Class 5-8 Rs.2,100 · Pre 9/Matric Rs.2,500", paper: "Every month, amount Admin sets", exam: "Added only when Generate Challan ticks Exam Fee", absent: "Rs per absent day, last month days counted" };

export default async function FeeChargesPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: classes }, { data: heads }, { data: structures }] = await Promise.all([
    supabase.from("classes").select("id, name").order("sort"),
    supabase.from("fee_heads").select("id, name, priority").order("priority"),
    supabase.from("fee_structures").select("class_id, fee_head_id, amount_paisa, monthly"),
  ]);
  const headFor = (match: RegExp) => (heads ?? []).find((h) => match.test(h.name));
  const amount = (classId: string, headId?: string) => {
    const s = (structures ?? []).find((x) => x.class_id === classId && x.fee_head_id === headId);
    return s ? Math.round(Number(s.amount_paisa) / 100) : "";
  };
  const inputCls = "min-h-[48px] w-28 rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]";
  return (
    <>
      <div>
        <div className="text-[13px] font-black uppercase tracking-[0.14em] text-[#F59E0B]">Academics · Fee</div>
        <h1 className="text-[32px] font-black leading-[1.1] text-[#14213D]">Fee Charges</h1>
        <p className="text-base text-[#475569]">Har charge editable hai. Amount Admin set karega, system khud koi amount nahi banata.</p>
      </div>
      <FeeFlowNav current="charges" />
      <FeeMoreLinks />
      {sp.error && <div className="rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Fee charges saved. New challans will use these amounts; old challans do not change.</div>}
      <form action={saveFeeCharges} className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          {FEE_CHARGES.map((c) => (
            <div key={c.kind} className="rounded-2xl border-2 border-[#E2E8F0] p-3">
              <div className="text-[17px] font-black text-[#14213D]">{c.label}{c.kind === "absent" ? " (per day)" : ""}</div>
              <div className="text-[13px] font-bold text-[#64748B]">{HINTS[c.kind]}</div>
              <label className="mt-2 block text-[14px] font-extrabold text-[#14213D]">Same for all classes (Rs)
                <input className={`${inputCls} mt-1 w-full`} name={`all:${c.kind}`} inputMode="numeric" placeholder="Leave empty for class-wise" />
              </label>
            </div>
          ))}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead><tr className="text-left">
              <th className="p-2">Class</th>
              {FEE_CHARGES.map((c) => <th key={c.kind} className="p-2">{c.label}{c.kind === "absent" ? " / day" : ""} (Rs)</th>)}
            </tr></thead>
            <tbody>
              {(classes ?? []).map((cls) => (
                <tr key={cls.id} className="border-t border-[#E2E8F0]">
                  <td className="whitespace-nowrap p-2 font-extrabold text-[#14213D]">{cls.name}</td>
                  {FEE_CHARGES.map((c) => (
                    <td key={c.kind} className="p-2">
                      <input className={inputCls} name={`charge:${cls.id}:${c.kind}`} inputMode="numeric"
                        defaultValue={amount(cls.id, headFor(c.match)?.id)} aria-label={`${c.label} for ${cls.name}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[14px] font-bold text-[#64748B]">Empty box = that class does not pay that charge. A child with a custom fee keeps the custom monthly fee; Paper Fund, Exam Fee and Absent Fine still apply.</p>
        <button type="submit" className="mt-3 inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#2563EB] px-6 text-[17px] font-black text-white">Save Fee Charges</button>
      </form>
    </>
  );
}
