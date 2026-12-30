import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { rupees } from "@/lib/format";
import {
  BAND_LABEL, bandForClass, familyMath, fixedRule, loadDiscountSettings, loadFamilyDiscounts,
  percentRule, ruleText, siblingRuleFor, type Band, type DiscountRule,
} from "@/lib/discounts";
import { applyFeeBands, saveCustomFee, saveFamilyDiscount, saveSiblingDefault } from "../discount-actions";

export const maxDuration = 60;

type Search = {
  saved?: string; error?: string; q?: string;
  low?: string; mid?: string; high?: string; overwrite?: string; sib?: string; sib_mode?: string;
};
type Kid = {
  id: string; full_name: string; family_id: string; section_id: string | null;
  monthly_fee_paisa: number | null; admitted_on: string;
  custom_fee?: boolean; custom_fee_reason?: string | null;
};

const inputCls = "input min-h-[52px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[18px] font-bold text-[#14213D]";
const labelCls = "field text-[15px] font-extrabold text-[#14213D]";
const cardCls = "card bg-white rounded-2xl border border-[#E2E8F0] shadow-sm";
const btnCls = "btn inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-5 text-[17px] font-black";
const ghostCls = "btn-ghost inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[16px] font-extrabold text-[#14213D]";

export default async function DiscountsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const settings = await loadDiscountSettings(supabase, me.campus_id);
  const canPolicy = me.role !== "accountant" || me.is_owner;

  const [{ data: classes }, { data: sections }, { data: structures }, { data: families }] = await Promise.all([
    supabase.from("classes").select("id, name, level, sort").eq("campus_id", me.campus_id).order("sort").order("name"),
    supabase.from("sections").select("id, name, class_id").eq("campus_id", me.campus_id),
    supabase.from("fee_structures").select("class_id, amount_paisa, monthly"),
    supabase.from("families").select("id, name, phone").eq("campus_id", me.campus_id).order("name").limit(3000),
  ]);

  // Enrolled children, with the custom-fee flag when the migration has run.
  async function loadKids(): Promise<Kid[]> {
    const out: Kid[] = [];
    for (let from = 0; ; from += 1000) {
      const cols = settings.ready
        ? "id, full_name, family_id, section_id, monthly_fee_paisa, admitted_on, custom_fee, custom_fee_reason"
        : "id, full_name, family_id, section_id, monthly_fee_paisa, admitted_on";
      const { data, error } = await supabase.from("students").select(cols)
        .eq("campus_id", me.campus_id).eq("status", "enrolled")
        .order("admitted_on").order("id").range(from, from + 999);
      if (error) break;
      out.push(...((data ?? []) as unknown as Kid[]));
      if ((data ?? []).length < 1000) break;
    }
    return out;
  }
  const kids = await loadKids();
  const famDiscounts = await loadFamilyDiscounts(supabase);

  const classOfSection = new Map((sections ?? []).map((s) => [s.id, s.class_id as string]));
  const classById = new Map((classes ?? []).map((c) => [c.id, c]));
  const monthlyClassFee = new Map<string, number>();
  for (const s of structures ?? [])
    if (s.monthly) monthlyClassFee.set(s.class_id, (monthlyClassFee.get(s.class_id) ?? 0) + Number(s.amount_paisa));

  const baseOf = (k: Kid) =>
    k.monthly_fee_paisa != null ? Number(k.monthly_fee_paisa)
    : monthlyClassFee.get(classOfSection.get(k.section_id ?? "") ?? "") ?? 0;
  const bandOfKid = (k: Kid): Band | null => {
    const cls = classById.get(classOfSection.get(k.section_id ?? "") ?? "");
    return cls ? bandForClass(cls.name, cls.level) : null;
  };

  const byFamily = new Map<string, Kid[]>();
  for (const k of kids) byFamily.set(k.family_id, [...(byFamily.get(k.family_id) ?? []), k]);
  for (const list of byFamily.values())
    list.sort((a, b) => (a.admitted_on < b.admitted_on ? -1 : a.admitted_on > b.admitted_on ? 1 : a.id < b.id ? -1 : 1));

  // Preview amounts: typed in the preview form, else the saved bands.
  const previewBand = (raw: string | undefined, saved: number) => {
    const n = Number(String(raw ?? "").replace(/[, ]/g, ""));
    return raw && Number.isFinite(n) && n >= 0 ? Math.round(n) * 100 : saved;
  };
  const bands: Record<Band, number> = {
    low: previewBand(sp.low, settings.bands.low),
    mid: previewBand(sp.mid, settings.bands.mid),
    high: previewBand(sp.high, settings.bands.high),
  };
  const overwrite = sp.overwrite === "1";

  // Monthly totals before and after the band preview, discounts included.
  function monthlyTotal(afterBands: boolean, siblingDefault: DiscountRule) {
    let total = 0, changed = 0, preserved = 0, affectedFamilies = 0;
    for (const [familyId, list] of byFamily) {
      const fam = famDiscounts.get(familyId);
      let familyChanged = false;
      const rows = list.map((k) => {
        const band = bandOfKid(k);
        const custom = !!k.custom_fee;
        if (!afterBands || !band) return { id: k.id, basePaisa: baseOf(k), custom };
        if (custom && !overwrite) { preserved++; return { id: k.id, basePaisa: baseOf(k), custom }; }
        if (Number(k.monthly_fee_paisa ?? -1) !== bands[band]) { changed++; familyChanged = true; }
        return { id: k.id, basePaisa: bands[band], custom: false };
      });
      if (familyChanged) affectedFamilies++;
      const math = familyMath(rows, siblingRuleFor(fam, siblingDefault), fam?.familyRule ?? percentRule(0));
      total += math.reduce((t, r) => t + r.finalPaisa, 0);
    }
    return { total, changed, preserved, affectedFamilies };
  }
  const before = monthlyTotal(false, settings.siblingRule);
  const after = monthlyTotal(true, settings.siblingRule);

  // Sibling preview: only families without their own override move.
  const sibPreviewMode = sp.sib_mode === "fixed" ? "fixed" : sp.sib_mode === "percent" ? "percent" : settings.siblingRule.mode;
  const sibPreviewRaw = Number(String(sp.sib ?? "").replace(/[, ]/g, ""));
  const sibPreviewAmount = sp.sib && Number.isFinite(sibPreviewRaw) && sibPreviewRaw >= 0
    && (sibPreviewMode === "fixed" || sibPreviewRaw <= 100)
    ? sibPreviewRaw
    : settings.siblingRule.mode === "fixed" ? Math.round(settings.siblingRule.fixedPaisa / 100) : settings.siblingRule.percent;
  const sibPreview: DiscountRule = sibPreviewMode === "fixed"
    ? fixedRule(Math.round(sibPreviewAmount) * 100) : percentRule(sibPreviewAmount);
  const sibAfter = monthlyTotal(false, sibPreview);
  const multiKidFamilies = [...byFamily.values()].filter((l) => l.length > 1).length;

  const classRows = (classes ?? []).map((c) => {
    const band = bandForClass(c.name, c.level);
    const inClass = kids.filter((k) => classOfSection.get(k.section_id ?? "") === c.id);
    return { cls: c, band, n: inClass.length, custom: inClass.filter((k) => k.custom_fee).length };
  }).filter((r) => r.n > 0);
  const uncovered = classRows.filter((r) => !r.band);

  const q = (sp.q ?? "").trim().toLowerCase();
  const familyRows = (families ?? [])
    .map((f) => ({ fam: f, list: byFamily.get(f.id) ?? [] }))
    .filter((r) => r.list.length > 0)
    .filter((r) => !q || r.fam.name.toLowerCase().includes(q) || (r.fam.phone ?? "").includes(q)
      || r.list.some((k) => k.full_name.toLowerCase().includes(q)))
    .sort((a, b) => {
      const score = (r: typeof a) =>
        (famDiscounts.has(r.fam.id) ? 2 : 0) + (r.list.some((k) => k.custom_fee) ? 2 : 0) + (r.list.length > 1 ? 1 : 0);
      return score(b) - score(a) || a.fam.name.localeCompare(b.fam.name);
    });

  const { data: audit } = settings.ready
    ? await supabase.from("fee_discount_audit").select("actor_name, action, detail, created_at")
        .eq("campus_id", me.campus_id).order("created_at", { ascending: false }).limit(15)
    : { data: [] };

  return (
    <>
      <div className="flex flex-col gap-3">
        <div>
          <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div>
          <h1 className="h1 text-[34px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Discounts and class fees</h1>
          <p className="muted text-[17px] font-semibold">Class fee for every child, sibling discount, family discount, and a custom fee for a poor parent. One clear order, no double discount.</p>
        </div>
        <FeesTabs current="discounts" salaries={me.role === "accountant"} compact />
      </div>

      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[17px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[17px] font-bold text-[#14213D]">{sp.saved}</div>}
      {settings.ready && !settings.fixedReady && (
        <div className="rounded-2xl border-4 border-[#F97316] bg-white p-5 text-[17px] font-bold text-[#14213D]">
          Percent discounts work now. Fixed Rs amount discounts need one SQL file: run <span className="font-black">20261230000010_fixed_discounts.sql</span> in Supabase (SQL editor), then refresh this page.
        </div>
      )}
      {!settings.ready && (
        <div className="rounded-2xl border-4 border-[#DC2626] bg-white p-5 text-[17px] font-bold text-[#14213D]">
          Discounts are not switched on yet. Run <span className="font-black">20261230000002_discounts.sql</span> in Supabase (SQL editor), then refresh this page.
          Until then this screen only previews, nothing can be saved, and challans work exactly as before.
        </div>
      )}

      <section className={`${cardCls} border-t-8 border-t-[#14213D]`}>
        <h2 className="h2 text-[24px] font-black text-[#14213D]">How the money is worked out</h2>
        <ol className="list-decimal pl-6 text-[17px] font-semibold text-[#14213D]">
          <li>Class fee, or the child&apos;s custom fee when one is agreed. A custom fee is final: no discount is taken off it again.</li>
          <li>Sibling discount on the second child onwards: a percent, or a fixed Rs amount off each extra child. First child pays the full class fee.</li>
          <li>Family discount on what is left after the sibling discount: a percent, or a fixed Rs amount off the family total each month. It never takes a challan below zero.</li>
        </ol>
        <p className="muted text-[16px]">Once-a-year heads like admission fee never get a discount. Discounts apply to challans made after you save them; challans already made do not change.</p>
      </section>

      {/* ---------- Class fee bands ---------- */}
      <section className={`${cardCls} border-t-8 border-t-[#2563EB]`}>
        <h2 className="h2 text-[26px] font-black text-[#14213D]">1. Class fee for every child</h2>
        <p className="text-[17px] font-semibold text-[#14213D]">
          Play to Class 4 is Rs 1,800 for <span className="font-black">all</span> children, including a child now on Rs 1,500.
          Children with a custom fee keep theirs, unless you tick the overwrite box.
        </p>
        <form method="get" className="grid gap-3 sm:grid-cols-3">
          {(["low", "mid", "high"] as Band[]).map((band) => (
            <label key={band} className={labelCls}>{BAND_LABEL[band]} (Rs)
              <input className={inputCls} name={band} inputMode="numeric" defaultValue={Math.round(bands[band] / 100)} />
            </label>
          ))}
          <label className="flex items-center gap-3 text-[16px] font-extrabold text-[#14213D] sm:col-span-2">
            <input type="checkbox" name="overwrite" value="1" defaultChecked={overwrite} className="h-7 w-7" />
            Also overwrite custom fees (normally leave this unticked)
          </label>
          <button className={ghostCls} type="submit">Preview first</button>
        </form>

        <div className="grid gap-3 text-[17px] font-bold text-[#14213D] sm:grid-cols-4">
          <div className="rounded-2xl bg-[#2563EB] p-4 text-white">Children who will change<br /><span className="text-[30px] font-black">{after.changed}</span></div>
          <div className="rounded-2xl bg-[#F97316] p-4 text-white">Custom fees kept<br /><span className="text-[30px] font-black">{after.preserved}</span></div>
          <div className="rounded-2xl bg-[#14213D] p-4 text-white">Monthly total now<br /><span className="text-[24px] font-black">{rupees(before.total)}</span></div>
          <div className="rounded-2xl bg-[#16A34A] p-4 text-white">Monthly total after<br /><span className="text-[24px] font-black">{rupees(after.total)}</span></div>
        </div>
        <p className="muted text-[16px]">{after.affectedFamilies} families affected. Totals include sibling and family discounts. {kids.length} enrolled children in this campus.</p>

        <div className="overflow-x-auto">
          <table className="tbl w-full text-[16px]">
            <thead><tr><th>Class</th><th>Band</th><th>Children</th><th>Custom fees</th></tr></thead>
            <tbody>
              {classRows.map((r) => (
                <tr key={r.cls.id}>
                  <td className="font-bold">{r.cls.name}</td>
                  <td>{r.band ? `${BAND_LABEL[r.band]} · ${rupees(bands[r.band])}` : "Not covered, left as it is"}</td>
                  <td>{r.n}</td>
                  <td>{r.custom || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {uncovered.length > 0 && (
          <p className="text-[16px] font-bold text-[#B45309]">
            Not covered by these bands, fees unchanged: {uncovered.map((r) => r.cls.name).join(", ")}.
          </p>
        )}

        {canPolicy ? (
          <form action={applyFeeBands} className="flex flex-col gap-3">
            <input type="hidden" name="band_low" value={Math.round(bands.low / 100)} />
            <input type="hidden" name="band_mid" value={Math.round(bands.mid / 100)} />
            <input type="hidden" name="band_high" value={Math.round(bands.high / 100)} />
            {overwrite && <input type="hidden" name="overwrite_custom" value="on" />}
            <label className="flex items-center gap-3 text-[17px] font-extrabold text-[#14213D]">
              <input type="checkbox" name="confirm" className="h-7 w-7" required />
              Yes, set {after.changed} children to the class fee above{overwrite ? ", including custom fees" : `, keeping ${after.preserved} custom fees`}.
            </label>
            <button className={`${btnCls} self-start`} type="submit" disabled={!settings.ready}>Apply class fees to all</button>
          </form>
        ) : (
          <p className="muted text-[16px]">Only the principal or owner can apply class fees to every child.</p>
        )}
      </section>

      {/* ---------- Sibling default ---------- */}
      <section className={`${cardCls} border-t-8 border-t-[#0F766E]`}>
        <h2 className="h2 text-[26px] font-black text-[#14213D]">2. Sibling discount for the whole school</h2>
        <p className="text-[17px] font-semibold text-[#14213D]">
          Second child onwards, in admission order. First child pays full. Choose a percent, or a fixed Rs amount off each extra child.
          Now saved: <span className="font-black">{ruleText(settings.siblingRule)}{settings.siblingRule.mode === "fixed" ? " off each extra child" : ""}</span>.
          {" "}{multiKidFamilies} families have more than one child here. A family with its own sibling discount below keeps theirs.
        </p>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className={labelCls}>Discount kind
            <select className={`${inputCls} w-52`} name="sib_mode" defaultValue={sibPreviewMode}>
              <option value="percent">Percent %</option>
              <option value="fixed">Fixed amount Rs</option>
            </select>
          </label>
          <label className={labelCls}>{sibPreviewMode === "fixed" ? "Preview Rs per extra child" : "Preview percent"}
            <input className={`${inputCls} w-40`} name="sib" type="number" min={0} step="0.5" defaultValue={sibPreviewAmount} />
          </label>
          <button className={ghostCls} type="submit">Preview</button>
          <p className="text-[17px] font-bold text-[#14213D]">
            Monthly total {rupees(before.total)} now, {rupees(sibAfter.total)} at {ruleText(sibPreview)}.
          </p>
        </form>
        {canPolicy ? (
          <form action={saveSiblingDefault} className="flex flex-wrap items-end gap-3">
            <label className={labelCls}>Discount kind
              <select className={`${inputCls} w-52`} name="sibling_mode" defaultValue={sibPreviewMode}>
                <option value="percent">Percent %</option>
                <option value="fixed">Fixed amount Rs</option>
              </select>
            </label>
            <label className={labelCls}>{sibPreviewMode === "fixed" ? "Save Rs per extra child" : "Save percent"}
              <input className={`${inputCls} w-40`} name="sibling_amount" type="number" min={0} step="0.5" defaultValue={sibPreviewAmount} required />
            </label>
            <button className={btnCls} type="submit" disabled={!settings.ready}>Save sibling discount</button>
          </form>
        ) : (
          <p className="muted text-[16px]">Only the principal or owner can change the school sibling discount.</p>
        )}
        <p className="muted text-[16px]">On the Challans screen the sibling box starts at this saved discount. Typing a different one there changes that one run only, and family overrides still win.</p>
      </section>

      {/* ---------- Families ---------- */}
      <section className={`${cardCls} border-t-8 border-t-[#7C3AED]`}>
        <h2 className="h2 text-[26px] font-black text-[#14213D]">3. One family: sibling discount, family discount, custom fee</h2>
        <p className="text-[17px] font-semibold text-[#14213D]">
          Search a family or child. Each discount can be a percent or a fixed Rs amount.
          Sibling fixed comes off each extra child. Family fixed comes off the family total each month, after the sibling discount.
          A custom fee is the final fee for that one child.
        </p>
        <form method="get" className="flex flex-wrap gap-3">
          <input className={`${inputCls} max-w-md`} name="q" type="search" placeholder="Family name, child name or mobile" defaultValue={sp.q ?? ""} />
          <button className={ghostCls} type="submit">Search</button>
          {q && <Link className={ghostCls} href="/accounts/discounts">Show all</Link>}
        </form>
        <p className="muted text-[16px]">Showing {Math.min(30, familyRows.length)} of {familyRows.length} families. Families with a discount or custom fee come first.</p>

        <div className="flex flex-col gap-4">
          {familyRows.slice(0, 30).map(({ fam, list }) => {
            const fd = famDiscounts.get(fam.id);
            const math = familyMath(
              list.map((k) => ({ id: k.id, basePaisa: baseOf(k), custom: !!k.custom_fee })),
              siblingRuleFor(fd, settings.siblingRule), fd?.familyRule ?? percentRule(0));
            const total = math.reduce((t, r) => t + r.finalPaisa, 0);
            return (
              <article key={fam.id} className="rounded-2xl border-2 border-[#E2E8F0] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[21px] font-black text-[#14213D]">{fam.name}{fam.phone ? ` · ${fam.phone}` : ""}</h3>
                  <span className="text-[18px] font-black text-[#16A34A]">{rupees(total)} a month</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="tbl w-full text-[16px]">
                    <thead><tr><th>Child</th><th>Class</th><th>Base fee</th><th>Sibling off</th><th>Family off</th><th>Pays</th><th>Custom fee (Rs) and reason</th></tr></thead>
                    <tbody>
                      {list.map((k, idx) => {
                        const cls = classById.get(classOfSection.get(k.section_id ?? "") ?? "");
                        const r = math[idx];
                        return (
                          <tr key={k.id}>
                            <td className="font-bold">{k.full_name}
                              {k.custom_fee && <span className="ml-2 rounded-full bg-[#F97316] px-2 py-0.5 text-[13px] font-black text-white">CUSTOM</span>}
                              {k.custom_fee_reason && <div className="muted text-[14px]">{k.custom_fee_reason}</div>}
                            </td>
                            <td>{cls?.name ?? ""}</td>
                            <td>{rupees(r.basePaisa)}</td>
                            <td>{r.siblingOffPaisa ? `-${rupees(r.siblingOffPaisa)}` : ""}</td>
                            <td>{r.familyOffPaisa ? `-${rupees(r.familyOffPaisa)}` : ""}</td>
                            <td className="font-black">{rupees(r.finalPaisa)}</td>
                            <td>
                              <form action={saveCustomFee} className="flex min-w-[340px] flex-wrap items-center gap-2">
                                <input type="hidden" name="student_id" value={k.id} />
                                <input className="input min-h-[48px] w-28 rounded-xl border-2 border-[#CBD5E1] bg-white px-2 text-[16px] font-bold text-[#14213D]"
                                  name="amount" inputMode="numeric" placeholder="e.g. 900"
                                  defaultValue={k.custom_fee && k.monthly_fee_paisa != null ? Math.round(Number(k.monthly_fee_paisa) / 100) : ""} />
                                <input className="input min-h-[48px] w-44 rounded-xl border-2 border-[#CBD5E1] bg-white px-2 text-[16px] font-bold text-[#14213D]"
                                  name="reason" placeholder="Reason, e.g. father ill" defaultValue={k.custom_fee_reason ?? ""} />
                                <button className="btn-ghost inline-flex min-h-[48px] items-center rounded-xl border-2 border-[#F97316] bg-white px-3 text-[15px] font-black text-[#9A3412]" type="submit" disabled={!settings.ready}>Save custom</button>
                                {k.custom_fee && (
                                  <label className="flex items-center gap-1 text-[14px] font-extrabold text-[#14213D]">
                                    <input type="checkbox" name="clear" className="h-6 w-6" /> Remove custom
                                  </label>
                                )}
                              </form>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <form action={saveFamilyDiscount} className="mt-3 flex flex-wrap items-end gap-3">
                  <input type="hidden" name="family_id" value={fam.id} />
                  <label className={labelCls}>Sibling discount for this family
                    <select className={`${inputCls} w-56`} name="sibling_mode" defaultValue={fd?.siblingRule ? fd.siblingRule.mode : "school"}>
                      <option value="school">School default ({ruleText(settings.siblingRule)})</option>
                      <option value="percent">Percent %</option>
                      <option value="fixed">Fixed Rs per extra child</option>
                    </select>
                  </label>
                  <label className={labelCls}>Sibling amount
                    <input className={`${inputCls} w-36`} name="sibling_amount" type="number" min={0} step="0.5"
                      placeholder="e.g. 20 or 500"
                      defaultValue={fd?.siblingRule ? (fd.siblingRule.mode === "fixed" ? Math.round(fd.siblingRule.fixedPaisa / 100) : fd.siblingRule.percent) : ""} />
                  </label>
                  <label className={labelCls}>Family discount
                    <select className={`${inputCls} w-56`} name="family_mode" defaultValue={fd?.familyRule.mode ?? "percent"}>
                      <option value="percent">Percent %</option>
                      <option value="fixed">Fixed Rs per month</option>
                    </select>
                  </label>
                  <label className={labelCls}>Family amount
                    <input className={`${inputCls} w-36`} name="family_amount" type="number" min={0} step="0.5"
                      placeholder="e.g. 20 or 500"
                      defaultValue={fd ? (fd.familyRule.mode === "fixed" ? Math.round(fd.familyRule.fixedPaisa / 100) : fd.familyRule.percent) : 0} />
                  </label>
                  <label className={`${labelCls} min-w-[240px] flex-1`}>Reason
                    <input className={inputCls} name="reason" placeholder="e.g. poor family, three children" defaultValue={fd?.reason ?? ""} />
                  </label>
                  <button className={btnCls} type="submit" disabled={!settings.ready}>Save family discount</button>
                </form>
              </article>
            );
          })}
          {familyRows.length === 0 && <p className="muted text-[17px]">No family matches that search.</p>}
        </div>
        <p className="muted text-[16px]">
          An Admin can save a discount up to half the family monthly fee, and a custom fee down to half the class fee.
          Above half, the principal or owner saves it, or the owner approves first in Owner, Approvals.
        </p>
      </section>

      {/* ---------- Audit ---------- */}
      <section className={`${cardCls} border-t-8 border-t-[#475569]`}>
        <h2 className="h2 text-[24px] font-black text-[#14213D]">Recent changes</h2>
        {(audit ?? []).length === 0 && <p className="muted text-[16px]">No discount changes recorded yet.</p>}
        <ul className="flex flex-col gap-2 text-[16px] font-semibold text-[#14213D]">
          {(audit ?? []).map((a, i) => (
            <li key={i} className="rounded-xl border border-[#E2E8F0] p-3">
              <span className="font-black">{new Date(a.created_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })}</span>
              {" · "}{a.detail}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
