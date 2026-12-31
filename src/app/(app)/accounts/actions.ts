"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ensureMonthChallan, insertInvoice, isUniqueConflict } from "@/lib/challan";
import { requireRole } from "@/lib/me";
import { feeReminderText, mobilePK } from "@/lib/messages";
import { allRows, familiesByIds, queueForFamilies, type FamilyContact } from "@/lib/outbox";
import { deliverQueued, loadMessagingConfig, readyChannels } from "@/lib/deliver";
import { challanTag } from "@/lib/challan";
import { claimMoneyLock, insertPayment, PAYMENT_MODES, type Supabase } from "@/lib/payments";
import { familyMath, fixedRule, loadFamilyDiscounts, percentRule, ruleLabel, siblingRuleFor, type DiscountRule } from "@/lib/discounts";
import { FEE_CHARGES } from "@/lib/fee-charges";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Counter discounts above this need the owner's yes first (the existing
// approvals flow, kind "concession"). The owner can change these per role in
// Owner → Settings → Approval limits; a limit row there wins over these
// defaults, and a row with no amount means every discount needs the owner.
// The owner themselves is never limited.
const DEFAULT_DISCOUNT_LIMIT_PAISA: Record<string, number> = { accountant: 5_000_00, principal: 20_000_00 };

async function discountLimit(supabase: Supabase, me: { role: string; is_owner: boolean }) {
  if (me.is_owner || me.role === "owner") return null; // no limit
  const role = me.role === "accountant" ? "accountant" : "principal";
  const { data } = await supabase.from("approval_limits").select("limit_paisa")
    .eq("kind", "concession").eq("role", role).maybeSingle();
  if (data) return data.limit_paisa == null ? 0 : Number(data.limit_paisa); // 0 = always ask the owner
  return DEFAULT_DISCOUNT_LIMIT_PAISA[role];
}

// Has the owner already approved this exact discount (same family and amount,
// in the last 30 days) and has it not been given yet? Approvals created by
// this screen carry family:/invoice: markers in their detail.
async function ownerApprovedDiscount(supabase: Supabase, family: string, offPaisa: number) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data } = await supabase.from("approvals").select("id, detail, decided_at")
    .eq("kind", "concession").eq("status", "approved").eq("amount_paisa", offPaisa)
    .gte("decided_at", since).order("decided_at", { ascending: false }).limit(20);
  for (const a of data ?? []) {
    if (!String(a.detail ?? "").includes(`family:${family}`)) continue;
    // already given after that approval? then the approval is spent
    const { data: given } = await supabase.from("ledger_entries").select("id")
      .eq("family_id", family).eq("kind", "concession").eq("amount_paisa", -offPaisa)
      .gt("created_at", a.decided_at).limit(1);
    if (!(given ?? []).length) return true;
  }
  return false;
}

// Ask the owner (once — pressing Save again does not ask twice).
async function requestDiscountApproval(supabase: Supabase, me: { id: string; campus_id: string; full_name: string },
  family: string, familyName: string, invoiceId: string | null, offPaisa: number, why: string) {
  const detail = [
    `Counter discount asked at the fee desk by ${me.full_name}.`,
    `Reason: ${why}`,
    `family:${family}`,
    `invoice:${invoiceId ?? "none-yet"}`,
  ].join("\n");
  const { data: pending } = await supabase.from("approvals").select("id")
    .eq("kind", "concession").eq("status", "pending").eq("amount_paisa", offPaisa)
    .eq("requested_by", me.id).ilike("detail", `%family:${family}%`).limit(1);
  if ((pending ?? []).length) return null;
  const { error } = await supabase.from("approvals").insert({
    campus_id: me.campus_id, kind: "concession",
    title: `Counter discount Rs ${(offPaisa / 100).toLocaleString("en-PK")} — ${familyName}`.slice(0, 200),
    detail, amount_paisa: offPaisa, monthly: false,
  });
  return error?.message ?? null;
}

// Was this form's discount already saved (double tap, retry after the payment
// half failed)? The line carries the form's idempotency key once migration
// 20261230000001 has run; before that, fall back to an identical concession
// in the ledger in the last 10 minutes.
async function discountState(supabase: Supabase, key: string, family: string, offPaisa: number, description: string) {
  const { data, error } = await supabase.from("invoice_lines").select("id, invoice_id")
    .eq("idempotency_key", `discount:${key}`).maybeSingle();
  if (!error) return { applied: !!data, keyColumn: true, invoiceId: (data?.invoice_id as string) ?? null };
  const since = new Date(Date.now() - 10 * 60000).toISOString();
  const { data: recent } = await supabase.from("ledger_entries").select("id")
    .eq("family_id", family).eq("kind", "concession").eq("amount_paisa", -offPaisa)
    .eq("note", description).gte("created_at", since).limit(1);
  return { applied: (recent ?? []).length > 0, keyColumn: false, invoiceId: null as string | null };
}

export async function recordPayment(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const family = str(f, "family_id");
  // one fee-desk save per family at a time, so two screens cannot both pass
  // the discount cap or discount the same challan twice
  const lock = family ? await claimMoneyLock(supabase, me, `fee-desk:${family}`) : { busy: false, release: async () => {} };
  if (lock.busy) redirect(`/accounts?view=desk&family=${family}&error=${encodeURIComponent("Another screen is saving money for this family right now. Wait a few seconds, check the balance, then enter it again if it is still needed.")}`);
  try {
    await recordPaymentInner(f, me, supabase);
  } finally {
    await lock.release();
  }
}

