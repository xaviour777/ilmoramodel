import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Discount rules for the whole school (Shahid, 2026-12-30). One order, everywhere
// (Discounts screen preview, monthly challans, fee-desk challan, first challan):
//   1. Base monthly fee per child. A custom (need-based) fee IS the base and is
//      final: no sibling or family percent is taken off it again.
//   2. Sibling discount, second enrolled child onwards in admission order:
//      either a percent, or a fixed Rs amount off each extra child. The rule
//      is the family override when set, else the school default.
//   3. Family discount on what is left after the sibling discount, for the
//      non-custom children only: either a percent, or a fixed Rs amount off
//      the family total each month (shared across the children in admission
//      order, never more than they owe, so a challan never goes negative).
// Once-a-year heads (admission, annual fund) never get a discount.

export type Band = "low" | "mid" | "high";
export const BAND_LABEL: Record<Band, string> = {
  low: "Play to Class 4",
  mid: "Class 5 to 8",
  high: "Pre-9 and Matric",
};
export const DEFAULT_BAND_PAISA: Record<Band, number> = {
  low: 1800_00,
  mid: 2100_00,
  high: 2500_00,
};

// Which fee band a class falls in, from its name. Null = not covered by the
// three bands (Class 11, 12, college): those fees are left untouched.
export function bandForClass(name: string, level?: string | null): Band | null {
  const n = ` ${name.toLowerCase().replace(/[-_/]/g, " ")} `;
  if (/(play|nursery|prep|kg|montessori|reception|kindergarten)/.test(n)) return "low";
  if (/\bpre\s*9\b/.test(n)) return "high";
  if (/\bmatric\b/.test(n) && !/\b(11|12)\b/.test(n)) return "high";
  const num = n.match(/\b(\d{1,2})\b/);
  if (num) {
    const g = Number(num[1]);
    if (g >= 1 && g <= 4) return "low";
    if (g >= 5 && g <= 8) return "mid";
    if (g === 9 || g === 10) return "high";
    return null;
  }
  if (level === "pre") return "low";
  if (level === "matric") return "high";
  return null;
}

export type DiscountMode = "percent" | "fixed";
export type DiscountRule = { mode: DiscountMode; percent: number; fixedPaisa: number };
export const percentRule = (percent: number): DiscountRule => ({ mode: "percent", percent: percent || 0, fixedPaisa: 0 });
export const fixedRule = (fixedPaisa: number): DiscountRule => ({ mode: "fixed", percent: 0, fixedPaisa: fixedPaisa || 0 });
export const ruleActive = (r: DiscountRule | null | undefined) =>
  !!r && (r.mode === "fixed" ? r.fixedPaisa > 0 : r.percent > 0);
const rsLabel = (paisa: number) => `Rs ${Math.round(paisa / 100).toLocaleString("en-PK")}`;
// Challan line label, for example "Family discount 20%" or "Family discount Rs 500".
export const ruleLabel = (kind: "Sibling" | "Family", r: DiscountRule) =>
  r.mode === "fixed" ? `${kind} discount ${rsLabel(r.fixedPaisa)}` : `${kind} discount ${r.percent}%`;
export const ruleText = (r: DiscountRule | null | undefined) =>
  !r ? "none" : r.mode === "fixed" ? `${rsLabel(r.fixedPaisa)} fixed` : `${r.percent}%`;

export type DiscountSettings = {
  ready: boolean; // false until migration 20261230000002 has run
  fixedReady: boolean; // false until migration 20261230000010 has run
  siblingPercent: number;
  siblingRule: DiscountRule;
  bands: Record<Band, number>;
};

export async function loadDiscountSettings(supabase: Supabase, campusId: string): Promise<DiscountSettings> {
  const fallback: DiscountSettings = {
    ready: false, fixedReady: false, siblingPercent: 0, siblingRule: percentRule(0),
    bands: { ...DEFAULT_BAND_PAISA },
  };
  const bandsOf = (data: Record<string, unknown>) => ({
    low: Number(data.fee_band_low_paisa) || DEFAULT_BAND_PAISA.low,
    mid: Number(data.fee_band_mid_paisa) || DEFAULT_BAND_PAISA.mid,
    high: Number(data.fee_band_high_paisa) || DEFAULT_BAND_PAISA.high,
  });
  // Fixed-amount columns arrive with migration 20261230000010; before it runs,
  // retry with the percent columns so percent discounts keep working.
  const ext = await supabase.from("campus_settings")
    .select("sibling_discount_percent, sibling_discount_mode, sibling_discount_fixed_paisa, fee_band_low_paisa, fee_band_mid_paisa, fee_band_high_paisa")
    .eq("campus_id", campusId).maybeSingle();
  if (!ext.error) {
    if (!ext.data) return { ...fallback, ready: true, fixedReady: true };
    const d = ext.data as Record<string, unknown>;
    const percent = Number(d.sibling_discount_percent) || 0;
    return {
      ready: true, fixedReady: true, siblingPercent: percent,
      siblingRule: d.sibling_discount_mode === "fixed"
        ? fixedRule(Number(d.sibling_discount_fixed_paisa) || 0) : percentRule(percent),
      bands: bandsOf(d),
    };
  }
  const { data, error } = await supabase.from("campus_settings")
    .select("sibling_discount_percent, fee_band_low_paisa, fee_band_mid_paisa, fee_band_high_paisa")
    .eq("campus_id", campusId).maybeSingle();
  if (error) return fallback;
  if (!data) return { ...fallback, ready: true };
  const percent = Number(data.sibling_discount_percent) || 0;
  return { ready: true, fixedReady: false, siblingPercent: percent, siblingRule: percentRule(percent), bands: bandsOf(data) };
}

