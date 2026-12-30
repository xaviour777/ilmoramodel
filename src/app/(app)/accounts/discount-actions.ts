"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import {
  auditDiscount, bandForClass, familyMath, fixedRule, loadDiscountSettings, percentRule,
  ruleActive, ruleText, type Band, type DiscountRule,
} from "@/lib/discounts";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const office = () => requireRole("accountant", "principal", "owner");
let returnTo = "/accounts/discounts";
const back = (error?: string, ok?: string): never => {
  if (error) redirect(`${returnTo}?error=${encodeURIComponent(error)}`);
  revalidatePath("/accounts/discounts");
  revalidatePath("/accounts/child-fees");
  revalidatePath("/accounts");
  redirect(`${returnTo}?saved=${encodeURIComponent(ok ?? "Saved.")}`);
};
const rs = (paisa: number) => `Rs ${Math.round(paisa / 100).toLocaleString("en-PK")}`;

function percent(f: FormData, k: string, label: string): number | null {
  const raw = str(f, k);
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) back(`${label} must be between 0 and 100 percent. Nothing was saved.`);
  return Math.round(n * 100) / 100;
}
function rupeesField(f: FormData, k: string, label: string): number {
  const raw = str(f, k).replace(/[, ]/g, "");
  const n = Number(raw);
  if (raw === "" || !Number.isFinite(n) || n < 0 || n > 1_000_000 || Math.round(n) !== n)
    back(`${label} must be a whole number of rupees. Nothing was saved.`);
  return n * 100;
}

// One discount choice from the form: percent, or a fixed Rs amount.
// Empty amount means no discount of this kind.
function ruleField(f: FormData, modeKey: string, amountKey: string, label: string): DiscountRule {
  const mode = str(f, modeKey) === "fixed" ? "fixed" : "percent";
  if (mode === "fixed") {
    const raw = str(f, amountKey).replace(/[, ]/g, "");
    if (raw === "") return fixedRule(0);
    return fixedRule(rupeesField(f, amountKey, label));
  }
  return percentRule(percent(f, amountKey, label) ?? 0);
}
function fixedOrStop(fixedReady: boolean, rules: (DiscountRule | null)[]) {
  if (!fixedReady && rules.some((r) => r?.mode === "fixed" && ruleActive(r)))
    back("Fixed amount discounts are not switched on yet. Run migration 20261230000010_fixed_discounts.sql in Supabase first, then come back. Nothing was saved. Percent discounts still work.");
}

async function readyOrStop(supabase: Awaited<ReturnType<typeof createClient>>, campusId: string) {
  const s = await loadDiscountSettings(supabase, campusId);
  if (!s.ready)
    back("Discounts are not switched on yet. Run migration 20261230000002_discounts.sql in Supabase first, then come back. Nothing was saved.");
  return s;
}