async function recordPaymentInner(f: FormData, me: Awaited<ReturnType<typeof requireRole>>, supabase: Supabase) {
  const family = str(f, "family_id");
  const back = (m: string): never => redirect(`/accounts?view=desk&family=${family}&error=${encodeURIComponent(m)}`);
  const rupees = Number(str(f, "amount").replace(/[,\s]/g, "") || 0);
  // a discount the office gives at the counter (one family, this challan): typed in rupees
  const offRaw = str(f, "discount").replace(/[,\s]/g, "");
  const off = offRaw === "" ? 0 : Number(offRaw);
  if (!Number.isFinite(off) || off < 0 || off > 1_000_000 || Math.round(off) !== off) back(`"${offRaw}" is not a whole number of rupees.`);
  if (!Number.isFinite(rupees) || rupees < 0) back("Enter the amount received.");
  if (!(rupees > 0) && !(off > 0)) back("Enter the amount received.");
  const mode = str(f, "mode");
  if (rupees > 0 && !(PAYMENT_MODES as readonly string[]).includes(mode)) back("Choose Cash, JazzCash, Easypaisa or Bank.");
  const key = str(f, "idempotency_key"); // same form submitted twice = one payment and one discount
  if (!key) back("This form is old. Reload the page and enter it again.");
  const offPaisa = off * 100;
  const why = str(f, "discount_reason") || "Discount";
  const discountDescription = `${why} (given by ${me.full_name ?? "office"})`.slice(0, 200);

  // the family must be this campus's family
  const { data: fam } = await supabase.from("families").select("id, name, campus_id").eq("id", family).maybeSingle();
  if (!fam || fam.campus_id !== me.campus_id) back("That family is not in this campus. Search again.");

  // same form already saved as a payment: nothing is taken or discounted twice
  const { data: again } = await supabase.from("payments").select("id, family_id").eq("idempotency_key", key).maybeSingle();
  if (again) {
    if (again.family_id !== family) back("This form was already saved for another family. Reload the page.");
    revalidatePath("/accounts");
    redirect(`/accounts?view=desk&family=${family}&saved=1&receipt=${again.id}`);
  }

  // a typed receipt number must not already be used (checked before the
  // discount is saved, so a wrong number leaves nothing half-done)
  const manualReceipt = str(f, "receipt_no");
  if (rupees > 0 && manualReceipt) {
    const { data: used } = await supabase.from("payments").select("id")
      .eq("campus_id", me.campus_id).eq("receipt_no", manualReceipt).limit(1);
    if ((used ?? []).length) back(`Receipt no. ${manualReceipt} is already used. Check the receipt book and write the next number.`);
  }

  let invoiceId = str(f, "invoice_id") || null;
  if (invoiceId) {
    // the challan must belong to this family in this campus
    const { data: inv } = await supabase.from("invoices").select("id, family_id, campus_id").eq("id", invoiceId).maybeSingle();
    if (!inv || inv.family_id !== family || inv.campus_id !== me.campus_id)
      back("That challan does not belong to this family. Reload the page and search again.");
  }

  const discount = off > 0 ? await discountState(supabase, key, family, offPaisa, discountDescription) : { applied: false, keyColumn: true, invoiceId: null as string | null };

  // Overpayment is rejected: received + discount can never pass what the
  // family owes (old balance plus this month's challan when it is made now).
  {
    const { data: bal } = await supabase.from("family_balances").select("balance_paisa").eq("family_id", family).maybeSingle();
    let owed = Math.max(0, Number(bal?.balance_paisa ?? 0));
    if (f.get("this_month") === "1") {
      const { monthFeeLines } = await import("@/lib/challan");
      owed += (await monthFeeLines(supabase, family)).reduce((s, l) => s + l.amount_paisa, 0);
    }
    if (Math.round(rupees * 100) + (discount.applied ? 0 : offPaisa) > owed)
      back(`Amount is more than this family owes (Rs ${(owed / 100).toLocaleString("en-PK")}). Nothing was saved. Write the correct amount.`);
  }

  // a large discount needs the owner's yes first; nothing is saved until then
  if (off > 0 && !discount.applied) {
    const limit = await discountLimit(supabase, me);
    if (limit != null && offPaisa > limit && !(await ownerApprovedDiscount(supabase, family, offPaisa))) {
      const askError = await requestDiscountApproval(supabase, me, family, fam!.name, invoiceId, offPaisa, why);
      back(askError
        ? `A discount of Rs ${off.toLocaleString("en-PK")} needs the owner's approval, and the request could not be sent (${askError}). Nothing was saved.`
        : `A discount of Rs ${off.toLocaleString("en-PK")} is above your limit${limit > 0 ? ` of Rs ${(limit / 100).toLocaleString("en-PK")}` : ""}, so it has been sent to the owner for approval (Owner → Approvals). Nothing was saved yet. Once the owner approves, enter it again — or take the payment now without the discount.`);
    }
  }

  // no challan yet this month (fees are set per child): make it now from the children's fees,
  // so the payment is counted against each child's fee. An existing challan with
  // no lines (an earlier try stopped halfway) is finished, not skipped.
  if (f.get("this_month") === "1") {
    const made = await ensureMonthChallan(supabase, me, family);
    if (made.error) back(made.error);
    invoiceId = made.invoiceId ?? invoiceId;
  }

  if (off > 0 && discount.applied && discount.invoiceId && invoiceId && discount.invoiceId !== invoiceId)
    back("This form was already saved with a discount on another challan. Reload the page and check the balance before entering anything again.");
  if (off > 0 && !discount.applied) {
    if (!invoiceId) back("A discount goes on a challan, and this family has none yet. Set the children's fees first.");
    // never discount more than the family actually owes
    const { data: bal } = await supabase.from("family_balances").select("balance_paisa").eq("family_id", family).maybeSingle();
    const outstanding = Math.max(0, Number(bal?.balance_paisa ?? 0));
    if (offPaisa > outstanding)
      back(`Discount Rs ${off.toLocaleString("en-PK")} is more than this family owes (Rs ${(outstanding / 100).toLocaleString("en-PK")}). Nothing was saved. Write a smaller discount.`);
    const line = {
      campus_id: me.campus_id, invoice_id: invoiceId, student_id: null, fee_head_id: null,
      description: discountDescription, amount_paisa: -offPaisa,
    };
    let { error: e1 } = discount.keyColumn
      ? await supabase.from("invoice_lines").insert({ ...line, idempotency_key: `discount:${key}` })
      : await supabase.from("invoice_lines").insert(line);
    if (e1 && isUniqueConflict(e1) && /idempotency_key/.test(e1.message)) e1 = null; // already saved by the first tap
    if (e1) back(e1.message);
  }
  // only a discount, no money taken
  if (!(rupees > 0)) {
    revalidatePath("/accounts");
    redirect(`/accounts?view=desk&family=${family}&saved=discount`);
  }
  const inserted = await insertPayment(supabase, {
    campus_id: me.campus_id,
    family_id: family,
    invoice_id: invoiceId,
    amount_paisa: Math.round(rupees * 100),
    mode,
    reference: str(f, "reference") || null,
    received_by: me.id,
    idempotency_key: key,
  }, manualReceipt);
  if (inserted.error) {
    back(off > 0
      ? `${inserted.error} The discount is saved; the payment is not. Fix it and press Save again — the discount will not be given twice.`
      : inserted.error);
  }
  const { data: paid } = await supabase.from("payments").select("id, amount_paisa, mode, received_at, receipt_no").eq("idempotency_key", key).maybeSingle();
  // Receipt to the parent on WhatsApp straight away, when the campus's WhatsApp Business number is connected.
  // A double-submitted form (already saved above) sends nothing again.
  let wa = false;
  if (paid && !inserted.already) wa = await sendReceipt(supabase, me, family, paid);
  revalidatePath("/accounts");
  redirect(`/accounts?view=desk&family=${family}&saved=1${paid ? `&receipt=${paid.id}` : ""}${wa ? "&wa=1" : ""}`);
}

