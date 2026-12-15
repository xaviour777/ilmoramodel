import { createClient } from "@/lib/supabase/server";

export type SectionOption = { id: string; label: string; isClassTeacher: boolean; classId: string };

// Sections the teacher teaches: class-teacher sections first, then subject sections.
export async function mySections(meId: string): Promise<SectionOption[]> {
  const supabase = await createClient();
  const [{ data: own }, { data: taught }, { data: coord }] = await Promise.all([
    supabase.from("sections").select("id, name, class_id, classes(name, sort)").eq("class_teacher_id", meId),
    supabase.from("section_subjects").select("sections(id, name, class_id, classes(name, sort))").eq("teacher_id", meId),
    // a coordinator gets every section of the classes they look after, with the class teacher's tools
    supabase.from("class_coordinators").select("classes(id, name, sort, sections(id, name))").eq("profile_id", meId),
  ]);
  type Row = { id: string; name: string; class_id: string; classes: { name: string; sort: number } };
  const map = new Map<string, SectionOption & { sort: number }>();
  for (const s of (own ?? []) as unknown as Row[]) {
    map.set(s.id, { id: s.id, label: `${s.classes.name}-${s.name}`, isClassTeacher: true, classId: s.class_id, sort: s.classes.sort });
  }
  for (const r of (coord ?? []) as unknown as { classes: { id: string; name: string; sort: number; sections: { id: string; name: string }[] } | null }[]) {
    for (const x of r.classes?.sections ?? []) {
      if (!map.has(x.id)) map.set(x.id, { id: x.id, label: `${r.classes!.name}-${x.name}`, isClassTeacher: true, classId: r.classes!.id, sort: r.classes!.sort });
    }
  }
  for (const r of (taught ?? []) as unknown as { sections: Row }[]) {
    const s = r.sections;
    if (s && !map.has(s.id)) map.set(s.id, { id: s.id, label: `${s.classes.name}-${s.name}`, isClassTeacher: false, classId: s.class_id, sort: s.classes.sort });
  }
  return [...map.values()]
    .sort((a, b) => Number(b.isClassTeacher) - Number(a.isClassTeacher) || a.sort - b.sort || a.label.localeCompare(b.label))
    .map((s) => ({ id: s.id, label: s.label, isClassTeacher: s.isClassTeacher, classId: s.classId }));
}

export type SubjectRow = { section_id: string; subject_id: string; subjects: { name: string } };

// Subjects the teacher can use for homework, diary and marks: the ones they are the
// subject teacher of, plus every subject of their own class (as class teacher or
// coordinator) that has no subject teacher yet. Kids classes usually have one teacher
// for everything, so the class teacher sees all subjects until someone else is set.
export async function mySubjects(meId: string, sections?: SectionOption[]): Promise<SubjectRow[]> {
  const supabase = await createClient();
  const own = (sections ?? (await mySections(meId))).filter((s) => s.isClassTeacher).map((s) => s.id);
  const [{ data: mine }, { data: open }] = await Promise.all([
    supabase.from("section_subjects").select("section_id, subject_id, subjects(name)").eq("teacher_id", meId),
    own.length ? supabase.from("section_subjects").select("section_id, subject_id, subjects(name)").in("section_id", own).is("teacher_id", null) : Promise.resolve({ data: [] }),
  ]);
  const seen = new Set<string>();
  const out: SubjectRow[] = [];
  for (const r of [...(mine ?? []), ...(open ?? [])] as unknown as SubjectRow[]) {
    const k = `${r.section_id}:${r.subject_id}`;
    if (!r.subjects || seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out.sort((a, b) => a.subjects.name.localeCompare(b.subjects.name));
}
