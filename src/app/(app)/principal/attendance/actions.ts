"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { deliverQueued } from "@/lib/deliver";
import { todayPK } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

// Day-wise attendance: principal/owner marks or corrects any past day (not future).
// Blank status clears that student's mark for the day.
export async function saveDayAttendance(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const sectionId = str(f, "section_id");
  const classId = str(f, "class_id");
  const date = str(f, "date");
  const back = `/principal/attendance?class=${classId}&section=${sectionId}&month=${date.slice(5, 7)}&year=${date.slice(0, 4)}&day=${date}`;
  if (!sectionId || !isDate(date)) redirect(`${back}&error=${encodeURIComponent("Choose a class, section and date first.")}`);
  if (date > todayPK()) redirect(`${back}&error=${encodeURIComponent("Attendance cannot be marked for a future date.")}`);
  const ids = f.getAll("student_id").map(String).filter(Boolean);
  const ok = ["present", "absent", "leave", "late"];
  const rows = ids.flatMap((id) => {
    const status = str(f, "status_" + id);
    return ok.includes(status)
      ? [{ campus_id: me.campus_id, section_id: sectionId, student_id: id, date, status, marked_by: me.id, marked_at: new Date().toISOString() }]
      : [];
  });
  const clear = ids.filter((id) => !ok.includes(str(f, "status_" + id)));
  if (rows.length) {
    const { error } = await supabase.from("attendance").upsert(rows, { onConflict: "student_id,date" });
    if (error) redirect(`${back}&error=${encodeURIComponent(error.message)}`);
  }
  if (clear.length) {
    const { error } = await supabase.from("attendance").delete().eq("date", date).in("student_id", clear);
    if (error) redirect(`${back}&error=${encodeURIComponent(error.message)}`);
  }
  revalidatePath("/principal/attendance");
  revalidatePath("/principal/classes");
  redirect(`${back}&saved=day`);
}

// Principal command: WhatsApp absent parents for the selected day, then report.
export async function whatsappAbsentDay(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const sectionId = str(f, "section_id");
  const classId = str(f, "class_id");
  const date = str(f, "date");
  const back = `/principal/attendance?class=${classId}&section=${sectionId}&month=${date.slice(5, 7)}&year=${date.slice(0, 4)}&day=${date}`;
  if (!sectionId || !isDate(date) || date > todayPK()) redirect(`${back}&error=${encodeURIComponent("Choose a section and a past or today date first.")}`);
  const { error } = await supabase.rpc("queue_absent_messages", { p_section: sectionId, p_date: date });
  if (error) redirect(`${back}&error=${encodeURIComponent(error.message)}`);
  await deliverQueued(supabase, 60, me.campus_id);
  redirect(`${back}&report=1`);
}
