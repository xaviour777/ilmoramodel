"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { fetchAll } from "@/lib/fetch-all";
import { familiesByIds, queueForFamilies } from "@/lib/outbox";
import { deliverQueued } from "@/lib/deliver";
import { pushTo } from "@/lib/push";
import { dayLabel, ordinal, positions, schoolDays } from "@/lib/exam-flow";
import { examCompleteness, lockedMarksError } from "@/lib/marks-guard";
import { matchImport } from "@/lib/marks-import";
import { SECTION_SQL, effectivePapers, sectionPublishRows } from "@/lib/section-exam";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (path: string, error?: string, ok?: string): never => {
  const sep = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path}${sep}error=${encodeURIComponent(error)}`);
  revalidatePath("/principal/exams");
  redirect(`${path}${ok ? `${sep}saved=${ok}` : ""}`);
};

// Inline term setup from the Exams page, so New exam is never a dead button
// when the current session has no terms. Creates the session too if needed.
export async function quickSetupTerms(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const fail = (error: string): never => back("/principal/exams?new=1#create", error);
  const wanted = [1, 2, 3].map((i) => ({
    name: str(f, `term${i}_name`), starts_on: str(f, `term${i}_starts_on`), ends_on: str(f, `term${i}_ends_on`),
  })).filter((t) => t.name);
  if (!wanted.length || wanted.some((t) => !isDate(t.starts_on) || !isDate(t.ends_on) || t.ends_on < t.starts_on)) {
    fail("Give every term a name and dates, with the end date on or after the start date.");
  }
  let { data: session } = await supabase.from("academic_sessions").select("id").eq("is_current", true).maybeSingle();
  if (!session) {
    const [starts, ends] = [str(f, "session_starts_on"), str(f, "session_ends_on")];
    if (!str(f, "session_name") || !isDate(starts) || !isDate(ends) || ends <= starts) fail("Give the school year a name, and an end date after the start date.");
    const made = await supabase.from("academic_sessions")
      .insert({ campus_id: me.campus_id, name: str(f, "session_name"), starts_on: starts, ends_on: ends, is_current: true })
      .select("id").single();
    if (made.error || !made.data) fail(made.error?.message ?? "Could not save the school year.");
    session = made.data;
  }
  const { data: existing } = await supabase.from("terms").select("name, sort").eq("session_id", session!.id);
  const have = new Set((existing ?? []).map((t) => t.name.trim().toLowerCase()));
  let sort = Math.max(0, ...(existing ?? []).map((t) => t.sort ?? 0));
  for (const t of wanted) {
    if (have.has(t.name.toLowerCase())) continue;
    sort += 1;
    const { error } = await supabase.from("terms").insert({
      campus_id: me.campus_id, session_id: session!.id, name: t.name, starts_on: t.starts_on, ends_on: t.ends_on, sort,
    });
    if (error) fail(error.message);
  }
  back("/principal/exams?new=1#create", undefined, "terms");
}

export async function setInvigilator(f: FormData) {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("exam_papers").update({ invigilator_id: str(f, "invigilator_id") || null }).eq("id", str(f, "paper_id"));
  back(str(f, "back") || "/principal/exams?tab=day", error?.message, "1");
}

export async function saveBoardResult(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const n = (k: string) => Math.max(0, Math.round(Number(str(f, k)) || 0));
  const { error } = await supabase.from("board_results").upsert({
    campus_id: me.campus_id, year: n("year"), class_level: n("class_level") || 10, appeared: n("appeared"), passed: n("passed"), a_plus: n("a_plus"),
    average: str(f, "average") ? Number(str(f, "average")) : null,
  }, { onConflict: "campus_id,year,class_level" });
  back("/principal/exams?tab=gaps", error?.message, "1");
}

export async function saveBoardTarget(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const v = Math.round(Number(str(f, "board_target")) || 0);
  const { error } = await supabase.from("campus_settings").upsert({ campus_id: me.campus_id, board_target: v >= 1 && v <= 100 ? v : null }, { onConflict: "campus_id" });
  back(str(f, "back") || "/principal/exams?tab=board", error?.message, "1");
}

// ---------- Exam flow ----------
type Supabase = Awaited<ReturnType<typeof createClient>>;
type Kid = { id: string; full_name: string; family_id: string; section_id: string; roll_no: string | null };
const NONE = ["00000000-0000-0000-0000-000000000000"];
const flowBack = (f: FormData) => {
  const b = str(f, "back_to");
  return b.startsWith("/principal/exams/") ? b : `/principal/exams?term=${str(f, "term_id")}&exam=${str(f, "exam_id")}`;
};

// The exam's sections with their class, and the enrolled students in them.
async function examPeople(supabase: Supabase, examId: string) {
  const { data: es } = await supabase.from("exam_sections").select("section_id, sections(name, class_id, classes(name, sort))").eq("exam_id", examId);
  const secs = ((es ?? []) as unknown as { section_id: string; sections: { name: string; class_id: string; classes: { name: string; sort: number } } }[])
    .map((s) => ({ id: s.section_id, name: s.sections.name, classId: s.sections.class_id, className: s.sections.classes.name, sort: s.sections.classes.sort }));
  const ids = secs.map((s) => s.id);
  const kids = await fetchAll<Kid>((a, b) => supabase.from("students").select("id, full_name, family_id, section_id, roll_no").eq("status", "enrolled")
    .in("section_id", ids.length ? ids : NONE).order("id").range(a, b) as unknown as PromiseLike<{ data: Kid[] | null; error: unknown }>);
  return { secs, kids };
}

// One tap date sheet: every class's subjects, one paper a day, skipping Sundays and holidays.
// The same subject falls on the same day for every class where it can, so invigilation stays simple.
export async function autoDateSheet(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const start = str(f, "start");
  if (!start) back(flowBack(f), "Choose the first paper's date.");
  const { secs } = await examPeople(supabase, examId);
  if (!secs.length) back(flowBack(f), "This exam has no classes. Create it again and tick the classes.");
  const [{ data: ss }, { data: allSubjects }, { data: holidays }] = await Promise.all([
    supabase.from("section_subjects").select("section_id, subject_id, subjects(name)").in("section_id", secs.map((s) => s.id)),
    supabase.from("subjects").select("id, name").order("name"),
    supabase.from("holidays").select("starts_on, ends_on").in("kind", ["holiday", "vacation"]).gte("ends_on", start),
  ]);
  const classOf = new Map(secs.map((s) => [s.id, s.classId]));
  const byClass = new Map<string, Map<string, string>>();
  for (const r of (ss ?? []) as unknown as { section_id: string; subject_id: string; subjects: { name: string } }[]) {
    const c = classOf.get(r.section_id)!;
    byClass.set(c, (byClass.get(c) ?? new Map()).set(r.subject_id, r.subjects.name));
  }
  const classes = [...new Set(secs.map((s) => s.classId))];
  // classes with no subjects set get every subject of the school
  for (const c of classes) if (!byClass.get(c)?.size) byClass.set(c, new Map((allSubjects ?? []).map((s) => [s.id, s.name])));
  // order: subjects most classes share first, so they line up on the same day
  const freq = new Map<string, number>();
  for (const m of byClass.values()) for (const id of m.keys()) freq.set(id, (freq.get(id) ?? 0) + 1);
  const order = (m: Map<string, string>) => [...m.entries()].sort((a, b) => (freq.get(b[0])! - freq.get(a[0])!) || a[1].localeCompare(b[1])).map(([id]) => id);
  const most = Math.max(...[...byClass.values()].map((m) => m.size));
  const days = schoolDays(start, most, holidays ?? [], { saturday: str(f, "saturday") === "1", gap: Math.max(0, Math.min(2, Number(str(f, "gap")) || 0)) });
  const rows = classes.flatMap((c) => order(byClass.get(c)!).map((subject, i) => ({
    campus_id: me.campus_id, exam_id: examId, class_id: c, subject_id: subject, paper_date: days[i],
    starts_at: str(f, "starts_at") || null, ends_at: str(f, "ends_at") || null,
  })));
  const del = await supabase.from("exam_papers").delete().eq("exam_id", examId).is("section_id", null);
  if (del.error) await supabase.from("exam_papers").delete().eq("exam_id", examId);
  const { error } = await supabase.from("exam_papers").insert(rows);
  if (!error) await supabase.from("exams").update({ starts_on: days[0], ends_on: days.at(-1) }).eq("id", examId);
  back(flowBack(f), error?.message, "datesheet");
}

// Each family gets its own children's papers only.
export async function sendDateSheet(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const onlySection = str(f, "section_id");
  const onlyClass = str(f, "class_id");
  const papersRes = await supabase.from("exam_papers")
    .select("class_id, section_id, subject_id, paper_date, starts_at, syllabus, subjects(name)")
    .eq("exam_id", examId).order("paper_date");
  const [{ data: exam }, { secs, kids: allKids }] = await Promise.all([
    supabase.from("exams").select("name, status").eq("id", examId).single(),
    examPeople(supabase, examId),
  ]);
  const papers = papersRes.error
    ? (await supabase.from("exam_papers").select("class_id, subject_id, paper_date, starts_at, subjects(name)").eq("exam_id", examId).order("paper_date")).data
    : papersRes.data;
  if (!papers?.length) back(flowBack(f), "Make the date sheet first.");
  // Only published section sheets go to parents. One section means only
  // that section parents; no section means every published section.
  const publishRows = await sectionPublishRows(supabase, examId);
  const publishedSecs = publishRows
    ? new Set(publishRows.filter((r) => r.date_sheet_published_at).map((r) => r.section_id))
    : new Set(exam?.status !== "draft" ? secs.map((x) => x.id) : []);
  const targetSecs = secs.filter((x) => publishedSecs.has(x.id) && (!onlySection || x.id === onlySection) && (!onlyClass || x.classId === onlyClass));
  if (!targetSecs.length) back(flowBack(f), onlySection
    ? "Publish this section date sheet first, then send it to its parents."
    : "No section date sheet is published yet. Publish a section first, then send.");
  const targetIds = new Set(targetSecs.map((x) => x.id));
  const kids = allKids.filter((k) => targetIds.has(k.section_id));
  const sec = new Map(secs.map((s) => [s.id, s]));
  type PaperRow = { class_id: string; section_id: string | null; subject_id: string; paper_date: string; starts_at: string | null; syllabus?: string | null; subjects: { name: string } };
  const bySection = new Map<string, string[]>();
  for (const x of targetSecs) {
    bySection.set(x.id, effectivePapers((papers ?? []) as unknown as PaperRow[], x.id, x.classId)
      .map((p) => `${dayLabel(p.paper_date)}: ${p.subjects.name}${p.starts_at ? ` (${p.starts_at.slice(0, 5)})` : ""}${p.syllabus ? ` — Syllabus: ${p.syllabus}` : ""}`));
  }
  const kidsOf = new Map<string, Kid[]>();
  for (const k of kids) kidsOf.set(k.family_id, [...(kidsOf.get(k.family_id) ?? []), k]);
  const families = await familiesByIds(supabase, [...kidsOf.keys()]);
  const q = await queueForFamilies(supabase, {
    campusId: me.campus_id, families, kind: "notice",
    text: (fam) => [`${me.campus_name}: ${exam!.name} date sheet`, ...kidsOf.get(fam.id)!.map((k) => {
      const s = sec.get(k.section_id)!;
      return `\n${k.full_name} (${s.className}-${s.name})\n${(bySection.get(k.section_id) ?? ["No papers"]).join("\n")}`;
    }), "\nPlease make sure your child comes on time. Fees must be clear for the admit card."].join("\n"),
  });
  if (q.error) back(flowBack(f), q.error);
  const d = await deliverQueued(supabase);
  if (q.queued > 0 && !d.channels.includes("whatsapp")) {
    back(flowBack(f), "WhatsApp is not set up yet, so nothing was sent. The messages are queued, not sent. Connect WhatsApp (Meta Business API) in Settings, then send again.");
  }
  back(flowBack(f), undefined, `sent-${q.queued}-${q.skipped}-${d.sent}-${d.failed}-${d.left}`);
}

// Teachers whose marks are not all in get a reminder in their app.
export async function remindLateTeachers(f: FormData) {
  await requireRole("principal", "owner");
  const ids = f.getAll("teacher_id").map(String).filter(Boolean);
  const n = ids.length ? await pushTo({ profiles: ids }, { title: "Marks are due", body: `Please enter your marks for ${str(f, "exam_name")}. The principal is waiting to publish results.`, url: "/teacher/marks" }) : 0;
  back(flowBack(f), undefined, `reminded-${ids.length}-${n}`);
}

// The office or principal types marks for any section, even with no subject teacher set.
export async function saveOfficeMarks(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id"), subjectId = str(f, "subject_id"), sectionId = str(f, "section_id");
  const focus = str(f, "student_focus");
  const backTo = str(f, "back_to").startsWith("/principal/exams/result-card") ? str(f, "back_to") : "";
  const to = `/principal/exams/marks?exam=${examId}&section=${sectionId}&subject=${subjectId}`
    + (focus ? `&student=${focus}` : "") + (backTo ? `&back_to=${encodeURIComponent(backTo)}` : "");
  const rows = f.getAll("student_id").map(String).flatMap((id) => {
    const raw = str(f, "m_" + id);
    if (!raw) return [];
    const absent = raw.toUpperCase() === "A";
    return [{ campus_id: me.campus_id, exam_id: examId, subject_id: subjectId, student_id: id, obtained: absent ? null : Number(raw), is_absent: absent, entered_by: me.id }];
  });
  if (rows.some((r) => r.obtained !== null && Number.isNaN(r.obtained))) back(to, "Marks must be numbers, or A for absent.");
  const { data: examRow } = await supabase.from("exams").select("total_marks").eq("id", examId).maybeSingle();
  if (!examRow) back(to, "This exam was not found. Nothing was saved.");
  if (rows.some((r) => r.obtained !== null && (r.obtained < 0 || r.obtained > examRow!.total_marks))) {
    back(to, `Marks must be between 0 and ${examRow!.total_marks}, or A for absent. Nothing was saved.`);
  }
  const lockedError = await lockedMarksError(supabase, examId, subjectId, rows.map((r) => r.student_id));
  if (lockedError) back(to, lockedError);
  const { error } = rows.length ? await supabase.from("marks").upsert(rows, { onConflict: "exam_id,subject_id,student_id" }) : { error: null };
  if (!error) {
    revalidatePath("/principal/exams/marks-sheet"); revalidatePath("/principal/exams/result-card");
    revalidatePath("/teacher/marks");
  }
  const next = str(f, "next");
  if (!error && next) back(next, undefined, "1");
  if (!error && backTo && str(f, "stay") !== "1") back(backTo, undefined, "marks");
  back(to, error?.message, "1");
}


// Approved subject-wise Marks Sheet save. One subject, every student,
// obtained out of the exam total. The same marks rows feed Result Cards,
// so after Save the same exam/section card shows the new total,
// percentage, grade, position and automatic remark. A custom test name
// and year can be written here; saving makes/links the exam, section and
// paper first, so marks never sit outside the result flow.
export async function saveSubjectMarks(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const classId = str(f, "class_id"), sectionId = str(f, "section_id"), subjectId = str(f, "subject_id");
  const totalMarks = Math.round(Number(str(f, "total_marks")) || 0);
  const testDate = str(f, "test_date");
  const backTo = `/principal/exams/marks-sheet?cls=${classId}&section=${sectionId}&subject=${subjectId}`
    + (str(f, "exam_id") ? `&exam=${str(f, "exam_id")}` : "");
  const fail = (error: string): never => back(backTo, error);
  if (!classId || !sectionId || !subjectId) fail("Choose the class, section and subject first. Nothing was saved.");
  if (totalMarks < 1 || totalMarks > 1000) fail("Total marks must be between 1 and 1000. Nothing was saved.");
  if (testDate && !/^\d{4}-\d{2}-\d{2}$/.test(testDate)) fail("Choose the test date again. Nothing was saved.");

  const [{ data: section }, { data: subject }, { data: students }] = await Promise.all([
    supabase.from("sections").select("id, name, class_id, classes(name)").eq("id", sectionId).maybeSingle(),
    supabase.from("subjects").select("id, name").eq("id", subjectId).maybeSingle(),
    supabase.from("students").select("id").eq("section_id", sectionId).eq("status", "enrolled"),
  ]);
  if (!section || section.class_id !== classId || !subject) fail("That class, section or subject was not found. Nothing was saved.");
  const studentIds = new Set((students ?? []).map((s) => s.id));
  const rows = f.getAll("student_id").map(String).filter((id) => studentIds.has(id)).flatMap((id) => {
    const raw = str(f, "m_" + id);
    if (!raw) return [];
    const absent = raw.toUpperCase() === "A";
    return [{ campus_id: me.campus_id, exam_id: "", subject_id: subjectId, student_id: id,
      obtained: absent ? null : Number(raw), is_absent: absent, entered_by: me.id }];
  });
  if (rows.some((r) => r.obtained !== null && Number.isNaN(r.obtained))) fail("Marks must be numbers, or A for absent. Nothing was saved.");
  if (rows.some((r) => r.obtained !== null && (r.obtained < 0 || r.obtained > totalMarks))) {
    fail(`Marks must be between 0 and ${totalMarks}, or A for absent. Nothing was saved.`);
  }

  // Exam: chosen one, or a custom test written here with its year.
  let examId = str(f, "exam_id");
  const customRaw = str(f, "exam_name");
  if (!examId) {
    const termId = str(f, "term_id");
    const year = Number(str(f, "exam_year")) || 0;
    if (!customRaw || !termId || !year) fail("Choose an exam, or write the new test name and year. Nothing was saved.");
    const { data: termRow } = await supabase.from("terms")
      .select("id, name, starts_on, session_id").eq("id", termId).maybeSingle();
    if (!termRow) fail("That term was not found. Nothing was saved.");
    let term = termRow!;
    const termYear = Number(String(term.starts_on).slice(0, 4));
    if (year !== termYear) {
      let { data: session } = await supabase.from("academic_sessions").select("id")
        .eq("campus_id", me.campus_id).eq("starts_on", `${year}-01-01`).maybeSingle();
      if (!session) {
        const made = await supabase.from("academic_sessions").insert({
          campus_id: me.campus_id, name: String(year),
          starts_on: `${year}-01-01`, ends_on: `${year}-12-31`, is_current: false,
        }).select("id").single();
        if (made.error || !made.data) fail(`School year ${year} could not be made: ${made.error?.message ?? "unknown error"}. Nothing was saved.`);
        session = made.data;
      }
      const { data: yearTerms } = await supabase.from("terms").select("id, name, starts_on")
        .eq("session_id", session!.id).order("sort");
      let yearTerm = (yearTerms ?? []).find((t) => t.name.trim().toLowerCase() === term.name.trim().toLowerCase()) ?? (yearTerms ?? [])[0];
      if (!yearTerm) {
        const madeTerms = await supabase.from("terms").insert([
          { name: "First term", starts_on: `${year}-01-01`, ends_on: `${year}-04-30`, sort: 1 },
          { name: "Second term", starts_on: `${year}-05-01`, ends_on: `${year}-09-30`, sort: 2 },
          { name: "Final term", starts_on: `${year}-10-01`, ends_on: `${year}-12-31`, sort: 3 },
        ].map((d) => ({ ...d, campus_id: me.campus_id, session_id: session!.id }))).select("id, name, starts_on");
        if (madeTerms.error || !madeTerms.data?.length) fail(`Terms for ${year} could not be made: ${madeTerms.error?.message ?? "unknown error"}. Nothing was saved.`);
        yearTerm = madeTerms.data!.find((t) => t.name === term.name) ?? madeTerms.data![0];
      }
      term = { ...term, id: yearTerm.id, name: yearTerm.name, starts_on: yearTerm.starts_on };
    }
    const name = new RegExp(`\\b${year}\\b`).test(customRaw) ? customRaw : `${customRaw} ${year}`;
    const { data: have } = await supabase.from("exams").select("id, total_marks")
      .eq("term_id", term.id).ilike("name", name).maybeSingle();
    if (have) {
      examId = have.id;
      if (have.total_marks !== totalMarks) {
        fail(`${name} already exists out of ${have.total_marks}. Choose it from the Exam list, or write a different test name. Nothing was saved.`);
      }
    } else {
      const { data: scales } = await supabase.from("grading_scales").select("id").limit(1);
      const { data: made, error } = await supabase.from("exams").insert({
        campus_id: me.campus_id, term_id: term.id, name,
        kind: /test/i.test(name) ? "class_test" : "other",
        status: "marks_entry", total_marks: totalMarks, weight_percent: 50,
        grading_scale_id: scales?.[0]?.id ?? null,
        starts_on: testDate || null, ends_on: testDate || null,
      }).select("id").single();
      if (error || !made) fail(`The test could not be made: ${error?.message ?? "unknown error"}. Nothing was saved.`);
      examId = made!.id;
    }
  }
  const { data: examRow } = await supabase.from("exams")
    .select("id, name, total_marks, status, starts_on, ends_on").eq("id", examId).maybeSingle();
  if (!examRow) fail("This exam was not found. Nothing was saved.");
  const lockedError = await lockedMarksError(supabase, examId, subjectId, rows.map((r) => r.student_id));
  if (lockedError) fail(lockedError);
  if (examRow!.total_marks !== totalMarks) {
    const { data: over } = await supabase.from("marks").select("id")
      .eq("exam_id", examId).gt("obtained", totalMarks).limit(1);
    if (over?.length) fail(`Some saved marks in ${examRow!.name} are above ${totalMarks}, so the total cannot be lowered. Nothing was saved.`);
    const { error } = await supabase.from("exams").update({ total_marks: totalMarks }).eq("id", examId);
    if (error) fail(`Total marks could not be saved: ${error.message}. Nothing was saved.`);
  }

  // Link this section to the exam so Result Cards open the same section.
  const { data: linked } = await supabase.from("exam_sections").select("section_id")
    .eq("exam_id", examId).eq("section_id", sectionId).maybeSingle();
  if (!linked) {
    const { error } = await supabase.from("exam_sections")
      .insert({ exam_id: examId, section_id: sectionId, campus_id: me.campus_id });
    if (error) fail(`This section could not be linked to the exam: ${error.message}. Nothing was saved.`);
  }
  // Test date paper for this section and subject; syllabus and times on
  // an existing paper are kept.
  if (testDate) {
    const papers = await allPapers(supabase, examId);
    const mine = papers ? effectivePapers(papers, sectionId, classId).find((x) => x.subject_id === subjectId) : undefined;
    const row = {
      campus_id: me.campus_id, exam_id: examId, class_id: classId, section_id: sectionId,
      subject_id: subjectId, paper_date: testDate,
      starts_at: mine?.starts_at ?? "08:30", ends_at: mine?.ends_at ?? "11:00",
      syllabus: mine?.syllabus ?? null,
    };
    const own = papers?.find((x) => x.section_id === sectionId && x.subject_id === subjectId);
    const { error } = own
      ? await supabase.from("exam_papers").update(row).eq("id", own.id)
      : await supabase.from("exam_papers").insert(row);
    if (error && !/section_id|syllabus|column|schema cache/i.test(error.message)) {
      fail(`Test date could not be saved: ${error.message}. Marks were not saved.`);
    }
    if (error) {
      // Before the section migration: shared class paper still records it.
      const { data: shared } = await supabase.from("exam_papers").select("id")
        .eq("exam_id", examId).eq("class_id", classId).eq("subject_id", subjectId).maybeSingle();
      const plain = { campus_id: me.campus_id, exam_id: examId, class_id: classId,
        subject_id: subjectId, paper_date: testDate, starts_at: row.starts_at, ends_at: row.ends_at };
      if (shared) await supabase.from("exam_papers").update(plain).eq("id", shared.id);
      else await supabase.from("exam_papers").insert(plain);
    }
    await supabase.from("exams").update({
      starts_on: examRow!.starts_on && examRow!.starts_on < testDate ? examRow!.starts_on : testDate,
      ends_on: examRow!.ends_on && examRow!.ends_on > testDate ? examRow!.ends_on : testDate,
      status: examRow!.status === "draft" ? "marks_entry" : examRow!.status,
    }).eq("id", examId);
  }

  const { error } = rows.length
    ? await supabase.from("marks").upsert(rows.map((r) => ({ ...r, exam_id: examId })),
        { onConflict: "exam_id,subject_id,student_id" })
    : { error: null };
  if (error) fail(error.message);
  revalidatePath("/principal/exams/marks-sheet");
  revalidatePath("/principal/exams/result-card");
  revalidatePath("/teacher/marks");
  if (str(f, "go_result") === "1") {
    back(`/principal/exams/result-card?exam=${examId}&section=${sectionId}`, undefined, "marks");
  }
  back(`/principal/exams/marks-sheet?exam=${examId}&cls=${classId}&section=${sectionId}&subject=${subjectId}`, undefined, "1");
}

// After results: one message per family with each child's marks, percentage and class position.
export async function sendResults(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const onlySection = str(f, "section_id");
  const [{ data: exam }, { secs: allSecs, kids: allKids }] = await Promise.all([
    supabase.from("exams").select("name, total_marks, status").eq("id", examId).single(),
    examPeople(supabase, examId),
  ]);
  const publishRows = await sectionPublishRows(supabase, examId);
  const publishedSecs = publishRows
    ? new Set(publishRows.filter((r) => r.result_published_at).map((r) => r.section_id))
    : new Set(exam?.status === "results" ? allSecs.map((x) => x.id) : []);
  const secs = allSecs.filter((x) => publishedSecs.has(x.id) && (!onlySection || x.id === onlySection));
  if (!secs.length) back(flowBack(f), onlySection
    ? "Publish this section result first, then send it to its parents."
    : "No section result is published yet. Publish a section first, then send.");
  const secIds = new Set(secs.map((x) => x.id));
  const kids = allKids.filter((k) => secIds.has(k.section_id));
  type M = { student_id: string; obtained: number | null; is_absent: boolean; subjects: { name: string } };
  const marks = await fetchAll<M>((a, b) => supabase.from("marks").select("student_id, obtained, is_absent, subjects(name)").eq("exam_id", examId).order("id").range(a, b) as unknown as PromiseLike<{ data: M[] | null; error: unknown }>);
  const per = new Map<string, M[]>();
  for (const m of marks) per.set(m.student_id, [...(per.get(m.student_id) ?? []), m]);
  const sum = (ms: M[]) => ms.reduce((t, m) => t + Number(m.obtained ?? 0), 0);
  const out = exam!.total_marks;
  // Percentage and position use ALL of the section's subjects as the
  // denominator. A missing subject counts as 0 and is flagged incomplete;
  // it must never raise a child's percentage or position.
  const { subjectsBySection } = await examCompleteness(supabase, examId);
  const expectedOf = (k: Kid) => subjectsBySection.get(k.section_id)?.size || (per.get(k.id)?.length ?? 0);
  const percentOf = (k: Kid) => {
    const expected = expectedOf(k);
    return expected ? sum(per.get(k.id) ?? []) / (out * expected) : 0;
  };
  const pos = new Map<string, number>();
  for (const s of secs) for (const r of positions(kids.filter((k) => k.section_id === s.id && per.has(k.id)).map((k) => ({ id: k.id, total: percentOf(k) })))) pos.set(r.id, r.pos);
  const sec = new Map(secs.map((s) => [s.id, s]));
  const kidsOf = new Map<string, Kid[]>();
  // Every enrolled child in the exam gets a message, including a child with
  // no marks entered yet, whose result is flagged incomplete below.
  for (const k of kids) kidsOf.set(k.family_id, [...(kidsOf.get(k.family_id) ?? []), k]);
  if (!kidsOf.size) back(flowBack(f), "No students are in this exam's classes.");
  if (!marks.length) back(flowBack(f), "No marks are entered for this exam.");
  const families = await familiesByIds(supabase, [...kidsOf.keys()]);
  // the school's own address (go.modelschool.edu.pk), so the report card link opens with the school's logo
  const h = await headers();
  const site = `https://${h.get("x-school-domain") || h.get("host") || "ilmoramodel-1ils.vercel.app"}`;
  const q = await queueForFamilies(supabase, {
    campusId: me.campus_id, families, kind: "notice",
    text: (fam) => [`${me.campus_name}: ${exam!.name} result`, ...kidsOf.get(fam.id)!.map((k) => {
      const ms = per.get(k.id) ?? []; const s = sec.get(k.section_id)!; const total = sum(ms);
      const expected = expectedOf(k);
      const lines = ms.map((m) => `${m.subjects.name}: ${m.is_absent ? "Absent" : `${Number(m.obtained)}/${out}`}`);
      const incomplete = expected > ms.length
        ? `\nIncomplete result: ${ms.length} of ${expected} subject marks entered. Missing subjects count as 0 in the percentage and position.`
        : "";
      const position = pos.has(k.id) ? ` · ${ordinal(pos.get(k.id)!)} in class` : " · no position yet (no marks entered)";
      return `\n${k.full_name} (${s.className}-${s.name})${lines.length ? `\n${lines.join("\n")}` : "\nNo marks entered yet."}\nTotal ${total}/${out * expected} (${Math.round(percentOf(k) * 100)}%)${position}${incomplete}`;
    }), ...kidsOf.get(fam.id)!.map((k) => `\nReport card of ${k.full_name}: ${site}/print/report-card/${k.id}`), "(Open with the parent login.)"].join("\n"),
  });
  if (q.error) back(flowBack(f), q.error);
  const d = await deliverQueued(supabase);
  if (q.queued > 0 && !d.channels.includes("whatsapp")) {
    back(flowBack(f), "WhatsApp is not set up yet, so nothing was sent. The messages are queued, not sent. Connect WhatsApp (Meta Business API) in Settings, then send again.");
  }
  back(flowBack(f), undefined, `sent-${q.queued}-${q.skipped}-${d.sent}-${d.failed}-${d.left}`);
}

