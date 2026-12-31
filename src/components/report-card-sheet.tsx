import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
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
    ? `${ordinal(c.position)} position in class of ${c.outOf}${c.position <= 3 ? " — excellent achievement" : ""}`
    : "–";
  const term = c.exams.some((e) => /final/i.test(e.name)) ? "Final Term"
    : c.exams.some((e) => /second|mid/i.test(e.name)) ? "Mid Term"
    : c.exams.some((e) => /first/i.test(e.name)) ? "First Term" : "Final Term";
  // Automatic remark by overall grade: A+ 90+, A 80+, B 70+, C 60+, D 50+, E 40+, F below 40.
  const remarks = !c.entered ? "No published results yet this session."
    : c.percent >= 0.9 ? "Outstanding performance! Keep up the exceptional dedication and hard work."
    : c.percent >= 0.8 ? "Excellent work and consistent effort. Keep aiming even higher."
    : c.percent >= 0.7 ? "Good effort and steady progress. With a little more focus, can achieve top grades."
    : c.percent >= 0.6 ? "Satisfactory performance. Needs regular revision and more concentration in class."
    : c.percent >= 0.5 ? "Needs improvement. Daily practice and extra attention at home are recommended."
    : c.percent >= 0.4 ? "Below expectations. Requires serious effort, regular study habits, and guidance."
    : "Unsatisfactory performance. Immediate attention and a parent-teacher meeting are required.";
  return (
    <div className="sheet mx-auto mb-6" style={{ width: "210mm", maxWidth: "100%", padding: "10mm", boxSizing: "border-box" }}>
      <ResultIntimationCard d={{
        school: school || "Model Science School",
        campus,
        logo: logo ?? null,
        term,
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
        percentText: c.entered ? `${(c.percent * 100).toFixed(2)}%` : "–",
        position: c.position ? ordinal(c.position) : "–",
        grade: c.grade,
        status: !c.entered ? "–" : c.incomplete ? "Incomplete" : c.percent >= 0.4 ? "Passed" : "Failed",
        achievement,
        attendance: c.attendance.days ? `${c.attendance.present} of ${c.attendance.days} days (${pct(c.attendance.present / c.attendance.days)})` : "–",
        remarks,
        incompleteNote: c.incomplete && c.exams.length > 0
          ? `Incomplete result: ${c.entered} of ${c.expected} subject marks entered. Missing subjects count as 0.`
          : null,
        draft: false,
        classIncharge: classTeacher,
      }} />
    </div>
  );
}
