import Link from "next/link";
import { headers } from "next/headers";
import { moduleOn } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { getBranding } from "@/lib/branding";
import { Tabs } from "@/components/tabs";
import { ClassAddStudent } from "@/components/class-add-student";
import { ClassLogins } from "@/components/login-slips";
import { ChildTools } from "@/components/class-child-tools";
import { PhotoUpload } from "@/components/photo-upload";
import { classTabs } from "../extra-tabs";
import { classSections } from "../sections";

type Kid = { id: string; full_name: string; father_name: string | null; roll_no: string | null; admission_no: string | null; photo_url: string | null; profile_id: string | null; family_id: string; monthly_fee_paisa: number | null; gender: string | null; date_of_birth: string | null; admitted_on: string | null; b_form: string | null; father_cnic: string | null; mother_name: string | null; religion: string | null; address: string | null; families: { phone: string | null; reminder_channel: string } | null };

// The class teacher registers their own children (name, father, mobile, camera photo),
// then makes every student and parent login for the class at once and hands out slips.
export default async function ClassStudents({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const sections = await classSections(me);
  const sec = sections.find((s) => s.id === sp.section) ?? sections[0];
  if (!sec) return <><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0284C7] pl-3">My class</h1><p className="muted">You don&apos;t teach any section yet. The principal makes you class teacher in Classes.</p></>;
  const tabs = classTabs(sec.id, await moduleOn("passport"));
  const supabase = await createClient();
  const [{ data: kidsRaw }, { data: own }, brand, h] = await Promise.all([
    supabase.from("students").select("id, full_name, father_name, roll_no, admission_no, photo_url, profile_id, family_id, monthly_fee_paisa, gender, date_of_birth, admitted_on, b_form, father_cnic, mother_name, religion, address, families(phone, reminder_channel)")
      .eq("section_id", sec.id).eq("status", "enrolled").limit(300),
    supabase.from("sections").select("class_teacher_id, campus_id, class_id").eq("id", sec.id).maybeSingle(),
    getBranding(),
    headers(),
  ]);
  const kids = ((kidsRaw ?? []) as unknown as Kid[]).sort((a, b) => (Number(a.roll_no) || 999) - (Number(b.roll_no) || 999) || a.full_name.localeCompare(b.full_name));
  const famIds = Array.from(new Set(kids.map((k) => k.family_id)));
  const { data: guard } = famIds.length
    ? await supabase.from("family_guardians").select("family_id, profiles(role)").in("family_id", famIds)
    : { data: [] };
  // brothers and sisters in other classes, and the class's monthly fee (shown when a child has no own fee)
  const [{ data: sibRaw }, { data: classFees }] = await Promise.all([
    famIds.length ? supabase.from("students").select("id, full_name, family_id, sections(name, classes(name))").in("family_id", famIds).eq("status", "enrolled").limit(1000) : Promise.resolve({ data: [] }),
    own?.class_id ? supabase.from("fee_structures").select("amount_paisa").eq("class_id", own.class_id).eq("monthly", true) : Promise.resolve({ data: [] }),
  ]);
  const classFee = ((classFees ?? []) as { amount_paisa: number }[]).reduce((t, f) => t + Number(f.amount_paisa), 0);
  type Sib = { id: string; full_name: string; family_id: string; sections: { name: string; classes: { name: string } | null } | null };
  const sibsOf = (k: Kid) => ((sibRaw ?? []) as unknown as Sib[]).filter((x) => x.family_id === k.family_id && x.id !== k.id)
    .map((x) => `${x.full_name}${x.sections ? ` (${x.sections.classes?.name ?? ""}-${x.sections.name})` : ""}`);
  const withParent = new Set(((guard ?? []) as unknown as { family_id: string; profiles: { role: string } | null }[]).filter((g) => g.profiles?.role === "parent").map((g) => g.family_id));
  const kidNoLogin = kids.filter((k) => !k.profile_id && k.admission_no).length;
  const famNoLogin = famIds.filter((f) => !withParent.has(f) && kids.find((k) => k.family_id === f)?.families?.phone).length;
  const canEdit = me.role !== "teacher" || own?.class_teacher_id === me.id;
  const host = h.get("x-school-domain") || h.get("host") || "";
  const label = sec.label;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0284C7] pl-3">Students</h1><p className="muted text-base">Students of {label}: add each child, then make logins for the whole class.</p></div>
        <Tabs current="students" tabs={tabs} />
      </div>
      <div className="flex flex-wrap gap-2">{sections.map((s) => <Link key={s.id} href={`/teacher/class/students?section=${s.id}`} className="chip inline-flex min-h-[36px] items-center rounded-full border-2 border-[#CBD5E1] bg-white px-3 text-[14px] font-extrabold text-[#14213D]" style={s.id === sec.id ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" } : undefined}>{s.label}</Link>)}</div>
      {canEdit ? (
        <>
          <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">1. Add a child</h2>
            <p className="muted text-[15px]">Take the photo with the phone camera, in front of a plain wall.</p>
            <ClassAddStudent section={sec.id} campusId={own?.campus_id ?? me.campus_id} />
          </section>
          <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm flex flex-col gap-2">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">2. Make logins for {label}</h2>
            <p className="muted text-[15px]">One login for each child (their student ID) and one for each family (father&apos;s mobile). Print the slips to give in class, or send each parent on WhatsApp.</p>
            <ClassLogins section={sec.id} label={label} school={brand?.name ?? me.campus_name} site={host} missing={kidNoLogin + famNoLogin} />
          </section>
        </>
      ) : <p className="notice-warn rounded-2xl border-2 border-[#F97316] bg-white p-4 text-[16px] font-bold text-[#14213D]">Only the class teacher of {label} can add children and make logins here.</p>}
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm">
        <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{label}: {kids.length} {kids.length === 1 ? "child" : "children"}</h2>
        {kids.length === 0 && <p className="muted">No children yet.</p>}
        {kids.map((k) => (
          <div key={k.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-wrap">
            <div className="flex h-12 w-9 flex-none items-center justify-center overflow-hidden rounded-lg bg-[#f1f5f9]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {k.photo_url ? <img src={k.photo_url} alt="" className="h-full w-full object-cover" /> : <span className="muted text-[10px]">No photo</span>}
            </div>
            <div className="flex-1">
              <div className="font-extrabold">{k.roll_no ? `${k.roll_no}. ` : ""}{k.full_name}</div>
              <div className="muted text-[14px]">{k.father_name ?? "Father not added"}{k.families?.phone ? ` · ${k.families.phone}` : ""}{k.admission_no ? ` · ${k.admission_no}` : ""}</div>
            </div>
            <span className="muted text-[14px] font-bold">{k.profile_id ? "Has login" : "No login yet"}{withParent.has(k.family_id) ? " · parent ✓" : ""}</span>
            {canEdit && <div className="basis-full"><PhotoUpload compact kind="student" id={k.id} campusId={own?.campus_id ?? me.campus_id} name={k.full_name} url={k.photo_url} /></div>}
            {canEdit && <div className="basis-full"><ChildTools student={k.id} section={sec.id} channel={k.families?.reminder_channel ?? "auto"} feePaisa={k.monthly_fee_paisa == null ? null : Number(k.monthly_fee_paisa)} classFeePaisa={classFee} siblings={sibsOf(k)} campusId={own?.campus_id ?? me.campus_id}
              kid={{ full_name: k.full_name, father_name: k.father_name, phone: k.families?.phone ?? null, gender: k.gender, date_of_birth: k.date_of_birth, admitted_on: k.admitted_on, b_form: k.b_form, father_cnic: k.father_cnic, mother_name: k.mother_name, religion: k.religion, address: k.address }} /></div>}
          </div>
        ))}
      </section>
    </>
  );
}
