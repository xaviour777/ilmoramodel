import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FamilyExams } from "@/components/family-exams";
import { FamilyRoad } from "@/components/family-road";

export default async function ParentExams() {
  await requireRole("parent");
  const supabase = await createClient();
  const { data: kids } = await supabase.from("students").select("id, full_name, section_id, sections(name, class_id, classes(name))").eq("status", "enrolled").order("full_name");
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #DB2777" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#DB2777" }} aria-hidden="true">📝</span><span className="text-base font-black uppercase tracking-widest">Parent</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Exams</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Date sheets, admit cards and report cards for your children.</p>
      </div>
      <FamilyRoad kids={(kids ?? []) as never} tutor="/parent/tutor" />
      <FamilyExams kids={(kids ?? []) as never} />
    </>
  );
}
