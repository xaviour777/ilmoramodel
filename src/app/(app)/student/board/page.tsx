import { requireModule } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { BoardPrep } from "@/components/board-prep";

export default async function StudentBoard() {
  const me = await requireRole("student");
  await requireModule("board", "/student");
  const sb = await createClient();
  const { data } = await sb.from("students").select("id, full_name, sections(name, classes(name))").eq("profile_id", me.id).maybeSingle();
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #7C3AED" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#7C3AED" }} aria-hidden="true">🎯</span><span className="text-base font-black uppercase tracking-widest">Student</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Board Exam Prep</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Chapter by chapter readiness and timed mock tests.</p>
      </div>
      {data ? <BoardPrep kid={data as never} /> : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>Your account is not linked to a student record yet. Please ask the school office.</div>}
    </>
  );
}