// ---------- Class fee bands: apply to every child in the band ----------
// Overwrites existing fees (for example Rs 1,500 becomes Rs 1,800), except
// children with a custom need-based fee, who keep theirs unless the office
// explicitly ticks the overwrite box. Principal or owner only.
export async function applyFeeBands(f: FormData) {
  returnTo = str(f, "return_to") === "child-fees" ? "/accounts/child-fees" : "/accounts/discounts";
  const me = await office();
  if (me.role === "accountant" && !me.is_owner)
    back("Only the principal or owner can change the fee for every child. Nothing was saved.");
  if (f.get("confirm") !== "on")
    back("Tick the confirm box after reading the preview, then press Apply. Nothing was saved.");
  const supabase = await createClient();
  const settings = await readyOrStop(supabase, me.campus_id);
  // One category card sends only its own amount; the other bands keep their
  // saved amounts and their children are not touched.
  const onlyBand = str(f, "band");
  const bands: Record<Band, number> = {
    low: onlyBand && onlyBand !== "low" ? settings.bands.low : rupeesField(f, "band_low", "Play to Class 4 fee"),
    mid: onlyBand && onlyBand !== "mid" ? settings.bands.mid : rupeesField(f, "band_mid", "Class 5 to 8 fee"),
    high: onlyBand && onlyBand !== "high" ? settings.bands.high : rupeesField(f, "band_high", "Pre-9 and Matric fee"),
  };
  const overwriteCustom = f.get("overwrite_custom") === "on";

  const [{ data: classes }, { data: sections }] = await Promise.all([
    supabase.from("classes").select("id, name, level").eq("campus_id", me.campus_id),
    supabase.from("sections").select("id, class_id").eq("campus_id", me.campus_id),
  ]);
  const sectionsByBand: Record<Band, string[]> = { low: [], mid: [], high: [] };
  const classBand = new Map<string, Band | null>();
  for (const c of classes ?? []) {
    const override = str(f, `class_band_${c.id}`);
    const band = override === "skip" ? null
      : override === "low" || override === "mid" || override === "high" ? override
      : bandForClass(c.name, c.level);
    classBand.set(c.id, band);
  }
  for (const s of sections ?? []) {
    const band = classBand.get(s.class_id);
    if (band) sectionsByBand[band].push(s.id);
  }

  let changed = 0;
  let preserved = 0;
  for (const band of (onlyBand ? [onlyBand as Band] : ["low", "mid", "high"] as Band[])) {
    const secIds = sectionsByBand[band];
    if (!secIds.length) continue;
    if (!overwriteCustom) {
      const { count } = await supabase.from("students").select("id", { count: "exact", head: true })
        .eq("campus_id", me.campus_id).eq("status", "enrolled").eq("custom_fee", true).in("section_id", secIds);
      preserved += count ?? 0;
    }
    // two updates per band: children with no fee yet, and children on a
    // different fee. Children already on the band amount are not touched.
    for (const mode of ["null", "different"] as const) {
      let q = supabase.from("students").update({
        monthly_fee_paisa: bands[band],
        monthly_fee_set_by: me.id,
        monthly_fee_set_at: new Date().toISOString(),
        ...(overwriteCustom ? { custom_fee: false, custom_fee_reason: null } : {}),
      }).eq("campus_id", me.campus_id).eq("status", "enrolled").in("section_id", secIds);
      if (!overwriteCustom) q = q.eq("custom_fee", false);
      q = mode === "null" ? q.is("monthly_fee_paisa", null) : q.neq("monthly_fee_paisa", bands[band]);
      const { data, error } = await q.select("id");
      if (error) back(`Fees were partly saved, then stopped: ${error.message} Press Apply again to finish. Children already done stay done.`);
      changed += (data ?? []).length;
    }
  }

  const { error: setError } = await supabase.from("campus_settings").upsert({
    campus_id: me.campus_id,
    fee_band_low_paisa: bands.low, fee_band_mid_paisa: bands.mid, fee_band_high_paisa: bands.high,
  }, { onConflict: "campus_id" });
  if (setError) back(`Children fees were saved, but the band amounts could not be remembered: ${setError.message}`);

  await auditDiscount(supabase, me, "apply_bands",
    `Class fees applied by ${me.full_name}: Play-Class 4 ${rs(bands.low)}, Class 5-8 ${rs(bands.mid)}, Pre-9/Matric ${rs(bands.high)}. ` +
    `${changed} children changed, ${preserved} custom fees kept${overwriteCustom ? ", custom fees overwritten by explicit tick" : ""}.`);
  back(undefined,
    `Done. ${changed} children now on the class fee. ${preserved} custom fees kept as they were. Make the month challans from Challans.`);
}

// ---------- School sibling discount: percent or fixed Rs per extra child ----------
export async function saveSiblingDefault(f: FormData) {
  const me = await office();
  if (me.role === "accountant" && !me.is_owner)
    back("Only the principal or owner can change the school sibling discount. Nothing was saved.");
  const supabase = await createClient();
  const before = await readyOrStop(supabase, me.campus_id);
  const next = ruleField(f, "sibling_mode", "sibling_amount", "Sibling discount");
  fixedOrStop(before.fixedReady, [next]);
  const row: Record<string, unknown> = { campus_id: me.campus_id, sibling_discount_percent: next.percent };
  if (before.fixedReady) {
    row.sibling_discount_mode = next.mode;
    row.sibling_discount_fixed_paisa = next.fixedPaisa;
  }
  const { error } = await supabase.from("campus_settings").upsert(row, { onConflict: "campus_id" });
  if (error) back(error.message);
  await auditDiscount(supabase, me, "sibling_default",
    `School sibling discount changed by ${me.full_name}: ${ruleText(before.siblingRule)} to ${ruleText(next)} (second child onwards; family overrides unchanged).`);
  back(undefined, next.mode === "fixed"
    ? `School sibling discount is now ${rs(next.fixedPaisa)} off each extra child.`
    : `School sibling discount is now ${next.percent}% for the second child onwards.`);
}

