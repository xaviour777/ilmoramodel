import { pct } from "@/lib/format";
import type { ReportCard } from "@/lib/report-card";
import { ResultIntimationCard } from "@/components/result-intimation-card";

// Full session report card in the same Result Intimation Card template:
// photo right, father name, achievement, grade system, signatures.
export function ReportCardSheet({ c, school, campus, session, section, classTeacher, logo }: {
  c: ReportCard; school: string; campus: string; session: string; section: string; classTeacher: string; logo?: string | null; color?: string | null;
}) {
  const dash = section.lastIndexOf("-");
  const className = dash > 0 ? section.slice(0, dash) : section;
  const sectionName = dash > 0 ? section.slice(dash + 1) : "";
  const achievement = c.position
    ? `${c.position} position in class of ${c.outOf}${c.position <= 3 ? " — excellent achievement" : ""}`
    : "–";
  return (
    <div className="sheet mx-auto mb-6" style={{ width: "210mm", padding: "10mm" }}>
      <ResultIntimationCard d={{
        school: school || "Model Science School",
        campus,
        logo: logo ?? null,
        term: c.exams.length ? c.exams.map((e) => e.name).join(", ") : "Progress Report",
        session,
        studentName: c.student.full_name,
        fatherName: c.student.father_name,
        className,
        sectionName,
        rollNo: c.student.roll_no,
        studentId: c.student.admission_no,
        photoUrl: c.student.photo_url ?? null,
        subjects: c.subjects.map((s) => ({ name: s.name, max: s.out, obtained: c.entered ? s.got : null })),
        totalObtained: c.entered ? c.got : null,
        totalMax: c.out,
        percentText: c.entered ? pct(c.percent, 1) : "–",
        grade: c.grade,
        status: !c.entered ? "–" : c.incomplete ? "Incomplete" : c.percent >= 0.4 ? "Passed" : "Failed",
        achievement,
        attendance: c.attendance.days ? `${c.attendance.present} of ${c.attendance.days} days (${pct(c.attendance.present / c.attendance.days)})` : "–",
        remarks: c.entered ? "See the subject marks above. Please meet the class teacher for guidance." : "No published results yet this session.",
        incompleteNote: c.incomplete && c.exams.length > 0
          ? `Incomplete result: ${c.entered} of ${c.expected} subject marks entered. Missing subjects count as 0.`
          : null,
        draft: false,
        classIncharge: classTeacher,
      }} />
    </div>
  );
}
