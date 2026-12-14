// Salary sums. Money is in paisa, like the rest of Prinqo.

export type Advance = { id: string; amount_paisa: number; monthly_cut_paisa: number; given_on: string };

// Past salary cuts pay off the oldest advance first. Returns what is still owed on each,
// and how much to take back this month (each advance's monthly part, never more than it still owes).
export function advanceState(advances: Advance[], cutSoFar: number) {
  let paid = cutSoFar;
  const rows = [...advances].sort((a, b) => a.given_on.localeCompare(b.given_on)).map((a) => {
    const back = Math.min(paid, Number(a.amount_paisa));
    paid -= back;
    return { ...a, left: Number(a.amount_paisa) - back };
  });
  const owed = rows.reduce((t, r) => t + r.left, 0);
  const dueNow = rows.reduce((t, r) => t + Math.min(r.left, Number(r.monthly_cut_paisa) || r.left), 0);
  return { rows, owed, dueNow };
}

// Absent days are cut at basic / 30 a day, the usual private-school rule.
export function salaryFor(p: { basic: number; allowance: number; bonus?: number; absentDays: number; cutAbsence: boolean; otherCut?: number; advanceCut: number }) {
  const absence = p.cutAbsence ? Math.round((p.basic / 30) * p.absentDays) : 0;
  const gross = p.basic + p.allowance + (p.bonus ?? 0);
  const net = Math.max(0, gross - absence - (p.otherCut ?? 0) - p.advanceCut);
  return { absence, net };
}

export const PAY_MODE: Record<string, string> = { bank: "Bank transfer", cash: "Cash", jazzcash: "JazzCash", easypaisa: "Easypaisa" };

// ---------- Late and leave rules (staff_rules, one row per campus) ----------
export type StaffRules = {
  starts_at: string; grace_minutes: number; late_rule: "none" | "per_minute" | "per_late" | "lates_to_day";
  late_amount_paisa: number; lates_per_day: number; half_day_minutes: number | null; paid_leaves: number; cut_absent: boolean;
};
export const DEFAULT_RULES: StaffRules = {
  starts_at: "08:00", grace_minutes: 10, late_rule: "none", late_amount_paisa: 0, lates_per_day: 3, half_day_minutes: null, paid_leaves: 0, cut_absent: true,
};
export const LATE_RULE: Record<StaffRules["late_rule"], string> = {
  none: "No cut for coming late",
  per_minute: "Cut for every minute late",
  per_late: "Fixed cut for each late day",
  lates_to_day: "Every few lates = one day's pay cut",
};

// One day's pay is basic / 30, the same as the absent-day cut.
export const dayPay = (basic: number) => basic / 30;

// The month's late cut. Each late day has its minutes (0 when marked "L" by hand, without the gate scan).
// A late of half_day_minutes or more is cut as half a day instead of the normal rule.
export function lateCut(rules: StaffRules, lates: number[], basic: number) {
  const day = dayPay(basic);
  let cut = 0, halfDays = 0, normal = 0;
  for (const m of lates) {
    if (rules.half_day_minutes && m >= rules.half_day_minutes) { halfDays++; cut += day / 2; continue; }
    normal++;
    if (rules.late_rule === "per_minute") cut += m * Number(rules.late_amount_paisa);
    else if (rules.late_rule === "per_late") cut += Number(rules.late_amount_paisa);
  }
  if (rules.late_rule === "lates_to_day") cut += Math.floor(normal / Math.max(1, rules.lates_per_day)) * day;
  return { days: lates.length, minutes: lates.reduce((t, m) => t + m, 0), halfDays, cut: Math.round(cut) };
}

// Leave days past the free ones are cut like absent days.
export function leaveCut(rules: StaffRules, leaveDays: number, basic: number) {
  const extra = Math.max(0, leaveDays - rules.paid_leaves);
  return { extra, cut: Math.round(dayPay(basic) * extra) };
}

export function rulesSummary(r: StaffRules) {
  const rs = (p: number) => `Rs ${Math.round(Number(p) / 100).toLocaleString("en-PK")}`;
  const late = r.late_rule === "per_minute" ? `${rs(r.late_amount_paisa)} for each minute late`
    : r.late_rule === "per_late" ? `${rs(r.late_amount_paisa)} for each late day`
    : r.late_rule === "lates_to_day" ? `every ${r.lates_per_day} lates cut one day's pay` : "no late cut";
  return [
    `School starts ${r.starts_at.slice(0, 5)}, late after ${r.grace_minutes} min`,
    late,
    r.half_day_minutes ? `${r.half_day_minutes}+ min late = half day cut` : "",
    r.cut_absent ? "absent days cut (basic ÷ 30)" : "absent days not cut",
    `${r.paid_leaves} free leave day${r.paid_leaves === 1 ? "" : "s"} a month, more are cut`,
  ].filter(Boolean).join(" · ");
}

// Salary row → payslip text for WhatsApp.
export type SlipRow = {
  basic_paisa: number; allowance_paisa: number; bonus_paisa: number; absent_days: number; absence_cut_paisa: number;
  late_days?: number; late_minutes?: number; late_cut_paisa?: number; leave_days?: number; leave_cut_paisa?: number;
  advance_cut_paisa: number; other_cut_paisa: number; net_paisa: number; status: string; pay_mode: string | null; paid_on: string | null;
};
export function slipText(r: SlipRow, who: string, campus: string, monthName: string, link?: string) {
  const rs = (p: number) => `Rs ${Math.round(Number(p) / 100).toLocaleString("en-PK")}`;
  const n = (v: unknown) => Number(v ?? 0);
  const lines = [
    `*${campus}*`, `Salary slip: ${monthName}`, `Name: ${who}`, "",
    `Basic: ${rs(r.basic_paisa)}`,
    n(r.allowance_paisa) ? `Allowances: ${rs(r.allowance_paisa)}` : null,
    n(r.bonus_paisa) ? `Bonus: ${rs(r.bonus_paisa)}` : null,
    n(r.absence_cut_paisa) ? `Absent ${r.absent_days} day${r.absent_days === 1 ? "" : "s"}: -${rs(r.absence_cut_paisa)}` : null,
    n(r.leave_cut_paisa) ? `Extra leave ${n(r.leave_days)} day${n(r.leave_days) === 1 ? "" : "s"}: -${rs(n(r.leave_cut_paisa))}` : null,
    n(r.late_cut_paisa) ? `Late ${n(r.late_days)} time${n(r.late_days) === 1 ? "" : "s"}${n(r.late_minutes) ? ` (${n(r.late_minutes)} min)` : ""}: -${rs(n(r.late_cut_paisa))}` : null,
    n(r.advance_cut_paisa) ? `Advance taken back: -${rs(r.advance_cut_paisa)}` : null,
    n(r.other_cut_paisa) ? `Other cut: -${rs(r.other_cut_paisa)}` : null,
    "", `*Net pay: ${rs(r.net_paisa)}*`,
    r.status === "paid" ? `Paid by ${PAY_MODE[r.pay_mode ?? "cash"]}${r.paid_on ? ` on ${r.paid_on}` : ""}` : "Not paid yet",
    link ? `Payslip: ${link}` : null,
  ];
  return lines.filter((l) => l !== null).join("\n");
}