async function sendReceipt(supabase: Awaited<ReturnType<typeof createClient>>, me: { campus_id: string; campus_name: string },
  familyId: string, p: { amount_paisa: number; mode: string; received_at: string; receipt_no: string | null }) {
  try {
    const config = await loadMessagingConfig(supabase);
    if (!readyChannels(config).includes("whatsapp")) return false;
    const [fams, { data: bal }] = await Promise.all([
      familiesByIds(supabase, [familyId]),
      supabase.from("family_balances").select("balance_paisa").eq("family_id", familyId).maybeSingle(),
    ]);
    const fam = fams[0];
    if (!fam || !mobilePK(fam.reminder_phone ?? fam.phone)) return false;
    const due = Number(bal?.balance_paisa ?? 0);
    const mode = ({ cash: "Cash", jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_deposit: "Bank" } as Record<string, string>)[p.mode] ?? p.mode;
    const date = new Date(p.received_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" });
    const text = `${me.campus_name}: received ${rupeesText(Number(p.amount_paisa))} fee from ${fam.name} by ${mode} (${date}). Receipt ${p.receipt_no ?? ""}. ${due > 0 ? `Still due: ${rupeesText(due)}.` : "Nothing is due now."} Thank you.`;
    const { error } = await supabase.from("messages").insert({
      campus_id: me.campus_id, family_id: fam.id, channel: "whatsapp", to_phone: mobilePK(fam.reminder_phone ?? fam.phone)!, body: text, kind: "receipt",
    });
    if (error) return false;
    const d = await deliverQueued(supabase, 20);
    return d.sent > 0;
  } catch { return false; }
}
const rupeesText = (paisa: number) => `Rs ${Math.round(paisa / 100).toLocaleString("en-PK")}`;

// ---------- WhatsApp and SMS ----------
const CHANNELS = ["whatsapp", "sms"];

// Staff tapped Send: the message opens in WhatsApp or the SMS app on their phone, and we note it here.
// With message_id it is a queued message going out; without, a new one written on the spot.
export async function noteSent(m: { message_id?: string; family_id?: string; channel: string; to_phone: string; body: string; kind: string }) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  if (!CHANNELS.includes(m.channel)) return;
  if (m.message_id) {
    await supabase.from("messages").update({ status: "sent", sent_at: new Date().toISOString(), sent_by: me.id }).eq("id", m.message_id);
  } else {
    await supabase.from("messages").insert({
      campus_id: me.campus_id, family_id: m.family_id || null, channel: m.channel, to_phone: m.to_phone,
      body: m.body, kind: m.kind, status: "sent", sent_at: new Date().toISOString(), sent_by: me.id,
    });
  }
  revalidatePath("/accounts/messages");
}

export async function setReminderContact(f: FormData) {
  await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const family = str(f, "family_id");
  const raw = str(f, "reminder_phone");
  if (raw && !mobilePK(raw)) redirect(`/accounts?view=desk&family=${family}&error=${encodeURIComponent("That is not a mobile number. Write it like 03001234567.")}`);
  const { error } = await supabase.from("families").update({
    reminder_phone: raw || null, reminder_channel: ["auto", ...CHANNELS].includes(str(f, "reminder_channel")) ? str(f, "reminder_channel") : "auto",
  }).eq("id", family);
  if (error) redirect(`/accounts?view=desk&family=${family}&error=${encodeURIComponent(error.message)}`);
  revalidatePath("/accounts");
  redirect(`/accounts?family=${family}&saved=contact`);
}

