"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (error?: string, ok?: string): never => {
  if (error) redirect(`/settings/year?error=${encodeURIComponent(error)}`);
  revalidatePath("/settings/year");
  redirect(`/settings/year${ok ? `?saved=${ok}` : ""}`);
};
const admin = () => requireRole("principal", "owner");

// Accept yyyy-mm-dd (date inputs), mm/dd/yyyy and dd/mm/yyyy (typed dates).
// Returns yyyy-mm-dd or "" when the value is not a real calendar date.
function parseDate(raw: string): string {
  const v = raw.trim();
  let y = 0, m = 0, d = 0;
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const slash = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
  else if (slash) {
    const a = +slash[1], b = +slash[2];
    y = +slash[3];
    if (a > 12 && b <= 12) { d = a; m = b; } else { m = a; d = b; }
  } else return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// only one session can be current, so the old one is switched off first
async function makeCurrent(supabase: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { error } = await supabase.from("academic_sessions").update({ is_current: false }).eq("is_current", true).neq("id", id);
  if (error) return error.message;
  return (await supabase.from("academic_sessions").update({ is_current: true }).eq("id", id)).error?.message;
}

export async function addSession(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const [starts, ends] = [parseDate(str(f, "starts_on")), parseDate(str(f, "ends_on"))];
  if (!str(f, "name")) back("Give the year a name, like 2027.");
  if (!starts) back("Pick the session start date.");
  if (!ends) back("Pick the session end date.");
  if (ends <= starts) back("The session end date must be after the start date.");
  const { data, error } = await supabase.from("academic_sessions")
    .insert({ campus_id: me.campus_id, name: str(f, "name"), starts_on: starts, ends_on: ends }).select("id").single();
  if (error || !data) back(error?.message ?? "Could not save.");
  back(f.get("current") === "on" ? await makeCurrent(supabase, data!.id) : undefined, "session");
}

export async function setCurrentSession(f: FormData) {
  await admin();
  const supabase = await createClient();
  back(await makeCurrent(supabase, str(f, "session_id")), "session");
}

export async function addTerm(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const name = str(f, "name");
  const starts = parseDate(str(f, "starts_on"));
  const ends = parseDate(str(f, "ends_on"));
  // Keep what was typed so the form refills instead of resetting.
  const keep = `&term_name=${encodeURIComponent(name)}&term_starts=${encodeURIComponent(starts)}&term_ends=${encodeURIComponent(ends)}`;
  const fail = (msg: string): never => redirect(`/settings/year?error=${encodeURIComponent(msg)}${keep}#terms`);
  if (!name) fail("Type the term name, like Second term.");
  if (!starts) fail("Pick the term start date. The Starts box was empty or not a real date.");
  if (!ends) fail("Pick the term end date. The Ends box was empty or not a real date.");
  if (ends < starts) fail(`The end date is before the start date. Check both dates for ${name}.`);
  const sessionId = str(f, "session_id");
  if (!sessionId) fail("No session is current. Make a session current first, then add the term.");
  const [{ data: session }, { data: existing }] = await Promise.all([
    supabase.from("academic_sessions").select("name, starts_on, ends_on").eq("id", sessionId).maybeSingle(),
    supabase.from("terms").select("id, name, starts_on, ends_on").eq("session_id", sessionId).order("starts_on"),
  ]);
  if (!session) fail("That session was not found. Refresh the page and try again.");
  if (starts < session!.starts_on || ends > session!.ends_on) {
    fail(`${name} must sit inside session ${session!.name} (${session!.starts_on} to ${session!.ends_on}). Check the dates.`);
  }
  const clash = (existing ?? []).find((t) => t.name.trim().toLowerCase() === name.toLowerCase());
  if (clash) fail(`A term named ${clash.name} already exists in this session. Use a different name.`);
  const overlap = (existing ?? []).find((t) => starts <= t.ends_on && ends >= t.starts_on);
  if (overlap) fail(`${name} overlaps ${overlap.name} (${overlap.starts_on} to ${overlap.ends_on}). Pick dates in the gap.`);
  const { error } = await supabase.from("terms").insert({
    campus_id: me.campus_id, session_id: sessionId, name, starts_on: starts, ends_on: ends, sort: 999,
  });
  if (error) fail(error.message);
  // Renumber by start date so a middle term added later sits in the middle.
  const { data: all } = await supabase.from("terms").select("id").eq("session_id", sessionId).order("starts_on");
  for (let i = 0; i < (all ?? []).length; i++) {
    await supabase.from("terms").update({ sort: i + 1 }).eq("id", all![i].id);
  }
  back(undefined, "term");
}

export async function deleteTerm(f: FormData) {
  await admin();
  const supabase = await createClient();
  const { count } = await supabase.from("exams").select("id", { count: "exact", head: true }).eq("term_id", str(f, "term_id"));
  if (count) back("This term has exams in it, so it cannot be removed.");
  const { error } = await supabase.from("terms").delete().eq("id", str(f, "term_id"));
  back(error?.message, "term");
}

// "A+ 90, A 80, B 70" -> [{grade:"A+",min:90}, ...], highest first
export async function saveGradingScale(f: FormData) {
  const me = await admin();
  const supabase = await createClient();
  const bands = str(f, "bands").split(/[,\n]/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = p.match(/^(.+?)\s*[:=]?\s*(\d{1,3})%?$/);
    return m ? { grade: m[1].trim(), min: Number(m[2]) } : null;
  });
  if (!bands.length || bands.some((b) => !b || b.min > 100)) back("Write each grade with its lowest percent, like: A+ 90, A 80, B 70, F 0");
  const sorted = (bands as { grade: string; min: number }[]).sort((a, b) => b.min - a.min);
  if (sorted.at(-1)!.min !== 0) sorted.push({ grade: "F", min: 0 });
  const id = str(f, "scale_id");
  const { error } = id
    ? await supabase.from("grading_scales").update({ name: str(f, "name") || "Grades", bands: sorted }).eq("id", id)
    : await supabase.from("grading_scales").insert({ campus_id: me.campus_id, name: str(f, "name") || "Grades", bands: sorted });
  back(error?.message, "grades");
}

// End of year: every enrolled student in a section moves to the section picked for it.
// Students are collected first, so a child moved into 2-A is not moved again with 2-A's own students.
export async function promoteStudents(f: FormData) {
  await admin();
  const supabase = await createClient();
  if (f.get("sure") !== "on") back("Tick the box to confirm final results are done.");
  const plan = [...f.entries()].filter(([k, v]) => k.startsWith("to:") && String(v)).map(([k, v]) => ({ from: k.slice(3), to: String(v) }));
  const moves: { to: string; ids: string[] }[] = [];
  for (const p of plan) {
    if (p.to === p.from) continue;
    const { data } = await supabase.from("students").select("id").eq("section_id", p.from).eq("status", "enrolled");
    if (data?.length) moves.push({ to: p.to, ids: data.map((s) => s.id) });
  }
  let moved = 0;
  for (const m of moves) {
    for (let i = 0; i < m.ids.length; i += 150) {
      const ids = m.ids.slice(i, i + 150);
      const { error } = m.to === "out"
        ? await supabase.from("students").update({ status: "passed_out", leave_reason: "Completed the final class" }).in("id", ids)
        : await supabase.from("students").update({ section_id: m.to }).in("id", ids);
      if (error) back(`${moved} students moved, then: ${error.message}`);
      moved += ids.length;
    }
  }
  back(undefined, `promoted-${moved}`);
}
