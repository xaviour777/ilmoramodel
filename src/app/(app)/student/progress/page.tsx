import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StudentProgress } from "@/components/student-progress";

export default async function MyProgress() {
  const me = await requireRole("student");
  const supabase = await createClient();
  const { data } = await supabase.from("students").select("id, full_name, section_id, sections(name, classes(name))").eq("profile_id", me.id).maybeSingle();
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #16A34A" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#16A34A" }} aria-hidden="true">📈</span><span className="text-base font-black uppercase tracking-widest">Student</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">My Progress</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Your target, the plan for today, practice tests and badges.</p>
      </div>
      {data ? <StudentProgress kid={data as never} /> : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>Your account is not linked to a student record yet. Please ask the school office.</div>}
    </>
  );
}
