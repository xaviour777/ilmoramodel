import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";
import { todayPK } from "@/lib/format";
import { START_STEPS, type StartRole } from "@/lib/setup-steps";
import { StartCard, type CardStep } from "@/components/start-card";

const TITLE: Record<StartRole, string> = {
  principal: "Get your school ready", teacher: "Get started with your class", accountant: "Get the fee desk ready",
  parent: "Get started", student: "Get started",
};

// The first things each person does after their first login, on their own Home.
// Steps that the school's data can show tick themselves; the rest tick once opened.
export async function GetStarted({ role }: { role: StartRole }) {
  const me = await getMe();
  const supabase = await createClient();
  const n = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const head = { count: "exact" as const, head: true };
  const done: Record<string, boolean | null> = {};
  const detail: Record<string, string> = {};

  if (role === "principal") {
    Object.assign(done, await principalSteps(detail));
  } else if (role === "teacher") {
    const { data: secs } = await supabase.from("sections").select("id").eq("class_teacher_id", me.id);
    const ids = (secs ?? []).map((s) => s.id as string);
    const [kids, kidsNoLogin, att, hw] = await Promise.all([
      ids.length ? n(supabase.from("students").select("id", head).in("section_id", ids).eq("status", "enrolled")) : 0,
      ids.length ? n(supabase.from("students").select("id", head).in("section_id", ids).eq("status", "enrolled").is("profile_id", null)) : 0,
      n(supabase.from("attendance").select("id", head).eq("marked_by", me.id).eq("date", todayPK())),
      n(supabase.from("homework").select("id", head).eq("teacher_id", me.id)),
    ]);
    Object.assign(done, { password: null, "add-student": kids > 0, "make-logins": kids > 0 && kidsNoLogin === 0, "t-attendance": att > 0, "t-homework": hw > 0 });
    if (kids) detail["add-student"] = `${kids} children so far`;
    if (kidsNoLogin && kids) detail["make-logins"] = `${kidsNoLogin} children without a login`;
    if (!ids.length) { delete done["add-student"]; delete done["make-logins"]; }
  } else if (role === "accountant") {
    const month = todayPK().slice(0, 8) + "01";
    const [fees, inv, pays] = await Promise.all([
      n(supabase.from("fee_structures").select("class_id", head)),
      n(supabase.from("invoices").select("id", head).eq("billing_month", month)),
      n(supabase.from("payments").select("id", head)),
    ]);
    Object.assign(done, { password: null, fees: fees > 0, "a-challans": inv > 0, "a-payment": pays > 0, "a-reminders": null });
  } else {
    for (const s of START_STEPS[role]) done[s.key] = null;
  }

  const steps: CardStep[] = START_STEPS[role].filter((s) => s.key in done)
    .map((s) => ({ key: s.key, title: s.title, who: s.who, href: s.href, optional: s.optional, done: done[s.key], detail: detail[s.key] }));
  return <StartCard id={`${role}-${me.id.slice(0, 8)}`} title={TITLE[role]} steps={steps} />;
}

// The principal's setup steps, worked out from the school's data.
export async function principalSteps(detail: Record<string, string> = {}): Promise<Record<string, boolean>> {
  const supabase = await createClient();
  const n = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const head = { count: "exact" as const, head: true };
  const [years, sections, teachers, noLogin, noClassTeacher, fees, students, kidsNoLogin, wa] = await Promise.all([
    n(supabase.from("academic_sessions").select("id", head)),
    n(supabase.from("sections").select("id", head)),
    n(supabase.from("profiles").select("id", head).eq("role", "teacher").eq("is_active", true)),
    n(supabase.from("profiles").select("id", head).eq("role", "teacher").eq("is_active", true).is("user_id", null)),
    n(supabase.from("sections").select("id", head).is("class_teacher_id", null)),
    n(supabase.from("fee_structures").select("class_id", head)),
    n(supabase.from("students").select("id", head).eq("status", "enrolled")),
    n(supabase.from("students").select("id", head).eq("status", "enrolled").is("profile_id", null)),
    n(supabase.from("wa_numbers").select("id", head)),
  ]);
  if (noLogin) detail["staff-logins"] = `${noLogin} teacher${noLogin === 1 ? "" : "s"} without a login`;
  if (noClassTeacher && sections) detail["class-teacher"] = `${noClassTeacher} section${noClassTeacher === 1 ? "" : "s"} without a class teacher`;
  if (students) detail["add-student"] = `${students} children so far`;
  if (kidsNoLogin && students) detail["make-logins"] = `${kidsNoLogin} children without a login`;
  return {
    year: years > 0, classes: sections > 0, teachers: teachers > 0, "staff-logins": teachers > 0 && noLogin === 0,
    "class-teacher": sections > 0 && noClassTeacher === 0, fees: fees > 0, "add-student": students > 0,
    "make-logins": students > 0 && kidsNoLogin === 0, whatsapp: wa > 0,
  };
}

// How many required setup steps the principal still has (the optional WhatsApp step doesn't count).
export async function principalStepsLeft(): Promise<number> {
  const done = await principalSteps();
  return START_STEPS.principal.filter((s) => !s.optional && !done[s.key]).length;
}

// Kept for the principal's Home.
export const SchoolSetup = () => <GetStarted role="principal" />;
