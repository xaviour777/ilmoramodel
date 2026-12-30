import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Discount rules for the whole school (Shahid, 2026-12-30). One order, everywhere
// (Discounts screen preview, monthly challans, fee-desk challan, first challan):
//   1. Base monthly fee per child. A custom (need-based) fee IS the base and is
//      final: no sibling or family percent is taken off it again.
//   2. Sibling discount percent, second enrolled child onwards in admission
//      order. Percent = the family override when set, else the school default.
//   3. Family discount percent, taken off what is left after the sibling
//      discount, for the non-custom children only.
// Once-a-year heads (admission, annual fund) never get a percent discount.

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

export type DiscountSettings = {
  ready: boolean; // false until migration 20261230000002 has run
  siblingPercent: number;
  bands: Record<Band, number>;
};

export async function loadDiscountSettings(supabase: Supabase, campusId: string): Promise<DiscountSettings> {
  const fallback: DiscountSettings = { ready: false, siblingPercent: 0, bands: { ...DEFAULT_BAND_PAISA } };
  const { data, error } = await supabase.from("campus_settings")
    .select("sibling_discount_percent, fee_band_low_paisa, fee_band_mid_paisa, fee_band_high_paisa")
    .eq("campus_id", campusId).maybeSingle();
  if (error) return fallback;
  if (!data) return { ...fallback, ready: true };
  return {
    ready: true,
    siblingPercent: Number(data.sibling_discount_percent) || 0,
    bands: {
      low: Number(data.fee_band_low_paisa) || DEFAULT_BAND_PAISA.low,
      mid: Number(data.fee_band_mid_paisa) || DEFAULT_BAND_PAISA.mid,
      high: Number(data.fee_band_high_paisa) || DEFAULT_BAND_PAISA.high,
    },
  };
}

export type FamilyDiscount = { siblingPercent: number | null; familyPercent: number; reason: string | null };

// Per-family overrides. Empty map before the migration has run, so challan
// making keeps working exactly as before until the SQL is applied.
export async function loadFamilyDiscounts(supabase: Supabase, familyIds?: string[]) {
  const out = new Map<string, FamilyDiscount>();
  let q = supabase.from("families")
    .select("id, sibling_discount_percent, family_discount_percent, discount_reason");
  if (familyIds) {
    if (!familyIds.length) return out;
    q = q.in("id", familyIds);
  }
  const { data, error } = await q;
  if (error) return out;
  for (const f of data ?? []) {
    const sib = f.sibling_discount_percent == null ? null : Number(f.sibling_discount_percent);
    const fam = Number(f.family_discount_percent) || 0;
    if (sib != null || fam > 0)
      out.set(f.id as string, { siblingPercent: sib, familyPercent: fam, reason: (f.discount_reason as string) ?? null });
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
export function familyMath(children: ChildFee[], siblingPercent: number, familyPercent: number): ChildResult[] {
  const sib = Math.min(100, Math.max(0, siblingPercent || 0));
  const fam = Math.min(100, Math.max(0, familyPercent || 0));
  return children.map((c, idx) => {
    if (c.custom || c.basePaisa <= 0)
      return { ...c, siblingOffPaisa: 0, familyOffPaisa: 0, finalPaisa: Math.max(0, c.basePaisa) };
    const siblingOffPaisa = idx > 0 ? Math.round(c.basePaisa * sib / 100) : 0;
    const familyOffPaisa = Math.round((c.basePaisa - siblingOffPaisa) * fam / 100);
    return { ...c, siblingOffPaisa, familyOffPaisa, finalPaisa: c.basePaisa - siblingOffPaisa - familyOffPaisa };
  });
}

export const siblingPercentFor = (fam: FamilyDiscount | undefined, schoolDefault: number) =>
  fam?.siblingPercent ?? schoolDefault;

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
