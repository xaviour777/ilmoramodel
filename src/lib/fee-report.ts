import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";

export type FeeReportRow = {
  student: string; classSection: string; family: string; challanNo: string;
  total: number; received: number; balance: number; date: string; method: string; receivedBy: string;
};
export type FeeReportParams = { tab: string; period: string; campusId: string; classId: string; month: string };

export function feeReportRange(period: string, month: string) {
  const today = todayPK();
  if (period === "weekly") {
    const end = new Date(today + "T00:00:00Z"); const start = new Date(end); start.setUTCDate(end.getUTCDate() - 6);
    return { from: start.toISOString().slice(0, 10), to: today, label: "Last 7 days" };
  }
  if (period === "monthly") {
    const m = /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
    const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
    return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, "0")}`, label: m };
  }
  return { from: today, to: today, label: "Today" };
}

const MODE: Record<string, string> = { cash: "Cash", jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_deposit: "Bank", bank: "Bank", cheque: "Cheque" };

// Submitted = payments received in the period. Pending = challans of the
// period month (or all open challans for daily/weekly) with balance and no
// payment. Partial = some paid, balance left. One row per challan/payment,
// totals from invoice_lines and payments, so the list cannot mismatch.
export async function loadFeeReport(p: FeeReportParams): Promise<{ rows: FeeReportRow[]; range: ReturnType<typeof feeReportRange> }> {
  const supabase = await createClient();
  const range = feeReportRange(p.period, p.month);
  const fromTs = new Date(range.from + "T00:00:00+05:00").toISOString();
  const toTs = new Date(range.to + "T23:59:59+05:00").toISOString();
  const [{ data: invoices }, { data: payments }, { data: students }, { data: sections }, { data: classes }, { data: families }] = await Promise.all([
    supabase.from("invoices").select("id, family_id, challan_no, billing_month, due_on, campus_id").eq("campus_id", p.campusId).order("billing_month", { ascending: false }).limit(20000),
    supabase.from("payments").select("id, family_id, invoice_id, amount_paisa, mode, received_at, receipt_no, received_by").eq("campus_id", p.campusId).order("received_at", { ascending: false }).limit(20000),
    supabase.from("students").select("id, full_name, family_id, section_id").eq("status", "enrolled").limit(20000),
    supabase.from("sections").select("id, name, class_id"),
    supabase.from("classes").select("id, name"),
    supabase.from("families").select("id, name").limit(20000),
  ]);
  const className = new Map((classes ?? []).map((c) => [c.id, c.name as string]));
  const secLabel = new Map((sections ?? []).map((s) => [s.id, `${className.get(s.class_id) ?? ""}-${s.name}`]));
  const secClass = new Map((sections ?? []).map((s) => [s.id, s.class_id as string]));
  const famName = new Map((families ?? []).map((f) => [f.id, f.name as string]));
  const kidsOf = new Map<string, typeof students>();
  for (const s of students ?? []) kidsOf.set(s.family_id, [...(kidsOf.get(s.family_id) ?? []), s]);
  const inClass = (familyId: string) => !p.classId || (kidsOf.get(familyId) ?? []).some((k) => k.section_id && secClass.get(k.section_id) === p.classId);
  const kidLabel = (familyId: string) => {
    const kids = (kidsOf.get(familyId) ?? []).filter((k) => !p.classId || (k.section_id && secClass.get(k.section_id) === p.classId));
    return {
      student: kids.map((k) => k.full_name).join(", ") || famName.get(familyId) || "",
      classSection: [...new Set(kids.map((k) => (k.section_id ? secLabel.get(k.section_id) : "")).filter(Boolean))].join(", "),
    };
  };
  const invIds = (invoices ?? []).map((i) => i.id);
  const lineTotal = new Map<string, number>();
  for (let i = 0; i < invIds.length; i += 150) {
    const { data } = await supabase.from("invoice_lines").select("invoice_id, amount_paisa").in("invoice_id", invIds.slice(i, i + 150)).limit(20000);
    for (const l of data ?? []) lineTotal.set(l.invoice_id, (lineTotal.get(l.invoice_id) ?? 0) + Number(l.amount_paisa));
  }
  const paidOf = new Map<string, number>(); const lastPay = new Map<string, NonNullable<typeof payments>[number]>();
  for (const pay of payments ?? []) {
    if (!pay.invoice_id) continue;
    paidOf.set(pay.invoice_id, (paidOf.get(pay.invoice_id) ?? 0) + Number(pay.amount_paisa));
    if (!lastPay.has(pay.invoice_id)) lastPay.set(pay.invoice_id, pay);
  }
  const receiverIds = [...new Set((payments ?? []).map((x) => x.received_by).filter(Boolean))] as string[];
  const { data: profiles } = receiverIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", receiverIds) : { data: [] };
  const receiver = new Map((profiles ?? []).map((x) => [x.id, x.full_name as string]));

  if (p.tab === "submitted") {
    const invOf = new Map((invoices ?? []).map((i) => [i.id, i]));
    const rows = (payments ?? [])
      .filter((pay) => pay.received_at >= fromTs && pay.received_at <= toTs && inClass(pay.family_id))
      .map((pay) => {
        const inv = pay.invoice_id ? invOf.get(pay.invoice_id) : undefined;
        const total = inv ? lineTotal.get(inv.id) ?? 0 : 0;
        const received = inv ? paidOf.get(inv.id) ?? 0 : Number(pay.amount_paisa);
        return {
          ...kidLabel(pay.family_id), family: famName.get(pay.family_id) ?? "",
          challanNo: inv?.challan_no ?? pay.receipt_no ?? "", total,
          received: Number(pay.amount_paisa), balance: Math.max(0, total - received),
          date: new Date(pay.received_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" }),
          method: MODE[pay.mode] ?? pay.mode, receivedBy: receiver.get(pay.received_by ?? "") ?? "",
        };
      });
    return { rows, range };
  }
  const rows: FeeReportRow[] = [];
  for (const inv of invoices ?? []) {
    if (p.period === "monthly" && inv.billing_month !== `${range.from}`) continue;
    if (!inClass(inv.family_id)) continue;
    const total = lineTotal.get(inv.id) ?? 0;
    const received = paidOf.get(inv.id) ?? 0;
    const balance = total - received;
    if (balance <= 0) continue;
    if (p.tab === "partial" ? received <= 0 : received > 0) continue;
    const last = lastPay.get(inv.id);
    rows.push({
      ...kidLabel(inv.family_id), family: famName.get(inv.family_id) ?? "", challanNo: inv.challan_no,
      total, received, balance,
      date: last ? new Date(last.received_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" }) : inv.due_on,
      method: last ? MODE[last.mode] ?? last.mode : "—",
      receivedBy: last ? receiver.get(last.received_by ?? "") ?? "" : "",
    });
  }
  rows.sort((a, b) => b.balance - a.balance);
  return { rows, range };
}
