"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { rupees } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const office = () => requireRole("principal", "owner", "accountant");
const REG = "/principal/students/certificates";
// where to come back to: the student's Certificates tab or the certificates page
const backTo = (f: FormData) => { const b = str(f, "back"); return b.startsWith("/principal/students") && !b.startsWith("//") ? b : REG; };
const withQ = (path: string, q: Record<string, string>) => `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(q)}`;

// Issue one certificate (also from a parent's or teacher's request). Leaving and fee certificates stop when dues
// are outstanding; the principal can tick "issue anyway" for a leaving one.
export async function issueCert(f: FormData) {
  await office();
  const supabase = await createClient();
  const id = str(f, "student_id");
  const { data, error } = await supabase.rpc("issue_certificate", {
    p_student: id, p_kind: str(f, "kind"), p_override: f.get("override") === "on",
    p_title: str(f, "title") || null, p_remark: str(f, "remark") || null, p_request: str(f, "request_id") || null,
  });
  if (error || !data) {
    const m = (error?.message ?? "Could not issue.").match(/^DUES:(\d+)\s*(.*)$/);
    redirect(withQ(backTo(f), m ? { error: `${rupees(Number(m[1]))} still owed. ${m[2]}`, dues: m[1], kind: str(f, "kind") } : { error: error?.message ?? "Could not issue." }));
  }
  revalidatePath(REG);
  revalidatePath(`/principal/students/${id}`);
  redirect(`/print/certificate/${id}?cert=${(data as { id: string }).id}`);
}

export async function refuseCertRequest(f: FormData) {
  await office();
  const supabase = await createClient();
  const { error } = await supabase.rpc("cert_request_refuse", { p_id: str(f, "request_id"), p_note: str(f, "note") });
  revalidatePath(REG);
  redirect(withQ(backTo(f), error ? { error: error.message } : { saved: "refused" }));
}

// Achievement certificates for many students at once, each with its own title; then print them all.
export async function issueAchievements(f: FormData) {
  await office();
  const supabase = await createClient();
  const picked = f.getAll("pick").map(String);
  const done: string[] = [], failed: string[] = [];
  for (const sid of picked) {
    const title = str(f, `title:${sid}`) || str(f, "title");
    if (!title) { failed.push("a title is missing"); continue; }
    const { data, error } = await supabase.rpc("issue_certificate", { p_student: sid, p_kind: "achievement", p_title: title });
    if (error || !data) failed.push(error?.message ?? "error"); else done.push((data as { id: string }).id);
  }
  revalidatePath(REG);
  if (!done.length) redirect(withQ(`${REG}?tab=achievements`, { error: failed[0] ?? "Tick at least one student." }));
  redirect(`/print/certificates?ids=${done.join(",")}`);
}

// The principal's name and signature picture, printed on every certificate of this campus.
export async function saveSignature(f: FormData) {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  let url: string | null = f.get("remove") === "1" ? "" : null;
  const file = f.get("signature");
  if (file instanceof File && file.size > 0) {
    if (file.size > 1048576 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) redirect(`${REG}?tab=signature&error=${encodeURIComponent("Use a PNG or JPG under 1 MB.")}`);
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${user!.id}/signature-${me.campus_id}-${Date.now()}.${file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"}`;
    const { error: upErr } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
    if (upErr) redirect(`${REG}?tab=signature&error=${encodeURIComponent(upErr.message)}`);
    url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  }
  const { error } = await supabase.rpc("set_campus_signature", { p_name: str(f, "principal_name"), p_url: url });
  redirect(`${REG}?tab=signature&${error ? `error=${encodeURIComponent(error.message)}` : "saved=signature"}`);
}
