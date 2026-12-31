"use server";

import { pushTo } from "@/lib/push";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { mobilePK } from "@/lib/messages";
import { publishNotice } from "@/lib/publish-notice";
import { ensureMonthChallan, firstChallan } from "@/lib/challan";
import { writeNotice, type NoticeDraft } from "@/lib/notice-writer";
import { allWeeks } from "@/lib/timetable";
import { examCompleteness } from "@/lib/marks-guard";
import { SECTION_SQL, sectionPublishRows } from "@/lib/section-exam";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (path: string, error?: string, ok?: string): never => {
  const sep = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path}${sep}error=${encodeURIComponent(error)}`);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${ok ? `${sep}saved=${ok}` : ""}`);
};
const admin = () => requireRole("principal", "owner");

// ---------- Classes and sections ----------
export async function createClass(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { data: cls, error } = await supabase.from("classes")
    .insert({ campus_id: me.campus_id, name: str(f, "name"), board: str(f, "board") || null, sort: Number(str(f, "sort")) || 0 })
    .select("id").single();
  if (error) return back("/principal/classes", error.message);
  const names = str(f, "sections").split(",").map((s) => s.trim()).filter(Boolean);
  if (names.length) {
    const { error: e2 } = await supabase.from("sections").insert(names.map((n) => ({
      campus_id: me.campus_id, class_id: cls.id, name: n, capacity: Number(str(f, "capacity")) || 40,
    })));
    if (e2) return back("/principal/classes", e2.message);
  }
  back("/principal/classes", undefined, "class");
}

export async function addSection(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("sections").insert({
    campus_id: me.campus_id, class_id: str(f, "class_id"), name: str(f, "name"), capacity: Number(str(f, "capacity")) || 40,
  });
  back("/principal/classes", error?.message, "section");
}

export async function editClass(f: FormData) {
  await admin();
  const supabase = await createClient();
  const id = str(f, "class_id");
  if (f.get("remove") === "1") {
    const { data: secs } = await supabase.from("sections").select("id").eq("class_id", id);
    const ids = (secs ?? []).map((x) => x.id);
    const { count } = ids.length ? await supabase.from("students").select("id", { count: "exact", head: true }).in("section_id", ids) : { count: 0 };
    if (count) return back("/principal/classes", `This class still has ${count} students. Move them first.`);
    const { error } = await supabase.from("classes").delete().eq("id", id);
    return back("/principal/classes", error?.message, "class");
  }
  if (!str(f, "name")) return back("/principal/classes", "Give the class a name.");
  const { error } = await supabase.from("classes")
    .update({ name: str(f, "name"), board: str(f, "board") || null, sort: Number(str(f, "sort")) || 0 }).eq("id", id);
  back("/principal/classes", error?.message, "class");
}

export async function editSection(f: FormData) {
  await admin();
  const supabase = await createClient();
  const id = str(f, "section_id");
  if (f.get("remove") === "1") {
    const { count } = await supabase.from("students").select("id", { count: "exact", head: true }).eq("section_id", id);
    if (count) return back("/principal/classes", `This section still has ${count} students. Move them first.`);
    const { error } = await supabase.from("sections").delete().eq("id", id);
    return back("/principal/classes", error?.message, "section");
  }
  if (!str(f, "name")) return back("/principal/classes", "Give the section a name.");
  const { error } = await supabase.from("sections")
    .update({ name: str(f, "name"), capacity: Number(str(f, "capacity")) || 40 }).eq("id", id);
  back("/principal/classes", error?.message, "section");
}

export async function setClassTeacher(f: FormData) {
  await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("sections").update({ class_teacher_id: str(f, "teacher_id") || null }).eq("id", str(f, "section_id"));
  back("/principal/classes", error?.message, "teacher");
}

export async function assignSubjectTeacher(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("section_subjects").upsert({
    campus_id: me.campus_id, section_id: str(f, "section_id"), subject_id: str(f, "subject_id"), teacher_id: str(f, "teacher_id") || null,
  }, { onConflict: "section_id,subject_id" });
  back(`/principal/classes?tab=timetable&section=${str(f, "section_id")}`, error?.message, "subject");
}

export async function createSubject(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("subjects").insert({ campus_id: me.campus_id, name: str(f, "name") });
  back("/principal/classes", error?.message, "subjectadded");
}

// ---------- Timings ----------
export async function createTimingProfile(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("timing_profiles")
    .insert({ campus_id: me.campus_id, name: str(f, "name"), active_from: str(f, "active_from") || null, active_to: str(f, "active_to") || null })
    .select("id").single();
  back(`/principal/classes?tab=timetable${data ? `&profile=${data.id}` : ""}`, error?.message, "profile");
}

export async function addPeriod(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const profile = str(f, "timing_profile_id");
  const { error } = await supabase.from("periods").insert({
    campus_id: me.campus_id, timing_profile_id: profile, name: str(f, "name"), kind: str(f, "kind") || "class",
    starts_at: str(f, "starts_at"), ends_at: str(f, "ends_at"), sort: Number(str(f, "sort")) || 0,
  });
  back(`/principal/classes?tab=timetable&profile=${profile}`, error?.message, "period");
}

export async function deletePeriod(f: FormData) {
  await admin();
  const supabase = await createClient();
  const profile = str(f, "timing_profile_id");
  const { error } = await supabase.from("periods").delete().eq("id", str(f, "period_id"));
  back(`/principal/classes?tab=timetable&profile=${profile}`, error?.message);
}

export async function activateTiming(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const id = str(f, "timing_profile_id");
  await supabase.from("timing_profiles").update({ is_active: false }).eq("campus_id", me.campus_id).eq("is_active", true);
  const { error } = await supabase.from("timing_profiles").update({ is_active: true }).eq("id", id);
  back(`/principal/classes?tab=timetable&profile=${id}`, error?.message, "active");
}

