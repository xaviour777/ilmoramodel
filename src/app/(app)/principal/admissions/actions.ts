"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const office = () => requireRole("principal", "owner", "accountant");

// The three documents every student file needs.
const REQUIRED_DOCS = [
  { kind: "b_form", label: "B-Form" },
  { kind: "guardian_cnic", label: "Father CNIC" },
  { kind: "previous_result", label: "Previous result" },
] as const;

function backTo(f: FormData, error?: string, ok?: string): never {
  const raw = str(f, "back_to");
  const path = raw.startsWith("/principal/admissions") ? raw : "/principal/admissions#documents";
  const sep = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path.split("#")[0]}${sep}error=${encodeURIComponent(error)}#documents`);
  revalidatePath("/principal/admissions");
  redirect(`${path.split("#")[0]}${ok ? `${sep}saved=${ok}` : ""}#documents`);
}

// Upload one document (B-Form, father CNIC or previous result) for a student.
// Files stay in the private student-docs bucket, same as the student profile.
export async function uploadStudentDocument(f: FormData) {
  const me = await office();
  const studentId = str(f, "student_id");
  const kind = REQUIRED_DOCS.some((d) => d.kind === str(f, "kind")) ? str(f, "kind") : "";
  const file = f.get("file");
  if (!studentId || !kind) backTo(f, "Choose the student and the document.");
  if (!(file instanceof File) || file.size === 0) backTo(f, "Choose the document photo or PDF first.");
  if (file.size > 5 * 1024 * 1024) backTo(f, "The file is bigger than 5 MB.");
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) {
    backTo(f, "Upload a photo (JPG, PNG) or a PDF.");
  }
  const supabase = await createClient();
  const ext = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
  const filePath = `${me.campus_id}/${studentId}/${kind}-${Date.now()}.${ext}`;
  const up = await supabase.storage.from("student-docs").upload(filePath, file, { contentType: file.type });
  if (up.error) backTo(f, up.error.message);
  const { error } = await supabase.from("student_documents").insert({
    campus_id: me.campus_id, student_id: studentId, kind,
    title: REQUIRED_DOCS.find((d) => d.kind === kind)?.label ?? kind,
    number: str(f, "number") || null, file_path: filePath, verified: true,
  });
  if (error) {
    await supabase.storage.from("student-docs").remove([filePath]);
    backTo(f, error.message);
  }
  backTo(f, undefined, "document");
}

// Open an uploaded document through a short signed link (private bucket).
export async function viewStudentDocument(f: FormData) {
  await office();
  const supabase = await createClient();
  const { data: doc } = await supabase.from("student_documents")
    .select("file_path").eq("id", str(f, "document_id")).maybeSingle();
  if (!doc?.file_path) backTo(f, "That document file is missing. Upload it again.");
  const { data } = await supabase.storage.from("student-docs").createSignedUrl(doc.file_path, 120);
  if (!data?.signedUrl) backTo(f, "Could not open the file.");
  redirect(data.signedUrl);
}
