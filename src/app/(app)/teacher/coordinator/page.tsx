import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { mobilePK, showPhone } from "@/lib/messages";

type Sec = { id: string; name: string; class_teacher_id: string | null };
type Cls = { id: string; name: string; sort: number; sections: Sec[] };

// The coordinator's classes: every section with its class teacher, students, today's attendance,
// and each subject with the teacher who takes it. The principal picks the classes on the staff page.
export default async function Coordinator() {
  const me = await requireRole("teacher", "principal", "owner", "accountant");
  const supabase = await createClient();
  const { data } = await supabase.from("class_coordinators").select("classes(id, name, sort, sections(id, name, class_teacher_id))").eq("profile_id", me.id);
  const classes = ((data ?? []) as unknown as { classes: Cls | null }[]).map((r) => r.classes!).filter(Boolean).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const secIds = classes.flatMap((c) => c.sections.map((s) => s.id));
  const today = todayPK();
  const [{ data: kids }, { data: att }, { data: subs }, { data: staff }] = secIds.length ? await Promise.all([
    supabase.from("students").select("section_id").in("section_id", secIds).eq("status", "enrolled"),
    supabase.from("attendance").select("section_id, status").in("section_id", secIds).eq("date", today),
    supabase.from("section_subjects").select("section_id, teacher_id, subjects(name)").in("section_id", secIds),
    supabase.from("profiles").select("id, full_name, phone").in("role", ["teacher", "principal", "accountant"]),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const who = new Map((staff ?? []).map((p) => [p.id, p]));
  const count = (rows: { section_id: string }[] | null, id: string, f?: (r: { section_id: string; status?: string }) => boolean) => (rows ?? []).filter((r) => r.section_id === id && (!f || f(r))).length;
  const subjectsOf = (id: string) => ((subs ?? []) as unknown as { section_id: string; teacher_id: string | null; subjects: { name: string } }[]).filter((s) => s.section_id === id).sort((a, b) => a.subjects.name.localeCompare(b.subjects.name));
  const teacherIds = [...new Set(classes.flatMap((c) => c.sections.flatMap((s) => [s.class_teacher_id, ...subjectsOf(s.id).map((x) => x.teacher_id)])).filter(Boolean))] as string[];

  return (
    <>
      <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0284C7] pl-3">My classes</h1><p className="muted text-base">The classes you coordinate: students, attendance today, class teachers and who teaches each subject.</p></div>
      {classes.length === 0 && <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm"><p className="muted">You don&apos;t coordinate any class yet. The principal chooses the classes on your staff page.</p></section>}
      {classes.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm"><span className="muted">Classes</span><b>{classes.length}</b><span className="muted text-[14px]">{secIds.length} sections</span></div>
          <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm"><span className="muted">Students</span><b>{(kids ?? []).length}</b><span className="muted text-[14px]">studying now</span></div>
          <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm"><span className="muted">Present today</span><b>{(att ?? []).filter((a) => a.status === "present" || a.status === "late").length}</b><span className="muted text-[14px]">{(att ?? []).filter((a) => a.status === "absent").length} absent</span></div>
          <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm"><span className="muted">Teachers</span><b>{teacherIds.length}</b><span className="muted text-[14px]">in these classes</span></div>
        </div>
      )}
      {classes.map((c) => (
        <section key={c.id} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#475569] shadow-sm flex flex-col gap-3">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{c.name}</h2>
          {c.sections.sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
            const n = count(kids, s.id), marked = count(att, s.id), absent = count(att, s.id, (r) => r.status === "absent");
            const ct = s.class_teacher_id ? who.get(s.class_teacher_id) : null;
            return (
              <div key={s.id} className="flex flex-col gap-2 rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-black">{c.name}-{s.name} <span className="muted text-[15px]">· {n} students · {marked ? `attendance done, ${absent} absent` : "attendance not marked"}</span></span>
                  <span className="text-[15px]">Class teacher: <b>{ct?.full_name ?? "not set"}</b>{ct?.phone && mobilePK(ct.phone) ? ` · ${showPhone(mobilePK(ct.phone)!)}` : ""}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {subjectsOf(s.id).map((x) => <span key={x.subjects.name} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${x.teacher_id ? "pill-gray" : "pill-orange"}`}>{x.subjects.name}: {x.teacher_id ? who.get(x.teacher_id)?.full_name ?? "—" : "no teacher"}</span>)}
                  {subjectsOf(s.id).length === 0 && <span className="muted text-[15px]">No subjects yet.</span>}
                </div>
                <div className="flex flex-wrap gap-2 text-[15px]">
                  <Link href={`/teacher/class/students?section=${s.id}`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" style={{ minHeight: 34 }}>Students</Link>
                  <Link href={`/teacher?section=${s.id}`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" style={{ minHeight: 34 }}>Attendance</Link>
                  <Link href={`/teacher/class?section=${s.id}&tab=grades`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" style={{ minHeight: 34 }}>Results</Link>
                  <Link href={`/teacher/class/dues?section=${s.id}`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" style={{ minHeight: 34 }}>Fees due</Link>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}