// ---------- Timetable ----------
export async function setSlot(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const section = str(f, "section_id");
  const subject = str(f, "subject_id");
  const path = `/principal/classes?tab=timetable&section=${section}`;
  if (!subject) {
    const { error } = await supabase.from("timetable_slots").delete()
      .eq("section_id", section).eq("weekday", Number(str(f, "weekday"))).eq("period_id", str(f, "period_id"));
    return back(path, error?.message, "slot");
  }
  const teacher = str(f, "teacher_id");
  if (teacher) {
    const { data: clashRow } = await supabase.from("timetable_slots")
      .select("section_id, profiles(full_name), sections(name, classes(name))")
      .eq("teacher_id", teacher).eq("weekday", Number(str(f, "weekday"))).eq("period_id", str(f, "period_id"))
      .neq("section_id", section).maybeSingle();
    if (clashRow) {
      const c = clashRow as unknown as { profiles: { full_name: string } | null; sections: { name: string; classes: { name: string } } | null };
      return back(path, `Conflict: ${c.profiles?.full_name ?? "That teacher"} already teaches ${c.sections ? `${c.sections.classes.name}-${c.sections.name}` : "another class"} in this period. Pick another teacher or period. Nothing was changed.`);
    }
  }
  const { error } = await supabase.from("timetable_slots").upsert({
    campus_id: me.campus_id, section_id: section, weekday: Number(str(f, "weekday")), period_id: str(f, "period_id"),
    subject_id: subject, teacher_id: str(f, "teacher_id") || null,
  }, { onConflict: "section_id,weekday,period_id" });
  const clash = error?.message.includes("timetable_slots_teacher_id_weekday_period_id_key");
  back(path, clash ? "That teacher already has a class in this period. Pick another teacher or period." : error?.message, "slot");
}

// Copy one day of a section week onto other days, or the whole week to
// another section. Teacher clashes are skipped and counted, never forced.
export async function copyTimetable(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const section = str(f, "section_id");
  const path = `/principal/classes?tab=timetable&section=${section}`;
  const mode = str(f, "mode");
  const { data: slots } = await supabase.from("timetable_slots")
    .select("weekday, period_id, subject_id, teacher_id").eq("section_id", section);
  type Slot = { weekday: number; period_id: string; subject_id: string; teacher_id: string | null };
  const mine = (slots ?? []) as Slot[];
  let rows: (Slot & { campus_id: string; section_id: string })[] = [];
  if (mode === "day") {
    const from = Number(str(f, "from_day"));
    const toDays = f.getAll("to_day").map(Number).filter((d) => d >= 1 && d <= 6 && d !== from);
    if (!toDays.length) return back(path, "Tick at least one day to copy onto.");
    rows = mine.filter((x) => x.weekday === from)
      .flatMap((x) => toDays.map((d) => ({ ...x, weekday: d, campus_id: me.campus_id, section_id: section })));
  } else if (mode === "from") {
    const source = str(f, "source_section");
    if (!source || source === section) return back(path, "Pick another section to copy from.");
    const { data: sourceSlots } = await supabase.from("timetable_slots")
      .select("weekday, period_id, subject_id, teacher_id").eq("section_id", source);
    rows = ((sourceSlots ?? []) as Slot[]).map((x) => ({ ...x, campus_id: me.campus_id, section_id: section }));
    if (!rows.length) return back(path, "That section has no timetable yet. Fill it first, or pick another section.");
  } else {
    const target = str(f, "target_section");
    if (!target || target === section) return back(path, "Pick another section to copy this week to.");
    rows = mine.map((x) => ({ ...x, campus_id: me.campus_id, section_id: target }));
  }
  if (!rows.length) return back(path, "Nothing to copy yet. Fill some periods first.");
  let done = 0, skipped = 0;
  for (const r of rows) {
    const { error } = await supabase.from("timetable_slots").upsert(r, { onConflict: "section_id,weekday,period_id" });
    if (error) skipped += 1; else done += 1;
  }
  back(path, skipped ? `Copied ${done} periods. ${skipped} skipped: the teacher already has a class in that period.` : undefined, `copied-${done}`);
}

// ---------- Exams ----------
export async function createExam(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const term = str(f, "term_id");
  const { data: exam, error } = await supabase.from("exams").insert({
    campus_id: me.campus_id, term_id: term, name: str(f, "name"), kind: str(f, "kind"),
    starts_on: str(f, "starts_on") || null, ends_on: str(f, "ends_on") || null,
    total_marks: Number(str(f, "total_marks")) || 100, weight_percent: Number(str(f, "weight_percent")) || 0,
    grading_scale_id: str(f, "grading_scale_id") || null,
  }).select("id").single();
  if (error) return back(`/principal/exams?term=${term}`, error.message);
  const classIds = f.getAll("class_id").map(String);
  if (classIds.length) {
    const { data: secs } = await supabase.from("sections").select("id").in("class_id", classIds);
    if (secs?.length) await supabase.from("exam_sections").insert(secs.map((s) => ({ exam_id: exam.id, section_id: s.id, campus_id: me.campus_id })));
  }
  back(`/principal/exams?term=${term}&exam=${exam.id}`, undefined, "exam");
}

