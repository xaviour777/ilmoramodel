import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { mobilePK, type ChannelChoice } from "@/lib/messages";
import { allRows, type FamilyContact } from "@/lib/outbox";

// Shared data for the Students lists (All Students / Class Lists / Section
// Lists / Reports), the printable student list and the CSV export, so every
// surface shows the same students for the same filter.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ListView = "all" | "classes" | "sections" | "reports";
export type ReportKind = "all" | "fees" | "absent" | "low" | "left" | "struck_off" | "passed_out";

export const REPORTS: { id: ReportKind; label: string; about: string }[] = [
  { id: "all", label: "All enrolled students", about: "Every student studying now, with class, roll, phone and fee due." },
  { id: "fees", label: "Fee due", about: "Students whose family still has a fee balance to pay." },
  { id: "absent", label: "Absent often", about: "3 or more absences in the last 3 weeks." },
  { id: "low", label: "Below 50%", about: "Average of published marks this session is below 50%." },
  { id: "left", label: "Left the school", about: "Students recorded as left. Their records and history stay." },
  { id: "struck_off", label: "Struck off", about: "Students struck off the roll. Their records and history stay." },
  { id: "passed_out", label: "Passed out", about: "Students who finished and passed out of the school." },
];

export const STATUS_LABEL: Record<string, string> = {
  enrolled: "Studying", left: "Left", struck_off: "Struck off", passed_out: "Passed out",
};

export const parseView = (v: string | undefined): ListView =>
  v === "classes" || v === "sections" || v === "reports" ? v : "all";

export const parseReport = (v: string | undefined): ReportKind =>
  REPORTS.some((r) => r.id === v) ? (v as ReportKind) : "all";

export const reportLabel = (r: ReportKind) => REPORTS.find((x) => x.id === r)?.label ?? "Students";

const DAY = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Student ids from a form or a link: repeated fields and/or comma lists,
// de-duplicated, only real uuids, capped so one action stays one action.
export function parseIds(values: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    for (const part of String(v ?? "").split(",")) {
      const id = part.trim();
      if (UUID.test(id) && !out.includes(id)) out.push(id);
      if (out.length >= 1000) return out;
    }
  }
  return out;
}

export type SectionInfo = {
  id: string; name: string; classId: string; className: string; classSort: number; capacity: number | null;
};
export const sectionLabel = (s: SectionInfo) => `${s.className}-${s.name}`;

export type StudentRow = {
  id: string; fullName: string; fatherName: string | null; rollNo: string | null;
  regNo: string | null; boardRegNo: string | null; status: string; photoUrl: string | null;
  sectionId: string | null; classId: string | null; className: string | null; sectionName: string | null;
  classSort: number; familyId: string | null; familyName: string | null;
  phone: string | null; reminderPhone: string | null; reminderChannel: ChannelChoice;
  feeDuePaisa: number; average: number | null; absencesRecent: number;
  attendanceRate: number | null; admittedOn: string | null; leftOn: string | null;
};
export const classSectionLabel = (r: StudentRow) =>
  r.className ? `${r.className}${r.sectionName ? `-${r.sectionName}` : ""}` : "No class";
export const parentPhone = (r: StudentRow) => r.reminderPhone || r.phone;

export type ListContext = {
  sections: SectionInfo[];
  enrolled: number; boys: number; girls: number; newThisSession: number;
  leftThisSession: number; sessionStart: string;
  owingFam: Map<string, number>; owingTotalPaisa: number; feeDueStudents: number;
  absentN: Map<string, number>; absentIds: string[]; lowIds: string[]; atRisk: number;
  avgOf: Map<string, number>; sectionCounts: Map<string, number>; noSection: number;
  statusCounts: Record<string, number>;
};

