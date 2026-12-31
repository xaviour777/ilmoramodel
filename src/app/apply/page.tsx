import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getBranding, schoolDomain, DEFAULT_COLOR } from "@/lib/branding";
import { ApplyForm } from "./form";

export const metadata = { title: "Online admission" };

// Public admission form. Works only on a school's own web address, so an
// application always reaches the right school. The office shares this link
// (copy / WhatsApp) from the Admissions screen.
export default async function ApplyPage() {
  const brand = await getBranding();
  const color = brand?.primary_color ?? DEFAULT_COLOR;
  const supabase = await createClient();
  const { data } = brand ? await supabase.rpc("public_admission_info", { p_domain: await schoolDomain() }) : { data: null };
  const info = data as { school: string; campuses: { id: string; name: string; classes: { id: string; name: string }[] }[] } | null;
  return (
    <main className="flex min-h-screen flex-col justify-center bg-[#14213D] px-4 py-10" style={{ borderTop: "10px solid #C8102E" }}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <div className="text-center">
          <div className="text-4xl font-black tracking-tight text-white">{brand?.name ?? "Prinqo AI"}</div>
          <p className="mt-2 text-lg font-black text-white">Admissions open. Apply online.</p>
          <p className="mt-1 text-base font-semibold text-white/80">Fill this short form. The school office will call you for the entry test.</p>
        </div>
        {info?.campuses?.length
          ? <ApplyForm campuses={info.campuses} color={color} />
          : <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>
              Online admission opens on the web address of your school. Ask the school office for the link.
            </div>}
        <p className="text-center text-base font-semibold text-white/85"><Link href="/login" className="font-black text-white underline">Back to sign in</Link></p>
      </div>
    </main>
  );
}