export async function setExamStatus(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const id = str(f, "exam_id");
  const status = str(f, "status");
  const sectionId = str(f, "section_id");
  const backTo = str(f, "back_to");
  const to = backTo.startsWith("/principal/exams/")
    ? backTo
    : `/principal/exams?term=${str(f, "term_id")}&exam=${id}`;
  if (!["draft", "date_sheet", "marks_entry", "results"].includes(status)) back(to, "Unknown exam status. Nothing was changed.");
  const { data: exam, error: readError } = await supabase.from("exams").select("status").eq("id", id).maybeSingle();
  if (readError) back(to, `Could not read this exam, so nothing was changed: ${readError.message}`);
  if (!exam) back(to, "This exam was not found. Nothing was changed.");
  const previous = exam!.status as string;

  // Publish ONE section result. Other sections stay draft and editable.
  if (status === "results" && sectionId) {
    const rows = await sectionPublishRows(supabase, id, [sectionId]);
    if (!rows) back(to, SECTION_SQL);
    if (!rows!.length) back(to, "This section is not in this exam. Nothing was published.");
    if (rows![0].result_published_at) back(to, undefined, "status");
    const { need, have, missing } = await examCompleteness(supabase, id, sectionId);
    if (need === 0) back(to, "Result was not published: no expected marks were found for this section. Check the subjects first.");
    if (missing > 0 && str(f, "confirm_incomplete") !== "1") {
      back(to, `Result was not published: ${missing} of ${need} marks are still missing in this section (${have} entered). Enter them, or tick the confirmation to publish incomplete. Missing subjects count as 0.`);
    }
    const { data: kids } = await supabase.from("students").select("id").eq("section_id", sectionId).eq("status", "enrolled");
    const kidIds = (kids ?? []).map((k) => k.id);
    const { error: lockError } = kidIds.length
      ? await supabase.from("marks").update({ locked: true }).eq("exam_id", id).in("student_id", kidIds)
      : { error: null };
    if (lockError) back(to, `Result was NOT published: this section marks could not be locked (${lockError.message}). Nothing was published.`);
    const { error } = await supabase.from("exam_sections")
      .update({ result_published_at: new Date().toISOString(), result_published_by: me.id })
      .eq("exam_id", id).eq("section_id", sectionId);
    if (error) {
      if (kidIds.length) await supabase.from("marks").update({ locked: false }).eq("exam_id", id).in("student_id", kidIds);
      back(to, /result_published|column|schema cache/i.test(error.message) ? SECTION_SQL : error.message);
    }
    // Whole-exam status becomes results only when every section is published.
    const all = await sectionPublishRows(supabase, id);
    if (all?.length && all.every((r) => r.result_published_at)) {
      await supabase.from("exams").update({ status: "results" }).eq("id", id);
    } else if (previous === "draft" || previous === "date_sheet") {
      await supabase.from("exams").update({ status: "marks_entry" }).eq("id", id);
    }
    back(to, undefined, "status");
  }

  if (previous === "results" && status !== "results" && !sectionId) {
    back(to, "Results are published and marks are locked. Use the explicit unlock to unpublish and unlock together. Nothing was changed.");
  }
  if (status === "results" && previous !== "results") {
    // Publish ALL sections (Exam steps page). Incomplete needs explicit tick.
    const { need, have, missing } = await examCompleteness(supabase, id);
    if (need === 0) back(to, "Results were not published: no expected marks were found for this exam. Check the classes and subjects first.");
    if (missing > 0 && str(f, "confirm_incomplete") !== "1") {
      back(to, `Results were not published: ${missing} of ${need} marks are still missing (${have} entered). Enter them, or tick the confirmation to publish incomplete results. Missing subjects count as 0 in percentages and positions.`);
    }
  }
  const { error } = await supabase.from("exams").update({ status }).eq("id", id);
  if (error) back(to, error.message);
  if (status === "results") {
    const { error: lockError } = await supabase.from("marks").update({ locked: true }).eq("exam_id", id);
    if (lockError) {
      const { error: revertError } = await supabase.from("exams").update({ status: previous }).eq("id", id);
      back(to, revertError
        ? `Results were published but the marks could NOT be locked (${lockError.message}), and putting the exam back also failed (${revertError.message}). Marks can still change — fix this before telling parents.`
        : `Results were NOT published: the marks could not be locked (${lockError.message}). The exam is back to its previous status and no mark was changed.`);
    }
    // Mark every section published too (ignored before the migration runs).
    await supabase.from("exam_sections")
      .update({ result_published_at: new Date().toISOString(), result_published_by: me.id })
      .eq("exam_id", id).is("result_published_at", null);
  }
  if (status === "date_sheet") {
    await supabase.from("exam_sections")
      .update({ date_sheet_published_at: new Date().toISOString() })
      .eq("exam_id", id).is("date_sheet_published_at", null);
  }
  back(to, undefined, "status");
}

// Unpublish ONE section result and unlock only that section marks.
// Without a section, unlock the whole exam (old behaviour).
export async function unlockExamMarks(f: FormData) {
  await admin();
  const supabase = await createClient();
  const id = str(f, "exam_id");
  const sectionId = str(f, "section_id");
  const backTo = str(f, "back_to");
  const to = backTo.startsWith("/principal/exams/")
    ? backTo
    : `/principal/exams?term=${str(f, "term_id")}&exam=${id}&step=result`;
  if (str(f, "confirm_unlock") !== "1") back(to, "Tick the confirmation to unlock. Nothing was changed.");
  if (sectionId) {
    const rows = await sectionPublishRows(supabase, id, [sectionId]);
    if (!rows) back(to, SECTION_SQL);
    if (!rows![0]?.result_published_at) back(to, "This section result is not published. Nothing was changed.");
    const { data: kids } = await supabase.from("students").select("id").eq("section_id", sectionId).eq("status", "enrolled");
    const kidIds = (kids ?? []).map((k) => k.id);
    const { error: unlockError } = kidIds.length
      ? await supabase.from("marks").update({ locked: false }).eq("exam_id", id).in("student_id", kidIds)
      : { error: null };
    if (unlockError) back(to, `Marks were NOT unlocked: ${unlockError.message}. This section stays published.`);
    const { error } = await supabase.from("exam_sections")
      .update({ result_published_at: null, result_published_by: null })
      .eq("exam_id", id).eq("section_id", sectionId);
    if (error) {
      if (kidIds.length) await supabase.from("marks").update({ locked: true }).eq("exam_id", id).in("student_id", kidIds);
      back(to, error.message);
    }
    await supabase.from("exams").update({ status: "marks_entry" }).eq("id", id).eq("status", "results");
    back(to, undefined, "unlocked");
  }
  const { data: exam, error: readError } = await supabase.from("exams").select("status").eq("id", id).maybeSingle();
  if (readError) back(to, `Could not read this exam, so nothing was changed: ${readError.message}`);
  if (!exam) back(to, "This exam was not found. Nothing was changed.");
  if (exam!.status !== "results") back(to, "This exam is not published, so its marks are not locked by publishing. Nothing was changed.");
  const { error: unlockError } = await supabase.from("marks").update({ locked: false }).eq("exam_id", id);
  if (unlockError) back(to, `Marks were NOT unlocked: ${unlockError.message}. Results stay published and locked.`);
  const { error: statusError } = await supabase.from("exams").update({ status: "marks_entry" }).eq("id", id);
  if (statusError) {
    const { error: relockError } = await supabase.from("marks").update({ locked: true }).eq("exam_id", id);
    back(to, relockError
      ? `Marks were unlocked but the exam could not be moved back to marks entry (${statusError.message}), and re-locking also failed (${relockError.message}). Results still show as published while marks are unlocked — publish again to re-lock before telling parents.`
      : `Marks were NOT unlocked: the exam could not be moved back to marks entry (${statusError.message}), so the marks were locked again. Results stay published.`);
  }
  await supabase.from("exam_sections")
    .update({ result_published_at: null, result_published_by: null }).eq("exam_id", id);
  back(to, undefined, "unlocked");
}