// Test Schedule, Add a test: makes a normal class test or monthly test for
// every section of one class, with its paper on the chosen date. Status is
// date_sheet so parents and teachers see it; marks entry opens from the
// Exam steps page like every other exam. Existing tables only.
export async function addScheduledTest(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const to = "/principal/exams/test-schedule";
  const name = str(f, "name"), classId = str(f, "class_id"), subjectId = str(f, "subject_id"), date = str(f, "paper_date");
  const kind = str(f, "kind") === "monthly" ? "monthly" : "class_test";
  if (!name || !classId || !subjectId || !date) back(to, "Fill the test name, class, subject and date. Nothing was added.");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  const { data: terms } = await supabase.from("terms")
    .select("id, starts_on, ends_on, academic_sessions!inner(is_current)")
    .eq("academic_sessions.is_current", true).order("sort");
  const term = (terms ?? []).find((t) => t.starts_on <= today && t.ends_on >= today) ?? (terms ?? [])[0];
  if (!term) back(to, "No term in the current session. Set up the session and terms in Settings first. Nothing was added.");
  const { data: secs } = await supabase.from("sections").select("id").eq("class_id", classId);
  if (!secs?.length) back(to, "That class has no sections yet. Add a section on Classes first. Nothing was added.");
  const { data: exam, error } = await supabase.from("exams").insert({
    campus_id: me.campus_id, term_id: term!.id, name, kind, status: "date_sheet",
    starts_on: date, ends_on: date,
    total_marks: Number(str(f, "total_marks")) || 20, weight_percent: 0,
  }).select("id").single();
  if (error || !exam) back(to, `The test was not added: ${error?.message ?? "unknown error"}`);
  const { error: secError } = await supabase.from("exam_sections")
    .insert(secs!.map((s) => ({ exam_id: exam!.id, section_id: s.id, campus_id: me.campus_id })));
  if (secError) back(to, `The test was made but its sections could not be saved: ${secError.message}. Open it on the Exam steps page to fix it.`);
  const { error: paperError } = await supabase.from("exam_papers").insert({
    campus_id: me.campus_id, exam_id: exam!.id, class_id: classId, subject_id: subjectId,
    paper_date: date, starts_at: str(f, "starts_at") || null, ends_at: str(f, "ends_at") || null,
  });
  if (paperError) back(to, `The test was made but its paper date could not be saved: ${paperError.message}. Open it on the Exam steps page to fix it.`);
  back(to, undefined, "test");
}

