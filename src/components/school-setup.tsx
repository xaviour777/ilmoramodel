import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { SETUP_STEPS, showHref, type SetupKey } from "@/lib/setup-steps";

// "Get your school ready" on the principal's Home until every needed step is done.
// Each step is worked out from the school's own data, so it ticks itself.
export async function SchoolSetup() {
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
  const done: Record<SetupKey, boolean> = {
    year: years > 0, classes: sections > 0, teachers: teachers > 0, "staff-logins": teachers > 0 && noLogin === 0,
    "class-teacher": sections > 0 && noClassTeacher === 0, fees: fees > 0, "add-student": students > 0,
    "make-logins": students > 0 && kidsNoLogin === 0, whatsapp: wa > 0,
  };
  const detail: Partial<Record<SetupKey, string>> = {
    "staff-logins": noLogin ? `${noLogin} teacher${noLogin === 1 ? "" : "s"} without a login` : "",
    "class-teacher": noClassTeacher && sections ? `${noClassTeacher} section${noClassTeacher === 1 ? "" : "s"} without a class teacher` : "",
    "add-student": students ? `${students} children so far` : "",
    "make-logins": kidsNoLogin && students ? `${kidsNoLogin} children without a login` : "",
  };
  const needed = SETUP_STEPS.filter((s) => !s.optional);
  const left = needed.filter((s) => !done[s.key]).length;
  if (!left) return null;
  const next = SETUP_STEPS.find((s) => !done[s.key])!;
  return (
    <section className="card flex flex-col gap-3" data-guide="setup-card" aria-label="Get your school ready">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="h2">Get your school ready</h2><p className="muted text-[13px]">{needed.length - left} of {needed.length} done. Do them in this order; each one ticks itself.</p></div>
        <Link href={showHref(next.href, next.key)} className="btn">Show me the next step</Link>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#e5e7eb]"><div className="h-full rounded-full bg-[#16a34a]" style={{ width: `${((needed.length - left) / needed.length) * 100}%` }} /></div>
      <ol className="flex flex-col gap-1.5">
        {SETUP_STEPS.map((s, i) => (
          <li key={s.key} className="flex min-h-[46px] items-center gap-2.5 rounded-[14px] border-2 border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[14px] font-extrabold" style={done[s.key] ? { opacity: 0.6 } : undefined}>
            <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-lg border-[2.5px] text-[13px] ${done[s.key] ? "border-[#16a34a] bg-[#16a34a] text-white" : "border-[#d1d5db]"}`} aria-label={done[s.key] ? "Done" : "Not done"}>{done[s.key] ? "✓" : i + 1}</span>
            <span className="min-w-0 flex-1"><span className="block">{s.title}</span><span className="muted block text-[12px]">{s.who}{detail[s.key] ? ` · ${detail[s.key]}` : ""}</span></span>
            {!done[s.key] && <Link href={showHref(s.href, s.key)} className="flex-none text-[12px] font-black text-[#0369a1] uppercase">Show me</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}
