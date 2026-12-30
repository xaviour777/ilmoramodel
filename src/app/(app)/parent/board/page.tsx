import { requireModule } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { BoardPrep } from "@/components/board-prep";

export default async function ParentBoard() {
  await requireRole("parent");
  await requireModule("board", "/parent");
  const sb = await createClient();
  const { data } = await sb.from("students").select("id, full_name, sections(name, classes(name))").eq("status", "enrolled").order("full_name");
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #7C3AED" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#7C3AED" }} aria-hidden="true">🎯</span><span className="text-base font-black uppercase tracking-widest">Parent</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Board Exam Prep</h1>
        <p className="mt-2 text-base font-semibold text-white/85">How ready each child is, subject by subject, with timed mock tests.</p>
      </div>
      {(data ?? []).length === 0 && <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>No children linked to your account yet. Please contact the school office.</div>}
      {(data ?? []).map((k) => <BoardPrep key={k.id} kid={k as never} />)}
    </>
  );
}
