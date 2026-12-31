"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { queueForFamilies } from "@/lib/outbox";
import { deliverQueued } from "@/lib/deliver";
import { bulkFamilies, bulkFinalText, fetchStudents, loadListContext, parseIds } from "@/lib/student-lists";

// Bulk actions for the ticked students on the Students list: message their
// parents (two steps, nothing sent from step one) and move them to another
// section. Exporting the ticked students is a plain GET to export.csv.
// There is deliberately no bulk delete.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const admin = () => requireRole("principal", "owner");

// Only ever return to the students list itself, whatever the form carried.
function backUrl(f: FormData, params: Record<string, string | number | undefined>): string {
  const raw = str(f, "back");
  const base = raw.startsWith("/principal/students") && !raw.startsWith("//") && !raw.includes("://")
    ? raw : "/principal/students";
  const [path, query = ""] = base.split("?");
  const p = new URLSearchParams(query);
  for (const k of ["bulk", "msg", "error", "moved", "move_skipped", "move_to",
    "msg_sent", "msg_queued", "msg_failed", "msg_nonum", "msg_families", "msg_students", "msg_channels"]) p.delete(k);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") p.set(k, String(v));
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

const fail = (f: FormData, error: string): never => redirect(backUrl(f, { error }));

function ticked(f: FormData): string[] {
  const ids = parseIds(f.getAll("sel").map(String));
  if (!ids.length) fail(f, "Tick at least one student first.");
  return ids;
}

// Step one of messaging parents: check the message and the ticked students,
// then go back to the list showing who will get it and the exact text.
// Nothing is queued or sent here.
export async function previewBulkWhatsApp(f: FormData) {
  await admin();
  const ids = ticked(f);
  const message = str(f, "message");
  if (message.length < 3) fail(f, "Write the message for parents first.");
  if (message.length > 500) fail(f, "Keep the message under 500 characters so parents read it whole.");
  redirect(backUrl(f, { bulk: "confirm", sel: ids.join(","), msg: message }));
}

// Step two: the principal has seen the counts and the exact text and pressed
// confirm. One message per family goes into the outbox on the channel each
// family chose (WhatsApp, or SMS where they asked for SMS), delivery runs
// straight away, and the report counts only this batch of messages, read
// back from the outbox after delivery. Families with no usable mobile are
// counted as no-number, never as sent.
export async function sendBulkWhatsApp(f: FormData) {
  const me = await admin();
  const ids = ticked(f);
  const message = str(f, "message");
  if (message.length < 3) fail(f, "Write the message for parents first.");
  if (message.length > 500) fail(f, "Keep the message under 500 characters so parents read it whole.");
  const supabase = await createClient();
  const ctx = await loadListContext(supabase);
  const rows = await fetchStudents(supabase, ctx, { ids });
  if (!rows.length) fail(f, "Those students could not be found. Tick them again.");
  const { families, noNumber, noFamilyStudents } = bulkFamilies(rows);
  const text = bulkFinalText(message, me.campus_name);
  const queuedAt = new Date(Date.now() - 10000).toISOString();
  const res = await queueForFamilies(supabase, {
    campusId: me.campus_id, kind: "notice", families, text: () => text,
  });
  if (res.error) {
    fail(f, res.queued
      ? `${res.queued} messages were queued before an error and may still go out. The rest were not queued: ${res.error}`
      : `Messages could not be queued: ${res.error}`);
  }
  const delivery = await deliverQueued(supabase, Math.min(300, Math.max(60, res.queued)), me.campus_id);

  // Count this batch only: same families, same text, queued just now.
  let sent = 0, failed = 0, queued = 0;
  const famIds = families.map((x) => x.id);
  for (let i = 0; i < famIds.length; i += 150) {
    const { data } = await supabase.from("messages").select("status")
      .eq("campus_id", me.campus_id).eq("kind", "notice").eq("body", text)
      .gte("created_at", queuedAt).in("family_id", famIds.slice(i, i + 150));
    for (const m of data ?? []) {
      if (m.status === "sent") sent++;
      else if (m.status === "failed") failed++;
      else queued++;
    }
  }
  // If the read-back found nothing (clock or access oddity), report the
  // queue result as queued rather than claiming anything was sent.
  if (!sent && !failed && !queued) queued = res.queued;

  revalidatePath("/principal/students");
  redirect(backUrl(f, {
    sel: ids.join(","),
    msg_students: rows.length, msg_families: families.length,
    msg_sent: sent, msg_queued: queued, msg_failed: failed,
    msg_nonum: noNumber + noFamilyStudents,
    msg_channels: delivery.channels.length ? 1 : 0,
  }));
}

// Move the ticked students to another section through the same recorded
// move the Classes page uses, so the history and undo still work. Students
// who are not studying, or already in that section, are counted as skipped.
export async function moveBulkSection(f: FormData) {
  await admin();
  const ids = ticked(f);
  const to = str(f, "to_section_id");
  if (!to) fail(f, "Choose the section to move them to.");
  const supabase = await createClient();
  const { data: section } = await supabase.from("sections").select("id").eq("id", to).maybeSingle();
  if (!section) fail(f, "That section could not be found. Choose it again.");
  const ctx = await loadListContext(supabase);
  const rows = await fetchStudents(supabase, ctx, { ids });
  const moving = rows.filter((r) => r.status === "enrolled" && r.sectionId !== to);
  const skipped = rows.length - moving.length;
  if (!moving.length) {
    fail(f, skipped ? "None of the ticked students can move there. They are already in that section, or not studying." : "Those students could not be found. Tick them again.");
  }
  const { error } = await supabase.rpc("apply_student_moves", {
    p_moves: moving.map((r) => ({ student_id: r.id, kind: "move", to_section_id: to })),
    p_reason: str(f, "reason") || "Moved from the Students list",
    p_note: null, p_effective: null,
  });
  if (error) fail(f, error.message);
  revalidatePath("/principal/students");
  revalidatePath("/principal/classes");
  redirect(backUrl(f, { moved: moving.length, move_skipped: skipped, move_to: to, sel: ids.join(",") }));
}
