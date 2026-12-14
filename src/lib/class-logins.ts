"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";
import { callAi } from "@/lib/ai";

export type SlipRow = { student_id: string; student_name: string; roll_no: string | null; kind: "student" | "parent"; name: string; login: string; password: string; phone: string | null };
export type SlipState = { rows?: SlipRow[]; error?: string; done?: boolean } | null;
export type AddState = { ok?: boolean; name?: string; code?: string; error?: string; n: number };

// Every missing student and parent login for one section. The passwords come back once.
export async function makeClassLogins(_prev: SlipState, f: FormData): Promise<SlipState> {
  await getMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_make_logins", { p_section: String(f.get("section") ?? "") });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return { rows: (data ?? []) as SlipRow[], done: true };
}

// Class teacher adds one child (from the phone, with a camera photo).
export async function addClassStudent(prev: AddState, f: FormData): Promise<AddState> {
  await getMe();
  const supabase = await createClient();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const name = s("name");
  const { data: sid, error } = await supabase.rpc("class_add_student", {
    p_section: s("section"), p_name: name, p_father: s("father"), p_phone: s("phone"),
    p_gender: s("gender") || null, p_dob: s("dob") || null, p_photo: s("photo_url") || null,
    p_extra: { b_form: s("b_form"), father_cnic: s("father_cnic"), mother_name: s("mother_name"), religion: s("religion"), address: s("address"), admitted_on: s("admitted_on") },
  });
  if (error) return { error: error.message, n: prev.n };
  const { data: st } = sid ? await supabase.from("students").select("admission_no").eq("id", sid as string).maybeSingle() : { data: null };
  revalidatePath("/teacher/class/students");
  return { ok: true, name, code: st?.admission_no ?? undefined, n: prev.n + 1 };
}

export type BForm = { child_name: string; father_name: string; mother_name: string; b_form: string; father_cnic: string; date_of_birth: string; gender: string; religion: string; address: string };
const BFORM_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(["child_name", "father_name", "mother_name", "b_form", "father_cnic", "date_of_birth", "gender", "religion", "address"].map((k) => [k, { type: "string" }])),
  required: ["child_name", "father_name", "mother_name", "b_form", "father_cnic", "date_of_birth", "gender", "religion", "address"],
  additionalProperties: false,
};

// Reads a photo of a NADRA B-form (Child Registration Certificate) with the school's AI.
// The photo is not stored; only the fields come back for the teacher to check before saving.
export async function scanBForm(image: string): Promise<{ data?: BForm; error?: string }> {
  await getMe();
  if (typeof image !== "string" || image.length < 1000 || image.length > 1_400_000) return { error: "The photo is too small or too big. Try again." };
  const supabase = await createClient();
  const r = await callAi(supabase, {
    feature: "bform", image, schema: BFORM_SCHEMA, maxTokens: 800,
    messages: [{ role: "user", text: [
      "This is a photo of a Pakistani NADRA B-form (Child Registration Certificate) or a similar birth record.",
      "Read the CHILD's details. Write names in English letters as printed in English on the form (if only Urdu is printed, write them in Roman Urdu).",
      "b_form: the child's 13-digit registration number as 12345-1234567-1. father_cnic: the father's CNIC in the same shape.",
      "date_of_birth as YYYY-MM-DD. gender: male or female. religion in English. address: as printed, in English letters.",
      "Use an empty string for anything you cannot read clearly. Do not guess numbers.",
    ].join("\n") }],
  });
  if (!r.ok) return { error: r.reason === "off" ? "AI is off. The principal can turn it on in Settings → AI." : r.reason === "budget" ? "Today's AI limit is used up. Type the details instead." : r.message ?? "Could not read the B-form. Type the details instead." };
  try { return { data: JSON.parse(r.text) as BForm }; } catch { return { error: "Could not read the B-form. Try a clearer photo." }; }
}

// ---------- Per child: WhatsApp at home, own monthly fee, brothers and sisters ----------
export type Found = { family_id: string; family_name: string; father: string | null; phone_end: string; children: string | null; campus_name: string | null };

export async function setChildWhatsApp(student: string, channel: "whatsapp" | "sms" | "auto"): Promise<{ error?: string }> {
  await getMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("class_set_whatsapp", { p_student: student, p_channel: channel });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return {};
}

export async function setChildFee(student: string, rupees: string): Promise<{ error?: string }> {
  await getMe();
  const v = rupees.replace(/[,\s]/g, "");
  if (v && !/^\d+(\.\d{1,2})?$/.test(v)) return { error: "Write the fee in rupees, like 2500." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("class_set_fee", { p_student: student, p_rupees: v ? Number(v) : null });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return {};
}

export async function findFamily(section: string, q: string): Promise<{ rows?: Found[]; error?: string }> {
  await getMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_family_search", { p_section: section, p_q: q.slice(0, 60) });
  if (error) return { error: error.message };
  return { rows: (data ?? []) as Found[] };
}

export async function joinFamily(student: string, family: string): Promise<{ msg?: string; error?: string }> {
  await getMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_join_family", { p_student: student, p_family: family });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return { msg: String(data ?? "Joined.") };
}

// ---------- Fix or delete a child entered by mistake ----------
export type EditState = { ok?: boolean; error?: string } | null;

export async function updateClassStudent(_prev: EditState, f: FormData): Promise<EditState> {
  await getMe();
  const supabase = await createClient();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const { error } = await supabase.rpc("class_update_student", {
    p_student: s("student"), p_name: s("name"), p_father: s("father"), p_phone: s("phone"),
    p_gender: s("gender") || null, p_dob: s("dob") || null, p_photo: s("photo_url") || null,
    p_extra: { b_form: s("b_form"), father_cnic: s("father_cnic"), mother_name: s("mother_name"), religion: s("religion"), address: s("address"), admitted_on: s("admitted_on") },
  });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return { ok: true };
}

export async function deleteClassStudent(student: string): Promise<{ error?: string }> {
  await getMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("class_delete_student", { p_student: student });
  if (error) return { error: error.message };
  revalidatePath("/teacher/class/students");
  return {};
}
