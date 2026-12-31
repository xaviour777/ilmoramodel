"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { schoolDomain } from "@/lib/branding";

export type ApplyResult = { ok?: boolean; ref?: string; error?: string } | null;

const MSG: Record<string, string> = {
  site: "Online admission opens on the web address of your school. Ask the school office for the link.",
  campus: "Choose your campus.",
  class: "Choose the class you are applying for.",
  name: "Write the student name and father name (2 to 80 letters).",
  phone: "Write the father WhatsApp number like 0300 1234567.",
  dob: "Check the date of birth.",
  message: "The note is too long. Keep it short.",
  already: "This application is already with the school. The office will call you.",
  busy: "Too many tries. Please try again tomorrow or call the school office.",
};

// A parent applies for admission online. The database checks everything again
// (public_admission_submit) and puts the application in Admissions as an
// inquiry, ready for the entry test and the normal admit flow.
export async function submitApplication(_prev: ApplyResult, f: FormData): Promise<ApplyResult> {
  if (String(f.get("website") ?? "") !== "") return { ok: true }; // bots fill the hidden field
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("public_admission_submit", {
    p_domain: await schoolDomain(),
    p_campus: s("campus") || null,
    p_class: s("class") || null,
    p_child: s("child").slice(0, 80),
    p_guardian: s("father").slice(0, 80),
    p_phone: s("phone").slice(0, 20),
    p_student_phone: s("student_phone").slice(0, 20),
    p_dob: s("date_of_birth") || null,
    p_gender: s("gender"),
    p_previous_school: s("previous_school").slice(0, 120),
    p_note: s("note").slice(0, 600),
    p_ip: ip,
  });
  if (error) return { error: "Online admission is not open yet. Please call the school office." };
  const r = data as { ok?: boolean; ref?: string; error?: string } | null;
  return r?.ok ? { ok: true, ref: r.ref } : { error: MSG[r?.error ?? ""] ?? "Something went wrong. Please try again." };
}
