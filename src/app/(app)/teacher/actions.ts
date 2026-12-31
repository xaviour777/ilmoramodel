"use server";

import { pushTo } from "@/lib/push";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { deliverQueued } from "@/lib/deliver";
import { service, serviceReady } from "@/lib/wa/session";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";
import { lockedMarksError } from "@/lib/marks-guard";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveAttendance(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const sectionId = str(formData, "section_id");
  const date = str(formData, "date");
  const ids = formData.getAll("student_id").map(String);
  const rows = ids.map((id) => ({
    campus_id: me.campus_id,
    section_id: sectionId,
    student_id: id,
    date,
    status: str(formData, "status_" + id) || "present",
    marked_by: me.id,
    marked_at: new Date().toISOString(),
  }));
  const { error } = await supabase.from("attendance").upsert(rows, { onConflict: "student_id,date" });
  const q = `?section=${sectionId}&date=${date}`;
  if (error) redirect(`/teacher${q}&error=${encodeURIComponent(error.message)}`);
  // parents of absent children get a message; a failure here must not lose the attendance
  const { data: queued } = await supabase.rpc("queue_absent_messages", { p_section: sectionId, p_date: date });
  // send them now (teachers can't read the school's WhatsApp keys, so the server does it after the page answers)
  if (Number(queued) > 0 && serviceReady()) after(() => deliverQueued(service() as never, 30, me.campus_id).then(() => undefined).catch((e) => console.error("absent send", e)));
  const absent = rows.filter((r) => r.status === "absent").map((r) => r.student_id);
  if (absent.length && date === new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" })) await pushTo({ students: absent }, { title: "Absent today", body: "Your child was marked absent today. If this is wrong, please contact the class teacher.", url: "/" });
  revalidatePath("/teacher");
  redirect(`/teacher${q}&saved=1&alerts=${Number(queued) || 0}`);
}

export async function createHomework(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const { error } = await supabase.from("homework").insert({
    campus_id: me.campus_id,
    section_id: str(formData, "section_id"),
    subject_id: str(formData, "subject_id") || null,
    teacher_id: me.id,
    title: str(formData, "title"),
    instructions: str(formData, "instructions") || null,
    due_on: str(formData, "due_on"),
    total_marks: Number(str(formData, "total_marks")) || null,
    notify_parents: formData.get("notify_parents") === "on",
  });
  if (error) redirect(`/teacher/homework?error=${encodeURIComponent(error.message)}`);
  await pushTo({ sections: [str(formData, "section_id")] }, { title: `Homework: ${str(formData, "title")}`, body: `Due ${str(formData, "due_on")}. ${str(formData, "instructions")}`, url: "/" });
  revalidatePath("/teacher/homework");
  redirect("/teacher/homework?saved=1");
}

export async function saveMarks(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const examId = str(formData, "exam_id");
  const subjectId = str(formData, "subject_id");
  const sectionId = str(formData, "section_id");
  const rows = formData.getAll("student_id").map(String).flatMap((id) => {
    const raw = str(formData, "m_" + id);
    const absent = raw.toUpperCase() === "A";
    if (!raw) return [];
    return [{
      campus_id: me.campus_id, exam_id: examId, subject_id: subjectId, student_id: id,
      obtained: absent ? null : Number(raw), is_absent: absent, entered_by: me.id,
    }];
  });
  const q = `?exam=${examId}&subject=${subjectId}&section=${sectionId}`;
  if (rows.some((r) => r.obtained !== null && Number.isNaN(r.obtained))) {
    redirect(`/teacher/marks${q}&error=${encodeURIComponent("Marks must be numbers, or A for absent.")}`);
  }
  const { data: examRow } = await supabase.from("exams").select("total_marks").eq("id", examId).maybeSingle();
  if (!examRow) redirect(`/teacher/marks${q}&error=${encodeURIComponent("This exam was not found. Nothing was saved.")}`);
  if (rows.some((r) => r.obtained !== null && (r.obtained < 0 || r.obtained > examRow!.total_marks))) {
    redirect(`/teacher/marks${q}&error=${encodeURIComponent(`Marks must be between 0 and ${examRow!.total_marks}, or A for absent. Nothing was saved.`)}`);
  }
  const lockedError = await lockedMarksError(supabase, examId, subjectId, rows.map((r) => r.student_id));
  if (lockedError) redirect(`/teacher/marks${q}&error=${encodeURIComponent(lockedError)}`);
  const { error } = await supabase.from("marks").upsert(rows, { onConflict: "exam_id,subject_id,student_id" });
  if (error) redirect(`/teacher/marks${q}&error=${encodeURIComponent(error.message)}`);
  revalidatePath("/teacher/marks");
  revalidatePath("/principal/exams/marks-sheet");
  revalidatePath("/principal/exams/result-card");
  redirect(`/teacher/marks${q}&saved=1`);
}

export async function addDiary(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_diary").insert({
    campus_id: me.campus_id, teacher_id: me.id,
    section_id: str(formData, "section_id"), subject_id: str(formData, "subject_id") || null,
    topic: str(formData, "topic"), notes: str(formData, "notes") || null,
  });
  if (error) redirect(`/teacher/diary?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/teacher/diary");
  redirect("/teacher/diary?saved=diary");
}

export async function addBehaviour(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const { error } = await supabase.from("behaviour_notes").insert({
    campus_id: me.campus_id, teacher_id: me.id,
    student_id: str(formData, "student_id"), kind: str(formData, "kind"),
    note: str(formData, "note"), share_with_parents: formData.get("share") === "on",
  });
  if (error) redirect(`/teacher/diary?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/teacher/diary");
  redirect("/teacher/diary?saved=note");
}

export async function requestLeave(formData: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const { error } = await supabase.from("leave_requests").insert({
    campus_id: me.campus_id, profile_id: me.id,
    from_on: str(formData, "from_on"), to_on: str(formData, "to_on"), reason: str(formData, "reason") || null,
  });
  if (error) redirect(`/teacher/leave?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/teacher/leave");
  redirect("/teacher/leave?saved=1");
}

// The teacher's answer to the timetable the principal sent: accept, or say what must change.
export async function answerTimetable(f: FormData) {
  await getMe();
  const supabase = await createClient();
  const status = str(f, "status");
  const { data, error } = await supabase.rpc("answer_timetable", { p_round: str(f, "round_id"), p_status: status, p_note: str(f, "note") });
  if (error) redirect(`/teacher/timetable?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/teacher");
  redirect(`/teacher/timetable?saved=${data ? status : "closed"}`);
}
