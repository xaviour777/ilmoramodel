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
