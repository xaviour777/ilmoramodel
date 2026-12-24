"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { todayPK } from "@/lib/format";
import { CALL_RESULT, EXPENSE_MODES, STANDARD_EXPENSE_CATEGORIES } from "@/lib/expense-categories";
import { cashForDay } from "@/lib/day-close";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const paisa = (f: FormData, k: string) => Math.max(0, Math.round(Number(str(f, k).replace(/,/g, "")) * 100) || 0);
const office = () => requireRole("accountant", "principal", "owner");
const go = (path: string, error?: string, ok?: string): never => {
  const sep = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path}${sep}error=${encodeURIComponent(error)}`);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${ok ? `${sep}saved=${ok}` : ""}`);
};

// ---------- Day close ----------
export async function closeDay(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const date = str(f, "date") || todayPK();
  // a cashier closes their own day; the principal can close anyone's
  const cashier = me.role === "accountant" ? me.id : str(f, "cashier_id") || me.id;
  const back = `/accounts/day-close?date=${date}&cashier=${cashier}`;
  if (!str(f, "counted")) go(back, "Count the cash in the drawer and write the total.");
  const c = await cashForDay(supabase, date, cashier);
  const counted = paisa(f, "counted");
  const { error } = await supabase.from("day_closes").upsert({
    campus_id: me.campus_id, date, cashier_id: cashier, cash_received_paisa: c.cash, cash_spent_paisa: c.cashSpent,
    jazzcash_paisa: c.jazzcash, easypaisa_paisa: c.easypaisa, counted_paisa: counted, deposited_paisa: paisa(f, "deposited"),
    deposit_ref: str(f, "deposit_ref") || null, difference_paisa: counted - c.expected, note: str(f, "note") || null,
    closed_by: me.id, closed_at: new Date().toISOString(),
  }, { onConflict: "campus_id,date,cashier_id" });
  go(back, error?.message, "closed");
}

// ---------- Defaulter calls ----------
export async function logCall(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const result = CALL_RESULT[str(f, "result")] ? str(f, "result") : null;
  const back = `/accounts/calls${str(f, "view") ? `?view=${str(f, "view")}` : ""}`;
  if (!result) go(back, "Choose what happened on the call.");
  if (result === "promised" && !str(f, "promise_on")) go(back, "Write the date they promised to pay.");
  const { error } = await supabase.from("fee_calls").insert({
    campus_id: me.campus_id, family_id: str(f, "family_id"), result,
    promise_on: result === "promised" ? str(f, "promise_on") : null,
    promise_paisa: result === "promised" ? paisa(f, "promise_amount") || null : null,
    note: str(f, "note") || null, called_by: me.id,
  });
  go(back, error?.message, "call");
}

// ---------- Expenses ----------
export async function addExpense(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const back = `/accounts/expenses${str(f, "month") ? `?month=${str(f, "month")}` : ""}`;
  const amount = paisa(f, "amount");
  if (!amount) go(back, "Write the amount.");
  if (!str(f, "category_id")) go(back, "Choose a category.");
  const mode = EXPENSE_MODES[str(f, "mode")] ? str(f, "mode") : "cash";
  // voucher numbers run per month: EV-2611-0001
  const day = str(f, "spent_on") || todayPK();
  const tag = `EV-${day.slice(2, 4)}${day.slice(5, 7)}-`;
  const { data: last } = await supabase.from("expenses").select("voucher_no").like("voucher_no", `${tag}%`).order("voucher_no", { ascending: false }).limit(1);
  const n = (Number(last?.[0]?.voucher_no?.slice(tag.length)) || 0) + 1;
  const { error } = await supabase.from("expenses").insert({
    campus_id: me.campus_id, category_id: str(f, "category_id"), spent_on: day, amount_paisa: amount,
    paid_to: str(f, "paid_to") || null, mode, reference: str(f, "reference") || null, note: str(f, "note") || null,
    voucher_no: `${tag}${String(n).padStart(4, "0")}`, created_by: me.id,
  });
  go(back, error?.message, "expense");
}

export async function voidExpense(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const back = `/accounts/expenses${str(f, "month") ? `?month=${str(f, "month")}` : ""}`;
  if (!str(f, "reason")) go(back, "Write why this expense is being voided.");
  const { error } = await supabase.from("expenses").update({ voided: true, void_reason: str(f, "reason"), voided_by: me.id }).eq("id", str(f, "expense_id"));
  go(back, error?.message, "voided");
}

export async function addStandardCategories() {
  const me = await office();
  const supabase = await createClient();
  const { data: have } = await supabase.from("expense_categories").select("id, name, parent_id");
  const groupId = new Map((have ?? []).filter((c) => !c.parent_id).map((c) => [c.name, c.id]));
  let sort = 0;
  for (const [group, subs] of STANDARD_EXPENSE_CATEGORIES) {
    sort += 10;
    let gid = groupId.get(group);
    if (!gid) {
      const { data, error } = await supabase.from("expense_categories").insert({ campus_id: me.campus_id, name: group, sort }).select("id").single();
      if (error || !data) go("/accounts/expenses/categories", error?.message ?? "Could not add.");
      gid = data!.id;
    }
    const existing = new Set((have ?? []).filter((c) => c.parent_id === gid).map((c) => c.name));
    const rows = subs.filter((s) => !existing.has(s)).map((s, i) => ({ campus_id: me.campus_id, parent_id: gid, name: s, sort: i + 1 }));
    if (rows.length) {
      const { error } = await supabase.from("expense_categories").insert(rows);
      if (error) go("/accounts/expenses/categories", error.message);
    }
  }
  go("/accounts/expenses/categories", undefined, "standard");
}