// ---------- Date sheet editor: one section at a time ----------
// A section with no own papers uses the shared class sheet. The first edit
// for a section copies every shared paper to that section, so from then on
// that section sheet is fully its own and other sections do not change.
const MIGRATION_HINT = SECTION_SQL;

type PaperFull = {
  id: string; campus_id: string; exam_id: string; class_id: string;
  section_id: string | null; subject_id: string; paper_date: string;
  starts_at: string | null; ends_at: string | null; syllabus: string | null;
  invigilator_id: string | null;
};

async function allPapers(supabase: Supabase, examId: string): Promise<PaperFull[] | null> {
  const { data, error } = await supabase.from("exam_papers")
    .select("id, campus_id, exam_id, class_id, section_id, subject_id, paper_date, starts_at, ends_at, syllabus, invigilator_id")
    .eq("exam_id", examId).order("paper_date");
  if (error) return null;
  return (data ?? []) as PaperFull[];
}

// Copy the shared class sheet into a section if it has no own papers yet.
// Returns the section own papers after copying.
async function materializeSectionSheet(
  supabase: Supabase, examId: string, sectionId: string, classId: string,
): Promise<PaperFull[] | null> {
  const papers = await allPapers(supabase, examId);
  if (!papers) return null;
  const own = papers.filter((x) => x.section_id === sectionId);
  if (own.length) return own;
  const shared = papers.filter((x) => !x.section_id && x.class_id === classId);
  if (!shared.length) return [];
  const rows = shared.map((x) => ({
    campus_id: x.campus_id, exam_id: examId, class_id: classId, section_id: sectionId,
    subject_id: x.subject_id, paper_date: x.paper_date, starts_at: x.starts_at,
    ends_at: x.ends_at, syllabus: x.syllabus, invigilator_id: x.invigilator_id,
  }));
  const { error } = await supabase.from("exam_papers").insert(rows);
  if (error) return null;
  const after = await allPapers(supabase, examId);
  return after ? after.filter((x) => x.section_id === sectionId) : null;
}