// Everything the stats, filter counts and class cards need, read once.
// Lists are paged with allRows so a school bigger than 1,000 students is
// never silently cut short.
export async function loadListContext(supabase: Supabase): Promise<ListContext> {
  const today = todayPK();
  const since = new Date(Date.parse(today) - 20 * DAY).toISOString().slice(0, 10);
  const [sectionRows, enrolled, year, owing, absences, resultExams, leftC, struckC, passedC] = await Promise.all([
    allRows<{ id: string; name: string; capacity: number | null; class_id: string; classes: { name: string; sort: number } | null }>(
      (a, b) => supabase.from("sections").select("id, name, capacity, class_id, classes(name, sort)").order("id").range(a, b) as never),
    allRows<{ id: string; gender: string | null; family_id: string | null; section_id: string | null; admitted_on: string | null; created_at: string | null }>(
      (a, b) => supabase.from("students").select("id, gender, family_id, section_id, admitted_on, created_at").eq("status", "enrolled").order("id").range(a, b) as never),
    supabase.from("academic_sessions").select("starts_on").eq("is_current", true).maybeSingle(),
    allRows<{ family_id: string; balance_paisa: number }>(
      (a, b) => supabase.from("family_balances").select("family_id, balance_paisa").gt("balance_paisa", 0).order("family_id").range(a, b) as never),
    allRows<{ student_id: string }>(
      (a, b) => supabase.from("attendance").select("student_id").eq("status", "absent").gte("date", since).order("id").range(a, b) as never),
    supabase.from("exams").select("id, total_marks, terms!inner(academic_sessions!inner(is_current))")
      .eq("status", "results").eq("terms.academic_sessions.is_current", true),
    supabase.from("students").select("id", { count: "exact", head: true }).eq("status", "left"),
    supabase.from("students").select("id", { count: "exact", head: true }).eq("status", "struck_off"),
    supabase.from("students").select("id", { count: "exact", head: true }).eq("status", "passed_out"),
  ]);
  const sections: SectionInfo[] = sectionRows
    .map((s) => ({
      id: s.id, name: s.name, classId: s.class_id, className: s.classes?.name ?? "",
      classSort: s.classes?.sort ?? 0, capacity: s.capacity ?? null,
    }))
    .sort((a, b) => a.classSort - b.classSort || a.className.localeCompare(b.className) || a.name.localeCompare(b.name));

  const examTotal = new Map((resultExams.data ?? []).map((e) => [e.id, e.total_marks || 100]));
  const markRows = examTotal.size
    ? await allRows<{ student_id: string; exam_id: string; obtained: number }>((a, b) =>
        supabase.from("marks").select("student_id, exam_id, obtained").in("exam_id", [...examTotal.keys()])
          .eq("is_absent", false).not("obtained", "is", null).order("id").range(a, b) as never)
    : [];
  const acc = new Map<string, { s: number; n: number }>();
  for (const m of markRows) {
    const c = acc.get(m.student_id) ?? { s: 0, n: 0 };
    c.s += Number(m.obtained) / (examTotal.get(m.exam_id) ?? 100);
    c.n++;
    acc.set(m.student_id, c);
  }
  const avgOf = new Map([...acc.entries()].map(([id, c]) => [id, c.s / c.n]));

  const sessionStart = year.data?.starts_on ?? today.slice(0, 4) + "-01-01";
  const { count: leftThisSession } = await supabase.from("students")
    .select("id", { count: "exact", head: true }).neq("status", "enrolled").gte("left_on", sessionStart);

  const owingFam = new Map(owing.map((o) => [o.family_id, Number(o.balance_paisa)]));
  const absentN = new Map<string, number>();
  for (const a of absences) absentN.set(a.student_id, (absentN.get(a.student_id) ?? 0) + 1);
  const enrolledIds = new Set(enrolled.map((s) => s.id));
  const absentIds = [...absentN.entries()].filter(([id, n]) => n >= 3 && enrolledIds.has(id)).map(([id]) => id);
  const lowIds = enrolled.filter((s) => (avgOf.get(s.id) ?? 1) < 0.5).map((s) => s.id);
  const sectionCounts = new Map<string, number>();
  for (const s of enrolled) if (s.section_id) sectionCounts.set(s.section_id, (sectionCounts.get(s.section_id) ?? 0) + 1);

  return {
    sections,
    enrolled: enrolled.length,
    boys: enrolled.filter((s) => s.gender === "male").length,
    girls: enrolled.filter((s) => s.gender === "female").length,
    newThisSession: enrolled.filter((s) => (s.admitted_on ?? s.created_at?.slice(0, 10) ?? "") >= sessionStart).length,
    leftThisSession: leftThisSession ?? 0,
    sessionStart,
    owingFam,
    owingTotalPaisa: [...owingFam.values()].reduce((t, v) => t + v, 0),
    feeDueStudents: enrolled.filter((s) => s.family_id && owingFam.has(s.family_id)).length,
    absentN, absentIds, lowIds,
    atRisk: new Set([...absentIds, ...lowIds]).size,
    avgOf, sectionCounts,
    noSection: enrolled.filter((s) => !s.section_id).length,
    statusCounts: { left: leftC.count ?? 0, struck_off: struckC.count ?? 0, passed_out: passedC.count ?? 0 },
  };
}

export function reportCount(ctx: ListContext, r: ReportKind): number {
  switch (r) {
    case "fees": return ctx.feeDueStudents;
    case "absent": return ctx.absentIds.length;
    case "low": return ctx.lowIds.length;
    case "left": case "struck_off": case "passed_out": return ctx.statusCounts[r] ?? 0;
    default: return ctx.enrolled;
  }
}