export async function addCategory(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  if (!str(f, "name")) go("/accounts/expenses/categories", "Write the category name.");
  const { error } = await supabase.from("expense_categories").insert({
    campus_id: me.campus_id, name: str(f, "name"), parent_id: str(f, "parent_id") || null, sort: 999,
  });
  go("/accounts/expenses/categories", error?.message?.includes("duplicate") ? "That category is already there." : error?.message, "category");
}

export async function editCategory(f: FormData) {
  await office();
  const supabase = await createClient();
  if (!str(f, "name")) go("/accounts/expenses/categories", "Write the category name.");
  const { error } = await supabase.from("expense_categories")
    .update({ name: str(f, "name"), is_active: f.get("is_active") === "on" }).eq("id", str(f, "category_id"));
  go("/accounts/expenses/categories", error?.message, "category");
}

// ---------- Old dues (before Prinqo) ----------
// Each family's dues from before the school started on Prinqo, typed class by class.
// The ledger never changes, so a new amount is saved as the difference from what is already there.
export async function saveOldDues(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const back = `/accounts/old-dues?class=${encodeURIComponent(str(f, "class_id"))}`;
  const want = new Map<string, number>();
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("due_")) continue;
    const raw = String(v).replace(/[,\s]/g, "");
    if (raw === "") { want.set(k.slice(4), 0); continue; }
    const rs = Number(raw);
    if (!Number.isFinite(rs) || rs < 0 || rs > 10_000_000 || Math.round(rs) !== rs) go(back, `"${String(v)}" is not a whole number of rupees.`);
    want.set(k.slice(4), rs * 100);
  }
  const ids = [...want.keys()];
  if (!ids.length) go(back);
  // only this campus's families (RLS), and what is already saved for them
  const [{ data: fams }, { data: have }] = await Promise.all([
    supabase.from("families").select("id").in("id", ids).eq("campus_id", me.campus_id),
    supabase.from("ledger_entries").select("family_id, amount_paisa").in("family_id", ids).eq("kind", "opening_balance"),
  ]);
  const mine = new Set((fams ?? []).map((x) => x.id as string));
  const now = new Map<string, number>();
  for (const r of have ?? []) now.set(r.family_id, (now.get(r.family_id) ?? 0) + Number(r.amount_paisa));
  const rows = ids.filter((id) => mine.has(id) && want.get(id)! !== (now.get(id) ?? 0)).map((id) => {
    const before = now.get(id) ?? 0;
    return {
      campus_id: me.campus_id, family_id: id, kind: "opening_balance", amount_paisa: want.get(id)! - before, created_by: me.id,
      note: before ? `Old dues changed from Rs ${before / 100} to Rs ${want.get(id)! / 100}` : "Old dues before Prinqo",
    };
  });
  if (rows.length) {
    const { error } = await supabase.from("ledger_entries").insert(rows);
    if (error) go(back, error.message);
  }
  revalidatePath("/accounts");
  go(back, undefined, String(rows.length));
}

// ---------- Each child's fee ----------
// The school sets a monthly fee per child (no fixed class fee): type it for a whole class at once.
// An empty box clears the child's own fee; "fill_all" is put into every box left empty.
export async function saveChildFees(f: FormData) {
  await office();
  const supabase = await createClient();
  const back = `/accounts/child-fees?class=${encodeURIComponent(str(f, "class_id"))}`;
  const fill = str(f, "fill_all").replace(/[,\s]/g, "");
  const fillRs = fill === "" ? null : Number(fill);
  if (fillRs != null && (!Number.isFinite(fillRs) || fillRs < 0 || fillRs > 1_000_000 || Math.round(fillRs) !== fillRs)) go(back, `"${fill}" is not a whole number of rupees.`);
  const changes: { id: string; fee: number | null }[] = [];
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("fee_")) continue;
    const id = k.slice(4);
    let raw = String(v).replace(/[,\s]/g, "");
    if (raw === "" && fillRs != null) raw = String(fillRs);
    let fee: number | null = null;
    if (raw !== "") {
      const rs = Number(raw);
      if (!Number.isFinite(rs) || rs < 0 || rs > 1_000_000 || Math.round(rs) !== rs) go(back, `"${String(v)}" is not a whole number of rupees.`);
      fee = rs * 100;
    }
    const was = str(f, `was_${id}`);
    if ((was === "" ? null : Number(was)) !== fee) changes.push({ id, fee });
  }
  // RLS keeps this to the office's own campus
  for (const c of changes) {
    const { error } = await supabase.from("students").update({ monthly_fee_paisa: c.fee }).eq("id", c.id);
    if (error) go(back, error.message);
  }
  revalidatePath("/accounts");
  go(back, undefined, String(changes.length));
}
