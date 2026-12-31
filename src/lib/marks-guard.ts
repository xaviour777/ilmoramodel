import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { effectivePapers, sectionPublishRows } from "@/lib/section-exam";

type Supabase = Awaited<ReturnType<typeof createClient>>;
const NONE = ["00000000-0000-0000-0000-000000000000"];

// Locked marks are final. Every path that writes marks (teacher entry, office
// entry, paper-check approval) asks here first, on the server, so a disabled
// input in the browser is never the only thing protecting a published result.
// Returns a plain-English error to show the person, or null when saving is fine.
export async function lockedMarksError(
  supabase: Supabase,
  examId: string,
  subjectId: string,
  studentIds: string[],
): Promise<string | null> {
  if (!examId || studentIds.length === 0) return null;
  const [{ data: exam, error: examError }, { data: locked, error: lockedError }, { data: kids }] = await Promise.all([
    supabase.from("exams").select("status").eq("id", examId).maybeSingle(),
    supabase.from("marks").select("student_id").eq("exam_id", examId).eq("subject_id", subjectId)
      .eq("locked", true).in("student_id", studentIds),
    supabase.from("students").select("id, section_id").in("id", studentIds),
  ]);
  if (examError) return `Could not check whether these marks are locked, so nothing was saved: ${examError.message}`;
  if (lockedError) return `Could not check whether these marks are locked, so nothing was saved: ${lockedError.message}`;
  // Section-wise publish: only a published section is locked. Other
  // sections of the same exam stay editable.
  const secIds = [...new Set((kids ?? []).map((k) => k.section_id).filter(Boolean))] as string[];
  const publishRows = secIds.length ? await sectionPublishRows(supabase, examId, secIds) : null;
  const sectionLocked = publishRows
    ? publishRows.some((r) => r.result_published_at)
    : exam?.status === "results";
  if (sectionLocked) {
    return "This section result is published and its marks are locked. Nothing was saved. A principal must unpublish this section on Result Cards before any mark can change. Other sections are not affected.";
  }
  if ((locked ?? []).length > 0) {
    return "Some of these marks are locked. Nothing was saved. A principal must unpublish this section on Result Cards before any locked mark can change.";
  }
  return null;
}

// How many marks this exam should have, and how many are in. A section's
// subjects come from its subject teachers, else from the class date sheet —
// the same rule the marks grid uses, so the publish check and the screen agree.
export async function examCompleteness(supabase: Supabase, examId: string, onlySectionId?: string) {
  const { data: es } = await supabase.from("exam_sections")
    .select("section_id, sections(class_id)").eq("exam_id", examId);
  const secs = ((es ?? []) as unknown as { section_id: string; sections: { class_id: string } }[])
    .map((s) => ({ id: s.section_id, classId: s.sections.class_id }))
    .filter((s) => !onlySectionId || s.id === onlySectionId);
  const secIds = secs.map((s) => s.id);
  type Kid = { id: string; section_id: string };
  type M = { student_id: string; subject_id: string };
  const [{ data: ss }, papersRes, kids, marks] = await Promise.all([
    supabase.from("section_subjects").select("section_id, subject_id").in("section_id", secIds.length ? secIds : NONE),
    supabase.from("exam_papers").select("class_id, section_id, subject_id").eq("exam_id", examId),
    fetchAll<Kid>((a, b) => supabase.from("students").select("id, section_id").eq("status", "enrolled")
      .in("section_id", secIds.length ? secIds : NONE).order("id").range(a, b) as unknown as PromiseLike<{ data: Kid[] | null; error: unknown }>),
    fetchAll<M>((a, b) => supabase.from("marks").select("student_id, subject_id").eq("exam_id", examId)
      .order("id").range(a, b) as unknown as PromiseLike<{ data: M[] | null; error: unknown }>),
  ]);
  const papers = papersRes.error
    ? (await supabase.from("exam_papers").select("class_id, subject_id").eq("exam_id", examId)).data
    : papersRes.data;
  const subjectsBySection = new Map<string, Set<string>>();
  for (const sec of secs) {
    const own = (ss ?? []).filter((x) => x.section_id === sec.id).map((x) => x.subject_id);
    const fromPapers = effectivePapers((papers ?? []) as { class_id: string; section_id: string | null; subject_id: string }[], sec.id, sec.classId).map((x) => x.subject_id);
    subjectsBySection.set(sec.id, new Set(own.length ? own : fromPapers));
  }
  const secOfKid = new Map(kids.map((k) => [k.id, k.section_id]));
  let need = 0;
  for (const k of kids) need += subjectsBySection.get(k.section_id)?.size ?? 0;
  const entered = new Set<string>();
  for (const m of marks) {
    const secId = secOfKid.get(m.student_id);
    if (secId && subjectsBySection.get(secId)?.has(m.subject_id)) entered.add(`${m.student_id}|${m.subject_id}`);
  }
  const have = entered.size;
  return { need, have, missing: Math.max(0, need - have), subjectsBySection };
}
