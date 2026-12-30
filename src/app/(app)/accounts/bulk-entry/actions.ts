"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { todayPK } from "@/lib/format";
import { claimMoneyLock, insertPayment, PAYMENT_MODES } from "@/lib/payments";

// Bulk fee entry: many families' payments from one screen (the paper register,
// typed in class by class). Every row is a normal payment, saved through the
// same insertPayment as the fee desk — same numbered receipts, same ledger
// entry written by the database, same idempotency protection. There is no
// discount on this screen; discounts stay at the fee desk where the owner's
// approval limits apply.

export type BulkRowInput = {
  invoice_id: string;
  family_id: string;
  amount_rupees: number;
  mode: string;
  date: string; // YYYY-MM-DD, the day the money was received
};

export type BulkRowResult = {
  invoice_id: string;
  ok: boolean;
  already?: boolean;
  receipt_no?: string;
  payment_id?: string;
  amount_paisa?: number;
  error?: string;
};

const MAX_ROWS = 200;
const rs = (paisa: number) => `Rs ${Math.round(paisa / 100).toLocaleString("en-PK")}`;

function validDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = Date.parse(d + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

// session: one id for this open screen. The idempotency key of a row is
// bulk:<session>:<invoice>, so pressing Save twice, or retrying after the
// connection drops, can never post the same row twice. A second, separate
// partial payment for the same challan is entered after reloading the page
// (a new session), when the remaining outstanding is shown.
export async function saveBulkPayments(session: string, rows: BulkRowInput[]): Promise<BulkRowResult[]> {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const today = todayPK();

  if (!/^[A-Za-z0-9-]{8,80}$/.test(session))
    return rows.map((r) => ({ invoice_id: r.invoice_id, ok: false, error: "This screen is old. Reload the page and enter it again." }));
  if (!Array.isArray(rows) || rows.length === 0) return [];
  if (rows.length > MAX_ROWS)
    return rows.map((r) => ({ invoice_id: r.invoice_id, ok: false, error: `Save at most ${MAX_ROWS} payments at a time.` }));

  const results: BulkRowResult[] = [];
  const seen = new Set<string>();

  // One row at a time, in screen order: receipt numbers stay in register
  // order, and one bad row never stops the rows after it.
  for (const row of rows) {
    const fail = (error: string) => results.push({ invoice_id: row.invoice_id, ok: false, error });
    if (seen.has(row.invoice_id)) { fail("This challan is in the list twice. Only the first row was saved."); continue; }
    seen.add(row.invoice_id);

    const amount = Number(row.amount_rupees);
    if (!Number.isFinite(amount) || Math.round(amount) !== amount || amount <= 0) {
      fail("Enter a whole number of rupees, more than zero."); continue;
    }
    if (!(PAYMENT_MODES as readonly string[]).includes(row.mode)) {
      fail("Choose Cash, JazzCash or Easypaisa."); continue;
    }
    if (!validDate(row.date) || row.date > today || row.date < "2020-01-01") {
      fail(row.date > today ? "The date cannot be in the future." : "Enter the date the money was received."); continue;
    }
    const amountPaisa = amount * 100;
    const key = `bulk:${session}:${row.invoice_id}`;

    // Already saved by an earlier Save / retry: report the same receipt,
    // take nothing again — even though the challan may now show no balance.
    const { data: again } = await supabase.from("payments")
      .select("id, family_id, invoice_id, amount_paisa, receipt_no").eq("idempotency_key", key).maybeSingle();
    if (again) {
      if (again.family_id !== row.family_id || again.invoice_id !== row.invoice_id) {
        fail("This row was already saved for another family. Reload the page and check the balance.");
      } else {
        results.push({
          invoice_id: row.invoice_id, ok: true, already: true,
          receipt_no: again.receipt_no ?? undefined, payment_id: again.id,
          amount_paisa: Number(again.amount_paisa),
        });
      }
      continue;
    }

    // Same per-family lock as the fee desk, so bulk entry and a fee-desk
    // screen can never both pass the outstanding check for one family.
    const lock = await claimMoneyLock(supabase, me, `fee-desk:${row.family_id}`);
    if (lock.busy) { fail("Another screen is saving money for this family right now. Press Save again in a few seconds."); continue; }
    try {
      const { data: inv } = await supabase.from("invoices")
        .select("id, family_id, campus_id, challan_no, invoice_lines(amount_paisa), payments(amount_paisa)")
        .eq("id", row.invoice_id).maybeSingle();
      if (!inv || inv.campus_id !== me.campus_id || inv.family_id !== row.family_id) {
        fail("That challan is not in this campus. Reload the page."); continue;
      }
      const challanPaisa = (inv.invoice_lines ?? []).reduce((t: number, l: { amount_paisa: number }) => t + Number(l.amount_paisa), 0);
      const paidPaisa = (inv.payments ?? []).reduce((t: number, p: { amount_paisa: number }) => t + Number(p.amount_paisa), 0);
      const outstanding = challanPaisa - paidPaisa;
      // Never silently cap an amount: a row above the outstanding is refused
      // with the reason, so the register and the screen can be checked.
      if (outstanding <= 0) { fail(`Challan ${inv.challan_no} is already fully paid. Nothing was taken.`); continue; }
      if (amountPaisa > outstanding) {
        fail(`${rs(amountPaisa)} is more than the ${rs(outstanding)} still outstanding on challan ${inv.challan_no}. Nothing was taken — check the register.`); continue;
      }
      // An advance or another credit may already cover part of this challan;
      // taking more than the family actually owes would overpay them.
      const { data: bal } = await supabase.from("family_balances").select("balance_paisa").eq("family_id", row.family_id).maybeSingle();
      const balance = Number(bal?.balance_paisa ?? 0);
      if (amountPaisa > balance) {
        fail(`This family owes ${rs(Math.max(0, balance))} in total, less than ${rs(amountPaisa)} (an advance or another payment may already cover it). Nothing was taken — check at the fee desk.`); continue;
      }

      const inserted = await insertPayment(supabase, {
        campus_id: me.campus_id,
        family_id: row.family_id,
        invoice_id: row.invoice_id,
        amount_paisa: amountPaisa,
        mode: row.mode,
        reference: "Bulk fee entry",
        // Midday Pakistan time, so the received day never shifts with time zones.
        received_at: `${row.date}T12:00:00+05:00`,
        received_by: me.id,
        idempotency_key: key,
      }, "", row.date);
      if (inserted.error) { fail(inserted.error); continue; }

      const { data: paid } = await supabase.from("payments")
        .select("id, amount_paisa, receipt_no").eq("idempotency_key", key).maybeSingle();
      results.push({
        invoice_id: row.invoice_id, ok: true, already: inserted.already,
        receipt_no: paid?.receipt_no ?? inserted.receipt_no,
        payment_id: paid?.id,
        amount_paisa: Number(paid?.amount_paisa ?? amountPaisa),
      });
    } finally {
      await lock.release();
    }
  }

  if (results.some((r) => r.ok)) {
    revalidatePath("/accounts");
    revalidatePath("/accounts/bulk-entry");
    revalidatePath("/accounts/dues");
  }
  return results;
}