export async function addPaper(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const exam = str(f, "exam_id");
  const sectionId = str(f, "section_id") || null;
  const row = {
    campus_id: me.campus_id, exam_id: exam, class_id: str(f, "class_id"), subject_id: str(f, "subject_id"),
    paper_date: str(f, "paper_date"), starts_at: str(f, "starts_at") || null, ends_at: str(f, "ends_at") || null,
    invigilator_id: str(f, "invigilator_id") || null,
    ...(sectionId ? { section_id: sectionId } : {}),
  };
  let find = supabase.from("exam_papers").select("id").eq("exam_id", exam).eq("subject_id", row.subject_id);
  find = sectionId ? find.eq("section_id", sectionId) : find.eq("class_id", row.class_id).is("section_id", null);
  const { data: existing } = await find.maybeSingle();
  const { error } = existing
    ? await supabase.from("exam_papers").update(row).eq("id", existing.id)
    : await supabase.from("exam_papers").insert(row);
  back(str(f, "back_to").startsWith("/principal/exams/") ? str(f, "back_to") : `/principal/exams?term=${str(f, "term_id")}&exam=${exam}`,
    error && /section_id|column|schema cache/i.test(error.message) ? SECTION_SQL : error?.message, "paper");
}

// ---------- Staff, leave and substitutes ----------
export async function decideLeave(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("leave_requests")
    .update({ status: str(f, "status"), decided_by: me.id, decided_at: new Date().toISOString() })
    .eq("id", str(f, "leave_id"));
  back("/principal/staff", error?.message, "leave");
}

export async function assignSubstitute(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("substitutions").upsert({
    campus_id: me.campus_id, date: str(f, "date"), timetable_slot_id: str(f, "slot_id"),
    absent_teacher_id: str(f, "absent_teacher_id") || null, substitute_id: str(f, "substitute_id") || null, created_by: me.id,
  }, { onConflict: "date,timetable_slot_id" });
  if (!error && str(f, "substitute_id")) await pushTo({ profiles: [str(f, "substitute_id")] }, { title: "Extra period (substitution)", body: `You have a substitution period on ${str(f, "date")}. Open the app to see the class.`, url: "/teacher" });
  back("/principal/staff", error?.message, "sub");
}

// One tap per staff member: present, late, absent or on leave for the day.
export async function saveStaffAttendance(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const date = str(f, "date");
  const rows = [...f.entries()]
    .filter(([k, v]) => k.startsWith("st:") && ["present", "absent", "late", "leave"].includes(String(v)))
    .map(([k, v]) => ({ campus_id: me.campus_id, profile_id: k.slice(3), date, status: String(v) }));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || rows.length === 0) back("/principal/staff", "Mark at least one person.");
  const { error } = await supabase.from("staff_attendance").upsert(rows, { onConflict: "profile_id,date" });
  back(`/principal/staff?date=${date}`, error?.message, "attendance");
}

