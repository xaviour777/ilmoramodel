import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { allRows } from "@/lib/outbox";
import { rupees } from "@/lib/format";
import { saveChildFees } from "../money-actions";
import { BAND_LABEL, bandForClass, loadDiscountSettings, type Band } from "@/lib/discounts";
import { applyFeeBands } from "../discount-actions";

type Search = { class?: string; saved?: string; error?: string };
type Kid = { id: string; full_name: string; father_name: string | null; roll_no: string | null; monthly_fee_paisa: number | null; section_id: string; sections: { name: string; class_id: string } };

// Each child's monthly fee, typed for a whole class on one screen (the school has no fixed class fee).
// Teachers can still set it child by child in My class → Students; both write the same field.
export default async function ChildFees({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();

  const [{ data: classes }, all] = await Promise.all([
    supabase.from("classes").select("id, name, level").eq("campus_id", me.campus_id).order("sort").order("name"),
    allRows<{ id: string; monthly_fee_paisa: number | null; sections: { class_id: string } }>((a, b) =>
      supabase.from("students").select("id, monthly_fee_paisa, sections!inner(class_id)").eq("status", "enrolled").eq("campus_id", me.campus_id)
        .order("id").range(a, b) as unknown as PromiseLike<{ data: { id: string; monthly_fee_paisa: number | null; sections: { class_id: string } }[] | null; error: { message: string } | null }>),
  ]);
  // per class: children, and how many have a fee
  const count = new Map<string, { n: number; set: number }>();
  for (const s of all) {
    const c = count.get(s.sections.class_id) ?? { n: 0, set: 0 };
    c.n++; if (s.monthly_fee_paisa != null && Number(s.monthly_fee_paisa) > 0) c.set++;
    count.set(s.sections.class_id, c);
  }
  const missing = all.filter((s) => !(Number(s.monthly_fee_paisa) > 0)).length;
  const withKids = (classes ?? []).filter((c) => count.get(c.id)?.n);
  const firstMissing = withKids.find((c) => { const x = count.get(c.id)!; return x.set < x.n; });
  const cls = (classes ?? []).find((c) => c.id === sp.class) ?? firstMissing ?? withKids[0];

  const kids = cls
    ? await allRows<Kid>((a, b) => supabase.from("students").select("id, full_name, father_name, roll_no, monthly_fee_paisa, section_id, sections!inner(name, class_id)")
        .eq("status", "enrolled").eq("sections.class_id", cls.id).order("section_id").order("full_name").order("id").range(a, b) as unknown as PromiseLike<{ data: Kid[] | null; error: { message: string } | null }>)
    : [];
  kids.sort((a, b) => a.sections.name.localeCompare(b.sections.name) || a.full_name.localeCompare(b.full_name));
  const total = kids.reduce((t, k) => t + (Number(k.monthly_fee_paisa) || 0), 0);

  // The three fee categories at the top (Shahid, 2026-12-30): Play to 4th,
  // 5th to 8th, Pre 9th + Matric. One Apply per category sets every child in
  // it, custom-flagged children keep their agreed fee.
  const settings = await loadDiscountSettings(supabase, me.campus_id);
  const classBand = new Map<string, Band | null>((classes ?? []).map((c) => [c.id, bandForClass(c.name, c.level)]));
  const customIds = new Set<string>();
  if (settings.ready) {
    const rows = await allRows<{ id: string }>((a, b) =>
      supabase.from("students").select("id").eq("status", "enrolled").eq("campus_id", me.campus_id).eq("custom_fee", true)
        .order("id").range(a, b) as unknown as PromiseLike<{ data: { id: string }[] | null; error: { message: string } | null }>).catch(() => []);
    for (const r of rows) customIds.add(r.id);
  }
  type AllKid = { id: string; monthly_fee_paisa: number | null; sections: { class_id: string } };
  const allKids = all as unknown as AllKid[];
  const categories = (["low", "mid", "high"] as Band[]).map((band) => {
    const inBand = allKids.filter((k) => classBand.get(k.sections.class_id) === band);
    const amount = settings.bands[band];
    const changed = inBand.filter((k) => !customIds.has(k.id) && Number(k.monthly_fee_paisa ?? -1) !== amount).length;
    const kept = inBand.filter((k) => customIds.has(k.id)).length;
    const noFee = inBand.filter((k) => !(Number(k.monthly_fee_paisa) > 0)).length;
    const beforeTotal = inBand.reduce((t, k) => t + (Number(k.monthly_fee_paisa) || 0), 0);
    const afterTotal = inBand.reduce((t, k) => t + (customIds.has(k.id) ? Number(k.monthly_fee_paisa) || 0 : amount), 0);
    const classNames = (classes ?? []).filter((c) => classBand.get(c.id) === band && count.get(c.id)?.n).map((c) => c.name);
    return { band, amount, n: inBand.length, changed, kept, noFee, beforeTotal, afterTotal, classNames };
  });
  const bandColour: Record<Band, string> = { low: "#2563EB", mid: "#16A34A", high: "#7C3AED" };
  const canApply = me.role !== "accountant" || me.is_owner;

  return (
    <>
      <div>
        <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#2563EB] pl-3">Children&apos;s fees</h1>
      </div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{/^\d+$/.test(sp.saved) ? (sp.saved === "0" ? "Nothing changed." : `Saved for ${sp.saved} child${sp.saved === "1" ? "" : "ren"}.`) : sp.saved}</div>}
      {!settings.ready && (
        <div className="rounded-2xl border-4 border-[#DC2626] bg-white p-4 text-[17px] font-bold text-[#14213D]">
          Fee categories are not switched on yet. Run 20261230000002_discounts.sql in Supabase, then refresh. Apply buttons stay off until then.
        </div>
      )}

      {/* Only the three fee categories at the top. Class detail is below. */}
      <div className="grid w-full gap-4 md:grid-cols-3">
        {categories.map((c) => (
          <section key={c.band} className="rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-sm" style={{ borderTop: `10px solid ${bandColour[c.band]}` }}>
            <h2 className="text-[24px] font-black leading-tight text-[#14213D]">{BAND_LABEL[c.band]}</h2>
            <p className="muted text-[15px] font-bold">{c.classNames.join(", ") || "No class in this category yet"}</p>
            <form action={applyFeeBands} className="flex flex-col gap-3">
              <input type="hidden" name="band" value={c.band} />
              <input type="hidden" name="return_to" value="child-fees" />
              <label className="field text-[15px] font-extrabold text-[#14213D]">Monthly fee for every child (Rs)
                <input className="input min-h-[60px] w-full rounded-2xl border-2 px-3 text-[30px] font-black text-[#14213D]"
                  style={{ borderColor: bandColour[c.band] }}
                  name={`band_${c.band}`} inputMode="numeric" defaultValue={Math.round(c.amount / 100)} />
              </label>
              <div className="grid grid-cols-2 gap-2 text-[16px] font-bold text-[#14213D]">
                <div className="rounded-xl bg-[#F1F5F9] p-3">Children<br /><span className="text-[26px] font-black">{c.n}</span></div>
                <div className="rounded-xl bg-[#F1F5F9] p-3">No fee yet<br /><span className="text-[26px] font-black" style={{ color: c.noFee ? "#DC2626" : "#16A34A" }}>{c.noFee}</span></div>
                <div className="rounded-xl bg-[#F1F5F9] p-3">Will change<br /><span className="text-[26px] font-black">{c.changed}</span></div>
                <div className="rounded-xl bg-[#F1F5F9] p-3">Custom fees kept<br /><span className="text-[26px] font-black">{c.kept}</span></div>
              </div>
              <p className="text-[17px] font-extrabold text-[#14213D]">
                Monthly total {rupees(c.beforeTotal)} now, {rupees(c.afterTotal)} after Apply.
              </p>
              <p className="muted text-[15px]">Apply sets every child in this category, including a child now on a lower fee. Custom fees stay as agreed.</p>
              {canApply ? (
                <>
                  <label className="flex items-center gap-3 text-[16px] font-extrabold text-[#14213D]">
                    <input type="checkbox" name="confirm" className="h-7 w-7" required />
                    Yes, apply to all {c.n} children
                  </label>
                  <button className="inline-flex min-h-[60px] items-center justify-center rounded-2xl px-5 text-[20px] font-black text-white"
                    style={{ background: bandColour[c.band] }} type="submit" disabled={!settings.ready || c.n === 0}>
                    Apply {rupees(c.amount)} to all
                  </button>
                </>
              ) : (
                <p className="muted text-[15px]">Only the principal or owner can apply a category fee.</p>
              )}
            </form>
          </section>
        ))}
      </div>

      <FeesTabs current="childfees" salaries={me.role === "accountant"} compact />
      <p className="font-extrabold text-[17px]">{missing === 0 ? "Every child has a fee." : `${missing} of ${all.length} children have no fee yet. Apply the three categories above, no need to go class by class.`}</p>
      <p className="muted text-[16px]">Class detail below is only for checking one class or setting one child fee by hand. Sibling percent, family percent and custom fees are in Discounts.</p>

      <div className="flex flex-wrap gap-2">
        {withKids.map((c) => {
          const x = count.get(c.id)!;
          return (
            <Link key={c.id} href={`/accounts/child-fees?class=${c.id}`} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${c.id === cls?.id ? "pill-blue" : x.set < x.n ? "pill-orange" : "pill-green"}`}>
              {c.name} · {x.set}/{x.n}
            </Link>
          );
        })}
      </div>

      {!cls && <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#2563EB] shadow-sm"><p className="muted">No children yet. Class teachers add them in My class → Students.</p></section>}
      {cls && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#7C3AED] shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{cls.name} · {kids.length} child{kids.length === 1 ? "" : "ren"}</h2>
            <span className="muted text-[15px]">Total a month {rupees(total)}</span>
          </div>
          <form action={saveChildFees} className="flex flex-col gap-3">
            <input type="hidden" name="class_id" value={cls.id} />
            <label className="field text-[15px] font-extrabold text-[#14213D] max-w-sm">Same fee for every empty box (Rs)
              <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="fill_all" inputMode="numeric" placeholder="e.g. 2500" />
            </label>
            <div className="overflow-x-auto">
              <table className="tbl w-full text-[15px]">
                <thead><tr><th>Child</th><th>Section</th><th className="w-40">Monthly fee (Rs)</th></tr></thead>
                <tbody>
                  {kids.map((k) => {
                    const fee = k.monthly_fee_paisa == null ? "" : String(Math.round(Number(k.monthly_fee_paisa) / 100));
                    return (
                      <tr key={k.id}>
                        <td>
                          <div className="font-bold">{k.full_name}</div>
                          <div className="muted text-[14px]">{k.father_name ? `s/o ${k.father_name}` : ""}{k.roll_no ? ` · #${k.roll_no}` : ""}</div>
                        </td>
                        <td>{k.sections.name}</td>
                        <td>
                          <input type="hidden" name={`was_${k.id}`} value={k.monthly_fee_paisa == null ? "" : String(Number(k.monthly_fee_paisa))} />
                          <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-10 py-1 text-right tabular-nums" name={`fee_${k.id}`} inputMode="numeric" placeholder="0"
                            defaultValue={fee} aria-label={`Monthly fee for ${k.full_name}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="muted text-[14px]">Write 0 for a child who pays nothing. Then make the month&apos;s challans in Fees and challans.</span>
              <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Save fees</button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