const sheetBack = (f: FormData) => {
  const b = str(f, "back_to");
  return b.startsWith("/principal/exams/date-sheet")
    ? b
    : `/principal/exams/date-sheet?exam=${str(f, "exam_id")}&section=${str(f, "section_id")}`;
};

export async function savePaperSheet(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = sheetBack(f);
  if (!sectionId) return back(to, "Choose a class and section first. Nothing was changed.");
  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", sectionId).maybeSingle();
  if (!section) return back(to, "That section was not found. Nothing was changed.");
  const ids = f.getAll("paper_id").map(String);
  for (const id of ids) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(f, `date_${id}`))) return back(to, "Every paper needs a date. Nothing was changed.");
  }
  const own = await materializeSectionSheet(supabase, examId, sectionId, section.class_id);
  if (!own) return back(to, MIGRATION_HINT);
  // Form rows may carry shared-paper ids; match them to this section copy
  // by subject, so editing never touches another section.
  const papers = await allPapers(supabase, examId);
  const byId = new Map((papers ?? []).map((x) => [x.id, x]));
  const ownBySubject = new Map(own.map((x) => [x.subject_id, x]));
  for (const id of ids) {
    const source = byId.get(id);
    const target = source ? ownBySubject.get(source.subject_id) : undefined;
    if (!target) continue;
    const { error } = await supabase.from("exam_papers").update({
      paper_date: str(f, `date_${id}`),
      starts_at: str(f, `starts_${id}`) || null,
      ends_at: str(f, `ends_${id}`) || null,
      syllabus: str(f, `syllabus_${id}`) || null,
    }).eq("id", target.id);
    if (error) return back(to, /syllabus|section_id|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
  }
  void me;
  back(to, undefined, "sheet");
}


