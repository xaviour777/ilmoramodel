"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { todayPK } from "@/lib/format";
import { cnic } from "@/lib/board-form";
import { advanceState, salaryFor, lateCut, leaveCut, DEFAULT_RULES, PAY_MODE, type StaffRules } from "@/lib/payroll";
import { tempPassword, type LoginState } from "@/lib/temp-password";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const paisa = (f: FormData, k: string) => Math.max(0, Math.round(Number(str(f, k).replace(/,/g, "")) * 100) || 0);
const go = (path: string, error?: string, ok?: string): never => {
  const sep = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path}${sep}error=${encodeURIComponent(error)}`);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${ok ? `${sep}saved=${ok}` : ""}`);
};
const office = () => requireRole("principal", "owner", "accountant");

// ---------- Staff record ----------
export async function saveStaffBasic(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const id = str(f, "profile_id");
  const picked = str(f, "role");
  const role = ["teacher", "non_teaching", "accountant", "principal"].includes(picked) ? (picked === "non_teaching" ? "teacher" : picked) : undefined;
  const { error } = await supabase.from("profiles").update({
    full_name: str(f, "full_name"), phone: str(f, "phone") || null, email: str(f, "email") || null,
    ...(role ? { role } : {}), is_active: f.get("is_active") === "on",
  }).eq("id", id);
  let catError: string | undefined;
  if (!error && role) {
    const res = await supabase.from("staff_details").upsert(
      { profile_id: id, campus_id: me.campus_id, staff_category: picked === "non_teaching" ? "non_teaching" : "teaching" },
      { onConflict: "profile_id" },
    );
    catError = res.error?.message;
  }
  go(`/principal/staff/${id}`, error?.message ?? (catError ? `Saved, but the Teaching or Non-Teaching category could not be saved: ${catError}` : undefined), "basic");
}

export async function saveStaffDetails(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const id = str(f, "profile_id");
  if (str(f, "cnic") && !cnic(str(f, "cnic"))) go(`/principal/staff/${id}`, "CNIC must have 13 digits, like 35202-1234567-1.");
  const row: Record<string, unknown> = { profile_id: id, campus_id: me.campus_id, updated_at: new Date().toISOString() };
  const text = ["designation", "gender", "father_or_husband", "marital_status", "address", "emergency_phone", "qualification", "education", "experience", "bank_name", "account_title", "account_no", "wallet_no"];
  // each form sends only its own fields, so only those are written
  for (const k of text) if (f.has(k)) row[k] = str(f, k) || null;
  for (const k of ["date_of_birth", "joining_date"]) if (f.has(k)) row[k] = str(f, k) || null;
  if (f.has("cnic")) row.cnic = cnic(str(f, "cnic"));
  if (f.has("basic_salary")) row.basic_salary_paisa = paisa(f, "basic_salary");
  if (f.has("allowance")) row.allowance_paisa = paisa(f, "allowance");
  if (f.has("pay_mode") && PAY_MODE[str(f, "pay_mode")]) row.pay_mode = str(f, "pay_mode");
  const { error } = await supabase.from("staff_details").upsert(row, { onConflict: "profile_id" });
  go(`/principal/staff/${id}`, error?.message, "details");
}

export async function giveAdvance(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const id = str(f, "profile_id");
  const amount = paisa(f, "amount");
  if (!amount) go(`/principal/staff/${id}`, "Write the advance amount.");
  const { error } = await supabase.from("salary_advances").insert({
    campus_id: me.campus_id, profile_id: id, amount_paisa: amount, monthly_cut_paisa: paisa(f, "monthly_cut"),
    given_on: str(f, "given_on") || todayPK(), reason: str(f, "reason") || null, given_by: me.id,
  });
  go(`/principal/staff/${id}`, error?.message, "advance");
}

// ---------- Monthly salary sheet ----------
const SHEET = "/principal/staff/salaries";

