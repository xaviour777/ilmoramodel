import type { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { familyMath, loadDiscountSettings, loadFamilyDiscounts, percentRule, ruleLabel, siblingRuleFor } from "@/lib/discounts";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type DbError = { message: string; code?: string } | null;

// <campus initials>-<YYMM>, e.g. "MSG-2611"; the running number goes after it.
export function challanTag(campusName: string, month: string) {
  const prefix = campusName.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && !/campus/i.test(w)).map((w) => w[0]!.toUpperCase()).join("").slice(0, 3) || "CH";
  return `${prefix}-${month.slice(2, 4)}${month.slice(5, 7)}`;
}

export const isUniqueConflict = (e: DbError) =>
  !!e && (e.code === "23505" || /duplicate key|unique constraint/i.test(e.message));

// Next challan number for a tag, from the highest number already used with it.
// This read alone can race another office screen doing the same thing, so every
// insert below retries on the unique (campus_id, challan_no) conflict and
// recomputes — the database constraint, not this read, is what keeps numbers unique.
export async function nextChallanNo(supabase: Supabase, tag: string) {
  let max = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("invoices").select("challan_no")
      .like("challan_no", `${tag}-%`).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) max = Math.max(max, Number(String(r.challan_no).split("-").pop()) || 0);
    if ((data ?? []).length < 1000) break;
  }
  return `${tag}-${String(max + 1).padStart(4, "0")}`;
}

// Insert one invoice, retrying with a fresh number if another screen took the
// number first. If the family already has this month's challan (unique
// family_id + billing_month), returns { existing: true } so the caller can
// fetch and, if it has no lines yet, finish it instead of duplicating it.
export async function insertInvoice(
  supabase: Supabase,
  row: { campus_id: string; family_id: string; billing_month: string; due_on: string },
  tag: string,
): Promise<{ id?: string; existing?: boolean; error?: string }> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const challan_no = await nextChallanNo(supabase, tag);
    const { data, error } = await supabase.from("invoices")
      .insert({ ...row, challan_no }).select("id").single();
    if (!error && data) return { id: data.id as string };
    if (isUniqueConflict(error) && /challan_no/.test(error!.message)) continue; // number taken: take the next one
    if (isUniqueConflict(error) && /family_id|billing_month/.test(error!.message)) return { existing: true };
    return { error: error?.message ?? "Could not make the challan." };
  }
  return { error: "Challan numbers kept colliding with another screen. Press again." };
}

async function invoiceForMonth(supabase: Supabase, familyId: string, billing: string) {
  const { data } = await supabase.from("invoices").select("id, challan_no")
    .eq("family_id", familyId).eq("billing_month", billing).maybeSingle();
  return data as { id: string; challan_no: string } | null;
}

async function invoiceHasLines(supabase: Supabase, invoiceId: string, studentId?: string) {
  let q = supabase.from("invoice_lines").select("id").eq("invoice_id", invoiceId).limit(1);
  if (studentId) q = q.eq("student_id", studentId);
  const { data } = await q;
  return (data ?? []).length > 0;
}