// Subjects auto-picked from the class: one date per subject, saved as this
// section own date sheet in one tap.
export async function saveAutoSubjects(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = sheetBack(f);
  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", sectionId).maybeSingle();
  if (!section) return back(to, "That section was not found. Nothing was saved.");
  const ids = f.getAll("subject_id").map(String).filter(Boolean);
  if (!ids.length) return back(to, "No class subjects found. Add a subject manually below.");
  for (const id of ids) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(f, `date_${id}`))) return back(to, "Choose a date for every subject. Nothing was saved.");
  }
  const own = await materializeSectionSheet(supabase, examId, sectionId, section.class_id);
  if (!own) return back(to, MIGRATION_HINT);
  for (const id of ids) {
    const row = {
      campus_id: me.campus_id, exam_id: examId, class_id: section.class_id, section_id: sectionId,
      subject_id: id, paper_date: str(f, `date_${id}`),
      starts_at: str(f, "starts_at") || null, ends_at: str(f, "ends_at") || null,
      syllabus: str(f, `syllabus_${id}`) || null,
    };
    const existing = own.find((x) => x.subject_id === id);
    const { error } = existing
      ? await supabase.from("exam_papers").update(row).eq("id", existing.id)
      : await supabase.from("exam_papers").insert(row);
    if (error) return back(to, /section_id|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
  }
  back(to, undefined, "sheet");
}

export async function addSectionPaper(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = sheetBack(f);
  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", sectionId).maybeSingle();
  if (!section || !str(f, "subject_id") || !str(f, "paper_date")) {
    return back(to, "Choose the subject and paper date. Nothing was added.");
  }
  const own = await materializeSectionSheet(supabase, examId, sectionId, section.class_id);
  if (!own) return back(to, MIGRATION_HINT);
  const row = {
    campus_id: me.campus_id, exam_id: examId, class_id: section.class_id, section_id: sectionId,
    subject_id: str(f, "subject_id"), paper_date: str(f, "paper_date"),
    starts_at: str(f, "starts_at") || null, ends_at: str(f, "ends_at") || null,
    syllabus: str(f, "syllabus") || null,
  };
  const existing = own.find((x) => x.subject_id === row.subject_id);
  const { error } = existing
    ? await supabase.from("exam_papers").update(row).eq("id", existing.id)
    : await supabase.from("exam_papers").insert(row);
  back(to, error ? (/section_id|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message) : undefined, "paper");
}

export async function removeSectionPaper(f: FormData) {
  await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = sheetBack(f);
  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", sectionId).maybeSingle();
  if (!section) return back(to, "That section was not found. Nothing was changed.");
  const own = await materializeSectionSheet(supabase, examId, sectionId, section.class_id);
  if (!own) return back(to, MIGRATION_HINT);
  const target = own.find((x) => x.subject_id === str(f, "subject_id"));
  if (!target) return back(to, "That paper is not on this section sheet.");
  const { error } = await supabase.from("exam_papers").delete().eq("id", target.id);
  back(to, error?.message, "removed");
}