export async function makeSalarySheet(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const month = str(f, "month");
  if (!/^\d{4}-\d{2}$/.test(month)) go(SHEET, "Choose the month.");
  const first = `${month}-01`;
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const [{ data: staff }, { data: details }, { data: done }, { data: marks }, { data: advances }, { data: cuts }, { data: ruleRow }] = await Promise.all([
    supabase.from("profiles").select("id").in("role", ["principal", "teacher", "accountant"]).eq("is_active", true),
    supabase.from("staff_details").select("profile_id, basic_salary_paisa, allowance_paisa, pay_mode"),
    supabase.from("salary_payments").select("profile_id").eq("month", first),
    supabase.from("staff_attendance").select("profile_id, status, late_minutes").in("status", ["absent", "late", "leave"]).gte("date", first).lt("date", next),
    supabase.from("salary_advances").select("id, profile_id, amount_paisa, monthly_cut_paisa, given_on"),
    supabase.from("salary_payments").select("profile_id, advance_cut_paisa"),
    supabase.from("staff_rules").select("*").eq("campus_id", me.campus_id).maybeSingle(),
  ]);
  const rules: StaffRules = { ...DEFAULT_RULES, ...(ruleRow ?? {}) };
  const have = new Set((done ?? []).map((d) => d.profile_id));
  const det = new Map((details ?? []).map((d) => [d.profile_id, d]));
  const rows = [];
  for (const s of staff ?? []) {
    const d = det.get(s.id);
    if (have.has(s.id) || !d || !Number(d.basic_salary_paisa)) continue;
    const mine = (marks ?? []).filter((a) => a.profile_id === s.id);
    const absentDays = mine.filter((a) => a.status === "absent").length;
    const adv = advanceState((advances ?? []).filter((a) => a.profile_id === s.id),
      (cuts ?? []).filter((c) => c.profile_id === s.id).reduce((t, c) => t + Number(c.advance_cut_paisa), 0));
    const basic = Number(d.basic_salary_paisa), allowance = Number(d.allowance_paisa);
    const late = lateCut(rules, mine.filter((a) => a.status === "late").map((a) => Number(a.late_minutes) || 0), basic);
    const leave = leaveCut(rules, mine.filter((a) => a.status === "leave").length, basic);
    const { absence, net: beforeAdvance } = salaryFor({ basic, allowance, absentDays, cutAbsence: rules.cut_absent, otherCut: late.cut + leave.cut, advanceCut: 0 });
    const advanceCut = Math.min(adv.dueNow, beforeAdvance);
    rows.push({
      campus_id: me.campus_id, profile_id: s.id, month: first, basic_paisa: basic, allowance_paisa: allowance,
      absent_days: absentDays, absence_cut_paisa: absence, advance_cut_paisa: advanceCut, net_paisa: beforeAdvance - advanceCut,
      late_days: late.days, late_minutes: late.minutes, late_cut_paisa: late.cut, leave_days: leave.extra, leave_cut_paisa: leave.cut,
      pay_mode: d.pay_mode, created_by: me.id,
    });
  }
  if (!rows.length) go(`${SHEET}?month=${month}`, have.size ? "Everyone already has this month's salary." : "Set each person's salary on their staff page first.");
  const { error } = await supabase.from("salary_payments").insert(rows);
  go(`${SHEET}?month=${month}`, error?.message, `made-${rows.length}`);
}

export async function updateSalary(f: FormData) {
  await office();
  const supabase = await createClient();
  const id = str(f, "salary_id");
  const back = `${SHEET}?month=${str(f, "month")}`;
  const { data: r } = await supabase.from("salary_payments").select("*").eq("id", id).single();
  if (!r) go(back, "Salary not found.");
  if (r!.status === "paid") go(back, "This salary is already paid.");
  if (f.get("remove") === "1") {
    const { error } = await supabase.from("salary_payments").delete().eq("id", id);
    go(back, error?.message, "removed");
  }
  const bonus = paisa(f, "bonus"), otherCut = paisa(f, "other_cut"), advanceCut = paisa(f, "advance_cut");
  // the late cut can be lowered or forgiven here; absent and leave cuts come from attendance
  const lateCutNow = f.has("late_cut") ? paisa(f, "late_cut") : Number(r!.late_cut_paisa ?? 0);
  const net = Math.max(0, Number(r!.basic_paisa) + Number(r!.allowance_paisa) + bonus - Number(r!.absence_cut_paisa)
    - Number(r!.leave_cut_paisa ?? 0) - lateCutNow - otherCut - advanceCut);
  const { error } = await supabase.from("salary_payments").update({
    bonus_paisa: bonus, other_cut_paisa: otherCut, advance_cut_paisa: advanceCut, late_cut_paisa: lateCutNow, net_paisa: net, note: str(f, "note") || null,
  }).eq("id", id);
  go(back, error?.message, "salary");
}

export async function paySalary(f: FormData) {
  await office();
  const supabase = await createClient();
  const back = `${SHEET}?month=${str(f, "month")}`;
  const mode = PAY_MODE[str(f, "pay_mode")] ? str(f, "pay_mode") : "cash";
  const { error } = await supabase.from("salary_payments").update({
    status: "paid", paid_on: str(f, "paid_on") || todayPK(), pay_mode: mode, reference: str(f, "reference") || null,
  }).eq("id", str(f, "salary_id")).eq("status", "due");
  go(back, error?.message, "paid");
}

// ---------- Class coordinator ----------
export async function saveCoordinator(f: FormData) {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const id = str(f, "profile_id");
  const classes = f.getAll("class_id").map(String);
  const { error } = await supabase.rpc("set_coordinator_classes", { p_profile: id, p_classes: classes });
  // the title on their record follows, unless the principal wrote another one
  if (!error && classes.length) {
    const { data: d } = await supabase.from("staff_details").select("designation").eq("profile_id", id).maybeSingle();
    if (!d?.designation) await supabase.from("staff_details").upsert({ profile_id: id, campus_id: (await office()).campus_id, designation: "Coordinator" }, { onConflict: "profile_id" });
  }
  go(`/principal/staff/${id}`, error?.message, "coordinator");
}

