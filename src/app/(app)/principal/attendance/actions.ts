"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { deliverQueued } from "@/lib/deliver";
import { todayPK } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

// Principal view only: teachers mark attendance in their app.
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

// Student leave: principal or Admin approves or rejects a parent/student
// request. Approving writes 'leave' (L) into attendance for those days
// (decide_student_leave in SQL 20261231000005); rejecting changes nothing.
export async function decideStudentLeave(f: FormData) {
  await requireRole("principal", "owner", "accountant");
  const supabase = await createClient();
  const status = str(f, "status");
  if (status !== "approved" && status !== "rejected") {
    redirect(`/principal/attendance?error=${encodeURIComponent("Choose approve or reject.")}#leave`);
  }
  const { error } = await supabase.rpc("decide_student_leave", { p_id: str(f, "leave_id"), p_status: status });
  if (error) redirect(`/principal/attendance?error=${encodeURIComponent(error.message)}#leave`);
  revalidatePath("/principal/attendance");
  redirect(`/principal/attendance?saved=leave-${status}#leave`);
}