// ---------- One family: custom sibling rule + family rule ----------
// Each rule is a percent or a fixed Rs amount. Sibling fixed comes off each
// extra child; family fixed comes off the family total each month. Reason is
// required. An accountant (Admin) can give up to half; above half the
// principal or owner must save it, the same limit as a custom fee.
export async function saveFamilyDiscount(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const settings = await readyOrStop(supabase, me.campus_id);
  const familyId = str(f, "family_id");
  const siblingChoice = str(f, "sibling_mode"); // school | percent | fixed
  const sibling: DiscountRule | null = siblingChoice === "school" || siblingChoice === ""
    ? null : ruleField(f, "sibling_mode", "sibling_amount", "Sibling discount for this family");
  const family = ruleField(f, "family_mode", "family_amount", "Family discount");
  const reason = str(f, "reason").slice(0, 300) || null;
  if ((ruleActive(sibling) || ruleActive(family)) && !reason)
    back("Write the reason for this family discount, so anyone can see why later. Nothing was saved.");
  fixedOrStop(settings.fixedReady, [sibling, family]);

  const { data: fam } = await supabase.from("families")
    .select("id, name")
    .eq("id", familyId).eq("campus_id", me.campus_id).maybeSingle();
  if (!fam) back("That family was not found in this campus. Nothing was saved.");

  if (me.role === "accountant" && !me.is_owner) {
    const { data: kids } = await supabase.from("students")
      .select("id, monthly_fee_paisa, custom_fee, admitted_on")
      .eq("family_id", familyId).eq("campus_id", me.campus_id).eq("status", "enrolled")
      .order("admitted_on").order("id");
    const rows = (kids ?? []).map((k) => ({
      id: k.id as string, basePaisa: Number(k.monthly_fee_paisa) || 0,
      custom: !!(k as { custom_fee?: boolean }).custom_fee,
    }));
    const sibRule = sibling ?? settings.siblingRule;
    const math = familyMath(rows, sibRule, family);
    const baseTotal = rows.filter((r) => !r.custom).reduce((t, r) => t + r.basePaisa, 0);
    const offTotal = math.reduce((t, r) => t + r.siblingOffPaisa + r.familyOffPaisa, 0);
    if (baseTotal > 0 && offTotal * 2 > baseTotal)
      back("An Admin can give a discount up to half the family monthly fee. Above half the principal or owner must save it. Nothing was saved.");
  }

  const row: Record<string, unknown> = {
    sibling_discount_percent: sibling && sibling.mode === "percent" ? sibling.percent : null,
    family_discount_percent: family.percent,
    discount_reason: reason,
    discount_set_by: me.id,
    discount_set_at: new Date().toISOString(),
  };
  if (settings.fixedReady) {
    row.sibling_discount_mode = sibling ? sibling.mode : null;
    row.sibling_discount_fixed_paisa = sibling ? sibling.fixedPaisa : null;
    row.family_discount_mode = family.mode;
    row.family_discount_fixed_paisa = family.fixedPaisa;
  }
  const { error } = await supabase.from("families").update(row)
    .eq("id", familyId).eq("campus_id", me.campus_id);
  if (error) back(error.message);
  await auditDiscount(supabase, me, "family_discount",
    `${fam!.name}: sibling ${sibling ? ruleText(sibling) : "school default"}, family discount ${ruleText(family)}. ` +
    `Reason: ${reason ?? "none"}. Set by ${me.full_name}.`,
    familyId);
  back(undefined, `Saved for ${fam!.name}. It applies from the next challans you make.`);
}