// Copy another section (or class) sheet into this section, replacing it.
export async function copyDateSheet(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const sourceId = str(f, "source_section");
  const to = sheetBack(f);
  if (!sourceId || sourceId === sectionId) return back(to, "Pick another section to copy from.");
  const { data: secs } = await supabase.from("sections").select("id, class_id").in("id", [sectionId, sourceId]);
  const target = (secs ?? []).find((x) => x.id === sectionId);
  const source = (secs ?? []).find((x) => x.id === sourceId);
  if (!target || !source) return back(to, "That section was not found. Nothing was copied.");
  const papers = await allPapers(supabase, examId);
  if (!papers) return back(to, MIGRATION_HINT);
  let sourcePapers = effectivePapers(papers, sourceId, source.class_id);
  if (!sourcePapers.length) {
    // The source section may have its sheet under another exam of the
    // same term (for example a custom test). Copy that sheet instead of
    // saying the section has none.
    const { data: thisExam } = await supabase.from("exams").select("term_id").eq("id", examId).maybeSingle();
    if (thisExam) {
      const { data: termExams } = await supabase.from("exams").select("id").eq("term_id", thisExam.term_id).neq("id", examId);
      for (const other of termExams ?? []) {
        const otherPapers = await allPapers(supabase, other.id);
        const found = otherPapers ? effectivePapers(otherPapers, sourceId, source.class_id) : [];
        if (found.length) { sourcePapers = found; break; }
      }
    }
  }
  if (!sourcePapers.length) return back(to, "That section has no date sheet yet. Make it first, or pick another section.");
  const { error: delError } = await supabase.from("exam_papers")
    .delete().eq("exam_id", examId).eq("section_id", sectionId);
  if (delError) return back(to, delError.message);
  const rows = sourcePapers.map((x) => ({
    campus_id: me.campus_id, exam_id: examId, class_id: target.class_id, section_id: sectionId,
    subject_id: x.subject_id, paper_date: x.paper_date, starts_at: x.starts_at,
    ends_at: x.ends_at, syllabus: x.syllabus, invigilator_id: null,
  }));
  const { error } = await supabase.from("exam_papers").insert(rows);
  if (error) return back(to, error.message);
  // Copy instructions too, when the source section has its own.
  const publish = await sectionPublishRows(supabase, examId, [sourceId]);
  const src = publish?.[0];
  if (src && (src.date_instructions || src.date_parent_note)) {
    await supabase.from("exam_sections").update({
      date_instructions: src.date_instructions, date_parent_note: src.date_parent_note,
    }).eq("exam_id", examId).eq("section_id", sectionId);
  }
  back(to, undefined, `copied-${rows.length}`);
}

