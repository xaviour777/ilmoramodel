import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct, shortDate, todayPK } from "@/lib/format";
import { LiveRefresh } from "@/components/live-refresh";
import { PageHead, Chips, Empty, Row } from "@/components/ilm";
import { AttendanceSheet, type SheetSearch } from "./sheet";
import { decideStudentLeave } from "./actions";
import { fetchAll } from "@/lib/fetch-all";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";

// Attendance report for the principal (design/Attendance.dc.html).
// Teachers mark attendance in their own app; this page only reads it.

const GOAL = 0.9;
const CHRONIC = 0.8;
const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const wd = (d: string) => ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) + 1; // Mon = 1
const lastYear = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace(/-02-29$/, "-02-28");
const pkTime = (ts: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ts));
const pkDate = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(ts));
const LEVELS = [
  { id: "Primary", test: (n: number) => n <= 5 },
  { id: "Middle", test: (n: number) => n >= 6 && n <= 8 },
  { id: "Matric", test: (n: number) => n >= 9 },
];
const WD = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WDL = ["", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

type Search = { view?: string; period?: string; from?: string; to?: string; cls?: string; gender?: string; cmp?: string; sort?: string } & SheetSearch;
type A = { student_id: string; section_id: string; date: string; status: string; marked_at: string; marked_by: string | null; students: { gender: string | null } | null };

const present = (s: string) => s === "present" || s === "late";
const rate = (rows: { status: string }[]) => (rows.length ? rows.filter((r) => present(r.status)).length / rows.length : null);

export default async function PrincipalAttendance({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();

  const [{ data: term }, { data: sections }, { data: classes }] = await Promise.all([
    supabase.from("terms").select("name, starts_on").lte("starts_on", today).gte("ends_on", today).maybeSingle(),
    supabase.from("sections").select("id, name, class_id, class_teacher_id, classes(name, sort), profiles!sections_class_teacher_id_fkey(full_name, phone)"),
    supabase.from("classes").select("id, name, sort").order("sort"),
  ]);

  // ---------- period, filters and comparison ----------
  const period = ["week", "month", "term", "custom"].includes(sp.period ?? "") ? sp.period! : "month";
  const from = period === "week" ? iso(Date.parse(today) - (wd(today) - 1) * DAY)
    : period === "term" ? term?.starts_on ?? today.slice(0, 8) + "01"
    : period === "custom" && isDate(sp.from) ? sp.from! : today.slice(0, 8) + "01";
  const to = period === "custom" && isDate(sp.to) && sp.to! >= from ? sp.to! : today;
  const span = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  const cmp = ["prev", "year", "goal"].includes(sp.cmp ?? "") ? sp.cmp! : "prev";
  const [cFrom, cTo] = cmp === "year" ? [lastYear(from), lastYear(to)] : [iso(Date.parse(from) - span * DAY), iso(Date.parse(from) - DAY)];
  const cmpLabel = cmp === "goal" ? "the 90% goal" : cmp === "year" ? "same time last year" : period === "week" ? "last week" : period === "month" ? "last month" : "the period before";
  const gender = sp.gender === "male" || sp.gender === "female" ? sp.gender : "";
  const cls = (classes ?? []).find((c) => c.id === sp.cls);

  type Sec = { id: string; name: string; class_id: string; class_teacher_id: string | null; classes: { name: string; sort: number }; profiles: { full_name: string; phone: string | null } | null };
  const secs = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const secById = new Map(secs.map((s) => [s.id, s]));
  const inScope = secs.filter((s) => !cls || s.class_id === cls.id).map((s) => s.id);

  // ---------- attendance rows: this period and the comparison period ----------
  const load = (a: string, b: string) => inScope.length ? fetchAll<A>((f, t) => supabase.from("attendance")
    .select("student_id, section_id, date, status, marked_at, marked_by, students(gender)")
    .gte("date", a).lte("date", b).in("section_id", inScope).order("date").order("student_id").range(f, t) as unknown as PromiseLike<{ data: A[] | null; error: unknown }>) : Promise.resolve([] as A[]);
  const eightWeeks = iso(Date.parse(today) - 55 * DAY);
  const [allNow, allPrev, weekly, todayDone, holidayToday] = await Promise.all([
    load(from, to),
    cmp === "goal" ? Promise.resolve([] as A[]) : load(cFrom, cTo),
    fetchAll<{ section_id: string; date: string; present: number; marked: number }>((f, t) => supabase.from("attendance_by_section_day").select("section_id, date, present, marked")
      .gte("date", eightWeeks).lte("date", today).order("date").order("section_id").range(f, t) as unknown as PromiseLike<{ data: { section_id: string; date: string; present: number; marked: number }[] | null; error: unknown }>),
    supabase.from("attendance_by_section_day").select("section_id").eq("date", today),
    supabase.from("holidays").select("title").lte("starts_on", today).gte("ends_on", today).limit(1).maybeSingle(),
  ]);
  const byGender = (rows: A[]) => (gender ? rows.filter((r) => r.students?.gender === gender) : rows);
  const now = byGender(allNow), prev = byGender(allPrev);

  // ---------- the five cards ----------
  const attNow = rate(now), attPrev = cmp === "goal" ? GOAL : rate(prev);
  const count = (rows: A[], st: string) => rows.filter((r) => r.status === st).length;
  const perStudent = (rows: A[]) => {
    const m = new Map<string, { n: number; p: number; absent: number; late: number; mondays: number; section: string }>();
    for (const r of rows) {
      const c = m.get(r.student_id) ?? { n: 0, p: 0, absent: 0, late: 0, mondays: 0, section: r.section_id };
      c.n++; if (present(r.status)) c.p++;
      if (r.status === "absent") { c.absent++; if (wd(r.date) === 1) c.mondays++; }
      if (r.status === "late") c.late++;
      m.set(r.student_id, c);
    }
    return m;
  };
  // a student needs a few marked days before a rate means anything
  const minDays = Math.min(5, new Set(now.map((r) => r.date)).size);
  const stuNow = perStudent(now), stuPrev = perStudent(prev);
  type Stu = ReturnType<typeof perStudent> extends Map<string, infer V> ? V : never;
  const chronicOf = (m: Map<string, Stu>, min: number) => [...m.entries()].filter(([, c]) => c.n >= Math.max(1, min) && c.p / c.n < CHRONIC);
  const perfectOf = (m: Map<string, Stu>, min: number) => [...m.values()].filter((c) => c.n >= Math.max(1, min) && c.p === c.n).length;
  const chronic = chronicOf(stuNow, minDays).sort((a, b) => a[1].p / a[1].n - b[1].p / b[1].n);
  const prevMin = Math.min(5, new Set(prev.map((r) => r.date)).size);
  const cards = [
    { l: "Attendance", v: attNow == null ? "—" : pct(attNow, 1), d: attNow != null && attPrev != null ? (attNow - attPrev) * 100 : null, unit: " pts", good: 1, tone: attNow != null && attNow < GOAL ? "#b91c1c" : "#15803d" },
    { l: "Absent student-days", v: count(now, "absent").toLocaleString("en-IN"), d: cmp === "goal" || !prev.length ? null : count(now, "absent") - count(prev, "absent"), unit: "", good: -1, tone: "#b91c1c" },
    { l: "Late arrivals", v: count(now, "late").toLocaleString("en-IN"), d: cmp === "goal" || !prev.length ? null : count(now, "late") - count(prev, "late"), unit: "", good: -1, tone: "#c2410c" },
    { l: "Chronic absentees", v: String(chronic.length), d: cmp === "goal" || !prev.length ? null : chronic.length - chronicOf(stuPrev, prevMin).length, unit: "", good: -1, tone: "#b91c1c", sub: "below 80% this period" },
    { l: "Perfect attendance", v: String(perfectOf(stuNow, minDays)), d: cmp === "goal" || !prev.length ? null : perfectOf(stuNow, minDays) - perfectOf(stuPrev, prevMin), unit: "", good: 1, tone: "#15803d", sub: "students, 100%" },
  ];

  // ---------- today: sections not marked yet ----------
  const schoolDay = wd(today) <= 6 && !holidayToday.data;
  const marked = new Set((todayDone.data ?? []).map((x) => x.section_id));
  const notMarked = (schoolDay ? secs.filter((s) => !marked.has(s.id)) : [])
    .sort((a, b) => a.classes.sort - b.classes.sort || a.classes.name.localeCompare(b.classes.name) || a.name.localeCompare(b.name));
  const nowHM = pkTime(new Date().toISOString());

  // ---------- today analytics (home): real campus numbers, no report needed ----------
  const secIds = secs.map((s) => s.id);
  const [todayStudents, todayRows] = secIds.length ? await Promise.all([
    fetchAll<{ id: string; family_id: string | null; section_id: string }>((f, t) => supabase.from("students")
      .select("id, family_id, section_id").eq("status", "enrolled").in("section_id", secIds).order("id").range(f, t) as unknown as PromiseLike<{ data: { id: string; family_id: string | null; section_id: string }[] | null; error: unknown }>),
    fetchAll<{ student_id: string; status: string }>((f, t) => supabase.from("attendance")
      .select("student_id, status").eq("date", today).in("section_id", secIds).order("student_id").range(f, t) as unknown as PromiseLike<{ data: { student_id: string; status: string }[] | null; error: unknown }>),
  ]) : [[], []];
  const todayStatus = new Map(todayRows.map((r) => [r.student_id, r.status]));
  const totalStudents = todayStudents.length;
  const presentToday = todayStudents.filter((s) => present(todayStatus.get(s.id) ?? "")).length;
  const absentToday = todayStudents.filter((s) => todayStatus.get(s.id) === "absent").length;
  const leaveToday = todayStudents.filter((s) => todayStatus.get(s.id) === "leave").length;
  const lateToday = todayStudents.filter((s) => todayStatus.get(s.id) === "late").length;
  const notMarkedToday = Math.max(0, totalStudents - presentToday - absentToday - leaveToday);
  const absentFamilies = [...new Set(todayStudents.filter((s) => todayStatus.get(s.id) === "absent").map((s) => s.family_id).filter(Boolean))] as string[];
  const { data: absentMsgs } = absentFamilies.length
    ? await supabase.from("messages").select("family_id, status, channel").eq("kind", "absent").in("family_id", absentFamilies)
      .like("dedupe_key", `absent:f:%:${today}%`)
    : { data: [] };
  const informedFamilies = new Set((absentMsgs ?? []).filter((m) => m.status === "sent").map((m) => m.family_id));
  const queuedFamilies = new Set((absentMsgs ?? []).filter((m) => m.status === "queued" && !informedFamilies.has(m.family_id)).map((m) => m.family_id));
  const failedFamilies = new Set((absentMsgs ?? []).filter((m) => m.status === "failed" && !informedFamilies.has(m.family_id) && !queuedFamilies.has(m.family_id)).map((m) => m.family_id));
  const pctOf = (n: number) => totalStudents ? Math.round((n / totalStudents) * 100) : 0;
  const attendancePct = pctOf(presentToday);
  // Best / weak class from today's real marked attendance, class by class.
  const classToday = (classes ?? []).map((c) => {
    const ids = new Set(secs.filter((x) => x.class_id === c.id).map((x) => x.id));
    const students = todayStudents.filter((x) => ids.has(x.section_id));
    const presentCount = students.filter((x) => present(todayStatus.get(x.id) ?? "")).length;
    const markedCount = students.filter((x) => todayStatus.has(x.id)).length;
    return { id: c.id, name: c.name, total: students.length, present: presentCount, marked: markedCount, rate: markedCount ? presentCount / markedCount : null };
  }).filter((c) => c.total > 0 && c.rate != null);
  const bestClass = classToday.length ? [...classToday].sort((a, b) => b.rate! - a.rate! || b.present - a.present)[0] : null;
  const weakClass = classToday.length > 1 ? [...classToday].sort((a, b) => a.rate! - b.rate! || a.present - b.present)[0] : null;
  const donut = [
    { label: "Present", value: presentToday, color: "#16A34A" },
    { label: "Absent", value: absentToday, color: "#DC2626" },
    { label: "Leave", value: leaveToday, color: "#F59E0B" },
    { label: "Not marked", value: notMarkedToday, color: "#CBD5E1" },
  ];
  let donutOffset = 25;
  const donutSegments = donut.map((d) => {
    const share = totalStudents ? (d.value / totalStudents) * 100 : 0;
    const segment = { ...d, share, offset: donutOffset };
    donutOffset -= share;
    return segment;
  });

  // ---------- trend: this period vs comparison, bucketed ----------
  const unit = span <= 14 ? "day" : span <= 92 ? "week" : "month";
  const bucket = (d: string, start: string) => unit === "day" ? Math.round((Date.parse(d) - Date.parse(start)) / DAY)
    : unit === "week" ? Math.floor((Date.parse(d) - Date.parse(start)) / (7 * DAY)) : (Number(d.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(d.slice(5, 7)) - Number(start.slice(5, 7));
  const series = (rows: A[], start: string) => {
    const m = new Map<number, A[]>();
    for (const r of rows) m.set(bucket(r.date, start), [...(m.get(bucket(r.date, start)) ?? []), r]);
    return m;
  };
  const sNow = series(now, from), sPrev = series(prev, cFrom);
  const trend = [...sNow.keys()].sort((a, b) => a - b).map((k) => {
    const rows = sNow.get(k)!;
    const label = unit === "day" ? `${WD[wd(rows[0].date)] ?? "Sun"} ${Number(rows[0].date.slice(8))}` : unit === "week" ? `Wk ${k + 1}` : new Date(rows[0].date + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    return { label, v: rate(rows)!, p: cmp === "goal" ? null : rate(sPrev.get(k) ?? []) };
  });
  const lo = Math.max(0, Math.floor((Math.min(GOAL, ...trend.flatMap((t) => [t.v, t.p ?? 1])) - 0.05) * 20) / 20);
  const h = (r: number) => `${Math.max(2, ((r - lo) / (1 - lo)) * 100)}%`;

  // ---------- compare classes ----------
  const sort = ["low", "drop", "class"].includes(sp.sort ?? "") ? sp.sort! : "low";
  const classRows = (classes ?? []).map((c) => {
    const ids = new Set(secs.filter((s) => s.class_id === c.id).map((s) => s.id));
    const v = rate(now.filter((r) => ids.has(r.section_id)));
    const pv = cmp === "goal" ? GOAL : rate(prev.filter((r) => ids.has(r.section_id)));
    const teachers = [...new Set(secs.filter((s) => s.class_id === c.id).map((s) => s.profiles?.full_name).filter(Boolean))] as string[];
    return { id: c.id, n: c.name, sort: c.sort, v, pv, teachers };
  }).filter((c) => c.v != null);
  classRows.sort((a, b) => sort === "class" ? a.sort - b.sort : sort === "drop" ? (a.v! - (a.pv ?? a.v!)) - (b.v! - (b.pv ?? b.v!)) : a.v! - b.v!);
  const pos = (r: number) => `${Math.max(0, Math.min(100, ((r - lo) / (1 - lo)) * 100))}%`;

  // ---------- day-of-week by level, last 8 weeks (all students: the view has no gender) ----------
  const levelOf = (secId: string) => { const s = secById.get(secId); return s ? LEVELS.find((l) => l.test(s.classes.sort))?.id : undefined; };
  const heat = LEVELS.map((l) => ({
    l: l.id,
    cells: [1, 2, 3, 4, 5, 6].map((w) => {
      const rows = weekly.filter((x) => wd(x.date) === w && levelOf(x.section_id) === l.id && (!cls || secById.get(x.section_id)?.class_id === cls.id));
      const m = rows.reduce((t, x) => t + x.marked, 0);
      return m ? rows.reduce((t, x) => t + x.present, 0) / m : null;
    }),
  })).filter((r) => r.cells.some((c) => c != null));
  const hasSat = heat.some((r) => r.cells[5] != null);

  // ---------- boys vs girls (ignores the gender filter so both show) ----------
  const allScoped = allNow;
  const boys = rate(allScoped.filter((r) => r.students?.gender === "male")), girls = rate(allScoped.filter((r) => r.students?.gender === "female"));

  // ---------- chronic absentee names and phones ----------
  const chronicIds = chronic.slice(0, 12).map(([id]) => id);
  const { data: chronicInfo } = chronicIds.length
    ? await supabase.from("students").select("id, full_name, families(phone, reminder_phone)").in("id", chronicIds)
    : { data: [] };
  const info = new Map(((chronicInfo ?? []) as unknown as { id: string; full_name: string; families: { phone: string | null; reminder_phone: string | null } | null }[]).map((s) => [s.id, s]));

  // ---------- teachers marking on time (first save of each section-day before 9:00 am) ----------
  const firstSave = new Map<string, { at: string; by: string | null; date: string; sec: string }>();
  for (const r of allNow) {
    const k = `${r.section_id}|${r.date}`;
    const cur = firstSave.get(k);
    if (!cur || r.marked_at < cur.at) firstSave.set(k, { at: r.marked_at, by: r.marked_by, date: r.date, sec: r.section_id });
  }
  const onTime = new Map<string, { n: number; ok: number; secs: Set<string> }>();
  for (const f of firstSave.values()) {
    const who = f.by ?? secById.get(f.sec)?.class_teacher_id ?? "";
    if (!who) continue;
    const c = onTime.get(who) ?? { n: 0, ok: 0, secs: new Set<string>() };
    c.n++; c.secs.add(f.sec);
    if (pkDate(f.at) === f.date && pkTime(f.at) < "09:00") c.ok++;
    onTime.set(who, c);
  }
  const markerIds = [...onTime.keys()];
  const { data: markers } = markerIds.length ? await supabase.from("profiles").select("id, full_name").in("id", markerIds) : { data: [] };
  const markerName = new Map((markers ?? []).map((m) => [m.id, m.full_name]));
  const onTimeRows = [...onTime.entries()].map(([id, c]) => ({ id, name: markerName.get(id) ?? "Staff", r: c.ok / c.n, n: c.n, secs: [...c.secs].map((s) => secById.get(s)).filter(Boolean).map((s) => `${s!.classes.name.replace("Class ", "")}-${s!.name}`) }))
    .sort((a, b) => a.r - b.r);

  // ---------- insights: plain sentences from the numbers above ----------
  const insights: string[] = [];
  const weakDays = heat.map((r) => { const vals = r.cells.map((v, i) => ({ v, w: i + 1 })).filter((x) => x.v != null) as { v: number; w: number }[]; return { l: r.l, worst: vals.sort((a, b) => a.v - b.v)[0] }; }).filter((x) => x.worst);
  if (weakDays.length) {
    const same = weakDays.every((x) => x.worst.w === weakDays[0].worst.w);
    const low = [...weakDays].sort((a, b) => a.worst.v - b.worst.v)[0];
    insights.push(same ? `${WDL[weakDays[0].worst.w]} are the weakest day in every level; ${low.l} drops to ${pct(low.worst.v)}.` : `${low.l}'s weakest day is ${WDL[low.worst.w]} at ${pct(low.worst.v)} (last 8 weeks).`);
  }
  if (cmp !== "goal") {
    const drop = classRows.filter((c) => c.pv != null).map((c) => ({ ...c, d: c.v! - c.pv! })).sort((a, b) => a.d - b.d)[0];
    if (drop && drop.d <= -0.01) insights.push(`${drop.n} fell ${Math.abs(Math.round(drop.d * 100))} points compared with ${cmpLabel}, to ${pct(drop.v!)}.`);
  }
  const below = classRows.filter((c) => c.v! < GOAL);
  if (classRows.length) insights.push(below.length ? `${below.length} of ${classRows.length} classes are below the 90% goal; lowest is ${[...classRows].sort((a, b) => a.v! - b.v!)[0].n} at ${pct([...classRows].sort((a, b) => a.v! - b.v!)[0].v!)}.` : "Every class is at or above the 90% goal.");
  if (boys != null && girls != null && Math.abs(boys - girls) >= 0.01) insights.push(`${girls > boys ? "Girls" : "Boys"}' attendance (${pct(Math.max(boys, girls))}) is ${Math.round(Math.abs(girls - boys) * 100)} points above ${girls > boys ? "boys'" : "girls'"} (${pct(Math.min(boys, girls))}).`);
  if (chronic.length) {
    const mondayHeavy = chronic.filter(([, c]) => c.absent >= 2 && c.mondays / c.absent >= 0.5).length;
    insights.push(`${chronic.length} student${chronic.length === 1 ? " is" : "s are"} below 80% this period${mondayHeavy ? `; ${mondayHeavy} of them miss mostly Mondays` : ""}.`);
  }
  const lateMarkers = onTimeRows.filter((t) => t.r < 0.8);
  if (lateMarkers.length) insights.push(`${lateMarkers.length} teacher${lateMarkers.length === 1 ? " marks" : "s mark"} attendance before 9:00 am less than 80% of the time.`);

  const label = from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}${period === "term" && term ? ` · ${term.name}` : ""}`;
  const q = (o: Partial<Search>) => "/principal/attendance?" + new URLSearchParams(Object.entries({ view: "today", period, from: period === "custom" ? from : undefined, to: period === "custom" ? to : undefined, cls: sp.cls, gender: gender || undefined, cmp, sort, ...o }).filter(([, v]) => v) as [string, string][]);
  const remindText = (s: Sec) => `Assalamu Alaikum ${s.profiles?.full_name ?? ""}, attendance for ${s.classes.name}-${s.name} isn't marked yet today (${shortDate(today)}). Please mark it in the Prinqo app. Thank you.`;
  const wa = (phone: string | null | undefined, text: string) => phone ? `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "92")}?text=${encodeURIComponent(text)}` : null;
  const empty = now.length === 0;

  // Student leave requests from parents/students, waiting for approval.
  const { data: leaveRows, error: leaveError } = await supabase.from("student_leave")
    .select("id, student_id, section_id, from_on, to_on, reason, status, created_at")
    .order("created_at", { ascending: false }).limit(60);
  const leaveList = leaveRows ?? [];
  const pendingLeave = leaveList.filter((l) => l.status === "pending");
  const decidedLeave = leaveList.filter((l) => l.status !== "pending").slice(0, 8);
  const leaveStudentIds = [...new Set(leaveList.map((l) => l.student_id))];
  const { data: leaveStudents } = leaveStudentIds.length
    ? await supabase.from("students").select("id, full_name, roll_no").in("id", leaveStudentIds)
    : { data: [] };
  const leaveName = new Map((leaveStudents ?? []).map((s) => [s.id, s]));
  const leaveSecLabel = (id: string | null) => {
    const s = id ? secById.get(id) : undefined;
    return s ? `${s.classes.name}-${s.name}` : "";
  };

  // V2: 4-card home, each card opens only its own screen. No stacked sections.
  const view = ["today", "sheet", "waiting", "call", "leave", "print"].includes(sp.view ?? "") ? sp.view!
    : sp.class || sp.section || sp.month || sp.day || sp.report ? "sheet"
    : sp.saved === "leave-approved" || sp.saved === "leave-rejected" ? "leave" : "home";
  const attIcon = { width: 38, height: 38, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  const homeCards = [
    { id: "today", title: "Today Report", sub: `${marked.size} of ${secs.length} sections submitted`, color: "#16A34A",
      icon: <svg {...attIcon}><path d="M22 11.1V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" /></svg> },
    { id: "sheet", title: "Monthly Sheet", sub: "Class, section, month", color: "#2563EB",
      icon: <svg {...attIcon}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg> },
    { id: "waiting", title: "Sections Waiting", sub: notMarked.length ? `${notMarked.length} not submitted` : "All sections submitted", color: "#DC2626",
      icon: <svg {...attIcon}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg> },
    { id: "call", title: "Call List", sub: chronic.length ? `Chronic absent ${chronic.length}` : "No chronic absent", color: "#F59E0B",
      icon: <svg {...attIcon}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" /></svg> },
  ];

  return (
    <>
      <PageHead kick="Daily" title="Attendance" sub="Principal sees the report only. Admin submits attendance.">
        <LiveRefresh tables={["attendance"]} />
      </PageHead>
      {view === "home" ? (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {homeCards.map((c) => (
            <Link key={c.id} href={`/principal/attendance?view=${c.id}`}
              className="block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,0.10)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(20,33,61,0.14)]"
              style={{ borderTop: `7px solid ${c.color}` }}>
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[20px] shadow-sm" style={{ background: c.color, color: "#FFFFFF" }}>{c.icon}</span>
              <b className="mt-3.5 block text-[20px] leading-snug text-[#14213D]">{c.title}</b>
              <span className="mt-1 block text-[13px] text-[#64748B]">{c.sub}</span>
            </Link>
          ))}
        </div>
      ) : (
        <Link href="/principal/attendance" className="inline-flex min-h-[48px] w-fit items-center rounded-full bg-white px-5 text-[15px] font-black text-[#14213D] shadow-sm">← Attendance</Link>
      )}
      {view === "home" && (
        <>
          <div className="mt-3 flex flex-wrap justify-end gap-2 text-[13px] font-black">
            <Link href="/principal/attendance?view=leave" className="rounded-full bg-white px-4 py-2 text-[#DB2777] shadow-sm">Leave Requests{pendingLeave.length ? ` (${pendingLeave.length})` : ""}</Link>
            <Link href="/principal/attendance?view=print" className="rounded-full bg-white px-4 py-2 text-[#D97706] shadow-sm">Print / Excel</Link>
          </div>
          <section className="mt-5 rounded-[22px] bg-[#14213D] p-5 text-white shadow-[0_12px_28px_rgba(20,33,61,0.18)] sm:p-6">
            <div className="text-[12px] font-black tracking-[2px] text-[#7DD3FC]">TODAY ANALYTICS</div>
            <h2 className="mt-1 text-[28px] font-black">Attendance Today</h2>
            <div className="mt-4 grid gap-3.5 lg:grid-cols-4">
              <div className="rounded-[20px] bg-white p-5 text-[#14213D] shadow-[0_10px_24px_rgba(0,0,0,0.12)] lg:col-span-2">
                <div className="flex flex-wrap items-center gap-5">
                  <div className="relative h-[150px] w-[150px] shrink-0" role="img" aria-label={`Attendance ${attendancePct} percent. Present ${presentToday}, absent ${absentToday}, leave ${leaveToday}, not marked ${notMarkedToday} of ${totalStudents} students`}>
                    <svg viewBox="0 0 42 42" className="h-full w-full -rotate-0">
                      <circle cx="21" cy="21" r="15.915" fill="none" stroke="#E2E8F0" strokeWidth="6" />
                      {donutSegments.filter((d) => d.share > 0).map((d) => (
                        <circle key={d.label} cx="21" cy="21" r="15.915" fill="none" stroke={d.color} strokeWidth="6"
                          strokeDasharray={`${d.share} ${100 - d.share}`} strokeDashoffset={d.offset} />
                      ))}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <b className="text-[30px] leading-none tabular-nums">{attendancePct}%</b>
                      <span className="mt-1 text-[11px] font-bold text-[#64748B]">Attendance</span>
                    </div>
                  </div>
                  <div className="min-w-[190px] flex-1">
                    <b className="text-[22px]">{totalStudents.toLocaleString("en-IN")} Students</b>
                    <div className="mt-2 grid gap-1.5 text-[15px] font-bold">
                      <span><span className="text-[#16A34A]">●</span> Present {presentToday.toLocaleString("en-IN")} · Late {lateToday}</span>
                      <span><span className="text-[#DC2626]">●</span> Absent {absentToday.toLocaleString("en-IN")} · Leave {leaveToday}</span>
                      <span><span className="text-[#94A3B8]">●</span> Not marked {notMarkedToday.toLocaleString("en-IN")}</span>
                      <span className="text-[13px] text-[#64748B]">Sections submitted {marked.size} / {secs.length}</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="rounded-[20px] bg-white p-5 text-[#14213D] shadow-[0_10px_24px_rgba(0,0,0,0.12)]" style={{ borderTop: "7px solid #F59E0B" }}>
                <span className="flex h-[64px] w-[64px] items-center justify-center rounded-[18px] bg-[#F59E0B] text-white">
                  <svg {...attIcon}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
                </span>
                <div className="mt-3 text-[32px] leading-none font-black tabular-nums">{informedFamilies.size} / {absentFamilies.length}</div>
                <b className="mt-2 block text-[18px]">Parents Informed</b>
                <span className="mt-1 block text-[13px] text-[#64748B]">{absentFamilies.length ? `WhatsApp / App sent${queuedFamilies.size ? ` · ${queuedFamilies.size} queued` : ""}${failedFamilies.size ? ` · ${failedFamilies.size} failed` : ""}` : "No absent parents to inform"}</span>
              </div>
              <div className="rounded-[20px] bg-[#FEF3C7] p-5 text-[#92400E] shadow-[0_10px_24px_rgba(0,0,0,0.08)]">
                <span className="flex h-[64px] w-[64px] items-center justify-center rounded-[18px] bg-[#DC2626] text-white">
                  <svg {...attIcon}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>
                </span>
                <div className="mt-3 text-[32px] leading-none font-black tabular-nums">{notMarked.length}</div>
                <b className="mt-2 block text-[18px]">Sections Waiting</b>
                <span className="mt-1 block text-[13px]">{marked.size} / {secs.length} submitted</span>
              </div>
            </div>
            <div className="mt-3.5 grid gap-3.5 md:grid-cols-2">
              <div className="rounded-[20px] bg-[#1E3A5F] p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[16px] bg-[#F59E0B] text-white">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></svg>
                  </span>
                  <div>
                    <b className="text-[20px]">Best Class</b>
                    <div className="text-[14px] font-bold text-[#BFDBFE]">{bestClass ? `${bestClass.name} · ${Math.round(bestClass.rate! * 100)}% · ${bestClass.present}/${bestClass.total} present` : "No attendance marked yet today"}</div>
                  </div>
                </div>
              </div>
              <div className="rounded-[20px] bg-[#1E3A5F] p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[16px] bg-[#DC2626] text-white">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></svg>
                  </span>
                  <div>
                    <b className="text-[20px]">Weak Class</b>
                    <div className="text-[14px] font-bold text-[#BFDBFE]">{weakClass ? `${weakClass.name} · ${Math.round(weakClass.rate! * 100)}% · ${weakClass.present}/${weakClass.total} present` : bestClass ? "Only one class marked yet today" : "No attendance marked yet today"}</div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </>
      )}
      {view === "waiting" && notMarked.length === 0 && (
        <section className="card" style={{ borderTop: "6px solid #16A34A" }}>
          <h2 className="h2">Sections Waiting</h2>
          <p className="muted text-[14px]">{schoolDay ? "All sections have submitted attendance today." : "Today is a holiday or Sunday, so no sections are waiting."}</p>
        </section>
      )}
      {view === "print" && (
        <section className="card" style={{ borderTop: "6px solid #F59E0B" }}>
          <h2 className="h2">Print / Excel</h2>
          <p className="muted text-[13px]">Print the attendance sheet or download Excel. No phone number on the sheet.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrintButton />
            <a href={`/principal/attendance/export.csv?from=${from}&to=${to}${cls ? `&cls=${cls.id}` : ""}`} className="btn-ghost">Excel download</a>
            {me.is_owner && <Link href="/principal/attendance/campuses" className="btn-ghost">All campuses</Link>}
            <a href={`/print/attendance-sheet?all=1&month=${today.slice(5, 7)}&year=${today.slice(0, 4)}`} target="_blank" rel="noreferrer" className="btn" style={{ background: "#DB2777" }}>Print all classes</a>
            <Link href="/principal/attendance?view=sheet" className="btn" style={{ background: "#2563EB" }}>Print one section / class</Link>
          </div>
        </section>
      )}

      {view === "leave" && (<section id="leave" className="card scroll-mt-6" style={{ borderTop: "6px solid #DB2777" }}>
        <h2 className="h2">Student Leave{pendingLeave.length ? ` (${pendingLeave.length} waiting)` : ""}</h2>
        <p className="muted text-[13px]">Parents and students ask from their app. Approve and those days become <b>L</b> in attendance. Reject and nothing changes.</p>
        {sp.saved === "leave-approved" && <div className="notice-ok mt-2">Leave approved. Attendance now shows L for those days.</div>}
        {sp.saved === "leave-rejected" && <div className="notice-ok mt-2">Leave rejected.</div>}
        {leaveError
          ? <p className="muted mt-2 text-[13px]">Leave requests are not open yet. Run SQL 20261231000005 first.</p>
          : pendingLeave.length === 0
            ? <p className="muted mt-2 text-[13px]">No leave requests waiting.</p>
            : (
              <div className="mt-3 flex flex-col gap-2">
                {pendingLeave.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-[#DDD6FE] bg-white p-3">
                    <div className="min-w-[200px] flex-1">
                      <b>{leaveName.get(l.student_id)?.full_name ?? "Student"}</b>
                      <span className="muted text-[13px]"> · {leaveSecLabel(l.section_id)}{leaveName.get(l.student_id)?.roll_no ? ` · Roll ${leaveName.get(l.student_id)?.roll_no}` : ""}</span>
                      <div className="text-[13px] font-bold">{shortDate(l.from_on)}{l.to_on !== l.from_on ? ` – ${shortDate(l.to_on)}` : ""} · {l.reason}</div>
                    </div>
                    <form action={decideStudentLeave}>
                      <input type="hidden" name="leave_id" value={l.id} />
                      <input type="hidden" name="status" value="approved" />
                      <button className="btn min-h-[48px]" style={{ background: "#16A34A" }} type="submit">Approve → L</button>
                    </form>
                    <form action={decideStudentLeave}>
                      <input type="hidden" name="leave_id" value={l.id} />
                      <input type="hidden" name="status" value="rejected" />
                      <button className="btn-ghost min-h-[48px]" style={{ color: "#DC2626" }} type="submit">Reject</button>
                    </form>
                  </div>
                ))}
              </div>
            )}
        {decidedLeave.length > 0 && (
          <div className="mt-3 flex flex-col gap-1">
            <h3 className="text-[14px] font-black text-[#475569]">Recently decided</h3>
            {decidedLeave.map((l) => (
              <div key={l.id} className="flex flex-wrap justify-between gap-2 border-t border-[#E5E7EB] py-1 text-[13px]">
                <span><b>{leaveName.get(l.student_id)?.full_name ?? "Student"}</b> · {shortDate(l.from_on)}{l.to_on !== l.from_on ? ` – ${shortDate(l.to_on)}` : ""}</span>
                <b style={{ color: l.status === "approved" ? "#16A34A" : "#DC2626" }}>{l.status === "approved" ? "Approved (L)" : "Rejected"}</b>
              </div>
            ))}
          </div>
        )}
      </section>)}

      {view === "sheet" && <AttendanceSheet sp={sp} />}

      {(view === "today" || view === "waiting") && notMarked.length > 0 && (
        <section className="card warm flex flex-row flex-wrap items-start gap-4" style={{ background: "#ffffff", borderColor: "#F97316", boxShadow: "0 4px 0 #F97316" }}>
          <span className="ilm-tile t-o" style={{ width: 48, height: 48, borderRadius: 14 }}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 8v5M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg></span>
          <div className="min-w-0 flex-[1_1_300px]">
            <div className="text-[17px] font-black">Today: {notMarked.length} section{notMarked.length === 1 ? "" : "s"} not marked yet</div>
            <div className="muted text-[13px]">{notMarked.slice(0, 8).map((s) => `${s.classes.name}-${s.name} (${s.profiles?.full_name ?? "no class teacher"})`).join(", ")}{notMarked.length > 8 ? ` and ${notMarked.length - 8} more` : ""}. {marked.size ? `${marked.size} of ${secs.length} sections have marked.` : `It is ${nowHM}.`}</div>
            {/* every section with its class teacher, a call and a WhatsApp reminder */}
            <details className="mt-2" open={notMarked.length <= 6}>
              <summary className="btn cursor-pointer" style={{ minHeight: 48, padding: "0 14px", fontSize: 15, display: "inline-flex" }}>See all {notMarked.length} with teacher in charge</summary>
              <div className="mt-2 flex flex-col gap-1.5">
                {notMarked.map((s) => {
                  const link = wa(s.profiles?.phone, remindText(s));
                  const phone = s.profiles?.phone?.replace(/[^\d+]/g, "");
                  return (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl border-2 bg-white px-3 py-2" style={{ borderColor: "#fde68a" }}>
                      <b className="min-w-[110px]">{s.classes.name}-{s.name}</b>
                      <span className="min-w-0 flex-1 text-[13px]">{s.profiles?.full_name ?? <span className="text-[#b91c1c]">No class teacher set</span>}{s.profiles?.phone ? <span className="muted"> · {s.profiles.phone}</span> : null}</span>
                      {phone && <a href={`tel:${phone}`} className="btn-ghost" style={{ minHeight: 48, padding: "0 10px", fontSize: 11 }}>Call</a>}
                      {link && <a href={link} target="_blank" rel="noreferrer" className="btn" style={{ minHeight: 48, padding: "0 10px", fontSize: 11 }}>Remind</a>}
                    </div>
                  );
                })}
              </div>
            </details>
          </div>
        </section>
      )}

      {(view === "today" || view === "call") && (
        <div className="card">
          <div className="flex items-center justify-between gap-2"><h2 className="h2">{view === "call" ? "Call List — Chronic Absent" : "Chronic absentees"}</h2><span className="tagx r">below 80%</span></div>
          {chronic.length === 0 && <div className="mt-2"><Empty>Nobody is below 80% this period.</Empty></div>}
          {chronic.slice(0, 12).map(([id, c]) => {
            const s = info.get(id); const sec = secById.get(c.section);
            const phone = s?.families?.reminder_phone || s?.families?.phone;
            return (
              <Row key={id}>
                <div className="min-w-0 flex-1">
                  <Link href={`/principal/students/${id}`} className="font-black">{s?.full_name ?? "Student"}{sec ? ` · ${sec.classes.name.replace("Class ", "")}-${sec.name}` : ""}</Link>
                  <div className="muted text-[12px]">{pct(c.p / c.n)} · {c.absent} absent{c.mondays >= 2 ? ` (${c.mondays} Mondays)` : ""}{c.late ? ` · late ${c.late} time${c.late === 1 ? "" : "s"}` : ""}</div>
                </div>
                {phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="btn-ghost" style={{ minHeight: 48, padding: "0 12px", fontSize: 15 }}>Call</a> : <span className="muted text-[12px]">no phone</span>}
              </Row>
            );
          })}
          {chronic.length > 12 && <Link href="/principal/students?f=absent" className="mt-2 inline-block text-[13px] font-black text-[#2563EB]">See all {chronic.length}</Link>}
        </div>
      )}
      {view === "today" && (<details className="card" open={Boolean(sp.period || sp.cls || sp.gender || sp.cmp || sp.sort)}>
        <summary className="h2 cursor-pointer">Analysis: trend, classes, weekdays, boys vs girls, teachers on time</summary>
        <div className="mt-4 flex flex-col gap-5">
      <form className="card flex flex-row flex-wrap items-end gap-3">
        <div className="flex-[1_1_100%]">
          <Chips label="Period" current={period} items={[["week", "This week"], ["month", "This month"], ["term", "This term"], ["custom", "Custom"]].map(([id, l]) => ({ id, label: l, href: q({ period: id, from: undefined, to: undefined }) }))} />
        </div>
        <input type="hidden" name="period" value={period} /><input type="hidden" name="sort" value={sort} />
        {period === "custom" && (
          <>
            <label className="field">From<input className="input" type="date" name="from" defaultValue={from} max={today} /></label>
            <label className="field">To<input className="input" type="date" name="to" defaultValue={to} max={today} /></label>
          </>
        )}
        <label className="field">Class<select className="input" name="cls" defaultValue={sp.cls ?? ""}><option value="">All classes</option>{(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field">Gender<select className="input" name="gender" defaultValue={gender}><option value="">All</option><option value="male">Boys</option><option value="female">Girls</option></select></label>
        <label className="field">Compare with<select className="input" name="cmp" defaultValue={cmp}><option value="prev">Previous period</option><option value="year">Same time last year</option><option value="goal">School goal (90%)</option></select></label>
        <button className="btn-ghost" type="submit">Apply</button>
        <span className="kick ml-auto">{label}</span>
      </form>

      <section className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        {cards.map((c) => {
          const better = c.d == null || c.d === 0 ? null : c.d * c.good > 0;
          const shown = c.d == null ? null : `${c.d > 0 ? "▲" : c.d < 0 ? "▼" : "="} ${Math.abs(c.unit ? Math.round(c.d * 10) / 10 : c.d).toLocaleString("en-IN")}${c.unit}`;
          return (
            <div key={c.l} className="card">
              <div className="kick">{c.l}</div>
              <div className="mt-1.5 text-[28px] leading-9 font-black tabular-nums" style={{ color: empty ? undefined : c.tone }}>{empty ? "—" : c.v}</div>
              <div className="muted text-[13px]">
                {shown && !empty ? <><span className={better == null ? "" : better ? "text-[#15803d]" : "text-[#b91c1c]"}>{shown}</span> vs {cmpLabel}</>
                  : c.sub ?? (cmp === "goal" ? "no goal for this number" : prev.length ? "" : `no data for ${cmpLabel}`)}
              </div>
            </div>
          );
        })}
      </section>

      {empty ? <Empty>No attendance is marked for {label}{cls ? ` in ${cls.name}` : ""}{gender ? ` for ${gender === "male" ? "boys" : "girls"}` : ""}. Pick another period, or check that teachers are marking in their app.</Empty> : (
        <section className="flex flex-wrap items-start gap-5">
          <div className="flex min-w-0 flex-[3_1_540px] flex-col gap-5">
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="h2">Trend · this period vs {cmp === "goal" ? "goal" : "last"}</h2>
                <span className="flex flex-wrap gap-3 text-[12px] font-extrabold text-[#4b5563]">
                  <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-[#16a34a]" />This period</span>
                  {cmp !== "goal" && <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-[#cbd5e1]" />{cmp === "year" ? "Last year" : "Last period"}</span>}
                  <span>- - 90% goal</span>
                </span>
              </div>
              <div className="relative mt-4 flex h-[200px] items-end gap-1.5 border-b-2 border-[#CBD5E1] sm:gap-3" role="img"
                aria-label={`Attendance for ${label}${cmp !== "goal" ? ` compared with ${cmpLabel}` : ""}, against a 90% goal: ${trend.map((t) => `${t.label} ${pct(t.v)}`).join(", ")}`}>
                <div className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-[#ef4444]/70" style={{ bottom: h(GOAL) }}><span className="absolute -top-5 right-0 text-[11px] font-black text-[#b91c1c]">90%</span></div>
                {trend.map((t) => (
                  <div key={t.label} className="flex h-full flex-1 items-end justify-center gap-0.5" title={`${t.label}: ${pct(t.v, 1)}${t.p != null ? ` (was ${pct(t.p, 1)})` : ""}`}>
                    <div className="w-full max-w-[26px] rounded-t-[8px] rounded-b-[3px]" style={{ height: h(t.v), background: t.v >= GOAL ? "#16a34a" : "#f59e0b" }} />
                    {cmp !== "goal" && <div className="w-full max-w-[18px] rounded-t-[8px] rounded-b-[3px] bg-[#cbd5e1]" style={{ height: t.p == null ? 0 : h(t.p) }} />}
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex gap-1.5 sm:gap-3">{trend.map((t) => <span key={t.label} className="flex-1 text-center text-[11px] font-extrabold text-[#475569]">{t.label}<br /><span className="text-[#1f2937]">{pct(t.v)}</span></span>)}</div>
            </div>

            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="h2">Compare classes</h2>
                <Chips label="Sort classes" current={sort} items={[["low", "Lowest first"], ["drop", "Biggest drop"], ["class", "By class"]].map(([id, l]) => ({ id, label: l, href: q({ sort: id }) }))} />
              </div>
              <p className="muted text-[13px]">Bar is this period, black mark is {cmp === "goal" ? "the 90% goal" : cmpLabel}.</p>
              {classRows.map((c) => {
                const d = c.pv == null ? null : Math.round((c.v! - c.pv) * 100);
                const color = c.v! >= 0.95 ? "#16a34a" : c.v! >= GOAL ? "#86efac" : c.v! >= 0.85 ? "#f59e0b" : "#ef4444";
                return (
                  <div key={c.id} className="flex flex-wrap items-center gap-2.5 border-t-2 border-[#E2E8F0] py-2">
                    <span className="w-24 truncate font-black">{c.n}</span>
                    <div className="relative h-3.5 min-w-[120px] flex-1 rounded-full bg-[#eef2f7]">
                      <div className="h-full rounded-full" style={{ width: pos(c.v!), background: color }} />
                      {c.pv != null && <div className="absolute -top-1 h-[22px] w-[3px] rounded bg-[#1f2937]" style={{ left: pos(c.pv) }} title={`${cmpLabel}: ${pct(c.pv)}`} />}
                    </div>
                    <span className="w-11 text-right font-black tabular-nums">{pct(c.v!)}</span>
                    <span className={`w-9 text-right text-[13px] font-black tabular-nums ${d == null || d === 0 ? "text-[#475569]" : d < 0 ? "text-[#b91c1c]" : "text-[#15803d]"}`}>{d == null ? "—" : `${d > 0 ? "+" : ""}${d}`}</span>
                    <span className="muted hidden w-32 truncate text-[12px] sm:block">{c.teachers.join(", ")}</span>
                  </div>
                );
              })}
              <p className="muted mt-1 text-[11px]">Scale starts at {pct(lo)}.</p>
            </div>

            <div className="card">
              <h2 className="h2">Day-of-week pattern</h2>
              <p className="muted text-[13px]">Average attendance by weekday, last 8 weeks{cls ? ` · ${cls.name}` : ""} · all students</p>
              {heat.length === 0 ? <div className="mt-2"><Empty>Not enough marked days in the last 8 weeks.</Empty></div> : (
                <div className="mt-3 overflow-x-auto">
                  <div className="grid min-w-[380px] gap-1.5" style={{ gridTemplateColumns: `90px repeat(${hasSat ? 6 : 5}, minmax(0, 1fr))` }}>
                    <span />{WD.slice(1, hasSat ? 7 : 6).map((d) => <span key={d} className="kick text-center">{d}</span>)}
                    {heat.map((r) => (
                      <HeatRow key={r.l} label={r.l} cells={r.cells.slice(0, hasSat ? 6 : 5)} />
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-3 text-[12px] font-extrabold text-[#4b5563]">
                {[["#16a34a", "95+"], ["#86efac", "90–95"], ["#fcd34d", "80–90"], ["#fca5a5", "below 80"]].map(([c, t]) => <span key={t} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: c }} />{t}</span>)}
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-5">
            <div className="card" style={{ background: "#1f2937", color: "#fff", borderColor: "#111827", boxShadow: "0 4px 0 #111827" }}>
              <div className="kick" style={{ color: "#fcd34d" }}>Insights · from these numbers</div>
              {insights.length ? <ul className="mt-2 ml-5 flex list-disc flex-col gap-1.5 text-[14px] leading-[22px] font-bold">{insights.map((s) => <li key={s}>{s}</li>)}</ul>
                : <p className="mt-2 text-[14px] font-bold">Not enough data for insights yet.</p>}
              <Link href="/principal/notices" className="btn mt-3">Tell parents and staff</Link>
            </div>

            <div className="card">
              <h2 className="h2">Boys vs girls</h2>
              {boys == null && girls == null ? <div className="mt-2"><Empty>Gender isn&apos;t recorded for these students.</Empty></div> : (
                [["Boys", boys, "#0ea5e9"], ["Girls", girls, "#db2777"]].map(([l, v, c]) => (
                  <div key={l as string} className="flex items-center gap-2.5 border-t-2 border-[#E2E8F0] py-2">
                    <span className="w-14 font-black">{l as string}</span>
                    <div className="h-3.5 flex-1 rounded-full bg-[#eef2f7]"><div className="h-full rounded-full" style={{ width: v == null ? 0 : pos(v as number), background: c as string }} /></div>
                    <span className="w-12 text-right font-black tabular-nums">{v == null ? "—" : pct(v as number)}</span>
                  </div>
                ))
              )}
            </div>

            <div className="card">
              <h2 className="h2">Teachers marking on time</h2>
              <p className="muted text-[13px]">First save before 9:00 am on the day, this period</p>
              {onTimeRows.map((t) => (
                <Row key={t.id}>
                  <span className="min-w-0 flex-1 truncate font-bold"><b className="font-black">{t.name}</b> · {t.secs.slice(0, 3).join(", ")}</span>
                  <span className="muted text-[12px]">{t.n} day{t.n === 1 ? "" : "s"}</span>
                  <span className={`tagx ${t.r >= 0.95 ? "g" : t.r >= 0.8 ? "y" : "r"}`}>{pct(t.r)}</span>
                </Row>
              ))}
              {onTimeRows.length === 0 && <div className="mt-2"><Empty>No marking recorded.</Empty></div>}
            </div>
          </div>
        </section>
      )}
        </div>
      </details>)}
    </>
  );
}

function HeatRow({ label, cells }: { label: string; cells: (number | null)[] }) {
  return (
    <>
      <span className="self-center text-[13px] font-black">{label}</span>
      {cells.map((r, i) => {
        const bg = r == null ? "#f1f5f9" : r >= 0.95 ? "#16a34a" : r >= GOAL ? "#86efac" : r >= CHRONIC ? "#fcd34d" : "#fca5a5";
        return <span key={i} className="rounded-lg py-2 text-center text-[13px] font-black tabular-nums" style={{ background: bg, color: r != null && r >= 0.95 ? "#fff" : "#1f2937" }}>{r == null ? "—" : Math.round(r * 100)}</span>;
      })}
    </>
  );
}
