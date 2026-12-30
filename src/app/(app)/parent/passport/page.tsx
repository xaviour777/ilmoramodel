import { requireModule } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PassportView } from "@/components/passport-view";
import { ChildSwitch, ParentTabs } from "@/components/family-tabs";
import { KID_SELECT, type Kid } from "@/lib/learning";
import { Flash } from "@/components/flash";

export default async function ParentPassport({ searchParams }: { searchParams: Promise<{ child?: string; saved?: string; error?: string }> }) {
  const me = await requireRole("parent");
  await requireModule("passport", "/parent");
  const sp = await searchParams;
  const ur = false; // English only on every screen
  const supabase = await createClient();
  const { data } = await supabase.from("students").select(KID_SELECT).eq("status", "enrolled").order("full_name");
  const kids = (data ?? []) as unknown as Kid[];
  const kid = kids.find((k) => k.id === sp.child) ?? kids[0];
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #0F766E" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#0F766E" }} aria-hidden="true">🛂</span><span className="text-base font-black uppercase tracking-widest">Parent</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Model Passport</h1>
        <p className="mt-2 text-base font-semibold text-white/85">The learning journey of your child, beyond exam marks.</p>
      </div>
      <ParentTabs current="passport" child={kid?.id} ur={ur} />
      <ChildSwitch kids={kids} current={kid?.id} path="/parent/passport" />
      <Flash saved={sp.saved} error={sp.error} ur={ur} />
      {kid ? <PassportView kid={kid} role={me.role} meId={me.id} ur={ur} back={`/parent/passport?child=${kid.id}`} /> : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>No children linked to your account yet. Please contact the school office.</div>}
    </>
  );
}
