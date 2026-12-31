"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { mobilePK } from "@/lib/messages";
import { DOC_KINDS } from "@/lib/student360";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const office = () => requireRole("principal", "owner", "accountant");
const back = (id: string, tab: string, q: Record<string, string> = {}): never =>
  redirect(`/principal/students/${id}?${new URLSearchParams({ tab, ...q })}`);


export async function addContact(f: FormData) {
  const me = await office();
  const id = str(f, "student_id");
  const phone = str(f, "phone");
  if (phone && !mobilePK(phone)) back(id, "family", { error: "Write the mobile like 03001234567." });
  const supabase = await createClient();
  const { error } = await supabase.from("student_contacts").insert({
    campus_id: me.campus_id, student_id: id, name: str(f, "name"), relation: str(f, "relation") || "guardian", phone: phone || null,
    cnic: str(f, "cnic") || null, is_emergency: f.get("is_emergency") === "on", can_pick_up: f.get("can_pick_up") === "on", note: str(f, "note") || null,
  });
  back(id, "family", error ? { error: error.message } : { saved: "contact" });
}

export async function deleteContact(f: FormData) {
  await office();
  const supabase = await createClient();
  await supabase.from("student_contacts").delete().eq("id", str(f, "id"));
  back(str(f, "student_id"), "family");
}

export async function addDocument(f: FormData) {
  const me = await office();
  const id = str(f, "student_id");
  const kind = DOC_KINDS[str(f, "kind")] ? str(f, "kind") : "other";
  const supabase = await createClient();
  let file_path: string | null = null;
  const file = f.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024) back(id, "family", { error: "The file is bigger than 5 MB." });
    if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) back(id, "family", { error: "Upload a photo (JPG, PNG) or a PDF." });
    const ext = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
    file_path = `${me.campus_id}/${id}/${kind}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from("student-docs").upload(file_path, file, { contentType: file.type });
    if (up.error) back(id, "family", { error: up.error.message });
  }
  const { error } = await supabase.from("student_documents").insert({
    campus_id: me.campus_id, student_id: id, kind, title: str(f, "title") || null, number: str(f, "number") || null,
    issued_on: str(f, "issued_on") || null, expires_on: str(f, "expires_on") || null, file_path, verified: f.get("verified") === "on",
  });
  back(id, "family", error ? { error: error.message } : { saved: "document" });
}

export async function deleteDocument(f: FormData) {
  await office();
  const supabase = await createClient();
  const { data } = await supabase.from("student_documents").delete().eq("id", str(f, "id")).select("file_path").maybeSingle();
  if (data?.file_path) await supabase.storage.from("student-docs").remove([data.file_path]);
  back(str(f, "student_id"), "family");
}

export async function openDocument(f: FormData) {
  await office();
  const supabase = await createClient();
  const { data } = await supabase.storage.from("student-docs").createSignedUrl(str(f, "path"), 120);
  if (!data?.signedUrl) back(str(f, "student_id"), "documents", { error: "Could not open the file." });
  redirect(data!.signedUrl);
}

// Leaving, struck off, passed out or back to studying. Nothing is deleted: the history stays.
export async function changeStatus(f: FormData) {
  await requireRole("principal", "owner");
  const id = str(f, "student_id");
  const kind = str(f, "kind");
  if (!["leave", "strike_off", "pass_out", "rejoin"].includes(kind)) back(id, "history");
  const reason = str(f, "reason");
  if (kind !== "rejoin" && !reason) back(id, "history", { error: "Write the reason." });
  const supabase = await createClient();
  const { error } = await supabase.rpc("apply_student_moves", {
    p_moves: [{ student_id: id, kind, ...(kind === "rejoin" && str(f, "section_id") ? { to_section_id: str(f, "section_id") } : {}) }],
    p_reason: reason || "Re-joined", p_note: str(f, "note") || null, p_effective: str(f, "effective_on") || null,
  });
  revalidatePath("/principal/students");
  if (!error && kind === "leave") redirect(`/principal/students/${id}?tab=family&left=1#certificates`);
  back(id, "history", error ? { error: error.message } : { saved: "status" });
}

// Behaviour / achievement note, written from the student's History tab.
export async function addBehaviourNote(f: FormData) {
  const me = await office();
  const id = str(f, "student_id");
  const note = str(f, "note");
  if (!note) back(id, "history", { error: "Write the note first." });
  const supabase = await createClient();
  const { error } = await supabase.from("behaviour_notes").insert({
    campus_id: me.campus_id, student_id: id, teacher_id: me.id,
    kind: str(f, "kind") === "concern" ? "concern" : "praise",
    note, share_with_parents: f.get("share_with_parents") === "on",
  });
  back(id, "history", error ? { error: error.message } : { saved: "note" });
}

export async function deleteBehaviourNote(f: FormData) {
  await office();
  const supabase = await createClient();
  await supabase.from("behaviour_notes").delete().eq("id", str(f, "id")).eq("student_id", str(f, "student_id"));
  back(str(f, "student_id"), "history");
}

// Put the student on a van (with stop and journeys), or take them off transport.
// Same upsert the Transport screen uses, so both screens agree.
export async function assignTransport(f: FormData) {
  await office();
  const id = str(f, "student_id");
  const van = str(f, "unassign") ? "" : str(f, "van_id");
  const legs = ["both", "pick", "drop"].includes(str(f, "legs")) ? str(f, "legs") : "both";
  const supabase = await createClient();
  const { error } = van
    ? await supabase.from("van_students").upsert({ van_id: van, student_id: id, stop_id: str(f, "stop_id") || null, legs, stop: null })
    : await supabase.from("van_students").delete().eq("student_id", id);
  revalidatePath("/principal/care");
  back(id, "history", error ? { error: error.message } : { saved: "transport" });
}

// Merge a duplicate record into the one being kept. Principal/owner only, with a
// reason and an explicit tick on the form; the database function does the moving.
export async function mergeStudents(f: FormData) {
  await requireRole("principal", "owner");
  const keep = str(f, "keep_id");
  const lose = str(f, "lose_id");
  const reason = str(f, "reason");
  if (!keep || !lose || keep === lose) back(keep, "history", { error: "Choose a different record to merge." });
  if (!reason) back(keep, "history", { error: "Write why these two records are the same child." });
  if (f.get("confirm") !== "on") back(keep, "history", { error: "Tick the box only after checking both records are the same child." });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_students", { p_keep: keep, p_lose: lose, p_reason: reason });
  if (error) {
    const missing = error.code === "PGRST202" || /merge_students|schema cache/i.test(error.message);
    back(keep, "history", {
      error: missing
        ? "Duplicate merge is not switched on yet. It needs the database update first. Nothing was changed."
        : error.message,
    });
  }
  revalidatePath("/principal/students");
  // The merge never touches money: two different families keep both balances.
  if ((data as { same_family?: boolean } | null)?.same_family === false) {
    back(keep, "history", { saved: "merged", error: "Merged. The two records were in different families, so fees were not moved. Check both family balances on the fee desk." });
  }
  back(keep, "history", { saved: "merged" });
}