// Classes with their sections, in school order, for the Class Lists cards.
export function classGroups(ctx: ListContext) {
  const groups = new Map<string, { classId: string; className: string; sections: SectionInfo[]; strength: number }>();
  for (const s of ctx.sections) {
    const g = groups.get(s.classId) ?? { classId: s.classId, className: s.className, sections: [], strength: 0 };
    g.sections.push(s);
    g.strength += ctx.sectionCounts.get(s.id) ?? 0;
    groups.set(s.classId, g);
  }
  return [...groups.values()];
}

type Raw = {
  id: string; full_name: string; father_name: string | null; roll_no: string | null;
  admission_no: string | null; board_reg_no: string | null; status: string; section_id: string | null;
  family_id: string | null; photo_url: string | null; admitted_on: string | null; left_on: string | null;
  families: { name: string; phone: string | null; reminder_phone: string | null; reminder_channel: string | null } | null;
  sections: { id: string; name: string; class_id: string; classes: { name: string; sort: number } | null } | null;
};
const COLS = "id, full_name, father_name, roll_no, admission_no, board_reg_no, status, section_id, family_id, photo_url, admitted_on, left_on, " +
  "families(name, phone, reminder_phone, reminder_channel)";

const rollNum = (r: StudentRow) => {
  const n = Number(String(r.rollNo ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER;
};
export const byRoll = (a: StudentRow, b: StudentRow) =>
  a.classSort - b.classSort || (a.sectionName ?? "").localeCompare(b.sectionName ?? "") ||
  rollNum(a) - rollNum(b) || a.fullName.localeCompare(b.fullName);
export const byName = (a: StudentRow, b: StudentRow) => a.fullName.localeCompare(b.fullName);

function toRow(ctx: ListContext, r: Raw): StudentRow {
  return {
    id: r.id, fullName: r.full_name, fatherName: r.father_name, rollNo: r.roll_no,
    regNo: r.admission_no, boardRegNo: r.board_reg_no, status: r.status, photoUrl: r.photo_url,
    sectionId: r.section_id, classId: r.sections?.class_id ?? null,
    className: r.sections?.classes?.name ?? null, sectionName: r.sections?.name ?? null,
    classSort: r.sections?.classes?.sort ?? 9999,
    familyId: r.family_id, familyName: r.families?.name ?? null,
    phone: r.families?.phone ?? null, reminderPhone: r.families?.reminder_phone ?? null,
    reminderChannel: (["whatsapp", "sms"].includes(r.families?.reminder_channel ?? "")
      ? r.families!.reminder_channel : "auto") as ChannelChoice,
    feeDuePaisa: r.family_id ? ctx.owingFam.get(r.family_id) ?? 0 : 0,
    average: ctx.avgOf.get(r.id) ?? null,
    absencesRecent: ctx.absentN.get(r.id) ?? 0,
    attendanceRate: null, admittedOn: r.admitted_on, leftOn: r.left_on,
  };
}

export type ListQuery = {
  q?: string; classId?: string; sectionId?: string; report?: ReportKind;
  ids?: string[]; order?: "name" | "roll";
};

// Every student matching the filter, enriched with fee due, average and
// recent absences. Fee / absent / below-50% are worked out here so the
// page, the print list and the CSV can never disagree.
export async function fetchStudents(supabase: Supabase, ctx: ListContext, opts: ListQuery): Promise<StudentRow[]> {
  const report = opts.report ?? "all";
  let raw: Raw[] = [];
  if (opts.ids?.length) {
    for (let i = 0; i < opts.ids.length; i += 150) {
      const batch = opts.ids.slice(i, i + 150);
      raw.push(...await allRows<Raw>((a, b) => supabase.from("students")
        .select(`${COLS}, sections(id, name, class_id, classes(name, sort))`)
        .in("id", batch).order("full_name").order("id").range(a, b) as never));
    }
  } else {
    const status = report === "left" || report === "struck_off" || report === "passed_out" ? report : "enrolled";
    const q = (opts.q ?? "").replace(/[%,()]/g, "").trim();
    // a phone number finds the family children too
    let familyIds: string[] = [];
    if (q && /\d{4,}/.test(q)) {
      const { data: fams } = await supabase.from("families").select("id")
        .or(`phone.ilike.%${q}%,reminder_phone.ilike.%${q}%`).limit(50);
      familyIds = (fams ?? []).map((f) => f.id);
    }
    const inner = !!opts.classId && !opts.sectionId;
    raw = await allRows<Raw>((a, b) => {
      let query = supabase.from("students")
        .select(`${COLS}, sections${inner ? "!inner" : ""}(id, name, class_id, classes(name, sort))`)
        .eq("status", status).order("full_name").order("id").range(a, b);
      if (opts.sectionId === "none") query = query.is("section_id", null);
      else if (opts.sectionId) query = query.eq("section_id", opts.sectionId);
      else if (opts.classId) query = query.eq("sections.class_id", opts.classId);
      if (q) {
        const ors = [`full_name.ilike.%${q}%`, `roll_no.ilike.%${q}%`, `admission_no.ilike.%${q}%`,
          `legacy_admission_no.ilike.%${q}%`, `board_reg_no.ilike.%${q}%`, `b_form.ilike.%${q}%`];
        if (familyIds.length) ors.push(`family_id.in.(${familyIds.join(",")})`);
        query = query.or(ors.join(","));
      }
      return query as never;
    });
  }
  let rows = raw.map((r) => toRow(ctx, r));
  if (!opts.ids?.length) {
    if (report === "fees") rows = rows.filter((r) => r.feeDuePaisa > 0);
    if (report === "absent") rows = rows.filter((r) => r.absencesRecent >= 3);
    if (report === "low") rows = rows.filter((r) => r.average != null && r.average < 0.5);
  }
  rows.sort(opts.order === "roll" ? byRoll : byName);
  return rows;
}

// Attendance rate for the last 30 days, filled in for the rows on show.
export async function enrichAttendance(supabase: Supabase, rows: StudentRow[]) {
  if (!rows.length) return;
  const since = new Date(Date.parse(todayPK()) - 30 * DAY).toISOString().slice(0, 10);
  const attOf = new Map<string, { p: number; n: number }>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 150) {
    const batch = ids.slice(i, i + 150);
    const att = await allRows<{ student_id: string; status: string }>((a, b) =>
      supabase.from("attendance").select("student_id, status").in("student_id", batch)
        .gte("date", since).order("id").range(a, b) as never);
    for (const a of att) {
      const c = attOf.get(a.student_id) ?? { p: 0, n: 0 };
      c.n++;
      if (a.status === "present" || a.status === "late") c.p++;
      attOf.set(a.student_id, c);
    }
  }
  for (const r of rows) {
    const c = attOf.get(r.id);
    r.attendanceRate = c?.n ? c.p / c.n : null;
  }
}

// ---------- Bulk WhatsApp helpers ----------

// The exact text parents receive: the typed message, signed with the campus
// name unless it already ends with it. The confirm step previews this text.
export function bulkFinalText(message: string, campusName: string): string {
  const text = message.trim();
  if (!campusName || text.toLowerCase().endsWith(campusName.toLowerCase())) return text;
  return `${text}\n${campusName}`;
}

export type BulkFamilies = {
  families: FamilyContact[]; withNumber: number; noNumber: number; noFamilyStudents: number;
};

// One message per family, however many of their children were ticked.
// Families with no usable mobile are counted, never quietly dropped.
export function bulkFamilies(rows: StudentRow[]): BulkFamilies {
  const byId = new Map<string, FamilyContact>();
  let noFamilyStudents = 0;
  for (const r of rows) {
    if (!r.familyId) { noFamilyStudents++; continue; }
    if (!byId.has(r.familyId)) {
      byId.set(r.familyId, {
        id: r.familyId, name: r.familyName ?? "", phone: r.phone,
        reminder_phone: r.reminderPhone, reminder_channel: r.reminderChannel,
      });
    }
  }
  const families = [...byId.values()];
  const withNumber = families.filter((f) => mobilePK(f.reminder_phone) ?? mobilePK(f.phone)).length;
  return { families, withNumber, noNumber: families.length - withNumber, noFamilyStudents };
}

// ---------- CSV ----------

const csvCell = (v: string | number | null | undefined) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t]/.test(s)) s = "'" + s; // never let a name run as a spreadsheet formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function studentsCsv(rows: StudentRow[], opts: { phone?: boolean } = {}): string {
  const phone = opts.phone !== false;
  const head = ["Roll No", "Reg No", "Student Name", "Father Name", "Class", "Section", "Status",
    ...(phone ? ["Parent Phone"] : []),
    "Family Fee Due (Rs)", "Attendance Last 30 Days %", "Average Marks %", "Absences Last 3 Weeks"];
  const lines = rows.map((r) => [
    r.rollNo ?? "", r.regNo ?? "", r.fullName, r.fatherName ?? "", r.className ?? "", r.sectionName ?? "",
    STATUS_LABEL[r.status] ?? r.status,
    ...(phone ? [parentPhone(r) ?? ""] : []),
    r.feeDuePaisa ? String(r.feeDuePaisa / 100) : "0",
    r.attendanceRate == null ? "" : String(Math.round(r.attendanceRate * 100)),
    r.average == null ? "" : String(Math.round(r.average * 100)),
    String(r.absencesRecent),
  ].map(csvCell).join(","));
  return [head.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}
