import { requireModule } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PassportView } from "@/components/passport-view";
import { StudentTabs } from "@/components/family-tabs";
import { KID_SELECT, type Kid } from "@/lib/learning";
import { Flash } from "@/components/flash";

export default async function StudentPassport({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await requireRole("student");
  await requireModule("passport", "/student");
  const sp = await searchParams;
  const ur = false; // English only on every screen
  const supabase = await createClient();
  const { data } = await supabase.from("students").select(KID_SELECT).eq("profile_id", me.id).maybeSingle();
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #0F766E" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#0F766E" }} aria-hidden="true">🛂</span><span className="text-base font-black uppercase tracking-widest">Student</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Model Passport</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Your learning journey, beyond exam marks.</p>
      </div>
      <StudentTabs current="passport" ur={ur} />
      <Flash saved={sp.saved} error={sp.error} ur={ur} />
      {data ? <PassportView kid={data as unknown as Kid} role={me.role} meId={me.id} ur={ur} back="/student/passport" /> : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>Your account is not linked to a student record yet. Please ask the school office.</div>}
    </>
  );
}