export async function saveExamNotes(f: FormData) {
  await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = sheetBack(f);
  if (sectionId) {
    const { error } = await supabase.from("exam_sections").update({
      date_instructions: str(f, "instructions") || null,
      date_parent_note: str(f, "parent_note") || null,
    }).eq("exam_id", examId).eq("section_id", sectionId);
    if (error) return back(to, /date_instructions|date_parent_note|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
    return back(to, undefined, "notes");
  }
  const { error } = await supabase.from("exams").update({
    instructions: str(f, "instructions") || null,
    parent_note: str(f, "parent_note") || null,
  }).eq("id", examId);
  if (error) return back(to, /instructions|parent_note|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
  back(to, undefined, "notes");
}

// Publish or unpublish ONE section date sheet. Parents of that section
// see it; other sections stay as they are.
export async function setSectionDateSheetPublished(f: FormData) {
  await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const publish = str(f, "publish") === "1";
  const to = sheetBack(f);
  const rows = await sectionPublishRows(supabase, examId, [sectionId]);
  if (!rows) return back(to, MIGRATION_HINT);
  if (!rows.length) return back(to, "This section is not in this exam. Nothing was changed.");
  const { error } = await supabase.from("exam_sections")
    .update({ date_sheet_published_at: publish ? new Date().toISOString() : null })
    .eq("exam_id", examId).eq("section_id", sectionId);
  if (error) return back(to, /date_sheet_published|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
  if (publish) {
    await supabase.from("exams").update({ status: "date_sheet" }).eq("id", examId).eq("status", "draft");
  }
  revalidatePath("/parent/exams"); revalidatePath("/student/exams"); revalidatePath("/teacher");
  back(to, undefined, publish ? "date-published" : "date-unpublished");
}


// ---------- Smooth date sheet: class first, exam made for you ----------
// Shahid approved flow: choose Exam (term), Class, Section; subjects
// auto-pick from the class, add/remove any subject, pick the date (day
// comes automatically), Save / Print / WhatsApp parents. Saving for any
// class creates or links the term exam, its sections and its papers —
// no exam setup first. Existing sheets (Nursery) are only replaced for
// the exact section saved, or for every section when "All sections same"
// is chosen on purpose.
type SmoothSaved = { examId: string; classId: string; sectionId: string; targetSectionIds: string[]; backTo: string };

async function saveSmoothSheet(f: FormData): Promise<SmoothSaved | { error: string; backTo: string }> {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const termId = str(f, "term_id");
  const classId = str(f, "class_id");
  const sectionId = str(f, "section_id"); // section id or "all"
  const backTo = `/principal/exams/date-sheet?term=${termId}&cls=${classId}&section=${sectionId}`;
  const fail = (error: string) => ({ error, backTo });
  if (!termId || !classId || !sectionId) return fail("Choose the exam, class and section first. Nothing was saved.");

  const subjectIds = f.getAll("row_subject").map(String);
  const newNames = f.getAll("row_new").map((x) => String(x).trim());
  const dates = f.getAll("row_date").map(String);
  const syllabi = f.getAll("row_syllabus").map((x) => String(x).trim());
  const rows = subjectIds.map((subject_id, i) => ({
    subject_id, newName: newNames[i] ?? "", date: dates[i] ?? "", syllabus: syllabi[i] ?? "",
  })).filter((r) => r.subject_id || r.newName || r.date || r.syllabus);
  if (!rows.length) return fail("Add at least one subject. Nothing was saved.");
  for (const r of rows) {
    if (!r.subject_id || (r.subject_id === "__new" && !r.newName)) return fail("Choose a subject on every line, or remove the empty line. Nothing was saved.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return fail("Choose a date for every subject. Nothing was saved.");
  }
  const seen = new Set<string>();
  for (const r of rows) {
    const key = r.subject_id === "__new" ? `new:${r.newName.toLowerCase()}` : r.subject_id;
    if (seen.has(key)) return fail("One subject is on the sheet twice. Remove one line. Nothing was saved.");
    seen.add(key);
  }

  const customNameRaw = str(f, "exam_name");
  const customYear = Number(str(f, "exam_year")) || 0;
  const [{ data: termRow }, { data: classRow }, { data: classSections }] = await Promise.all([
    supabase.from("terms").select("id, name, starts_on, session_id").eq("id", termId).maybeSingle(),
    supabase.from("classes").select("id, name").eq("id", classId).maybeSingle(),
    supabase.from("sections").select("id, name").eq("class_id", classId).order("name"),
  ]);
  if (!termRow || !classRow) return fail("That exam term or class was not found. Nothing was saved.");
  let term = termRow;
  // Custom test for another year (2028, 2029...): make that school year
  // and its three terms if they do not exist yet, then use the same term
  // name there. The current session is never changed.
  const termYear = Number(String(term.starts_on).slice(0, 4));
  if (customNameRaw && customYear && customYear !== termYear) {
    let { data: session } = await supabase.from("academic_sessions").select("id")
      .eq("campus_id", me.campus_id).eq("starts_on", `${customYear}-01-01`).maybeSingle();
    if (!session) {
      const made = await supabase.from("academic_sessions").insert({
        campus_id: me.campus_id, name: String(customYear),
        starts_on: `${customYear}-01-01`, ends_on: `${customYear}-12-31`, is_current: false,
      }).select("id").single();
      if (made.error || !made.data) return fail(`School year ${customYear} could not be made: ${made.error?.message ?? "unknown error"}. Nothing was saved.`);
      session = made.data;
    }
    const { data: yearTerms } = await supabase.from("terms").select("id, name, starts_on").eq("session_id", session.id).order("sort");
    let yearTerm = (yearTerms ?? []).find((t) => t.name.trim().toLowerCase() === term.name.trim().toLowerCase()) ?? (yearTerms ?? [])[0];
    if (!yearTerm) {
      const defs = [
        { name: "First term", starts_on: `${customYear}-01-01`, ends_on: `${customYear}-04-30`, sort: 1 },
        { name: "Second term", starts_on: `${customYear}-05-01`, ends_on: `${customYear}-09-30`, sort: 2 },
        { name: "Final term", starts_on: `${customYear}-10-01`, ends_on: `${customYear}-12-31`, sort: 3 },
      ];
      const madeTerms = await supabase.from("terms")
        .insert(defs.map((d) => ({ ...d, campus_id: me.campus_id, session_id: session!.id })))
        .select("id, name, starts_on");
      if (madeTerms.error || !madeTerms.data?.length) return fail(`Terms for ${customYear} could not be made: ${madeTerms.error?.message ?? "unknown error"}. Nothing was saved.`);
      yearTerm = madeTerms.data.find((t) => t.name === term.name) ?? madeTerms.data[0];
    }
    term = { ...term, id: yearTerm.id, name: yearTerm.name, starts_on: yearTerm.starts_on };
  }
  const examYear = customYear || Number(String(term.starts_on).slice(0, 4));
  const customName = customNameRaw
    ? (new RegExp(`\\b${examYear}\\b`).test(customNameRaw) ? customNameRaw : `${customNameRaw} ${examYear}`)
    : "";
  const sections = classSections ?? [];
  if (!sections.length) return fail(`${classRow.name} has no sections yet. Add a section on Classes first. Nothing was saved.`);
  const targetSections = sectionId === "all" ? sections : sections.filter((s) => s.id === sectionId);
  if (!targetSections.length) return fail("That section is not in this class. Nothing was saved.");

  // Manual subjects: reuse by name, else create for the campus.
  for (const r of rows) {
    if (r.subject_id !== "__new") continue;
    const { data: have } = await supabase.from("subjects").select("id").ilike("name", r.newName).maybeSingle();
    if (have) { r.subject_id = have.id; continue; }
    const { data: made, error } = await supabase.from("subjects")
      .insert({ campus_id: me.campus_id, name: r.newName }).select("id").single();
    if (error || !made) return fail(`Subject "${r.newName}" could not be added: ${error?.message ?? "unknown error"}. Nothing was saved.`);
    r.subject_id = made.id;
  }
  if (new Set(rows.map((r) => r.subject_id)).size !== rows.length) {
    return fail("One subject is on the sheet twice. Remove one line. Nothing was saved.");
  }

  // Exam for this term: the one already holding this class sheet, else
  // the term exam that exists, else make it now. Never a second exam
  // when one is already there, so Nursery marks stay where they are.
  let examId = customName ? "" : str(f, "exam_id");
  if (examId) {
    const { data: given } = await supabase.from("exams").select("id, term_id").eq("id", examId).maybeSingle();
    if (!given || given.term_id !== term.id) examId = "";
  }
  if (!examId && customName) {
    const { data: have } = await supabase.from("exams").select("id")
      .eq("term_id", term.id).ilike("name", customName).maybeSingle();
    examId = have?.id ?? "";
  }
  if (!examId && !customName) {
    const { data: termExams } = await supabase.from("exams")
      .select("id, starts_on").eq("term_id", term.id)
      .order("starts_on", { ascending: false, nullsFirst: false });
    const candidates = (termExams ?? []).map((e) => e.id);
    if (candidates.length) {
      const { data: classPapers } = await supabase.from("exam_papers")
        .select("exam_id").eq("class_id", classId).in("exam_id", candidates).limit(1);
      examId = classPapers?.[0]?.exam_id ?? candidates[0];
    }
  }
  if (!examId) {
    const { data: scales } = await supabase.from("grading_scales").select("id").limit(1);
    const { data: made, error } = await supabase.from("exams").insert({
      campus_id: me.campus_id, term_id: term.id,
      name: customName || `${term.name} Exam ${examYear}`,
      kind: customName ? (/test/i.test(customName) ? "class_test" : "other") : "term",
      status: "draft", total_marks: 30, weight_percent: 50,
      grading_scale_id: scales?.[0]?.id ?? null,
      starts_on: rows.map((r) => r.date).sort()[0],
      ends_on: rows.map((r) => r.date).sort().at(-1),
    }).select("id").single();
    if (error || !made) return fail(`The exam could not be made: ${error?.message ?? "unknown error"}. Nothing was saved.`);
    examId = made.id;
  }

  // Link the target sections to the exam (only the missing ones).
  const { data: linked } = await supabase.from("exam_sections")
    .select("section_id").eq("exam_id", examId).in("section_id", targetSections.map((s) => s.id));
  const linkedIds = new Set((linked ?? []).map((x) => x.section_id));
  const missingLinks = targetSections.filter((s) => !linkedIds.has(s.id));
  if (missingLinks.length) {
    const { error } = await supabase.from("exam_sections")
      .insert(missingLinks.map((s) => ({ exam_id: examId, section_id: s.id, campus_id: me.campus_id })));
    if (error) return fail(`Sections could not be linked to the exam: ${error.message}. Nothing was saved.`);
  }

  const papers = await allPapers(supabase, examId);
  if (!papers) return fail(MIGRATION_HINT);
  const scope = sectionId === "all"
    ? papers.filter((p) => !p.section_id && p.class_id === classId)
    : papers.filter((p) => p.section_id === sectionId);
  // Keep paper times already on the sheet; new papers use school exam time.
  const timeOf = new Map(effectivePapers(papers, sectionId === "all" ? targetSections[0].id : sectionId, classId)
    .map((p) => [p.subject_id, { starts_at: p.starts_at, ends_at: p.ends_at }]));
  const wanted = new Set(rows.map((r) => r.subject_id));
  for (const r of rows) {
    const t = timeOf.get(r.subject_id);
    const row = {
      campus_id: me.campus_id, exam_id: examId, class_id: classId,
      section_id: sectionId === "all" ? null : sectionId,
      subject_id: r.subject_id, paper_date: r.date,
      starts_at: t?.starts_at ?? "08:30", ends_at: t?.ends_at ?? "11:00",
      syllabus: r.syllabus || null,
    };
    const existing = scope.find((p) => p.subject_id === r.subject_id);
    const { error } = existing
      ? await supabase.from("exam_papers").update(row).eq("id", existing.id)
      : await supabase.from("exam_papers").insert(row);
    if (error) return fail(/section_id|syllabus|column|schema cache/i.test(error.message) ? MIGRATION_HINT : `Date sheet could not be saved: ${error.message}`);
  }
  // Subjects removed on screen leave this sheet only.
  for (const p of scope) {
    if (wanted.has(p.subject_id)) continue;
    const { error } = await supabase.from("exam_papers").delete().eq("id", p.id);
    if (error) return fail(`A removed subject could not be taken off the sheet: ${error.message}`);
  }
  if (sectionId === "all") {
    // All sections same, chosen on purpose: old own-section sheets of
    // this class go, so every section reads the one shared sheet.
    const { error } = await supabase.from("exam_papers").delete()
      .eq("exam_id", examId).eq("class_id", classId).in("section_id", sections.map((s) => s.id));
    if (error) return fail(`Old section sheets could not be cleared: ${error.message}`);
  }

  // Instructions print under the sheet.
  const notes = {
    date_instructions: str(f, "instructions") || null,
    date_parent_note: str(f, "parent_note") || null,
  };
  const { error: notesError } = await supabase.from("exam_sections").update(notes)
    .eq("exam_id", examId).in("section_id", targetSections.map((s) => s.id));
  if (notesError && !/date_instructions|date_parent_note|column|schema cache/i.test(notesError.message)) {
    return fail(`Sheet saved, but instructions could not be saved: ${notesError.message}`);
  }
  if (notesError) return fail(MIGRATION_HINT);

  // Exam dates widen to cover these papers; never shrink over other classes.
  const { data: examRow } = await supabase.from("exams").select("starts_on, ends_on").eq("id", examId).maybeSingle();
  const first = rows.map((r) => r.date).sort()[0];
  const last = rows.map((r) => r.date).sort().at(-1)!;
  await supabase.from("exams").update({
    starts_on: examRow?.starts_on && examRow.starts_on < first ? examRow.starts_on : first,
    ends_on: examRow?.ends_on && examRow.ends_on > last ? examRow.ends_on : last,
  }).eq("id", examId);

  return { examId, classId, sectionId, targetSectionIds: targetSections.map((s) => s.id), backTo };
}

export async function saveSmoothDateSheet(f: FormData) {
  const saved = await saveSmoothSheet(f);
  if ("error" in saved) return back(saved.backTo, saved.error);
  back(`${saved.backTo}&exam=${saved.examId}`, undefined, "sheet");
}

// WhatsApp parents: save and publish this sheet, then show the confirm
// screen (how many parents, message preview, WhatsApp setup). Nothing is
// sent until Send is tapped there, so a click never looks like nothing
// happened and never sends without the office seeing the count first.
export async function saveAndSendDateSheet(f: FormData) {
  await requireRole("principal", "owner");
  const saved = await saveSmoothSheet(f);
  if ("error" in saved) return back(saved.backTo, saved.error);
  const supabase = await createClient();
  const { error } = await supabase.from("exam_sections")
    .update({ date_sheet_published_at: new Date().toISOString() })
    .eq("exam_id", saved.examId).in("section_id", saved.targetSectionIds);
  if (error) back(saved.backTo, /date_sheet_published|column|schema cache/i.test(error.message) ? MIGRATION_HINT : error.message);
  await supabase.from("exams").update({ status: "date_sheet" }).eq("id", saved.examId).eq("status", "draft");
  revalidatePath("/parent/exams"); revalidatePath("/student/exams"); revalidatePath("/teacher");
  back(`${saved.backTo}&exam=${saved.examId}&wa=confirm`, undefined, "wa-confirm");
}

// ---------- Import marks from a CSV / pasted list ----------
// One exam, one class-section, all subjects at once (the handwritten award
// list typed in Excel). The preview already matched every line; here the
// same matching runs again on the server, locked marks refuse the whole
// import, and saving is an upsert — importing the same file twice is safe.
export async function importMarks(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const to = `/principal/exams/import?exam=${examId}&section=${sectionId}`;
  const text = str(f, "csv");
  if (!text) back(to, "Paste the marks list or choose the CSV file first. Nothing was saved.");
  const { data: exam } = await supabase.from("exams").select("id, name, total_marks, status").eq("id", examId).maybeSingle();
  if (!exam) back(to, "That exam was not found. Nothing was saved.");
  const publishRows = await sectionPublishRows(supabase, examId, [sectionId]);
  const sectionPublished = publishRows ? !!publishRows[0]?.result_published_at : exam!.status === "results";
  if (sectionPublished) back(to, "This section result is published and its marks are locked. Nothing was saved. Unpublish this section on Result Cards, then import again. Other sections can still import.");
  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", sectionId).maybeSingle();
  if (!section) back(to, "That class-section was not found. Nothing was saved.");
  const [{ data: ss }, { data: papers }, { data: students }] = await Promise.all([
    supabase.from("section_subjects").select("subject_id, subjects(name)").eq("section_id", sectionId),
    supabase.from("exam_papers").select("subject_id, class_id, section_id, subjects(name)").eq("exam_id", examId).eq("class_id", section!.class_id),
    supabase.from("students").select("id, full_name, roll_no").eq("section_id", sectionId).eq("status", "enrolled"),
  ]);
  type Sub = { subject_id: string; class_id: string; section_id: string | null; subjects: { name: string } };
  const own = ((ss ?? []) as unknown as Sub[]).map((x) => ({ id: x.subject_id, name: x.subjects.name }));
  const fromPapers = effectivePapers(((papers ?? []) as unknown as Sub[]), sectionId, section!.class_id).map((x) => ({ id: x.subject_id, name: x.subjects.name }));
  const subjects = [...new Map((own.length ? own : fromPapers).map((s) => [s.id, s])).values()];
  if (!subjects.length) back(to, "No subjects for this section yet. Set subject teachers on Classes, or make the date sheet first. Nothing was saved.");
  const result = matchImport(text, students ?? [], subjects, exam!.total_marks);
  const good = result.rows.filter((r) => r.studentId && !r.errors.length && r.cells.length);
  if (!good.length) back(to, "No line could be saved. Fix the red lines in the preview and try again. Nothing was saved.");
  // Locked marks refuse the whole import, same rule as typing marks.
  for (const subject of result.subjectsUsed) {
    const lockedError = await lockedMarksError(supabase, examId, subject.id, good.map((r) => r.studentId!));
    if (lockedError) back(to, lockedError);
  }
  const rows = good.flatMap((r) => r.cells.map((c) => ({
    campus_id: me.campus_id, exam_id: examId, subject_id: c.subjectId, student_id: r.studentId!,
    obtained: c.absent ? null : c.obtained, is_absent: c.absent, entered_by: me.id,
  })));
  const { error } = await supabase.from("marks").upsert(rows, { onConflict: "exam_id,subject_id,student_id" });
  if (error) back(to, `The import did not save: ${error.message}`);
  revalidatePath("/principal/exams/marks-sheet"); revalidatePath("/principal/exams/result-card");
  revalidatePath("/teacher/marks");
  back(`/principal/exams/tally?exam=${examId}&section=${sectionId}`, undefined, `imported-${good.length}-${rows.length}-${result.errorRows}`);
}

// Editable result card remarks: one class remark per exam section, plus an
// optional remark for one student. Blank clears the saved remark and the
// card falls back to the automatic remark for the grade.
export async function saveResultRemark(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const backTo = str(f, "back_to").startsWith("/principal/exams/result-card")
    ? str(f, "back_to")
    : "/principal/exams/result-card";
  const examId = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const studentId = str(f, "student_id") || null;
  const remark = str(f, "remark").slice(0, 300);
  if (!examId || !sectionId) back(backTo, "Choose the exam and class first.");
  let find = supabase.from("result_remarks").select("id")
    .eq("exam_id", examId).eq("section_id", sectionId);
  find = studentId ? find.eq("student_id", studentId) : find.is("student_id", null);
  const { data: existing, error: findError } = await find.maybeSingle();
  if (findError) {
    back(backTo, "Remarks table is not ready yet. Run supabase/migrations/20261230000012_result_remarks.sql in Supabase, then save again.");
  }
  if (!remark) {
    if (existing) {
      const { error } = await supabase.from("result_remarks").delete().eq("id", existing.id);
      if (error) back(backTo, error.message);
    }
    back(backTo, undefined, "remark");
  }
  const row = {
    campus_id: me.campus_id, exam_id: examId, section_id: sectionId,
    student_id: studentId, remark, updated_at: new Date().toISOString(),
  };
  const { error } = existing
    ? await supabase.from("result_remarks").update(row).eq("id", existing.id)
    : await supabase.from("result_remarks").insert(row);
  if (error) {
    back(backTo, "Remarks table is not ready yet. Run supabase/migrations/20261230000012_result_remarks.sql in Supabase, then save again.");
  }
  back(backTo, undefined, "remark");
}