// ---------- Classes and subjects from the teacher's own page ----------
// Ticked sections make them class teacher (replacing whoever had it); ticked
// section-subjects make them the subject teacher. Unticked ones they had are cleared.
export async function saveTeacherClasses(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const id = str(f, "profile_id");
  const back = `/principal/staff/${id}`;
  const ct = f.getAll("ct").map(String).filter(Boolean);
  const ss = f.getAll("ss").map(String).filter((v) => v.includes("|")).map((v) => v.split("|"));

  const clearCt = supabase.from("sections").update({ class_teacher_id: null }).eq("class_teacher_id", id);
  const r1 = await (ct.length ? clearCt.not("id", "in", `(${ct.join(",")})`) : clearCt);
  if (r1.error) go(back, r1.error.message);
  if (ct.length) {
    const r = await supabase.from("sections").update({ class_teacher_id: id }).in("id", ct);
    if (r.error) go(back, r.error.message);
  }

  const { data: mine } = await supabase.from("section_subjects").select("section_id, subject_id").eq("teacher_id", id).eq("campus_id", me.campus_id);
  const keep = new Set(ss.map(([a, b]) => `${a}|${b}`));
  for (const m of mine ?? []) {
    if (keep.has(`${m.section_id}|${m.subject_id}`)) continue;
    const r = await supabase.from("section_subjects").update({ teacher_id: null }).eq("section_id", m.section_id).eq("subject_id", m.subject_id);
    if (r.error) go(back, r.error.message);
  }
  const had = new Set((mine ?? []).map((m) => `${m.section_id}|${m.subject_id}`));
  for (const [sec, sub] of ss) {
    if (had.has(`${sec}|${sub}`)) continue;
    const r = await supabase.from("section_subjects").update({ teacher_id: id }).eq("section_id", sec).eq("subject_id", sub);
    if (r.error) go(back, r.error.message);
  }
  go(back, undefined, "classes");
}

// ---------- Move to another campus (director) ----------
export async function moveStaffCampus(f: FormData) {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const id = str(f, "profile_id");
  const campus = str(f, "campus_id");
  if (!campus) go(`/principal/staff/${id}`, "Pick a campus first.");
  const { error } = await supabase.rpc("move_staff_campus", { p_profile: id, p_campus: campus });
  if (error) go(`/principal/staff/${id}`, error.message);
  // they are no longer on this campus, so their record here is gone: back to the list
  go("/principal/staff", undefined, "moved");
}

// ---------- Late and leave rules ----------
export async function saveStaffRules(f: FormData) {
  const me = await office();
  const supabase = await createClient();
  const rule = ["none", "per_minute", "per_late", "lates_to_day"].includes(str(f, "late_rule")) ? str(f, "late_rule") : "none";
  const int = (k: string, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(str(f, k)));
    return str(f, k) !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const starts = /^\d{2}:\d{2}/.test(str(f, "starts_at")) ? str(f, "starts_at").slice(0, 5) : "08:00";
  const half = int("half_day_minutes", 0, 600, 0);
  const { error } = await supabase.from("staff_rules").upsert({
    campus_id: me.campus_id, starts_at: starts, grace_minutes: int("grace_minutes", 0, 180, 10), late_rule: rule,
    late_amount_paisa: paisa(f, "late_amount"), lates_per_day: int("lates_per_day", 1, 31, 3), half_day_minutes: half || null,
    paid_leaves: int("paid_leaves", 0, 31, 0), cut_absent: f.get("cut_absent") === "on", updated_by: me.id, updated_at: new Date().toISOString(),
  }, { onConflict: "campus_id" });
  go(`${SHEET}?month=${str(f, "month")}`, error?.message, "rules");
}

// ---------- Gate scan (staff QR card) ----------
export type GateResult = { ok: boolean; kind?: "in" | "out" | "already"; name?: string; late?: number; at?: string; error?: string };
export async function gateScan(code: string): Promise<GateResult> {
  await office();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_gate_scan", { p_code: code });
  if (error) return { ok: false, error: error.message };
  return data as GateResult;
}

// ---------- Logins ----------
// The principal makes or resets a login for a teacher or office person (email, else mobile).
// The new password is shown once on screen and never kept.
export async function giveLogin(_prev: LoginState, f: FormData): Promise<LoginState> {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const password = tempPassword();
  const { data, error } = await supabase.rpc("school_set_login", { p_profile: str(f, "profile_id"), p_password: password });
  if (error) return { error: error.message };
  revalidatePath("/principal/staff");
  return { ok: true, login: String(data ?? ""), password, name: str(f, "name") };
}