// A newly admitted child's first challan: this month's fee for their class plus the once-only heads
// (admission fee, annual fund). If the family already has this month's challan, the lines are added to it.
// Safe to call again for the same child: if their lines are already on the challan, nothing is added twice.
// If an earlier try made the challan but its lines failed, calling again finishes it.
export async function firstChallan(supabase: Supabase, me: { campus_id: string; campus_name: string },
  p: { familyId: string; studentId: string; studentName: string; sectionId: string }) {
  const today = todayPK();
  const month = today.slice(0, 7);
  const billing = `${month}-01`;
  const [{ data: sec }, { data: heads }, existing] = await Promise.all([
    supabase.from("sections").select("class_id").eq("id", p.sectionId).single(),
    supabase.from("fee_heads").select("id, name"),
    invoiceForMonth(supabase, p.familyId, billing),
  ]);
  const { data: structures } = await supabase.from("fee_structures").select("fee_head_id, amount_paisa, monthly").eq("class_id", sec?.class_id ?? "");
  if (!structures?.length) return { error: "No fee is set for this class yet (Fees → Fees and challans), so no challan was made." };
  let invoiceId = existing?.id;
  if (invoiceId && await invoiceHasLines(supabase, invoiceId, p.studentId)) return { invoiceId };
  if (!invoiceId) {
    const due = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
    const made = await insertInvoice(supabase,
      { campus_id: me.campus_id, family_id: p.familyId, billing_month: billing, due_on: due },
      challanTag(me.campus_name, month));
    if (made.error) return { error: made.error };
    invoiceId = made.id ?? (await invoiceForMonth(supabase, p.familyId, billing))?.id;
    if (!invoiceId) return { error: "Could not make the challan." };
    // another screen made it first and already put this child's lines on it
    if (made.existing && await invoiceHasLines(supabase, invoiceId, p.studentId)) return { invoiceId };
  }
  const name = new Map((heads ?? []).map((h) => [h.id, h.name]));
  const firstLines = structures.map((s) => ({
    campus_id: me.campus_id, invoice_id: invoiceId as string, student_id: p.studentId, fee_head_id: s.fee_head_id as string | null,
    description: `${name.get(s.fee_head_id)}, ${p.studentName}`, amount_paisa: Number(s.amount_paisa),
  }));
  // Same discount order as monthly challans, on the monthly heads only. Before
  // migration 20261230000002 this quietly adds nothing, as before.
  try {
    const [settings, famMap, sibs] = await Promise.all([
      loadDiscountSettings(supabase, me.campus_id),
      loadFamilyDiscounts(supabase, [p.familyId]),
      supabase.from("students").select("id, admitted_on, monthly_fee_paisa, custom_fee")
        .eq("family_id", p.familyId).eq("status", "enrolled").order("admitted_on").order("id"),
    ]);
    const fam = famMap.get(p.familyId);
    const monthlyBase = structures
      .filter((x) => (x as { monthly?: boolean }).monthly)
      .reduce((t, x) => t + Number(x.amount_paisa), 0);
    const rows = (sibs.data ?? []).map((k) => ({
      id: k.id as string,
      basePaisa: k.id === p.studentId ? monthlyBase : Number(k.monthly_fee_paisa) || 0,
      custom: !!(k as { custom_fee?: boolean }).custom_fee,
    }));
    const sibRule = siblingRuleFor(fam, settings.siblingRule);
    const famRule = fam?.familyRule ?? percentRule(0);
    const mine = familyMath(rows, sibRule, famRule)
      .find((r) => r.id === p.studentId);
    if (mine && mine.siblingOffPaisa > 0)
      firstLines.push({ campus_id: me.campus_id, invoice_id: invoiceId as string, student_id: p.studentId, fee_head_id: null, description: `${ruleLabel("Sibling", sibRule)}, ${p.studentName}`, amount_paisa: -mine.siblingOffPaisa });
    if (mine && mine.familyOffPaisa > 0)
      firstLines.push({ campus_id: me.campus_id, invoice_id: invoiceId as string, student_id: p.studentId, fee_head_id: null, description: `${ruleLabel("Family", famRule)}, ${p.studentName}`, amount_paisa: -mine.familyOffPaisa });
  } catch { /* discounts not switched on yet */ }
  const { error } = await supabase.from("invoice_lines").insert(firstLines);
  return { error: error?.message, invoiceId };
}

