import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const SECTION_SQL =
  "Run supabase/migrations/20261231000002_section_publish_date_sheets.sql in Supabase first, then try again. Nothing was changed.";

export type SectionPublish = {
  section_id: string;
  result_published_at: string | null;
  date_sheet_published_at: string | null;
  date_instructions: string | null;
  date_parent_note: string | null;
};

// Null means the section-publish migration has not run yet; callers then
// fall back to the old whole-exam status so nothing breaks before the SQL.
export async function sectionPublishRows(
  supabase: Supabase,
  examId: string,
  sectionIds?: string[],
): Promise<SectionPublish[] | null> {
  let q = supabase.from("exam_sections")
    .select("section_id, result_published_at, date_sheet_published_at, date_instructions, date_parent_note")
    .eq("exam_id", examId);
  if (sectionIds?.length) q = q.in("section_id", sectionIds);
  const { data, error } = await q;
  if (error) return null;
  return (data ?? []) as SectionPublish[];
}

export async function isSectionResultPublished(
  supabase: Supabase,
  examId: string,
  sectionId: string,
  examStatus?: string,
): Promise<boolean> {
  const rows = await sectionPublishRows(supabase, examId, [sectionId]);
  if (!rows) return examStatus === "results";
  return !!rows[0]?.result_published_at;
}

type PaperLike = { class_id: string; section_id?: string | null; subject_id: string };

// A section with its own papers uses only those. A section with none uses
// the shared class sheet. Editing a shared sheet for one section first
// copies every paper to that section, so removing a subject stays removed.
export function effectivePapers<T extends PaperLike>(papers: T[], sectionId: string, classId: string): T[] {
  const own = papers.filter((p) => p.section_id === sectionId);
  if (own.length) return own;
  return papers.filter((p) => !p.section_id && p.class_id === classId);
}
