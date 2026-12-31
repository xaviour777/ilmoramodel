"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { pushTo } from "@/lib/push";
import { familiesForAudience, queueForFamilies } from "@/lib/outbox";
import { deliverQueued } from "@/lib/deliver";
import { shortDate, todayPK } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const PAGE = "/principal/homework";
const back = (tab: string, error?: string, ok?: string): never => {
  const q = new URLSearchParams({ tab });
  if (error) q.set("error", error);
  if (ok) q.set("saved", ok);
  revalidatePath(PAGE);
  redirect(`${PAGE}?${q}`);
};
const staff = () => requireRole("teacher", "principal", "owner");
const admin = () => requireRole("principal", "owner");

// ---------- Homework ----------
// Same homework table the teacher screen and family apps already use, so parents
// and students see it at once. Attachment: file/photo goes to the existing public
// "photos" bucket in the campus folder (entry-test paper pattern); its URL is kept
// in homework.attachment_url, the file name in attachment_name (SQL 20261231000004).
// WhatsApp: the existing outbox engine (familiesForAudience + queueForFamilies +
// deliverQueued). Only principal/owner can write the outbox under row-level
// security, so a teacher's save keeps notify_parents on the row, exactly as the
// old teacher screen did, and families still get the app push.
export async function assignHomework(f: FormData) {
  const me = await staff();
  const supabase = await createClient();
  const sectionId = str(f, "section_id");
  const title = str(f, "title");
  const dueOn = str(f, "due_on");
  if (!sectionId || !title || !dueOn) return back("homework", "Choose the class and section, write the title and the due date.");
  if (dueOn < todayPK()) return back("homework", "The due date can't be in the past.");

  let attachmentUrl: string | null = null;
  let attachmentName: string | null = null;
  const file = f.get("attachment") as File | null;
  if (file && file.size > 0) {
    if (file.size > 10 * 1024 * 1024) return back("homework", "The attachment is over 10 MB. Send a smaller photo or PDF.");
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${me.campus_id}/homework-${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from("photos").upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (up.error) return back("homework", `Attachment did not save: ${up.error.message}`);
    attachmentUrl = supabase.storage.from("photos").getPublicUrl(path).data.publicUrl;
    attachmentName = file.name.slice(0, 120);
  }

  const notify = f.get("notify_parents") === "on";
  const row = {
    campus_id: me.campus_id,
    section_id: sectionId,
    subject_id: str(f, "subject_id") || null,
    teacher_id: me.id,
    title,
    instructions: str(f, "instructions") || null,
    due_on: dueOn,
    total_marks: Number(str(f, "total_marks")) || null,
    attachment_url: attachmentUrl,
    notify_parents: notify,
  };
  // attachment_name arrives with SQL 20261231000004; save without it until then.
  let { error } = await supabase.from("homework").insert({ ...row, attachment_name: attachmentName });
  if (error && /attachment_name/.test(error.message)) {
    ({ error } = await supabase.from("homework").insert(row));
  }
  if (error) return back("homework", error.message);

  await pushTo({ sections: [sectionId] }, {
    title: `Homework: ${title}`,
    body: `Due ${shortDate(dueOn)}.${row.instructions ? ` ${row.instructions}` : ""}${attachmentUrl ? " A file is attached in the app." : ""}`,
    url: "/",
  });

  // Due on a closed day? Save anyway, but say so plainly.
  const { data: closed } = await supabase.from("holidays").select("title, kind")
    .eq("campus_id", me.campus_id).in("kind", ["holiday", "vacation"])
    .lte("starts_on", dueOn).gte("ends_on", dueOn).limit(1).maybeSingle();
  const closedNote = closed ? ` Note: ${shortDate(dueOn)} is ${closed.title} (school closed).` : "";

  if (notify && me.role !== "teacher") {
    const { data: sec } = await supabase.from("sections").select("name, classes(name)").eq("id", sectionId).maybeSingle();
    const { data: subj } = row.subject_id
      ? await supabase.from("subjects").select("name").eq("id", row.subject_id).maybeSingle()
      : { data: null };
    const cls = (sec as { name: string; classes: { name: string } } | null);
    const label = cls ? `${cls.classes.name}-${cls.name}` : "your child's class";
    const body = `${me.campus_name}: Homework for ${label}${subj ? ` (${subj.name})` : ""}: ${title}. Due ${shortDate(dueOn)}.` +
      (row.instructions ? `\n${row.instructions}` : "") +
      (attachmentUrl ? `\nAttachment: ${attachmentUrl}` : "");
    const families = await familiesForAudience(supabase, "section", null, sectionId);
    // kind 'homework' needs SQL 20261231000004; 'notice' works before it.
    let q = await queueForFamilies(supabase, {
      campusId: me.campus_id, families, kind: "homework" as never, text: () => body,
    });
    if (q.error) {
      q = await queueForFamilies(supabase, { campusId: me.campus_id, families, kind: "notice", text: () => body });
    }
    if (q.error) return back("homework", `Homework saved, but WhatsApp did not queue: ${q.error}${closedNote}`);
    const d = await deliverQueued(supabase, 60, me.campus_id);
    return back("homework", undefined,
      `Homework assigned. WhatsApp: ${d.sent} sent, ${Math.max(0, q.queued - d.sent)} waiting in the outbox${q.skipped ? `, ${q.skipped} families had no mobile number` : ""}.${closedNote}`);
  }
  return back("homework", undefined,
    `Homework assigned.${notify && me.role === "teacher" ? " Parents get the app message; WhatsApp sending stays with the principal's outbox." : ""}${closedNote}`);
}

export async function deleteHomework(f: FormData) {
  const me = await staff();
  const supabase = await createClient();
  let q = supabase.from("homework").delete().eq("id", str(f, "homework_id")).eq("campus_id", me.campus_id);
  if (me.role === "teacher") q = q.eq("teacher_id", me.id);
  const { error } = await q;
  back("homework", error?.message, "Homework deleted.");
}

// ---------- Syllabus chapters ----------
export async function addChapter(f: FormData) {
  const me = await staff();
  const supabase = await createClient();
  const classId = str(f, "class_id"), subjectId = str(f, "subject_id");
  const no = Number(str(f, "chapter_no")), title = str(f, "title");
  if (!classId || !subjectId || !title || !Number.isInteger(no) || no < 1) {
    return back("syllabus", "Choose class and subject, and write the chapter number and title.");
  }
  const { error } = await supabase.from("syllabus_chapters").upsert({
    campus_id: me.campus_id, class_id: classId, subject_id: subjectId,
    chapter_no: no, title, pages: str(f, "pages") || null, sort: no,
    status: ["not_started", "in_progress", "done"].includes(str(f, "status")) ? str(f, "status") : "not_started",
    updated_by: me.id, updated_at: new Date().toISOString(),
  }, { onConflict: "class_id,subject_id,chapter_no" });
  back("syllabus", error ? `${error.message} (run SQL 20261231000004 if the chapters table is missing)` : undefined,
    `Chapter ${no} saved.`);
}

export async function setChapterStatus(f: FormData) {
  const me = await staff();
  const supabase = await createClient();
  const status = str(f, "status");
  if (!["not_started", "in_progress", "done"].includes(status)) return back("syllabus", "Pick a status.");
  const { error } = await supabase.from("syllabus_chapters")
    .update({ status, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("id", str(f, "chapter_id")).eq("campus_id", me.campus_id);
  back("syllabus", error?.message, "Chapter status saved.");
}

export async function deleteChapter(f: FormData) {
  const me = await staff();
  const supabase = await createClient();
  const { error } = await supabase.from("syllabus_chapters").delete()
    .eq("id", str(f, "chapter_id")).eq("campus_id", me.campus_id);
  back("syllabus", error?.message, "Chapter deleted.");
}

// ---------- School calendar (existing holidays table) ----------
// Principal/owner only, same as Notices & holidays. kind: holiday/vacation close
// the school (timetable paused, attendance not expected); event stays a school day.
export async function addCalendarDay(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const title = str(f, "title"), starts = str(f, "starts_on"), ends = str(f, "ends_on") || starts;
  if (!title || !starts) return back("calendar", "Write the title and the first day.");
  if (ends < starts) return back("calendar", "The last day can't be before the first day.");
  const kind = ["holiday", "vacation", "event"].includes(str(f, "kind")) ? str(f, "kind") : "holiday";
  const { error } = await supabase.from("holidays").insert({
    campus_id: me.campus_id, title, starts_on: starts, ends_on: ends, kind,
    note: str(f, "note") || null, created_by: me.id,
  });
  back("calendar", error?.message, kind === "event" ? "Event added to the school calendar." : "Holiday added. Timetable and attendance screens can treat these days as closed.");
}

export async function deleteCalendarDay(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const { error } = await supabase.from("holidays").delete()
    .eq("id", str(f, "holiday_id")).eq("campus_id", me.campus_id);
  back("calendar", error?.message, "Removed from the school calendar.");
}
