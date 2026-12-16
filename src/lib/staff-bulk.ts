"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { mobilePK } from "@/lib/messages";
import { tempPassword, showLogin } from "@/lib/temp-password";

export type BulkRow = {
  line: number; name: string; phone: string; role: string; cls: string; email: string;
  status: "added" | "skipped" | "error"; note: string; code?: string; login?: string; password?: string;
};
export type BulkState = { rows?: BulkRow[]; error?: string; reset?: boolean } | null;

const ROLES: Record<string, string> = { teacher: "teacher", t: "teacher", accountant: "accountant", accounts: "accountant", office: "accountant" };
const norm = (s: string) => s.toLowerCase().replace(/^class\s*/, "").replace(/[^a-z0-9]/g, "");

// One line per person, pasted from Excel or a CSV file:
//   Name, Mobile, Role (teacher/accountant, empty = teacher), Class teacher of (e.g. "Class 5-A", empty = none),
//   Login ID (optional email such as aneesa@modelschool.edu.pk; empty = login on the mobile number)
function parse(text: string) {
  return text.split(/\r?\n/).map((raw, i) => ({ raw: raw.trim(), line: i + 1 }))
    .filter((r) => r.raw)
    .map(({ raw, line }) => {
      // no tabs or commas, e.g. "Memoona Aslam 03095024947 FA part 2": the name is what comes before the
      // mobile; the words after it (degree, subject) are left out
      const loose = !raw.includes("\t") && !raw.includes(",") ? raw.match(/^(.*?)\s*((?:\+?92|0)\s?3\d{2}[\s-]?\d{7})(?:\s|$)/) : null;
      if (loose && loose[1].trim()) return { line, name: loose[1].trim(), phone: loose[2], role: "", cls: "", email: "" };
      const cells = (raw.includes("\t") ? raw.split("\t") : raw.split(",")).map((c) => c.trim().replace(/^"|"$/g, ""));
      return { line, name: cells[0] ?? "", phone: cells[1] ?? "", role: (cells[2] ?? "").toLowerCase(), cls: cells[3] ?? "", email: (cells[4] ?? "").toLowerCase() };
    })
    // a header row from the template
    .filter((r) => !(r.line === 1 && /name/i.test(r.name) && /mobile|phone/i.test(r.phone)));
}