// One reminder per owing family, each on its recommended channel, into the outbox.
export async function queueFeeReminders() {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const owing = await allRows<{ family_id: string; balance_paisa: number }>((a, b) =>
    supabase.from("family_balances").select("family_id, balance_paisa").gt("balance_paisa", 0).order("family_id").range(a, b));
  const balance = new Map(owing.map((o) => [o.family_id, Number(o.balance_paisa)]));
  const families = await familiesByIds(supabase, [...balance.keys()]);
  const { data: inv } = await supabase.from("invoices").select("billing_month, due_on").order("billing_month", { ascending: false }).limit(1).maybeSingle();
  const res = await queueForFamilies(supabase, {
    campusId: me.campus_id, families, kind: "fee_reminder", fees: true,
    text: (fam) => feeReminderText({ familyName: fam.name, balancePaisa: balance.get(fam.id) ?? 0, dueOn: inv?.due_on ?? null, campus: me.campus_name }),
  });
  if (res.error) redirect(`/accounts/messages?error=${encodeURIComponent(res.error)}`);
  const d = await deliverQueued(supabase);
  revalidatePath("/accounts/messages");
  redirect(`/accounts/messages?queued=${res.queued}&skipped=${res.skipped}&sent=${d.sent}&failed=${d.failed}`);
}

// Sends what is waiting through the connected WhatsApp Business number or SMS gateway.
export async function sendWaitingNow() {
  await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const d = await deliverQueued(supabase);
  revalidatePath("/accounts/messages");
  redirect(`/accounts/messages?sent=${d.sent}&failed=${d.failed}&left=${d.left}`);
}

// Called by the office's pages on their own: sends what is waiting, without leaving the page.
export async function sendWaitingQuietly() {
  await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const d = await deliverQueued(supabase, 40);
  if (d.sent || d.failed) revalidatePath("/accounts/messages");
  return { sent: d.sent, failed: d.failed };
}

