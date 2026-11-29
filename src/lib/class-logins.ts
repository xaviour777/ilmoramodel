"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";

export type SlipRow = { student_id: string; student_name: string; roll_no: string | null; kind: "student" | "parent"; name: string; login: string; password: string; phone: string | null };
export type SlipState = { rows?: SlipRow[]; error?: string; done?: boolean } | null;
export type AddState = { ok?: boolean; name?: string; error?: string; n: number };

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
  const { error } = await supabase.rpc("class_add_student", {
    p_section: s("section"), p_name: name, p_father: s("father"), p_phone: s("phone"),
    p_gender: s("gender") || null, p_dob: s("dob") || null, p_photo: s("photo_url") || null,
  });
  if (error) return { error: error.message, n: prev.n };
  revalidatePath("/teacher/class/students");
  return { ok: true, name, n: prev.n + 1 };
}