export type FamilyDiscount = {
  siblingRule: DiscountRule | null; // null = school default
  familyRule: DiscountRule;
  reason: string | null;
};

// Per-family overrides. Empty map before the migration has run, so challan
// making keeps working exactly as before until the SQL is applied.
export async function loadFamilyDiscounts(supabase: Supabase, familyIds?: string[]) {
  const out = new Map<string, FamilyDiscount>();
  if (familyIds && !familyIds.length) return out;
  const run = (cols: string) => {
    let q = supabase.from("families").select(cols);
    if (familyIds) q = q.in("id", familyIds);
    return q;
  };
  let res = await run("id, sibling_discount_percent, sibling_discount_mode, sibling_discount_fixed_paisa, family_discount_percent, family_discount_mode, family_discount_fixed_paisa, discount_reason");
  if (res.error)
    res = await run("id, sibling_discount_percent, family_discount_percent, discount_reason");
  if (res.error) return out;
  for (const raw of res.data ?? []) {
    const f = raw as unknown as Record<string, unknown>;
    const sibPercent = f.sibling_discount_percent == null ? null : Number(f.sibling_discount_percent);
    const siblingRule: DiscountRule | null =
      f.sibling_discount_mode === "fixed" ? fixedRule(Number(f.sibling_discount_fixed_paisa) || 0)
      : f.sibling_discount_mode === "percent" ? percentRule(sibPercent ?? 0)
      : sibPercent == null ? null : percentRule(sibPercent);
    const familyRule: DiscountRule = f.family_discount_mode === "fixed"
      ? fixedRule(Number(f.family_discount_fixed_paisa) || 0)
      : percentRule(Number(f.family_discount_percent) || 0);
    if (siblingRule != null || ruleActive(familyRule))
      out.set(f.id as string, { siblingRule, familyRule, reason: (f.discount_reason as string) ?? null });
  }
  return out;
}

export type ChildFee = {
  id: string;
  basePaisa: number; // monthly base before any percent discount
  custom: boolean;
};

export type ChildResult = ChildFee & {
  siblingOffPaisa: number;
  familyOffPaisa: number;
  finalPaisa: number;
};

// Children must already be in admission order (first child pays full base).
// A fixed sibling amount comes off each extra child, capped at that child
// fee. A fixed family amount comes off the family total for the month,
// shared across the non-custom children in admission order and capped at
// what is left after the sibling discount. Nothing ever goes negative and
// a custom fee is never discounted again.
export function familyMath(children: ChildFee[], sibling: DiscountRule, family: DiscountRule): ChildResult[] {
  const sibPercent = Math.min(100, Math.max(0, sibling.percent || 0));
  const famPercent = Math.min(100, Math.max(0, family.percent || 0));
  const rows = children.map((c, idx) => {
    if (c.custom || c.basePaisa <= 0)
      return { ...c, siblingOffPaisa: 0, familyOffPaisa: 0, finalPaisa: Math.max(0, c.basePaisa) };
    const siblingOffPaisa = idx === 0 ? 0
      : sibling.mode === "fixed" ? Math.min(Math.max(0, sibling.fixedPaisa), c.basePaisa)
      : Math.round(c.basePaisa * sibPercent / 100);
    const left = c.basePaisa - siblingOffPaisa;
    const familyOffPaisa = family.mode === "fixed" ? 0 : Math.round(left * famPercent / 100);
    return { ...c, siblingOffPaisa, familyOffPaisa, finalPaisa: left - familyOffPaisa };
  });
  if (family.mode === "fixed") {
    let remaining = Math.max(0, family.fixedPaisa);
    for (const r of rows) {
      if (remaining <= 0) break;
      if (r.custom || r.finalPaisa <= 0) continue;
      const off = Math.min(remaining, r.finalPaisa);
      r.familyOffPaisa = off;
      r.finalPaisa -= off;
      remaining -= off;
    }
  }
  return rows;
}

export const siblingRuleFor = (fam: FamilyDiscount | undefined, schoolDefault: DiscountRule) =>
  fam?.siblingRule ?? schoolDefault;

// Audit trail: who changed which discount. Quietly skipped before the
// migration has run (the Discounts screen blocks saving until then anyway).
export async function auditDiscount(supabase: Supabase,
  me: { id: string; campus_id: string; full_name: string },
  action: string, detail: string, familyId?: string | null, studentId?: string | null) {
  await supabase.from("fee_discount_audit").insert({
    campus_id: me.campus_id, actor_id: me.id, actor_name: me.full_name,
    action, detail: detail.slice(0, 1000), family_id: familyId ?? null, student_id: studentId ?? null,
  });
}