// ---------- One child: custom need-based fee ----------
// The custom fee is final for that child: no percent discount on top.
// An accountant may set it down to half the class band fee. Below half, the
// owner must approve first (existing approvals flow, kind concession); the
// principal and owner can set any amount directly.
export async function saveCustomFee(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const settings = await readyOrStop(supabase, me.campus_id);
  const studentId = str(f, "student_id");
  const clear = f.get("clear") === "on";
  const reason = str(f, "reason").slice(0, 300) || null;

  const { data: kid } = await supabase.from("students")
    .select("id, full_name, family_id, monthly_fee_paisa, custom_fee, sections(class_id, classes(name, level))")
    .eq("id", studentId).eq("campus_id", me.campus_id).maybeSingle();
  if (!kid) back("That child was not found in this campus. Nothing was saved.");
  const sec = kid!.sections as unknown as { classes: { name: string; level: string | null } } | null;
  const band = sec ? bandForClass(sec.classes.name, sec.classes.level) : null;
  const bandFee = band ? settings.bands[band] : null;

  if (clear) {
    const { error } = await supabase.from("students")
      .update({ custom_fee: false, custom_fee_reason: null, monthly_fee_paisa: bandFee })
      .eq("id", studentId).eq("campus_id", me.campus_id);
    if (error) back(error.message);
    await auditDiscount(supabase, me, "custom_fee_cleared",
      `${kid!.full_name}: custom fee removed by ${me.full_name}, back to ${bandFee ? `the class fee ${rs(bandFee)}` : "no set fee"}.`,
      kid!.family_id, studentId);
    back(undefined, `${kid!.full_name} is back on the normal class fee.`);
  }

  const amount = rupeesField(f, "amount", "Custom fee");
  if (!reason) back("Write the reason for this custom fee, so anyone can see why later. Nothing was saved.");

  const belowHalf = bandFee != null && amount * 2 < bandFee;
  if (belowHalf && me.role === "accountant" && !me.is_owner) {
    const saving = (bandFee as number) - amount;
    const marker = `student:${studentId} custom_fee_paisa:${amount}`;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data: approved } = await supabase.from("approvals").select("id, decided_at")
      .eq("kind", "concession").eq("status", "approved").ilike("detail", `%${marker}%`)
      .gte("decided_at", since).order("decided_at", { ascending: false }).limit(1);
    let allowed = false;
    if ((approved ?? []).length) {
      const { data: used } = await supabase.from("fee_discount_audit").select("id")
        .eq("student_id", studentId).eq("action", "custom_fee")
        .gt("created_at", approved![0].decided_at).limit(1);
      allowed = !(used ?? []).length;
    }
    if (!allowed) {
      const { data: pending } = await supabase.from("approvals").select("id")
        .eq("kind", "concession").eq("status", "pending").ilike("detail", `%${marker}%`).limit(1);
      if (!(pending ?? []).length) {
        const { error } = await supabase.from("approvals").insert({
          campus_id: me.campus_id, kind: "concession",
          title: `Custom fee ${rs(amount)} for ${kid!.full_name} (class fee ${rs(bandFee as number)})`.slice(0, 200),
          detail: [
            `Custom need-based fee asked by ${me.full_name}.`,
            `Reason: ${reason}`,
            `family:${kid!.family_id}`,
            marker,
          ].join("\n"),
          amount_paisa: saving, monthly: true,
        });
        if (error) back(`This custom fee needs the owner approval, and the request could not be sent (${error.message}). Nothing was saved.`);
      }
      back(`A custom fee of ${rs(amount)} is less than half the class fee ${rs(bandFee as number)}, so it has been sent to the owner for approval (Owner, Approvals). Nothing was saved yet. Once the owner approves, save it again.`);
    }
  }

  const { error } = await supabase.from("students").update({
    monthly_fee_paisa: amount, custom_fee: true, custom_fee_reason: reason,
    monthly_fee_set_by: me.id, monthly_fee_set_at: new Date().toISOString(),
  }).eq("id", studentId).eq("campus_id", me.campus_id);
  if (error) back(error.message);
  await auditDiscount(supabase, me, "custom_fee",
    `${kid!.full_name}: custom fee ${kid!.monthly_fee_paisa == null ? "none" : rs(Number(kid!.monthly_fee_paisa))} to ${rs(amount)}` +
    `${bandFee ? ` (class fee ${rs(bandFee)})` : ""}. Reason: ${reason}. Set by ${me.full_name}.`,
    kid!.family_id, studentId);
  back(undefined, `Custom fee ${rs(amount)} saved for ${kid!.full_name}. No percent discount will be taken off it.`);
}

