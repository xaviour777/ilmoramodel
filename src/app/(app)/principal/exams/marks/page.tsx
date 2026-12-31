import { redirect } from "next/navigation";

type Search = { exam?: string; section?: string; subject?: string; student?: string };

// Old Type marks links now open the approved subject-wise Marks Sheet,
// keeping the same exam, section, subject and focused student. Saving
// there puts the marks straight into Result Cards.
export default async function OfficeMarks({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  if (sp.exam) q.set("exam", sp.exam);
  if (sp.section) q.set("section", sp.section);
  if (sp.subject) q.set("subject", sp.subject);
  if (sp.student) q.set("student", sp.student);
  redirect(`/principal/exams/marks-sheet${q.toString() ? `?${q.toString()}` : ""}`);
}