// This month's fee for one family, worked out from each child's own monthly fee (or the
// class's monthly heads when the child has none). Used by the fee desk when the office
// takes money before any challan was made for the month.
// Children are ordered by admission date, then id, so the list is the same on every screen.
export async function monthFeeLines(supabase: Supabase, familyId: string) {
  // custom_fee arrives with migration 20261230000002; retry without it before then.
  let kidsRes = await supabase.from("students").select("id, full_name, section_id, monthly_fee_paisa, admitted_on, custom_fee, sections(class_id, name, classes(name))")
    .eq("family_id", familyId).eq("status", "enrolled").order("admitted_on").order("id");
  if (kidsRes.error)
    kidsRes = await supabase.from("students").select("id, full_name, section_id, monthly_fee_paisa, admitted_on, sections(class_id, name, classes(name))")
      .eq("family_id", familyId).eq("status", "enrolled").order("admitted_on").order("id") as typeof kidsRes;
  const kids = kidsRes.data;
  type K = { id: string; full_name: string; section_id: string | null; monthly_fee_paisa: number | null; custom_fee?: boolean; sections: { class_id: string; name: string; classes: { name: string } } | null };
  const list = (kids ?? []) as unknown as K[];
  const classIds = [...new Set(list.map((k) => k.sections?.class_id).filter(Boolean))] as string[];
  const [{ data: structures }, { data: heads }] = classIds.length
    ? await Promise.all([
        supabase.from("fee_structures").select("class_id, fee_head_id, amount_paisa, monthly").in("class_id", classIds).eq("monthly", true),
        supabase.from("fee_heads").select("id, name"),
      ])
    : [{ data: [] }, { data: [] }];
  const headName = new Map((heads ?? []).map((h) => [h.id, h.name as string]));
  const lines: { student_id: string; fee_head_id: string | null; description: string; amount_paisa: number; child: string }[] = [];
  // Discounts in the same order as monthly challans (lib/discounts). The
  // campus comes from the family row; before the migration this adds nothing.
  const { data: famRow } = await supabase.from("families").select("campus_id").eq("id", familyId).maybeSingle();
  const [settings, famMap] = await Promise.all([
    loadDiscountSettings(supabase, (famRow?.campus_id as string) ?? ""),
    loadFamilyDiscounts(supabase, [familyId]),
  ]);
  const fam = famMap.get(familyId);
  const math = familyMath(list.map((k) => ({
    id: k.id,
    basePaisa: k.monthly_fee_paisa != null ? Number(k.monthly_fee_paisa)
      : (structures ?? []).filter((x) => x.class_id === k.sections?.class_id).reduce((t, x) => t + Number(x.amount_paisa), 0),
    custom: !!k.custom_fee,
  })), siblingRuleFor(fam, settings.siblingRule), fam?.familyRule ?? percentRule(0));
  list.forEach((k, idx) => {
    const child = `${k.full_name}${k.sections ? ` (${k.sections.classes.name}-${k.sections.name})` : ""}`;
    if (k.monthly_fee_paisa != null) {
      if (Number(k.monthly_fee_paisa) > 0) lines.push({ student_id: k.id, fee_head_id: null, description: `Monthly fee, ${k.full_name}`, amount_paisa: Number(k.monthly_fee_paisa), child });
    } else {
      for (const s of (structures ?? []).filter((x) => x.class_id === k.sections?.class_id)) {
        lines.push({ student_id: k.id, fee_head_id: s.fee_head_id, description: `${headName.get(s.fee_head_id) ?? "Fee"}, ${k.full_name}`, amount_paisa: Number(s.amount_paisa), child });
      }
    }
    const r = math[idx];
    if (r.siblingOffPaisa > 0)
      lines.push({ student_id: k.id, fee_head_id: null, description: `${ruleLabel("Sibling", siblingRuleFor(fam, settings.siblingRule))}, ${k.full_name}`, amount_paisa: -r.siblingOffPaisa, child });
    if (r.familyOffPaisa > 0)
      lines.push({ student_id: k.id, fee_head_id: null, description: `${ruleLabel("Family", fam?.familyRule ?? percentRule(0))}, ${k.full_name}`, amount_paisa: -r.familyOffPaisa, child });
  });
  return lines;
}

// Makes this month's challan for one family if it has none yet; returns its id (or null when no fee is set).
// If the challan exists but has no lines (an earlier try stopped halfway), it is finished here
// instead of being treated as done — a challan without charges must never look complete.
export async function ensureMonthChallan(supabase: Supabase, me: { campus_id: string; campus_name: string }, familyId: string) {
  const today = todayPK();
  const month = today.slice(0, 7);
  const billing = `${month}-01`;
  const mine = await invoiceForMonth(supabase, familyId, billing);
  if (mine && await invoiceHasLines(supabase, mine.id)) return { invoiceId: mine.id };
  const lines = await monthFeeLines(supabase, familyId);
  if (!lines.length) return { invoiceId: mine?.id ?? null };
  let invoiceId = mine?.id;
  if (!invoiceId) {
    const made = await insertInvoice(supabase,
      { campus_id: me.campus_id, family_id: familyId, billing_month: billing, due_on: `${month}-10` },
      challanTag(me.campus_name, month));
    if (made.error) return { invoiceId: null, error: made.error };
    invoiceId = made.id ?? (await invoiceForMonth(supabase, familyId, billing))?.id;
    if (!invoiceId) return { invoiceId: null, error: "Could not make this month's challan." };
    if (made.existing && await invoiceHasLines(supabase, invoiceId)) return { invoiceId };
  }
  const { error: e2 } = await supabase.from("invoice_lines").insert(lines.map((l) => ({
    campus_id: me.campus_id, invoice_id: invoiceId, student_id: l.student_id, fee_head_id: l.fee_head_id, description: l.description, amount_paisa: l.amount_paisa,
  })));
  return { invoiceId, error: e2?.message };
}