// Add many teachers at once: each gets a staff ID (MT-0001…), a login on their mobile number,
// and, when a class is given, becomes that section's class teacher. Passwords come back once.
export async function bulkAddStaff(_prev: BulkState, f: FormData): Promise<BulkState> {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const lines = parse(String(f.get("rows") ?? ""));
  const makeLogins = f.get("logins") === "on";
  if (!lines.length) return { error: "Paste at least one line: Name, Mobile, Role, Class." };
  if (lines.length > 300) return { error: "Up to 300 people at a time. Split the list." };

  const [{ data: existing }, { data: secs }] = await Promise.all([
    supabase.from("profiles").select("phone").eq("campus_id", me.campus_id).in("role", ["principal", "teacher", "accountant", "owner"]),
    supabase.from("sections").select("id, name, class_teacher_id, classes!inner(name, campus_id)").eq("classes.campus_id", me.campus_id),
  ]);
  const taken = new Set((existing ?? []).map((p) => mobilePK(p.phone)).filter(Boolean) as string[]);
  type Sec = { id: string; name: string; class_teacher_id: string | null; classes: { name: string } };
  const sections = (secs ?? []) as unknown as Sec[];

  // "Class 5-A", "5 A", "5A", "Nursery-B", "Class 9-Green", "Class 3-Girls Pink", or just "Class 5" when it has one section
  const findSection = (txt: string): Sec | string => {
    const t = txt.trim(), key = norm(t);
    const exact = sections.filter((x) => norm(x.classes.name) + norm(x.name) === key);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return `"${t}" matches more than one section. Write it like ${exact[0].classes.name}-${exact[0].name}.`;
    const inClass = sections.filter((x) => norm(x.classes.name) === key);
    if (inClass.length === 1) return inClass[0];
    if (inClass.length > 1) return `${inClass[0].classes.name} has ${inClass.length} sections: write the section too, e.g. ${inClass[0].classes.name}-${inClass[0].name}.`;
    return `No class "${t}" in this campus. Add it in Classes first, or fix the spelling.`;
  };

  const out: BulkRow[] = [];
  const usedSections = new Set<string>();
  for (const r of lines) {
    const row: BulkRow = { ...r, role: ROLES[r.role] ?? (r.role ? r.role : "teacher"), status: "error", note: "" };
    out.push(row);
    if (!r.name) { row.note = "Name is empty."; continue; }
    const intl = mobilePK(r.phone);
    if (!intl) { row.note = "Mobile number is not right. Write it like 03001234567."; continue; }
    if (!["teacher", "accountant"].includes(row.role)) { row.note = "Role must be teacher or accountant."; continue; }
    if (taken.has(intl)) { row.status = "skipped"; row.note = "Already added (same mobile)."; continue; }
    if (r.email && !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(r.email)) { row.note = "Login ID must be an email like aneesa@modelschool.edu.pk."; continue; }

    let sec: Sec | null = null;
    if (r.cls) {
      const s = findSection(r.cls);
      if (typeof s === "string") { row.note = s; continue; }
      if (usedSections.has(s.id)) { row.note = `${s.classes.name}-${s.name} is given to someone above in this list.`; continue; }
      sec = s;
    }

    const { data: p, error } = await supabase.from("profiles")
      .insert({ campus_id: me.campus_id, role: row.role, full_name: r.name, phone: "0" + intl.slice(2), ...(r.email ? { email: r.email } : {}) })
      .select("id, employee_code").single();
    if (error || !p) { row.note = error?.message ?? "Could not add."; continue; }
    taken.add(intl);
    row.status = "added";
    row.code = p.employee_code ?? undefined;
    const notes: string[] = [];

    if (sec) {
      const { error: e2 } = await supabase.from("sections").update({ class_teacher_id: p.id }).eq("id", sec.id);
      if (e2) notes.push(`Class not set: ${e2.message}`);
      else { usedSections.add(sec.id); notes.push(`Class teacher of ${sec.classes.name}-${sec.name}${sec.class_teacher_id ? " (replaced the old one)" : ""}`); }
    }
    if (makeLogins) {
      const password = tempPassword();
      const { data: login, error: e3 } = await supabase.rpc("school_set_login", { p_profile: p.id, p_password: password });
      if (e3) notes.push(`No login: ${e3.message}`);
      else { row.login = showLogin(String(login ?? "")); row.password = password; }
    }
    row.note = notes.join(" · ");
  }

  revalidatePath("/principal/staff");
  revalidatePath("/principal/classes");
  return { rows: out };
}

// Forgot to print the slips? New passwords for the picked staff of this campus, shown once as slips.
export async function resetStaffLogins(_prev: BulkState, f: FormData): Promise<BulkState> {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const ids = f.getAll("ids").map(String).filter(Boolean);
  if (!ids.length) return { error: "Tick at least one person." };
  const { data: people } = await supabase.from("profiles")
    .select("id, full_name, phone, role, employee_code, user_id")
    .eq("campus_id", me.campus_id).in("role", ["teacher", "accountant"]).in("id", ids).order("employee_code");
  const out: BulkRow[] = [];
  for (const [i, p] of (people ?? []).entries()) {
    const row: BulkRow = { line: i + 1, name: p.full_name, phone: p.phone ?? "", role: p.role, cls: "", email: "", status: "added", note: "", code: p.employee_code ?? undefined };
    const password = tempPassword();
    const { data: login, error } = await supabase.rpc("school_set_login", { p_profile: p.id, p_password: password });
    if (error) { row.status = "error"; row.note = error.message; }
    else { row.login = showLogin(String(login ?? "")); row.password = password; }
    out.push(row);
  }
  revalidatePath("/principal/staff");
  return { rows: out, reset: true };
}