export async function addStaff(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  // UI roles: Teaching Staff, Non-Teaching Staff, Admin, Principal.
  // DB role values stay the same: Admin is stored as accountant, and
  // Non-Teaching Staff is stored as teacher with staff_category non_teaching (no login).
  const picked = str(f, "role");
  const role = ["teacher", "non_teaching", "accountant", "principal"].includes(picked) ? (picked === "non_teaching" ? "teacher" : picked) : "teacher";
  const fullName = str(f, "full_name");
  const phone = str(f, "phone") || null;
  const email = str(f, "email").toLowerCase() || null;
  if (!fullName) return back("/principal/staff", "Write the full name first, then press Add again.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back("/principal/staff", "That email does not look right. Check it and press Add again.");
  try {
    // Friendly duplicate check: same mobile or email already on a staff record.
    if (phone || email) {
      const { data: dup } = await supabase.from("profiles").select("id, full_name, phone, email")
        .eq("campus_id", me.campus_id).in("role", ["principal", "teacher", "accountant"]).eq("is_active", true);
      const hit = (dup ?? []).find((x) => (phone && x.phone === phone) || (email && (x.email ?? "").toLowerCase() === email));
      if (hit) return back("/principal/staff", `${hit.full_name} already has this ${phone && hit.phone === phone ? "mobile number" : "email"}. Open their record instead of adding again.`);
    }
    const { data, error } = await supabase.from("profiles").insert({
      campus_id: me.campus_id, role, full_name: fullName, phone, email,
    }).select("id").single();
    if (error || !data) return back("/principal/staff", `Could not add ${fullName}. ${error?.message ?? "Please try again."}`);
    const { error: catError } = await supabase.from("staff_details").upsert(
      { profile_id: data.id, campus_id: me.campus_id, staff_category: picked === "non_teaching" ? "non_teaching" : "teaching" },
      { onConflict: "profile_id" },
    );
    // straight to their record, to fill CNIC, education and salary
    revalidatePath("/principal/staff");
    if (catError) redirect(`/principal/staff/${data.id}?error=${encodeURIComponent(`Added, but the Teaching or Non-Teaching category could not be saved: ${catError.message}`)}`);
    redirect(`/principal/staff/${data.id}?saved=new`);
  } catch (e) {
    // redirect() throws on purpose in Next.js; let those through.
    if (e && typeof e === "object" && "digest" in e && String((e as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return back("/principal/staff", `Could not add ${fullName}. ${e instanceof Error ? e.message : "Please try again."}`);
  }
}

// ---------- Admissions (principal and front office) ----------
const channelChoice = (f: FormData) => (["whatsapp", "sms"].includes(str(f, "reminder_channel")) ? str(f, "reminder_channel") : "auto");

// Details asked at the first visit; admitting the child copies them to the student record.
const childDetails = (f: FormData) => ({
  b_form: str(f, "b_form") || null, father_cnic: str(f, "father_cnic") || null,
  gender: ["male", "female"].includes(str(f, "gender")) ? str(f, "gender") : null,
  date_of_birth: str(f, "date_of_birth") || null, address: str(f, "address") || null,
  previous_school: str(f, "previous_school") || null, last_class_passed: str(f, "last_class_passed") || null,
});

export async function addInquiry(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const reminder = str(f, "reminder_phone");
  if (reminder && !mobilePK(reminder)) return back("/principal/admissions", "The reminder number is not a mobile number. Write it like 03001234567.");
  const { error } = await supabase.from("admissions").insert({
    campus_id: me.campus_id, child_name: str(f, "child_name"), guardian_name: str(f, "guardian_name"),
    phone: str(f, "phone"), applying_class_id: str(f, "class_id") || null, notes: str(f, "notes") || null,
    reminder_phone: reminder || null, reminder_channel: channelChoice(f), student_phone: str(f, "student_phone") || null, ...childDetails(f),
    photo_url: str(f, "photo_url").startsWith("http") ? str(f, "photo_url") : null,
  });
  back("/principal/admissions", error?.message, "inquiry");
}

export async function moveAdmission(f: FormData) {
  await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const { error } = await supabase.from("admissions")
    .update({ status: str(f, "status"), test_on: str(f, "test_on") || undefined })
    .eq("id", str(f, "admission_id"));
  back("/principal/admissions", error?.message, "moved");
}

// Admit: creates the family (or uses one with the same phone) and the student, then links the admission.
export async function admitStudent(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const { data: a, error } = await supabase.from("admissions").select("*").eq("id", str(f, "admission_id")).single();
  if (error || !a) return back("/principal/admissions", error?.message ?? "Admission not found");
  let { data: fam } = await supabase.from("families").select("id").eq("phone", a.phone).maybeSingle();
  if (!fam) {
    const res = await supabase.from("families").insert({
      campus_id: me.campus_id, name: `${a.guardian_name} family`, phone: a.phone,
      reminder_phone: a.reminder_phone, reminder_channel: a.reminder_channel ?? "auto",
    }).select("id").single();
    if (res.error) return back("/principal/admissions", res.error.message);
    fam = res.data;
  } else if (a.reminder_phone || (a.reminder_channel && a.reminder_channel !== "auto")) {
    // a sibling's family is already here: the newest choice the parent gave wins
    await supabase.from("families").update({
      ...(a.reminder_phone ? { reminder_phone: a.reminder_phone } : {}),
      ...(a.reminder_channel !== "auto" ? { reminder_channel: a.reminder_channel } : {}),
    }).eq("id", fam.id);
  }
  if (a.address) await supabase.from("families").update({ address: a.address }).eq("id", fam.id).is("address", null);
  const sectionId = str(f, "section_id");
  const { data: secRow } = await supabase.from("sections").select("id, classes(name)").eq("id", sectionId).maybeSingle();
  const className = (secRow as unknown as { classes: { name: string } } | null)?.classes?.name ?? "";
  const rollNo = str(f, "roll_no") || await nextRoll(supabase, sectionId);
  const feeRs = feeForAdmission(className, str(f, "monthly_fee"), str(f, "discount_rs"));
  const { data: stu, error: e2 } = await supabase.from("students").insert({
    campus_id: me.campus_id, family_id: fam.id, section_id: sectionId, full_name: a.child_name,
    roll_no: rollNo, phone: a.student_phone ?? null,
    father_name: a.guardian_name, father_cnic: a.father_cnic, b_form: a.b_form, gender: a.gender, date_of_birth: a.date_of_birth,
    address: a.address, previous_school: a.previous_school, last_class_passed: a.last_class_passed, photo_url: a.photo_url ?? null,
    guardian_occupation: str(f, "guardian_occupation") || null,
    ...(feeRs > 0 ? { monthly_fee_paisa: Math.round(feeRs * 100) } : {}),
  }).select("id").single();
  if (e2) return back("/principal/admissions", e2.message);
  const { error: e3 } = await supabase.from("admissions").update({ status: "admitted", student_id: stu.id }).eq("id", a.id);
  if (e3) return back("/principal/admissions", e3.message);
  if (f.get("first_challan") === "on") {
    // a fee written for this child: this month's challan from it; otherwise the class's fee heads
    const ownFee = feeRs > 0;
    const c = ownFee
      ? await ensureMonthChallan(supabase, me, fam.id)
      : await firstChallan(supabase, me, { familyId: fam.id, studentId: stu.id, studentName: a.child_name, sectionId });
    if (c.error) redirect(`/principal/students/${stu.id}?saved=admitted&error=${encodeURIComponent(c.error)}`);
    redirect(`/principal/students/${stu.id}?saved=admitted&challan=${fam.id}`);
  }
  revalidatePath("/principal/admissions");
  redirect(`/principal/students/${stu.id}?saved=admitted`);
}


// Fee bands Shahid fixed: Play-Class 4 Rs.1,800, Class 5-8 Rs.2,100, Pre 9/Matric Rs.2,500.
function feeBandRs(className: string): number {
  const n = className.toLowerCase();
  if (/pre\s*9|matric|class\s*(9|10|11|12)|\b(9th|10th)\b/.test(n)) return 2500;
  const m = n.match(/class\s*(\d+)/);
  if (m) { const k = Number(m[1]); return k >= 9 ? 2500 : k >= 5 ? 2100 : 1800; }
  if (/play|nursery|prep|kg|kindergarten/.test(n)) return 1800;
  return 0;
}
function feeForAdmission(className: string, feeText: string, discountText: string): number {
  const written = Number(feeText.replace(/[,\s]/g, ""));
  const base = written > 0 ? written : feeBandRs(className);
  const discount = Math.max(0, Number(discountText.replace(/[,\s]/g, "")) || 0);
  return Math.max(0, base - discount);
}
async function nextRoll(supabase: Awaited<ReturnType<typeof createClient>>, sectionId: string): Promise<string> {
  const { data } = await supabase.from("students").select("roll_no").eq("section_id", sectionId).eq("status", "enrolled");
  const max = (data ?? []).reduce((t, r) => Math.max(t, Number(r.roll_no) || 0), 0);
  return String(max + 1);
}

// Direct New Admission: family + student + admission record in one save.
// Roll number auto (next in section), registration number auto (student code trigger).
export async function newAdmission(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const child = str(f, "child_name"), father = str(f, "guardian_name"), fatherPhone = str(f, "phone");
  const sectionId = str(f, "section_id");
  if (!child || !father) return back("/principal/admissions#new", "Write the student name and father name.");
  if (!mobilePK(fatherPhone)) return back("/principal/admissions#new", "Write the father WhatsApp number like 03001234567.");
  if (!sectionId) return back("/principal/admissions#new", "Choose the class and section.");
  const { data: secRow } = await supabase.from("sections").select("id, class_id, classes(name)").eq("id", sectionId).maybeSingle();
  if (!secRow) return back("/principal/admissions#new", "That section was not found. Choose again.");
  const className = (secRow as unknown as { classes: { name: string } }).classes.name;
  const feeRs = feeForAdmission(className, str(f, "monthly_fee"), str(f, "discount_rs"));
  let { data: fam } = await supabase.from("families").select("id").eq("phone", fatherPhone).maybeSingle();
  if (!fam) {
    const res = await supabase.from("families").insert({
      campus_id: me.campus_id, name: `${father} family`, phone: fatherPhone, reminder_phone: fatherPhone, reminder_channel: "whatsapp",
    }).select("id").single();
    if (res.error) return back("/principal/admissions#new", res.error.message);
    fam = res.data;
  }
  const { data: stu, error } = await supabase.from("students").insert({
    campus_id: me.campus_id, family_id: fam.id, section_id: sectionId, full_name: child,
    father_name: father, phone: str(f, "student_phone") || null,
    date_of_birth: str(f, "date_of_birth") || null,
    photo_url: str(f, "photo_url").startsWith("http") ? str(f, "photo_url") : null,
    roll_no: await nextRoll(supabase, sectionId),
    ...(feeRs > 0 ? { monthly_fee_paisa: Math.round(feeRs * 100) } : {}),
  }).select("id").single();
  if (error) return back("/principal/admissions#new", error.message);
  await supabase.from("admissions").insert({
    campus_id: me.campus_id, child_name: child, guardian_name: father, phone: fatherPhone,
    student_phone: str(f, "student_phone") || null, applying_class_id: secRow.class_id,
    date_of_birth: str(f, "date_of_birth") || null,
    photo_url: str(f, "photo_url").startsWith("http") ? str(f, "photo_url") : null,
    status: "admitted", student_id: stu.id,
  });
  if (str(f, "save_mode") === "challan") {
    const c = await ensureMonthChallan(supabase, me, fam.id);
    if (c.error) redirect(`/principal/students/${stu.id}?saved=admitted&error=${encodeURIComponent(c.error)}`);
    redirect(`/principal/students/${stu.id}?saved=admitted&challan=${fam.id}`);
  }
  revalidatePath("/principal/admissions"); revalidatePath("/principal/classes");
  redirect(`/principal/students/${stu.id}?saved=admitted`);
}

// Entry test: save marks + pass/fail. Pass keeps the child ready to admit below.
export async function saveEntryTest(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const marks = Number(str(f, "test_marks")), total = Number(str(f, "test_total")) || 100;
  if (!str(f, "child_name") || !str(f, "class_id")) return back("/principal/admissions#test", "Write the student name and choose the class.");
  if (!Number.isFinite(marks) || marks < 0 || marks > total) return back("/principal/admissions#test", `Marks must be between 0 and ${total}.`);
  const result = str(f, "test_result") === "fail" ? "fail" : "pass";
  const { error } = await supabase.from("admissions").insert({
    campus_id: me.campus_id, child_name: str(f, "child_name"), guardian_name: str(f, "guardian_name") || "Parent",
    phone: str(f, "phone"), student_phone: str(f, "student_phone") || null,
    applying_class_id: str(f, "class_id"), status: result === "pass" ? "offered" : "test",
    test_marks: marks, test_total: total, test_result: result,
    notes: `Entry test ${marks}/${total} - ${result === "pass" ? "Pass" : "Fail"}`,
  });
  back("/principal/admissions#test", error?.message ? `${error.message} (run SQL 20261231000003 if test marks columns are missing)` : undefined, "entry-test");
}

// Sample paper per class (Shahid supplies the papers; upload replaces the old one).
export async function uploadEntryPaper(f: FormData) {
  const me = await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const file = f.get("paper") as File | null;
  if (!str(f, "class_id") || !file || file.size === 0) return back("/principal/admissions#test", "Choose the class and the sample paper file.");
  const ext = (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
  const path = `${me.campus_id}/entry-test-${str(f, "class_id")}.${ext}`;
  const up = await supabase.storage.from("photos").upload(path, file, { upsert: true, contentType: file.type || "application/pdf" });
  if (up.error) return back("/principal/admissions#test", up.error.message);
  const url = supabase.storage.from("photos").getPublicUrl(path).data.publicUrl;
  const { error } = await supabase.from("entry_test_papers").upsert(
    { campus_id: me.campus_id, class_id: str(f, "class_id"), title: str(f, "title") || file.name, file_url: url },
    { onConflict: "campus_id,class_id" });
  back("/principal/admissions#test", error?.message ? `${error.message} (run SQL 20261231000003 first)` : undefined, "paper");
}

// ---------- Notices ----------
export async function createNotice(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const audience = str(f, "audience");
  const target = str(f, "target");
  const res = await publishNotice(supabase, me, {
    title: str(f, "title"), body: str(f, "body"), audience,
    classId: audience === "class" ? target || null : null,
    sectionId: audience === "section" ? target || null : null,
    toPhones: f.get("send_phone") === "on", kind: "notice",
  });
  back("/principal/notices", res.error ?? undefined, res.saved);
}

export async function deleteNotice(f: FormData) {
  await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("notices").delete().eq("id", str(f, "notice_id"));
  back("/principal/notices", error?.message);
}

// ---------- Holiday calendar ----------
const HOLIDAY_KINDS = ["holiday", "vacation", "event"];

export async function addHoliday(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const title = str(f, "title");
  const starts = str(f, "starts_on");
  const ends = str(f, "ends_on") || starts;
  const month = `/principal/notices?month=${starts.slice(0, 7)}`;
  if (ends < starts) return back(month, "The last day can't be before the first day.");
  const { error } = await supabase.from("holidays").insert({
    campus_id: me.campus_id, title, starts_on: starts, ends_on: ends,
    kind: HOLIDAY_KINDS.includes(str(f, "kind")) ? str(f, "kind") : "holiday", note: str(f, "note") || null, created_by: me.id,
  });
  if (error) return back(month, error.message);
  if (f.get("announce") !== "on") return back(month, undefined, "holiday");
  const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const res = await publishNotice(supabase, me, {
    title: `Holiday: ${title}`,
    body: (starts === ends ? `School will stay closed on ${day(starts)}.` : `School will stay closed from ${day(starts)} to ${day(ends)}.`)
      + (str(f, "note") ? ` ${str(f, "note")}` : ""),
    audience: "everyone", classId: null, sectionId: null, toPhones: f.get("send_phone") === "on", kind: "holiday",
  });
  back(month, res.error ?? undefined, res.saved);
}

export async function deleteHoliday(f: FormData) {
  await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("holidays").delete().eq("id", str(f, "holiday_id"));
  back(`/principal/notices?month=${str(f, "month")}`, error?.message);
}

// Pakistan's public holidays that fall on the same date every year. Eid, Muharram and
// 12 Rabi-ul-Awwal follow the moon, so the principal adds them once the dates are announced.
const FIXED_HOLIDAYS: [string, string][] = [
  ["02-05", "Kashmir Solidarity Day"], ["03-23", "Pakistan Day"], ["05-01", "Labour Day"],
  ["05-28", "Youm-e-Takbeer"], ["08-14", "Independence Day"], ["11-09", "Iqbal Day"], ["12-25", "Quaid-e-Azam Day"],
];

export async function addPublicHolidays() {
  const me = await admin();
  const supabase = await createClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  const year = Number(today.slice(0, 4));
  // the next 12 months
  const dates = [year, year + 1].flatMap((y) => FIXED_HOLIDAYS.map(([md, t]) => [`${y}-${md}`, t] as const))
    .filter(([d]) => d >= today && d < `${year + 1}${today.slice(4)}`);
  const { data: have } = await supabase.from("holidays").select("starts_on").in("starts_on", dates.map(([d]) => d));
  const taken = new Set((have ?? []).map((h) => h.starts_on));
  const rows = dates.filter(([d]) => !taken.has(d))
    .map(([d, t]) => ({ campus_id: me.campus_id, title: t, starts_on: d, ends_on: d, kind: "holiday", created_by: me.id }));
  const { error } = rows.length ? await supabase.from("holidays").insert(rows) : { error: null };
  back("/principal/notices", error?.message, "public");
}

// ---------- Standard classes ----------
// Adds whichever of Class 1 to Class 10 the school doesn't have yet, each with section A.
export async function addStandardClasses(f: FormData) {
  const me = await admin();
  const path = str(f, "back") === "exams" ? "/principal/exams" : "/principal/classes";
  const supabase = await createClient();
  const { data: have } = await supabase.from("classes").select("name");
  const taken = new Set((have ?? []).map((c) => c.name.trim().toLowerCase()));
  const missing = Array.from({ length: 10 }, (_, i) => i + 1).filter((n) => !taken.has(`class ${n}`));
  if (!missing.length) return back(path, undefined, "classes");
  const { data: made, error } = await supabase.from("classes")
    .insert(missing.map((n) => ({ campus_id: me.campus_id, name: `Class ${n}`, sort: n, board: n >= 9 ? "BISE" : null })))
    .select("id");
  if (error) return back(path, error.message);
  const { error: e2 } = await supabase.from("sections").insert((made ?? []).map((c) => ({ campus_id: me.campus_id, class_id: c.id, name: "A", capacity: 40 })));
  back(path, e2?.message, "classes");
}

// ---------- AI notice writer ----------
export async function draftNotice(idea: string, lang: string): Promise<NoticeDraft | { error: string }> {
  const me = await admin();
  const words = idea.trim().slice(0, 400);
  if (words.length < 4) return { error: "Write a few words about the notice first." };
  try {
    return await writeNotice(await createClient(), words, lang === "roman_urdu" ? "roman_urdu" : "en", me.campus_name);
  } catch {
    return { error: "The AI could not write it just now. Try again, or write it yourself." };
  }
}

// ---------- Timetable: fill, send to teachers, confirm ----------
// Fills this section's free periods from its subject teachers: subjects share the week evenly,
// no subject twice in a row, at most two of one subject a day, and never a teacher in two rooms.
export async function autoFillSection(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const section = str(f, "section_id");
  const path = `/principal/classes?tab=timetable&section=${section}`;
  const lastDay = f.get("saturday") ? 6 : 5;
  const [{ data: subs }, { data: periods }, { data: mine }, { data: busy }] = await Promise.all([
    supabase.from("section_subjects").select("subject_id, teacher_id").eq("section_id", section),
    supabase.from("periods").select("id, sort, timing_profiles!inner(is_active)").eq("timing_profiles.is_active", true).eq("kind", "class").order("sort"),
    supabase.from("timetable_slots").select("weekday, period_id, subject_id").eq("section_id", section),
    supabase.from("timetable_slots").select("weekday, period_id, teacher_id").not("teacher_id", "is", null).neq("section_id", section),
  ]);
  if (!(subs ?? []).length) return back(path, "Add this section's subject teachers first (below the timetable).");
  if (!(periods ?? []).length) return back(path, "Add periods in the Timings tab first.");
  const taken = new Set((busy ?? []).map((b) => `${b.teacher_id}-${b.weekday}-${b.period_id}`));
  const placed = new Map<string, string>((mine ?? []).map((s) => [`${s.weekday}-${s.period_id}`, s.subject_id]));
  const count = new Map((subs ?? []).map((s) => [s.subject_id, 0]));
  for (const s of mine ?? []) count.set(s.subject_id, (count.get(s.subject_id) ?? 0) + 1);
  const rows: { campus_id: string; section_id: string; weekday: number; period_id: string; subject_id: string; teacher_id: string | null }[] = [];
  for (let day = 1; day <= lastDay; day++) {
    const today = new Map<string, number>();
    for (const [k, v] of placed) if (k.startsWith(`${day}-`)) today.set(v, (today.get(v) ?? 0) + 1);
    let prev = "";
    for (const p of periods ?? []) {
      const here = placed.get(`${day}-${p.id}`);
      if (here) { prev = here; continue; }
      const pick = [...(subs ?? [])]
        .filter((s) => s.subject_id !== prev && (today.get(s.subject_id) ?? 0) < 2 && !(s.teacher_id && taken.has(`${s.teacher_id}-${day}-${p.id}`)))
        .sort((a, b) => (count.get(a.subject_id) ?? 0) - (count.get(b.subject_id) ?? 0))[0];
      if (!pick) { prev = ""; continue; }
      rows.push({ campus_id: me.campus_id, section_id: section, weekday: day, period_id: p.id, subject_id: pick.subject_id, teacher_id: pick.teacher_id });
      placed.set(`${day}-${p.id}`, pick.subject_id);
      count.set(pick.subject_id, (count.get(pick.subject_id) ?? 0) + 1);
      today.set(pick.subject_id, (today.get(pick.subject_id) ?? 0) + 1);
      if (pick.teacher_id) taken.add(`${pick.teacher_id}-${day}-${p.id}`);
      prev = pick.subject_id;
    }
  }
  if (!rows.length) return back(path, undefined, "full");
  const { error } = await supabase.from("timetable_slots").insert(rows);
  back(path, error?.message, `filled-${rows.length}`);
}

// Every teacher on the timetable gets a line to accept or report a problem on their dashboard.
export async function sendTimetableForReview(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const path = "/principal/classes?tab=timetable&view=review";
  const { data: slots } = await supabase.from("timetable_slots").select("teacher_id").not("teacher_id", "is", null);
  const teachers = [...new Set((slots ?? []).map((s) => s.teacher_id as string))];
  if (!teachers.length) return back(path, "Put teachers on the timetable first.");
  await supabase.from("timetable_rounds").update({ status: "replaced" }).eq("status", "review");
  const message = str(f, "message") || null;
  const { data: round, error } = await supabase.from("timetable_rounds")
    .insert({ campus_id: me.campus_id, message, sent_by: me.id }).select("id").single();
  if (error) return back(path, error.message);
  const { error: e2 } = await supabase.from("timetable_acks")
    .insert(teachers.map((t) => ({ round_id: round.id, campus_id: me.campus_id, teacher_id: t })));
  if (e2) return back(path, e2.message);
  await supabase.from("notices").insert({
    campus_id: me.campus_id, audience: "staff", created_by: me.id, title: "New timetable: please check your periods",
    body: `Open your dashboard and tap Accept, or tell the principal what needs to change.${message ? ` ${message}` : ""}`,
  });
  back(path, undefined, "sent");
}

// Saves every section's week as parents and students will see it, and closes the review.
export async function confirmTimetable(f?: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const onlySection = f ? str(f, "section_id") : "";
  const path = onlySection
    ? `/principal/classes?tab=timetable&section=${onlySection}`
    : "/principal/classes?tab=timetable&view=review";
  const [{ data: sections }, weeks] = await Promise.all([
    onlySection
      ? supabase.from("sections").select("id").eq("id", onlySection)
      : supabase.from("sections").select("id"),
    allWeeks(supabase),
  ]);
  const now = new Date().toISOString();
  const rows = (sections ?? []).map((s) => ({ section_id: s.id, campus_id: me.campus_id, grid: weeks.get(s.id) ?? [], confirmed_at: now }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from("published_timetables").upsert(rows.slice(i, i + 200), { onConflict: "section_id" });
    if (error) return back(path, error.message);
  }
  const { data: open } = await supabase.from("timetable_rounds").select("id").eq("status", "review").maybeSingle();
  if (open) await supabase.from("timetable_rounds").update({ status: "confirmed", confirmed_by: me.id, confirmed_at: now }).eq("id", open.id);
  else await supabase.from("timetable_rounds").insert({ campus_id: me.campus_id, status: "confirmed", sent_by: me.id, confirmed_by: me.id, confirmed_at: now });
  await supabase.from("notices").insert(onlySection
    ? {
        campus_id: me.campus_id, audience: "section", section_id: onlySection, created_by: me.id, title: "New timetable",
        body: "Your class timetable is updated. Parents and students can see each day's periods and teachers in the app.",
      }
    : {
        campus_id: me.campus_id, audience: "everyone", created_by: me.id, title: "New timetable",
        body: "The timetable is updated. Parents and students can see each day's periods and teachers in the app.",
      });
  back(path, undefined, "confirmed");
}
