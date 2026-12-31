import type { createClient } from "@/lib/supabase/server";
import { isUniqueConflict } from "@/lib/challan";
import { todayPK } from "@/lib/format";

export type Supabase = Awaited<ReturnType<typeof createClient>>;

// The school takes fees only in cash or through the two wallets.
export const PAYMENT_MODES = ["cash", "jazzcash", "easypaisa", "bank_deposit"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

// R-YYMM-00001, continuing from the highest number in that month. The date is
// the day the money was received (today, unless an old register entry is being
// typed in), so a backdated payment keeps its own month's receipt series.
// This read can race another screen, so inserts retry on the unique
// (campus_id, receipt_no) index (migration 20261230000001) and recompute.
export async function nextReceiptNo(supabase: Supabase, date: string = todayPK()) {
  const tag = `R-${date.slice(2, 4)}${date.slice(5, 7)}-`;
  let max = 0;
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("payments").select("receipt_no").like("receipt_no", `${tag}%`).order("id").range(from, from + 999);
    for (const r of data ?? []) max = Math.max(max, Number(String(r.receipt_no).slice(tag.length)) || 0);
    if ((data ?? []).length < 1000) break;
  }
  return `${tag}${String(max + 1).padStart(5, "0")}`;
}

// A short-lived claim so the same money job cannot run twice at once (double
// tap on Make challans, two fee-desk screens for one family). The table comes
// from migration 20261230000001; before it has run, this quietly does nothing
// and the idempotency keys / unique numbers still guard the money. A claim
// older than 3 minutes is treated as abandoned (the job died) and taken over.
export async function claimMoneyLock(supabase: Supabase, me: { id: string; campus_id: string }, key: string) {
  const release = async () => { await supabase.from("money_locks").delete().eq("key", key).eq("locked_by", me.id); };
  const { error } = await supabase.from("money_locks").insert({ key, campus_id: me.campus_id, locked_by: me.id });
  if (!error) return { busy: false, release };
  if (!isUniqueConflict(error)) return { busy: false, release: async () => {} }; // table not there yet
  const { data: held } = await supabase.from("money_locks").select("locked_at").eq("key", key).maybeSingle();
  const staleBefore = new Date(Date.now() - 3 * 60000).toISOString();
  if (held && String(held.locked_at) < staleBefore) {
    const { data: took } = await supabase.from("money_locks")
      .update({ locked_by: me.id, locked_at: new Date().toISOString() })
      .eq("key", key).eq("locked_at", held.locked_at).select("key");
    if ((took ?? []).length) return { busy: false, release };
  }
  return { busy: true, release: async () => {} };
}

// Insert a payment, allocating the receipt number safely: if another screen
// took the number first, take the next one and try again. A receipt number
// typed by hand is never changed — if it is already used, that is an error.
// The row's idempotency_key is what makes a double Save / retry safe: the
// unique index turns the second insert into { already: true }, never a
// second payment. The ledger entry is written by the database on insert,
// exactly as at the fee desk.
export async function insertPayment(
  supabase: Supabase,
  row: Record<string, unknown>,
  manualReceipt: string,
  receiptDate: string = todayPK(),
) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const receipt_no = manualReceipt || (await nextReceiptNo(supabase, receiptDate));
    const { error } = await supabase.from("payments").insert({ ...row, receipt_no });
    if (!error) return { receipt_no, error: null as string | null, already: false };
    if (isUniqueConflict(error) && /idempotency_key/.test(error.message)) return { receipt_no, error: null, already: true };
    if (isUniqueConflict(error) && /receipt_no/.test(error.message)) {
      if (manualReceipt) return { receipt_no, error: `Receipt no. ${manualReceipt} is already used. Check the receipt book and write the next number.`, already: false };
      continue;
    }
    return { receipt_no, error: error.message, already: false };
  }
  return { receipt_no: manualReceipt, error: "Receipt numbers kept colliding with another screen. Press Save again.", already: false };
}
