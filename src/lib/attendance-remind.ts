import type { SupabaseClient } from "@supabase/supabase-js";
import { pushProfilesAsService } from "@/lib/push";

// 9 am reminder: every class teacher whose class has students but no attendance saved today
// gets a phone alert. Skips Sundays and the campus's holidays. Runs from the daily cron.
export async function remindAttendance(sb: SupabaseClient) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  if (new Date(today + "T00:00:00Z").getUTCDay() === 0) return { skipped: "sunday", sent: 0 };
  const { data: camps } = await sb.from("campuses").select("id, schools!inner(status)").neq("schools.status", "suspended");
  let teachers = 0, sent = 0;
  for (const c of camps ?? []) {
    const { data: off } = await sb.from("holidays").select("id").eq("campus_id", c.id).lte("starts_on", today).gte("ends_on", today).limit(1);
    if (off?.length) continue;
    const [{ data: secs }, { data: done }, { data: kids }] = await Promise.all([
      sb.from("sections").select("id, class_teacher_id").eq("campus_id", c.id).not("class_teacher_id", "is", null),
      sb.from("attendance").select("section_id").eq("campus_id", c.id).eq("date", today),
      sb.from("students").select("section_id").eq("campus_id", c.id).eq("status", "enrolled"),
    ]);
    const marked = new Set((done ?? []).map((r) => r.section_id));
    const hasKids = new Set((kids ?? []).map((r) => r.section_id));
    const who = [...new Set((secs ?? []).filter((s) => hasKids.has(s.id) && !marked.has(s.id)).map((s) => s.class_teacher_id as string))];
    if (!who.length) continue;
    teachers += who.length;
    sent += await pushProfilesAsService(sb, who, {
      title: "Attendance not submitted",
      body: "Today's attendance is not saved yet. Open the app and press Submit attendance.",
      url: "/teacher",
    });
  }
  return { teachers, sent };
}