export async function retryFailed() {
  await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("messages").update({ status: "queued", error: null }).eq("status", "failed");
  if (error) redirect(`/accounts/messages?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/accounts/messages");
  redirect("/accounts/messages");
}

export async function cancelQueued(f: FormData) {
  await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("messages").update({ status: "cancelled" }).eq("id", str(f, "message_id")).in("status", ["queued", "failed"]);
  if (error) redirect(`/accounts/messages?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/accounts/messages");
  redirect("/accounts/messages");
}

// ---------- Fee setup and monthly challans ----------
const rupeesToPaisa = (v: string) => Math.round(Number(v.replace(/,/g, "") || 0) * 100);

export async function saveFeeStructure(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  // inputs are named fee:<class id>:<head id>
  const rows: { campus_id: string; class_id: string; fee_head_id: string; amount_paisa: number; monthly: boolean }[] = [];
  const empty: [string, string][] = [];
  for (const [k, v] of f.entries()) {
    const [tag, cls, head] = k.split(":");
    if (tag !== "fee") continue;
    const paisa = rupeesToPaisa(String(v));
    if (paisa > 0) rows.push({ campus_id: me.campus_id, class_id: cls, fee_head_id: head, amount_paisa: paisa, monthly: f.get(`monthly:${head}`) === "on" });
    else empty.push([cls, head]);
  }
  const { error } = rows.length ? await supabase.from("fee_structures").upsert(rows, { onConflict: "class_id,fee_head_id" }) : { error: null };
  if (error) redirect(`/accounts/setup?error=${encodeURIComponent(error.message)}`);
  for (const [cls, head] of empty) await supabase.from("fee_structures").delete().eq("class_id", cls).eq("fee_head_id", head);
  revalidatePath("/accounts/setup");
  redirect("/accounts/setup?saved=fees");
}

export async function addFeeHead(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("fee_heads").insert({ campus_id: me.campus_id, name: str(f, "name"), priority: Number(str(f, "priority")) || 100 });
  if (error) redirect(`/accounts/setup?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/accounts/setup");
  redirect("/accounts/setup?saved=head");
}


// Fee Charges screen: Monthly School Fee, Paper Fund, Exam Fee, Absent Fine
// (per day). Heads are created if missing; amounts are whatever Admin types,
// class-wise or same-for-all. Empty box removes that charge for that class.
export async function saveFeeCharges(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const fail = (m: string): never => redirect(`/accounts/charges?error=${encodeURIComponent(m)}`);
  const { data: classes } = await supabase.from("classes").select("id, name");
  let { data: heads } = await supabase.from("fee_heads").select("id, name, priority");
  for (const c of FEE_CHARGES) {
    if ((heads ?? []).some((h) => c.match.test(h.name))) continue;
    const { error } = await supabase.from("fee_heads").insert({ campus_id: me.campus_id, name: c.name, priority: c.priority });
    if (error) fail(error.message);
  }
  ({ data: heads } = await supabase.from("fee_heads").select("id, name, priority"));
  const rows: { campus_id: string; class_id: string; fee_head_id: string; amount_paisa: number; monthly: boolean }[] = [];
  const empty: [string, string][] = [];
  for (const c of FEE_CHARGES) {
    const head = (heads ?? []).find((h) => c.match.test(h.name));
    if (!head) fail(`${c.label} head could not be created.`);
    const allRaw = str(f, `all:${c.kind}`).replace(/[,\s]/g, "");
    if (allRaw !== "" && (!Number.isFinite(Number(allRaw)) || Number(allRaw) < 0 || Math.round(Number(allRaw)) !== Number(allRaw)))
      fail(`${c.label}: write a whole number of rupees.`);
    for (const cls of classes ?? []) {
      const raw = allRaw !== "" ? allRaw : str(f, `charge:${cls.id}:${c.kind}`).replace(/[,\s]/g, "");
      if (raw === "") { empty.push([cls.id, head!.id]); continue; }
      const amt = Number(raw);
      if (!Number.isFinite(amt) || amt < 0 || Math.round(amt) !== amt)
        fail(`${c.label} for ${cls.name}: write a whole number of rupees.`);
      if (amt > 0) rows.push({ campus_id: me.campus_id, class_id: cls.id, fee_head_id: head!.id, amount_paisa: amt * 100, monthly: c.monthly });
      else empty.push([cls.id, head!.id]);
    }
  }
  const { error } = rows.length ? await supabase.from("fee_structures").upsert(rows, { onConflict: "class_id,fee_head_id" }) : { error: null };
  if (error) fail(error.message);
  for (const [cls, head] of empty) await supabase.from("fee_structures").delete().eq("class_id", cls).eq("fee_head_id", head);
  revalidatePath("/accounts/charges"); revalidatePath("/accounts/setup"); revalidatePath("/accounts/generate");
  redirect("/accounts/charges?saved=1");
}

// One challan per family for the month: a line per child per fee head of the child's class.
// Families that already have that month's challan WITH its lines are skipped, so pressing
// twice is safe. A challan that exists but has no lines (an earlier run stopped halfway)
// is finished on the next press instead of being skipped forever with no charges on it.
// Lines for one family go in as a single insert, so a family is either complete or has
// no lines at all and will be repaired next time — never half-charged.
export async function generateChallans(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const month = str(f, "month");                       // YYYY-MM
  const due = str(f, "due_on");
  const siblingMode = str(f, "sibling_mode") === "fixed" ? "fixed" : "percent";
  const siblingRaw = str(f, "sibling_amount") || str(f, "sibling_percent");
  const siblingAmount = siblingRaw === "" ? 0 : Number(siblingRaw.replace(/[, ]/g, ""));
  const sibling: DiscountRule = siblingMode === "fixed"
    ? fixedRule(Math.round(siblingAmount) * 100) : percentRule(siblingAmount);
  const oneTime = f.get("one_time") === "on";
  const includeExam = f.get("include_exam") === "on";
  const includeAbsent = f.get("include_absent") === "on";
  const scopeClass = str(f, "class_id") || null;
  const scopeSection = str(f, "section_id") || null;
  const backTo = str(f, "return_to") === "/accounts/generate" ? "/accounts/generate" : "/accounts/setup";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) redirect(`${backTo}?error=${encodeURIComponent("Choose the month and the last date.")}`);
  if (!Number.isFinite(siblingAmount) || siblingAmount < 0 || (siblingMode === "percent" && siblingAmount > 100) || (siblingMode === "fixed" && Math.round(siblingAmount) !== siblingAmount))
    redirect(`${backTo}?error=${encodeURIComponent(siblingMode === "fixed"
      ? `Sibling concession must be a whole number of rupees. "${siblingRaw}" was not used and no challans were made.`
      : `Sibling concession must be between 0 and 100 percent. "${siblingRaw}" was not used and no challans were made.`)}`);
  const billing = `${month}-01`;
  // one run per campus and month at a time (a double tap must not charge twice)
  const lock = await claimMoneyLock(supabase, me, `challans:${me.campus_id}:${month}`);
  if (lock.busy) redirect(`${backTo}?error=${encodeURIComponent("Challans for this month are already being made on another screen. Wait for it to finish, then press again — completed families are skipped.")}`);
  try {
    await generateChallansInner(supabase, me, month, due, sibling, oneTime, billing, { scopeClass, scopeSection, includeExam, includeAbsent, backTo });
  } finally {
    await lock.release();
  }
}

async function generateChallansInner(supabase: Supabase, me: Awaited<ReturnType<typeof requireRole>>,
  month: string, due: string, sibling: DiscountRule, oneTime: boolean, billing: string,
  opts: { scopeClass: string | null; scopeSection: string | null; includeExam: boolean; includeAbsent: boolean; backTo: string } =
    { scopeClass: null, scopeSection: null, includeExam: false, includeAbsent: false, backTo: "/accounts/setup" }) {
  const [students, { data: secRows }, { data: structures }, { data: heads }, existing] = await Promise.all([
    // Child order inside a family decides who pays full fee and who gets the sibling
    // concession: earliest admission first (admitted_on), id as the tie-break, so the
    // same child is first on every run and every screen.
    // custom_fee comes from migration 20261230000002; before it runs, retry
    // without it and every child is treated as a normal class-fee child.
    allRows<{ id: string; full_name: string; family_id: string; section_id: string | null; monthly_fee_paisa: number | null; admitted_on: string; custom_fee?: boolean }>((a, b) =>
      supabase.from("students").select("id, full_name, family_id, section_id, monthly_fee_paisa, admitted_on, custom_fee").eq("status", "enrolled").order("admitted_on").order("id").range(a, b))
      .catch(() => allRows<{ id: string; full_name: string; family_id: string; section_id: string | null; monthly_fee_paisa: number | null; admitted_on: string; custom_fee?: boolean }>((a, b) =>
        supabase.from("students").select("id, full_name, family_id, section_id, monthly_fee_paisa, admitted_on").eq("status", "enrolled").order("admitted_on").order("id").range(a, b))),
    supabase.from("sections").select("id, class_id"),
    supabase.from("fee_structures").select("class_id, fee_head_id, amount_paisa, monthly"),
    supabase.from("fee_heads").select("id, name, priority"),
    allRows<{ id: string; family_id: string; challan_no: string }>((a, b) =>
      supabase.from("invoices").select("id, family_id, challan_no").eq("billing_month", billing).order("id").range(a, b)),
  ]);
  const headName = new Map((heads ?? []).map((h) => [h.id, h.name]));
  const prio = new Map((heads ?? []).map((h) => [h.id, Number(h.priority)]));
  const classOf = new Map((secRows ?? []).map((x) => [x.id, x.class_id as string]));

  // Which of this month's challans already have lines? The rest are unfinished.
  const withLines = new Set<string>();
  for (let i = 0; i < existing.length; i += 150) {
    const ids = existing.slice(i, i + 150).map((e) => e.id);
    const rows = await allRows<{ invoice_id: string }>((a, b) =>
      supabase.from("invoice_lines").select("invoice_id").in("invoice_id", ids).order("id").range(a, b));
    for (const r of rows) withLines.add(r.invoice_id);
  }
  const invoiceOfFamily = new Map(existing.map((e) => [e.family_id, e]));
  const complete = new Set(existing.filter((e) => withLines.has(e.id)).map((e) => e.family_id));

  const byFamily = new Map<string, typeof students>();
  for (const s of students) {
    if (!s.section_id || complete.has(s.family_id)) continue;
    if (opts.scopeSection && s.section_id !== opts.scopeSection) continue;
    if (opts.scopeClass && classOf.get(s.section_id) !== opts.scopeClass) continue;
    byFamily.set(s.family_id, [...(byFamily.get(s.family_id) ?? []), s]);
  }
  // make the admission-date order explicit per family (see above)
  for (const kids of byFamily.values())
    kids.sort((x, y) => (x.admitted_on < y.admitted_on ? -1 : x.admitted_on > y.admitted_on ? 1 : x.id < y.id ? -1 : 1));


  // Absent fine: last month absent days per child, counted from attendance.
  const absentDays = new Map<string, number>();
  if (opts.includeAbsent) {
    const [y, m] = month.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    const from = prev.toISOString().slice(0, 10);
    const to = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
    const ids = [...byFamily.values()].flat().map((s) => s.id);
    for (let i = 0; i < ids.length; i += 150) {
      const rows = await allRows<{ student_id: string }>((a, b) =>
        supabase.from("attendance").select("student_id").eq("status", "absent")
          .gte("date", from).lte("date", to).in("student_id", ids.slice(i, i + 150)).order("id").range(a, b));
      for (const r of rows) absentDays.set(r.student_id, (absentDays.get(r.student_id) ?? 0) + 1);
    }
  }
  const famDiscounts = await loadFamilyDiscounts(supabase, [...byFamily.keys()]);

  type Line = { campus_id: string; invoice_id: string; student_id: string | null; fee_head_id: string | null; description: string; amount_paisa: number };
  // Work out every family's lines before writing anything. A family whose fees
  // add up to no lines gets no challan at all (an empty challan would look
  // unfinished forever); it is counted and reported instead.
  const work: { family: string; invoiceId: string | null; lines: Omit<Line, "invoice_id">[] }[] = [];
  let noFee = 0;
  for (const [family, kids] of byFamily) {
    const lines: Omit<Line, "invoice_id">[] = [];
    const fam = famDiscounts.get(family);
    // Discount order (lib/discounts): custom fee is final, then the sibling
    // rule (family override wins over the rule typed for this run), then the
    // family rule on what is left. Once-a-year heads get no discount.
    const bases = kids.map((k) => {
      const classRows = (structures ?? []).filter((x) => x.class_id === classOf.get(k.section_id!));
      const base = k.monthly_fee_paisa != null ? Number(k.monthly_fee_paisa)
        : classRows.filter((x) => x.monthly).reduce((t, x) => t + Number(x.amount_paisa), 0);
      return { k, classRows, base };
    });
    const math = familyMath(
      bases.map((b) => ({ id: b.k.id, basePaisa: b.base, custom: !!b.k.custom_fee })),
      siblingRuleFor(fam, sibling), fam?.familyRule ?? percentRule(0));
    bases.forEach(({ k, classRows }, idx) => {
      const head = classRows.filter((x) => x.monthly).map((x) => x.fee_head_id)
        .sort((a, b) => (prio.get(a) ?? 100) - (prio.get(b) ?? 100))[0] ?? null;
      if (k.monthly_fee_paisa != null) {
        if (Number(k.monthly_fee_paisa) > 0) lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: head, description: `${head ? headName.get(head) : "Monthly fee"}, ${k.full_name}`, amount_paisa: Number(k.monthly_fee_paisa) });
      } else {
        for (const fs of classRows.filter((x) => x.monthly)) {
          lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: fs.fee_head_id, description: `${headName.get(fs.fee_head_id)}, ${k.full_name}`, amount_paisa: Number(fs.amount_paisa) });
        }
      }
      const isHead = (id: string, re: RegExp) => re.test(headName.get(id) ?? "");
      if (oneTime || opts.includeExam) {
        for (const fs of classRows.filter((x) => !x.monthly && !isHead(x.fee_head_id, /absent/i)
          && (oneTime || isHead(x.fee_head_id, /exam/i)))) {
          lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: fs.fee_head_id, description: `${headName.get(fs.fee_head_id)}, ${k.full_name}`, amount_paisa: Number(fs.amount_paisa) });
        }
      }
      // custom-fee child: monthly fee is custom, Paper Fund still applies
      if (k.monthly_fee_paisa != null) {
        for (const fs of classRows.filter((x) => x.monthly && isHead(x.fee_head_id, /paper/i))) {
          lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: fs.fee_head_id, description: `${headName.get(fs.fee_head_id)}, ${k.full_name}`, amount_paisa: Number(fs.amount_paisa) });
        }
      }
      if (opts.includeAbsent) {
        const rate = classRows.find((x) => isHead(x.fee_head_id, /absent/i));
        const days = absentDays.get(k.id) ?? 0;
        if (rate && days > 0 && Number(rate.amount_paisa) > 0) {
          lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: rate.fee_head_id,
            description: `Absent Fine (${days} days), ${k.full_name}`, amount_paisa: days * Number(rate.amount_paisa) });
        }
      }
      const r = math[idx];
      if (r.siblingOffPaisa > 0)
        lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: head, description: `${ruleLabel("Sibling", siblingRuleFor(fam, sibling))}, ${k.full_name}`, amount_paisa: -r.siblingOffPaisa });
      if (r.familyOffPaisa > 0)
        lines.push({ campus_id: me.campus_id, student_id: k.id, fee_head_id: head, description: `${ruleLabel("Family", fam?.familyRule ?? percentRule(0))}, ${k.full_name}`, amount_paisa: -r.familyOffPaisa });
    });
    if (!lines.length) { noFee++; continue; }
    work.push({ family, invoiceId: invoiceOfFamily.get(family)?.id ?? null, lines });
  }
  if (!work.length) redirect(`${opts.backTo}?error=${encodeURIComponent(
    complete.size ? "Every family already has this month's challan." :
    noFee ? "No fee is set for these children yet, so no challans were made. Set each child's fee or the class fees first." :
    "No enrolled students with a class.")}`);

  // Create the missing challans. Numbers continue from the highest one with
  // this month's tag; if another screen is making challans at the same time
  // and a number collides, fall back to one-by-one with a fresh number each.
  const tag = challanTag(me.campus_name, month);
  const fresh = work.filter((w) => !w.invoiceId);
  let n = existing.reduce((m, e) => Math.max(m, Number(e.challan_no.split("-").pop()) || 0), 0);
  for (let i = 0; i < fresh.length; i += 300) {
    const batch = fresh.slice(i, i + 300);
    const { data: invs, error } = await supabase.from("invoices").insert(batch.map((w) => ({
      campus_id: me.campus_id, family_id: w.family, billing_month: billing, due_on: due, challan_no: `${tag}-${String(++n).padStart(4, "0")}`,
    }))).select("id, family_id");
    if (!error) {
      const made = new Map<string, string>((invs ?? []).map((v) => [v.family_id as string, v.id as string]));
      for (const w of batch) w.invoiceId = made.get(w.family) ?? null;
      continue;
    }
    // one by one: retry taken numbers, reuse a challan another screen just made
    for (const w of batch) {
      const made = await insertInvoice(supabase,
        { campus_id: me.campus_id, family_id: w.family, billing_month: billing, due_on: due }, tag);
      if (made.error) redirect(`${opts.backTo}?error=${encodeURIComponent(`${made.error} Press Make challans again — families already done are skipped and unfinished ones are completed.`)}`);
      if (made.id) { w.invoiceId = made.id; continue; }
      const { data: was } = await supabase.from("invoices").select("id")
        .eq("family_id", w.family).eq("billing_month", billing).maybeSingle();
      // another screen finished this family meanwhile: leave its lines alone
      if (was && withLines.has(was.id)) { w.invoiceId = null; w.lines = []; continue; }
      w.invoiceId = was?.id ?? null;
    }
  }

  // Another screen may have finished some of these while we worked: drop any
  // challan that has lines now, so its family is never charged twice.
  for (let i = 0; i < work.length; i += 150) {
    const ids = work.slice(i, i + 150).map((w) => w.invoiceId).filter(Boolean) as string[];
    if (!ids.length) continue;
    const rows = await allRows<{ invoice_id: string }>((a, b) =>
      supabase.from("invoice_lines").select("invoice_id").in("invoice_id", ids).order("id").range(a, b));
    const doneNow = new Set(rows.map((r) => r.invoice_id));
    for (const w of work) if (w.invoiceId && doneNow.has(w.invoiceId)) w.lines = [];
  }
  // Lines, one family per insert (atomic per family), a few at a time.
  const todo = work.filter((w) => w.invoiceId && w.lines.length);
  const repaired = todo.filter((w) => invoiceOfFamily.has(w.family)).length;
  let failed = work.filter((w) => !w.invoiceId && w.lines.length).length;
  let firstError = failed ? "a challan could not be created" : "";
  for (let i = 0; i < todo.length; i += 8) {
    const results = await Promise.all(todo.slice(i, i + 8).map(async (w) => {
      const { error } = await supabase.from("invoice_lines")
        .insert(w.lines.map((l) => ({ ...l, invoice_id: w.invoiceId! })));
      return error?.message ?? null;
    }));
    for (const e of results) if (e) { failed++; firstError ||= e; }
  }
  revalidatePath("/accounts");
  if (failed) redirect(`${opts.backTo}?error=${encodeURIComponent(
    `${todo.length - failed} challans were completed, but ${failed} could not be finished (${firstError}). Press Make challans again — completed families are skipped and the unfinished ones will be completed. No family is charged twice.`)}`);
  redirect(`${opts.backTo}?made=${todo.length}&month=${month}${repaired ? `&repaired=${repaired}` : ""}${noFee ? `&nofee=${noFee}` : ""}`);
}

// ---------- Parents paying by wallet ----------
export async function saveWallets(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("school_wallets").upsert({
    campus_id: me.campus_id,
    jazzcash_number: str(f, "jazzcash_number") || null, jazzcash_title: str(f, "jazzcash_title") || null,
    easypaisa_number: str(f, "easypaisa_number") || null, easypaisa_title: str(f, "easypaisa_title") || null,
    note: str(f, "note") || null, updated_by: me.id, updated_at: new Date().toISOString(),
  });
  if (error) redirect(`/accounts/online?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/accounts/online");
  redirect("/accounts/online?saved=wallets");
}

// The money is in the school's wallet: turn the parent's claim into a normal payment and receipt.
export async function decideClaim(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const id = str(f, "claim_id");
  const ok = str(f, "decision") === "confirm";
  const fail = (m: string): never => redirect(`/accounts/online?error=${encodeURIComponent(m)}`);
  // take the claim first, so two people can't confirm it twice
  const { data: c } = await supabase.from("payment_claims")
    .update({ status: ok ? "confirmed" : "rejected", reason: ok ? null : str(f, "reason") || "Payment not found in our account", decided_by: me.id, decided_at: new Date().toISOString() })
    .eq("id", id).eq("status", "pending")
    .select("id, family_id, invoice_id, amount_paisa, mode, txn_id, reason, families(id, name, phone, reminder_phone, reminder_channel)").maybeSingle();
  if (!c) fail("Someone has already dealt with this one.");
  const fam = c!.families as unknown as FamilyContact;
  const mode = c!.mode === "jazzcash" ? "JazzCash" : "Easypaisa";
  let receipt = "";
  if (ok) {
    const key = `claim-${id}`;
    // receipt number allocated with retry, so two confirmations at once never share one
    const inserted = await insertPayment(supabase, {
      campus_id: me.campus_id, family_id: c!.family_id, invoice_id: c!.invoice_id, amount_paisa: c!.amount_paisa,
      mode: c!.mode, reference: `TID ${c!.txn_id}`, received_by: me.id, idempotency_key: key,
    }, "");
    receipt = inserted.receipt_no;
    if (inserted.error) {
      await supabase.from("payment_claims").update({ status: "pending", decided_by: null, decided_at: null }).eq("id", id);
      fail(inserted.error);
    }
    if (inserted.already) {
      const { data: was } = await supabase.from("payments").select("receipt_no").eq("idempotency_key", key).maybeSingle();
      receipt = was?.receipt_no ?? receipt;
    }
    const { data: p } = await supabase.from("payments").select("id").eq("idempotency_key", key).maybeSingle();
    if (p) await supabase.from("payment_claims").update({ payment_id: p.id }).eq("id", id);
  }
  // tell the family on WhatsApp or SMS
  const amount = `Rs ${Math.round(Number(c!.amount_paisa) / 100).toLocaleString("en-PK")}`;
  await queueForFamilies(supabase, {
    campusId: me.campus_id, families: [fam], kind: "notice",
    text: () => ok
      ? `${me.campus_name}: ${amount} fee received by ${mode} (TID ${c!.txn_id}). Receipt ${receipt}. Shukriya.`
      : `${me.campus_name}: we could not find your ${mode} payment of ${amount} (TID ${c!.txn_id}). ${c!.reason}. Please call the school office.`,
  });
  revalidatePath("/accounts/online");
  redirect(`/accounts/online?saved=${ok ? "confirmed" : "rejected"}`);
}

// Outstanding tab: a fee reminder to one family (family_id) or to every family with dues in a class (class_id, or all).
// Unlike the bulk reminder in Messages, it does not skip a family reminded lately when asked for one by name.
export async function remindDues(f: FormData) {
  const me = await requireRole("accountant", "principal", "owner");
  const supabase = await createClient();
  const one = str(f, "family_id");
  const cls = str(f, "class_id");
  const back = (q: string) => `/accounts/dues?${cls ? `class=${cls}&` : ""}${q}`;
  let ids: string[];
  if (one) ids = [one];
  else {
    const owing = await allRows<{ family_id: string }>((a, b) =>
      supabase.from("family_balances").select("family_id").gt("balance_paisa", 0).order("family_id").range(a, b));
    ids = owing.map((o) => o.family_id);
    if (cls) {
      const kids = await allRows<{ family_id: string }>((a, b) => supabase.from("students").select("family_id, sections!inner(class_id)")
        .eq("status", "enrolled").eq("sections.class_id", cls).order("id").range(a, b) as unknown as PromiseLike<{ data: { family_id: string }[] | null; error: { message: string } | null }>);
      const inCls = new Set(kids.map((k) => k.family_id));
      ids = ids.filter((id) => inCls.has(id));
    }
  }
  if (!ids.length) redirect(back("reminded=0"));
  const balance = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase.from("family_balances").select("family_id, balance_paisa").in("family_id", ids.slice(i, i + 150));
    for (const r of data ?? []) balance.set(r.family_id as string, Number(r.balance_paisa));
  }
  const families = (await familiesByIds(supabase, ids)).filter((x) => (balance.get(x.id) ?? 0) > 0);
  const { data: inv } = await supabase.from("invoices").select("due_on").order("billing_month", { ascending: false }).limit(1).maybeSingle();
  const res = await queueForFamilies(supabase, {
    campusId: me.campus_id, families, kind: "fee_reminder", fees: !one,
    text: (fam) => feeReminderText({ familyName: fam.name, balancePaisa: balance.get(fam.id) ?? 0, dueOn: inv?.due_on ?? null, campus: me.campus_name }),
  });
  if (res.error) redirect(back(`error=${encodeURIComponent(res.error)}`));
  const d = await deliverQueued(supabase);
  revalidatePath("/accounts/dues");
  revalidatePath("/accounts/messages");
  redirect(back(`reminded=${res.queued}&skipped=${res.skipped}&sent=${d.sent}`));
}
