"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (f: FormData, q: string): never => {
  revalidatePath("/teacher/class/certificates");
  redirect(`/teacher/class/certificates?section=${encodeURIComponent(str(f, "section"))}&${q}`);
};

// The class teacher's conduct remark, printed on the character certificate.
export async function saveCertRemark(f: FormData) {
  await requireRole("teacher", "principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cert_request_remark", { p_id: str(f, "request_id"), p_remark: str(f, "remark") });
  back(f, error ? `error=${encodeURIComponent(error.message)}` : "saved=remark");
}

// A teacher asks the office for a certificate for a child (achievement with its title, or any other kind).
export async function teacherAskCertificate(f: FormData) {
  await requireRole("teacher", "principal", "owner");
  const supabase = await createClient();
  const picked = f.getAll("pick").map(String);
  if (!picked.length) back(f, `error=${encodeURIComponent("Tick at least one child.")}`);
  let failed = "";
  for (const sid of picked) {
    const { error } = await supabase.rpc("request_certificate", { p_student: sid, p_kind: str(f, "kind"), p_reason: str(f, "reason") || null, p_title: str(f, "title") || null });
    if (error) failed = error.message;
  }
  back(f, failed ? `error=${encodeURIComponent(failed)}` : "saved=asked");
}
