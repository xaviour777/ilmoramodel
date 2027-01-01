import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { mobilePK } from "@/lib/messages";
import { addNewSubjectToSection, addStudentSimple, editStudentRecord, moveStudentSimple, removeStudentSimple, saveSubjectTeacher, whatsappAbsentSimple } from "./actions";
import { PhotoField } from "@/components/photo-field";

// Simple Classes flow, exactly as approved:
// Choose class -> sections (strength, present, absent) -> students of one section.
// No health map, no gaps list on this screen.
type Cls = { id: string; name: string; program: string | null; sort: number; campus_id: string };
type Sec = { id: string; name: string; class_id: string; class_teacher_id: string | null };
type Stu = { id: string; full_name: string; father_name: string | null; phone: string | null; photo_url: string | null; date_of_birth: string | null; roll_no: string | null; admission_no: string | null; section_id: string; family_id: string };

const COLORS = ["#2563EB", "#7C3AED", "#16A34A", "#F59E0B", "#DB2777", "#0891B2"];
const iconProps = { width: 38, height: 38, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const BookIcon = () => (<svg {...iconProps}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></svg>);
const UsersIcon = () => (<svg {...iconProps}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>);
const PlusIcon = () => (<svg {...iconProps}><path d="M12 5v14M5 12h14" /></svg>);

// Each class gets its own recognisable symbol, so staff can spot the class
// by icon alone: Play toy blocks, Nursery pencil, Prep backpack, then
// numbers, book, science, globe, trophy and on up the school.
const ToyIcon = () => (<svg {...iconProps}><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /><rect x="8" y="3" width="8" height="8" rx="1.5" /></svg>);
const PencilIcon = () => (<svg {...iconProps}><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" /></svg>);
const BackpackIcon = () => (<svg {...iconProps}><path d="M6 21a2 2 0 0 1-2-2v-7a8 8 0 0 1 16 0v7a2 2 0 0 1-2 2Z" /><path d="M9 21v-5a3 3 0 0 1 6 0v5M9 6a3 3 0 0 1 6 0" /></svg>);
const NumbersIcon = () => (<svg {...iconProps}><path d="M9 4 7 20M17 4l-2 16M4 9h17M3 15h17" /></svg>);
const OpenBookIcon = () => (<svg {...iconProps}><path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Z" /><path d="M12 6v14" /></svg>);
const FlaskIcon = () => (<svg {...iconProps}><path d="M10 2v6L4.5 19a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 8V2" /><path d="M8.5 2h7M7 15h10" /></svg>);
const GlobeIcon = () => (<svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></svg>);
const TrophyIcon = () => (<svg {...iconProps}><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0Z" /><path d="M7 6H4a2 2 0 0 0 0 4h3M17 6h3a2 2 0 0 1 0 4h-3" /></svg>);
const MicroscopeIcon = () => (<svg {...iconProps}><path d="M9 3h3v6H9zM10.5 9v3a5 5 0 0 0 5 5h.5M6 21h13M8 21v-3h8v3M13 14l3-3" /></svg>);
const AtomIcon = () => (<svg {...iconProps}><circle cx="12" cy="12" r="1.6" /><ellipse cx="12" cy="12" rx="10" ry="4.2" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(120 12 12)" /></svg>);
const CapIcon = () => (<svg {...iconProps}><path d="m2 9 10-5 10 5-10 5Z" /><path d="M6 11.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5M22 9v5" /></svg>);
const TargetIcon = () => (<svg {...iconProps}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.4" /></svg>);
const MedalIcon = () => (<svg {...iconProps}><circle cx="12" cy="14" r="6" /><path d="m9 9-3.5-6h4L12 7l2.5-4h4L15 9" /><path d="m12 11 1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2L8.8 13.3 11 13Z" /></svg>);
function classIcon(name: string) {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (n.includes("play")) return <ToyIcon />;
  if (n.includes("nursery")) return <PencilIcon />;
  if (n.includes("prep")) return <BackpackIcon />;
  if (n.includes("pre9") || n.includes("prematric")) return <TargetIcon />;
  if (n.includes("matric") || n === "10" || n.includes("class10")) return <MedalIcon />;
  const num = n.match(/(\d+)$/)?.[1];
  switch (num) {
    case "1": return <NumbersIcon />;
    case "2": return <OpenBookIcon />;
    case "3": return <FlaskIcon />;
    case "4": return <GlobeIcon />;
    case "5": return <TrophyIcon />;
    case "6": return <MicroscopeIcon />;
    case "7": return <AtomIcon />;
    case "8": return <CapIcon />;
    case "9": return <TargetIcon />;
    case "10": return <MedalIcon />;
    default: return <BookIcon />;
  }
}
const v2Card = "block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,0.10)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(20,33,61,0.14)]";
const backPill = "inline-flex min-h-[48px] w-fit items-center rounded-full bg-white px-5 text-[15px] font-black text-[#14213D] shadow-sm";

export async function SimpleClasses({ classId, secId, report, date }: { classId?: string; secId?: string; report?: boolean; date?: string }) {
  const supabase = await createClient();
  const today = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayPK(); const dateLabel = new Date(today + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const [{ data: classes }, { data: sections }, { data: staff }] = await Promise.all([
    supabase.from("classes").select("id, name, program, sort, campus_id").order("sort").order("name"),
    supabase.from("sections").select("id, name, class_id, class_teacher_id"),
    supabase.from("profiles").select("id, full_name").in("role", ["teacher", "principal"]).eq("is_active", true),
  ]);
  const cls = (classes ?? []) as Cls[];
  const secs = ((sections ?? []) as Sec[]).sort((a, b) => a.name.localeCompare(b.name));
  const teacher = new Map((staff ?? []).map((t) => [t.id, t.full_name]));
  const secIds = secs.map((s) => s.id);

  const students: Stu[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("students").select("id, full_name, father_name, phone, photo_url, date_of_birth, roll_no, admission_no, section_id, family_id")
      .eq("status", "enrolled").order("full_name").range(from, from + 999);
    students.push(...((data ?? []) as Stu[]));
    if ((data ?? []).length < 1000) break;
  }
  const { data: att } = secIds.length
    ? await supabase.from("attendance").select("student_id, section_id, status").eq("date", today).in("section_id", secIds)
    : { data: [] };
  const attOf = new Map((att ?? []).map((a) => [a.student_id, a.status]));
  const strength = (sid: string) => students.filter((s) => s.section_id === sid).length;
  const present = (sid: string) => students.filter((s) => s.section_id === sid && (attOf.get(s.id) === "present" || attOf.get(s.id) === "late")).length;
  const absent = (sid: string) => students.filter((s) => s.section_id === sid && attOf.get(s.id) === "absent").length;
  const marked = (sid: string) => students.some((s) => s.section_id === sid && attOf.has(s.id));
  const label = (c: Cls, s: Sec) => `${c.name}${c.program ? ` ${c.program}` : ""}-${s.name}`;

  const chosenClass = cls.find((c) => c.id === classId);
  const chosenSec = secs.find((s) => s.id === secId);
  const secClass = chosenSec ? cls.find((c) => c.id === chosenSec.class_id) : undefined;

  // ---- 3. One section: students, add, move, remove, attendance, absent WhatsApp ----
  if (chosenSec && secClass) {
    const kids = students.filter((s) => s.section_id === chosenSec.id)
      .sort((a, b) => (a.roll_no ?? "").localeCompare(b.roll_no ?? "", undefined, { numeric: true }) || a.full_name.localeCompare(b.full_name));
    const absentKids = kids.filter((s) => attOf.get(s.id) === "absent");
    const { data: kidFams } = kids.length
      ? await supabase.from("families").select("id, phone, reminder_phone").in("id", [...new Set(kids.map((s) => s.family_id))])
      : { data: [] };
    const phoneOf = new Map((kidFams ?? []).map((f) => [f.id, f.reminder_phone || f.phone]));
    let reportRows: { name: string; status: string }[] = [];
    if (report) {
      const famIds = [...new Set(absentKids.map((s) => s.family_id))];
      const [{ data: fams }, { data: msgs }] = await Promise.all([
        famIds.length ? supabase.from("families").select("id, name, phone, reminder_phone").in("id", famIds) : Promise.resolve({ data: [] }),
        famIds.length ? supabase.from("messages").select("family_id, status, error, created_at").eq("kind", "absent").in("family_id", famIds)
          .like("dedupe_key", `absent:f:%:${today}%`).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
      ]);
      const famById = new Map((fams ?? []).map((f) => [f.id, f]));
      const msgByFam = new Map<string, { status: string; error: string | null }>();
      for (const m of msgs ?? []) if (!msgByFam.has(m.family_id)) msgByFam.set(m.family_id, m);
      reportRows = absentKids.map((s) => {
        const fam = famById.get(s.family_id);
        const phone = mobilePK(fam?.reminder_phone ?? fam?.phone);
        const m = msgByFam.get(s.family_id);
        return {
          name: s.full_name,
          status: !phone ? "No WhatsApp number" : m?.status === "sent" ? "Sent" : m?.status === "failed" ? `Failed${m.error ? `: ${m.error}` : ""}` : m ? "Queued" : "Not sent yet",
        };
      });
    }
    // Subject teachers for this section: who teaches what here.
    const [{ data: allSubjects }, { data: allocations }] = await Promise.all([
      supabase.from("subjects").select("id, name").order("name"),
      supabase.from("section_subjects").select("subject_id, teacher_id, periods_per_week").eq("section_id", chosenSec.id),
    ]);
    const allocOf = new Map((allocations ?? []).map((a) => [a.subject_id, a]));
    const staffList = (staff ?? []).slice().sort((a, b) => a.full_name.localeCompare(b.full_name));
    const backHere = `/principal/classes?class=${secClass.id}&sec=${chosenSec.id}`;
    const sent = reportRows.filter((r) => r.status === "Sent").length;
    const noWa = reportRows.filter((r) => r.status === "No WhatsApp number").length;
    const failed = reportRows.filter((r) => r.status.startsWith("Failed")).length;
    return (
      <div className="flex flex-col gap-4">
        <Link href={`/principal/classes?class=${secClass.id}`} className={backPill}>← {secClass.name} sections</Link>
        <section className="card" style={{ borderTop: "6px solid #7C3AED" }}>
          <h2 className="h2">{label(secClass, chosenSec)}</h2>
          <p className="muted text-[14px]">Strength {kids.length} · <b className="text-[#16A34A]">Present {present(chosenSec.id)}</b> · <b className="text-[#DC2626]">Absent {absent(chosenSec.id)}</b>
            {chosenSec.class_teacher_id ? ` · Teacher ${teacher.get(chosenSec.class_teacher_id) ?? ""}` : ""}</p>
          <form action={whatsappAbsentSimple} className="mt-3">
            <input type="hidden" name="class_id" value={secClass.id} /><input type="hidden" name="section_id" value={chosenSec.id} />
            <button className="btn w-full sm:w-auto" style={{ background: "#047857" }} type="submit">
              WhatsApp absent parents ({absentKids.length} absent today)
            </button>
          </form>
          {report && (
            <div className="mt-4 rounded-xl bg-[#ECFDF5] p-4">
              <h3 className="text-[17px] font-black">Absent WhatsApp report</h3>
              <p className="text-[14px]">Absent students: <b>{absentKids.length}</b> · Message sent: <b className="text-[#16A34A]">{sent} parents</b> · No WhatsApp: <b className="text-[#DC2626]">{noWa}</b> · Failed: <b>{failed}</b></p>
              {reportRows.map((r, i) => (
                <div key={i} className="flex justify-between gap-3 border-t border-[#BBF7D0] py-1.5 text-[14px]"><span>{r.name}</span><b>{r.status}</b></div>
              ))}
              {absentKids.length === 0 && <p className="text-[14px]">No student is marked absent today, so nothing was sent.</p>}
            </div>
          )}
        </section>

        <section className="card" style={{ borderTop: "6px solid #2563EB" }}>
          <h3 className="h2">Subject teachers — {label(secClass, chosenSec)}</h3>
          <p className="muted text-[13px]">One teacher for each subject in this section. This is the same allocation the timetable and marks use.</p>
          <div className="mt-2 flex flex-col">
            {(allSubjects ?? []).map((sub) => {
              const alloc = allocOf.get(sub.id);
              return (
                <form key={sub.id} action={saveSubjectTeacher} className="flex flex-wrap items-end gap-2 border-t border-[#E5E7EB] py-2">
                  <input type="hidden" name="section_id" value={chosenSec.id} />
                  <input type="hidden" name="subject_id" value={sub.id} />
                  <input type="hidden" name="back" value={backHere} />
                  <b className="min-w-[130px] flex-1 self-center text-[15px]">{sub.name}
                    {alloc?.teacher_id
                      ? <span className="block text-[12px] font-bold text-[#16A34A]">{teacher.get(alloc.teacher_id) ?? "Teacher set"}</span>
                      : <span className="block text-[12px] font-bold text-[#DC2626]">No teacher yet</span>}
                  </b>
                  <label className="field">Teacher
                    <select className="input" name="teacher_id" defaultValue={alloc?.teacher_id ?? ""} aria-label={`${sub.name} teacher`}>
                      <option value="">No teacher</option>
                      {staffList.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
                    </select>
                  </label>
                  <label className="field">Periods / week
                    <input className="input w-24" name="periods_per_week" inputMode="numeric" defaultValue={alloc?.periods_per_week ?? ""} placeholder="—" />
                  </label>
                  <button className="btn min-h-[48px]" style={{ background: "#7C3AED" }} type="submit">Save</button>
                </form>
              );
            })}
            {(allSubjects ?? []).length === 0 && <p className="muted text-[13px]">No subjects yet. Add the first one below.</p>}
          </div>
          <form action={addNewSubjectToSection} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="section_id" value={chosenSec.id} />
            <input type="hidden" name="back" value={backHere} />
            <label className="field flex-1">Add a subject to this section
              <input className="input" name="name" required placeholder="English, Maths, Urdu…" />
            </label>
            <button className="btn-ghost min-h-[48px]" type="submit">Add subject</button>
          </form>
        </section>

        <section className="card" style={{ borderTop: "6px solid #16A34A" }}>
          <h3 className="h2">Students</h3><p className="text-[15px] font-black">Attendance date: {dateLabel} · Present {present(chosenSec.id)} · Absent {absent(chosenSec.id)}</p><form method="get" action="/principal/classes" className="mt-2 flex items-end gap-2"><input type="hidden" name="class" value={secClass.id}/><input type="hidden" name="sec" value={chosenSec.id}/><label className="field">Attendance date<input type="date" name="date" defaultValue={today} className="input font-bold"/></label><button className="btn">Show date</button></form>
          <div>
            <input type="hidden" name="class_id" value={secClass.id} /><input type="hidden" name="section_id" value={chosenSec.id} />
            <div className="flex flex-col">
              {kids.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b-2 border-[#CBD5E1] py-2 text-[12px] font-black text-[#475569]">
                  <span className="w-10">Roll</span><span className="w-24">Reg No</span>
                  <span className="min-w-[140px] flex-1">Student</span>
                  <span className="min-w-[120px]">Father</span><span className="min-w-[120px]">Phone / WhatsApp</span>
                  <span>Today</span>
                </div>
              )}
              {kids.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] py-2">
                  <span className="w-10 text-[13px] font-bold text-[#64748B]">{s.roll_no ?? "—"}</span>
                  <span className="w-24 text-[13px] font-bold">{s.admission_no ?? "—"}</span>
                  <b className="min-w-[140px] flex-1 text-[15px]">{s.full_name}</b>
                  <span className="min-w-[120px] text-[14px]">{s.father_name ?? "—"}</span>
                  <span className="min-w-[120px] text-[14px]">{phoneOf.get(s.family_id) ?? "No phone"}</span>
                  <b className="text-[14px]">{attOf.get(s.id) ? attOf.get(s.id) : "Not marked"}</b>
                </div>
              ))}
              {kids.length === 0 && <p className="muted">No students in this section yet. Add the first one below.</p>}
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            {kids.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="min-w-[140px] flex-1 font-bold">{s.full_name}</span>
                <form action={moveStudentSimple} className="flex items-center gap-1">
                  <input type="hidden" name="class_id" value={secClass.id} /><input type="hidden" name="section_id" value={chosenSec.id} />
                  <input type="hidden" name="student_id" value={s.id} />
                  <select name="to_section_id" className="input w-auto" aria-label={`Move ${s.full_name} to`}>
                    <option value="">Move to…</option>
                    {secs.filter((x) => x.id !== chosenSec.id).map((x) => {
                      const c = cls.find((y) => y.id === x.class_id);
                      return c ? <option key={x.id} value={x.id}>{label(c, x)}</option> : null;
                    })}
                  </select>
                  <button className="btn-ghost" type="submit">Move</button>
                </form>
                <form action={removeStudentSimple}>
                  <input type="hidden" name="class_id" value={secClass.id} /><input type="hidden" name="section_id" value={chosenSec.id} />
                  <input type="hidden" name="student_id" value={s.id} />
                  <button className="btn-ghost" style={{ color: "#DC2626" }} type="submit">Remove</button>
                </form>
                <details className="w-full">
                  <summary className="cursor-pointer text-[13px] font-black text-[#7C3AED]">Edit {s.full_name} / change section</summary>
                  <form action={editStudentRecord} className="mt-3 flex flex-col gap-3 rounded-xl border-2 border-[#E2E8F0] bg-white p-3">
                    <input type="hidden" name="student_id" value={s.id} />
                    <input type="hidden" name="back_to" value={`/principal/classes?class=${secClass.id}&sec=${chosenSec.id}`} />
                    <PhotoField campusId={secClass.campus_id} initial={s.photo_url ?? ""} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="field">Student name<input className="input" name="full_name" defaultValue={s.full_name} required /></label>
                      <label className="field">Father name<input className="input" name="father_name" defaultValue={s.father_name ?? ""} /></label>
                      <label className="field">Student phone<input className="input" name="student_phone" defaultValue={s.phone ?? ""} inputMode="tel" /></label>
                      <label className="field">Father phone / WhatsApp<input className="input" name="father_phone" defaultValue={phoneOf.get(s.family_id) ?? ""} inputMode="tel" /></label>
                      <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" defaultValue={s.date_of_birth ?? ""} /></label>
                      <label className="field">Class and section
                        <select className="input" name="section_id" defaultValue={s.section_id}>
                          {secs.map((x) => { const c = cls.find((y) => y.id === x.class_id); return c ? <option key={x.id} value={x.id}>{label(c, x)}</option> : null; })}
                        </select>
                      </label>
                    </div>
                    <p className="muted text-[12px]">Section change gives a new roll number. Registration number {s.admission_no ?? ""} stays the same. Same record as Admissions.</p>
                    <button className="btn min-h-[48px] self-start" type="submit">Save changes</button>
                  </form>
                </details>
              </div>
            ))}
          </div>
          <p className="muted mt-2 text-[12px]">Remove makes the student inactive (left). The record and history stay — nothing is deleted.</p>
        </section>

        <section className="card" style={{ borderTop: "6px solid #F59E0B" }}>
          <h3 className="h2">Add student to {label(secClass, chosenSec)}</h3>
          <form action={addStudentSimple} className="mt-2 grid gap-2 sm:grid-cols-2">
            <input type="hidden" name="class_id" value={secClass.id} /><input type="hidden" name="section_id" value={chosenSec.id} />
            <input name="full_name" required placeholder="Student name" className="input" />
            <input name="guardian_name" placeholder="Father name" className="input" />
            <input name="phone" required placeholder="Parent WhatsApp number" className="input" />
            <input name="monthly_fee" placeholder="Monthly fee (Rs.)" className="input" inputMode="numeric" />
            <button className="btn sm:col-span-2" type="submit">Save student</button>
          </form>
        </section>
      </div>
    );
  }

  // ---- 2. One class: its sections ----
  if (chosenClass) {
    const mine = secs.filter((s) => s.class_id === chosenClass.id);
    return (
      <div className="flex flex-col gap-4">
        <Link href="/principal/classes" className={backPill}>← All classes</Link>
        <div>
          <h2 className="h2">{chosenClass.name}{chosenClass.program ? ` · ${chosenClass.program}` : ""} sections</h2>
          <p className="muted text-[13px]">Choose a section, then students. Strength and attendance on every card.</p>
        </div>
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3">
          {mine.map((sec, i) => (
            <Link key={sec.id} href={`/principal/classes?class=${chosenClass.id}&sec=${sec.id}`}
              className={v2Card} style={{ borderTop: `7px solid ${COLORS[i % COLORS.length]}` }}>
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[20px] shadow-sm" style={{ background: COLORS[i % COLORS.length], color: "#FFFFFF" }}><UsersIcon /></span>
              <b className="mt-3.5 block text-[20px] leading-snug text-[#14213D]">{label(chosenClass, sec)}</b>
              <span className="mt-1 block text-[13px] text-[#64748B]">Teacher: {sec.class_teacher_id ? teacher.get(sec.class_teacher_id) ?? "—" : "Not assigned"} · Strength {strength(sec.id)}</span>
              {marked(sec.id)
                ? <span className="mt-3.5 inline-block rounded-full bg-[#DCFCE7] px-3 py-1.5 text-[12px] font-black text-[#15803D]">Present {present(sec.id)} · Absent {absent(sec.id)}</span>
                : <span className="mt-3.5 inline-block rounded-full bg-[#FEF3C7] px-3 py-1.5 text-[12px] font-black text-[#92400E]">Attendance not marked</span>}
            </Link>
          ))}
          <Link href="/principal/classes?tab=classes#add-class" className="flex min-h-[196px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[#14213D] p-[22px] text-white shadow-[0_10px_24px_rgba(20,33,61,0.16)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(20,33,61,0.20)]">
            <PlusIcon /><b className="text-[20px]">Add section</b>
          </Link>
        </div>
        {mine.length === 0 && <p className="muted">No sections in this class yet.</p>}
      </div>
    );
  }

  // ---- 1. Choose class ----
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="h2">Choose class</h2>
          <p className="muted text-[13px]">Choose a class, then a section, then students.</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {cls.map((c, i) => {
          const mine = secs.filter((s) => s.class_id === c.id);
          const total = mine.reduce((t, s) => t + strength(s.id), 0);
          const anyMarked = mine.some((s) => marked(s.id));
          return (
            <Link key={c.id} href={`/principal/classes?class=${c.id}`}
              className={v2Card} style={{ borderTop: `7px solid ${COLORS[i % COLORS.length]}` }}>
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[20px] shadow-sm" style={{ background: COLORS[i % COLORS.length], color: "#FFFFFF" }}>{classIcon(c.name)}</span>
              <b className="mt-3.5 block text-[20px] leading-snug text-[#14213D]">{c.name}{c.program ? ` · ${c.program}` : ""}</b>
              <span className="mt-1 block text-[13px] text-[#64748B]">{mine.length} sections · Strength {total}</span>
              {anyMarked
                ? <span className="mt-3.5 inline-block rounded-full bg-[#DCFCE7] px-3 py-1.5 text-[12px] font-black text-[#15803D]">Present {mine.reduce((t, s) => t + present(s.id), 0)} · Absent {mine.reduce((t, s) => t + absent(s.id), 0)}</span>
                : <span className="mt-3.5 inline-block rounded-full bg-[#FEF3C7] px-3 py-1.5 text-[12px] font-black text-[#92400E]">Attendance not marked</span>}
            </Link>
          );
        })}
        <Link href="/principal/classes?tab=classes#add-class" className="flex min-h-[196px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[#14213D] p-[22px] text-white shadow-[0_10px_24px_rgba(20,33,61,0.16)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(20,33,61,0.20)]">
          <PlusIcon /><b className="text-[20px]">Add Class</b>
        </Link>
      </div>
      {cls.length === 0 && <p className="muted mt-3">No classes yet. Add the first class.</p>}
    </div>
  );
}
