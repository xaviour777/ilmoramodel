import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StudentProgress } from "@/components/student-progress";

export default async function ParentProgress({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  await requireRole("parent");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("students").select("id, full_name, section_id, sections(name, classes(name))").eq("status", "enrolled").order("full_name");
  const kids = (data ?? []) as never as { id: string; full_name: string; section_id: string | null; sections: { name: string; classes: { name: string } } | null }[];
  const kid = kids.find((k) => k.id === sp.child) ?? kids[0];
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #16A34A" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#16A34A" }} aria-hidden="true">📈</span><span className="text-base font-black uppercase tracking-widest">Parent</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Progress and Practice</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Weak subjects, a target, the plan for today and practice tests.</p>
      </div>
      <div className="flex flex-wrap gap-2">{kids.map((k) => <a key={k.id} href={`/parent/progress?child=${k.id}`} className={`flex min-h-12 items-center rounded-full px-5 text-base font-black ${k.id === kid?.id ? "bg-[#2563EB] text-white" : "border-2 border-[#CBD5E1] bg-white text-[#14213D]"}`}>{k.full_name.split(" ")[0]}</a>)}</div>
      {kid ? <StudentProgress kid={kid} /> : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>No children linked to your account yet. Please contact the school office.</div>}
    </>
  );
}
