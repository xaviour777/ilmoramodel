import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { ClassesTabs } from "@/components/classes-tabs";
import { SimpleClasses } from "./simple";
import { PageHead } from "@/components/ilm";
import { ClassesOverview, GapsTab, MoveTab, PerformanceTab, PromotionTab } from "./views";
import { BellsMode, RoomsMode } from "./v2";
import { shortDate, time, todayPK } from "@/lib/format";
import {
  assignSubjectTeacher,
  setSlot, copyTimetable, autoFillSection, sendTimetableForReview, confirmTimetable,
} from "../actions";
import { addNewSubjectToSection } from "./actions";
import { WeekGrid } from "@/components/week-grid";
import { liveWeek, weekdayOf } from "@/lib/timetable";

type Search = { target?: string; report?: string; sec?: string; lvm?: string; ws?: string; sf?: string; kind?: string; class?: string; f?: string; lv?: string; batch?: string; all?: string; q?: string; from?: string; sort?: string; tab?: string; profile?: string; section?: string; view?: string; teacher?: string; day?: string; date?: string; saved?: string; error?: string };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function ClassesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const tab = sp.tab ?? "sections";
  const supabase = await createClient();
  const { data: year } = await supabase.from("academic_sessions").select("name").eq("is_current", true).maybeSingle();
  return (
    <>
      {tab === "promote" ? (
        <PageHead kick="Classes & Sections" title="Promote Students" sub="Choose a section, choose where they go, check the preview, then confirm.">
          <Link href="/principal/classes" className="btn-ghost">← Classes</Link>
        </PageHead>
      ) : (
        <PageHead kick={`Academics${year?.name ? ` · Session ${year.name}` : ""}`} title="Classes & Sections"
          sub="Choose class, then section, then students. Strength, present and absent on every card.">
          <Link href="/principal/classes?tab=promote" className="btn-ghost">Promote students</Link>
        </PageHead>
      )}
      {tab !== "sections" && tab !== "promote" && <ClassesTabs current={tab} />}
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">{savedText(sp.saved)}</div>}
      {tab === "sections" && <SimpleClasses classId={sp.class} secId={sp.sec} report={sp.report === "1"} date={sp.date} />}
      {tab === "rooms" && <RoomsMode sort={sp.sort} />}
      {tab === "classes" && <ClassesOverview classId={sp.class} level={sp.lv} />}
      {tab === "promote" && <PromotionTab sectionId={sp.section} targetId={sp.target} batch={sp.batch} all={sp.all === "1"} />}
      {tab === "move" && <MoveTab q={sp.q} fromSection={sp.from} />}
      {tab === "gaps" && <GapsTab />}
      {tab === "kpi" && <PerformanceTab sort={sp.sort} />}
      {(tab === "timetable" || tab === "bells" || tab === "timings") && (
        <div className="flex flex-col gap-5">
          <BellsMode kind={sp.kind} embedded />
          <TimetableViews sp={sp} />
        </div>
      )}
    </>
  );
}

async function teachersList() {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name").in("role", ["teacher", "principal"]).eq("is_active", true).order("full_name");
  return data ?? [];
}

function savedText(v: string) {
  if (v.startsWith("promoted-")) return `${v.slice(9)} students promoted. You can undo this for 7 days.`;
  if (v.startsWith("moved-")) return `${v.slice(6)} student${v.slice(6) === "1" ? "" : "s"} moved. Undo is under Recent moves.`;
  if (v.startsWith("undone-")) return `Undone for ${v.slice(7)} student${v.slice(7) === "1" ? "" : "s"}.`;
  if (v === "rules") return "Rules saved.";
  if (v === "bells") return "Timing saved. Now fill the timetable below.";
  if (v === "room") return "Rooms updated.";
  if (v === "syllabus") return "Syllabus plan saved.";
  if (v === "program") return "Added. It shows as Not started until it has a section.";
  if (v.startsWith("copied-")) return `Copied ${v.slice(7)} periods. Check the week, then send it to teachers and confirm so parents and students see it.`;
  if (v.startsWith("filled-")) return `Filled ${v.slice(7)} free periods. Check them, then change any period below.`;
  return ({ "student-added": "Student added to this section.", "student-removed": "Student removed (inactive). The record and history are safe.", "student-moved": "Student moved to the new section.", attendance: "Attendance saved for today.", full: "No free periods left to fill.", sent: "Sent. Each teacher sees it on their dashboard and can accept it or report a problem.",
    confirmed: "Published. Parents and students now see the new timetable." } as Record<string, string>)[v] ?? "Saved.";
}

const VIEWS = [
  { id: "class", label: "By class" },
  { id: "teacher", label: "By teacher" },
  { id: "school", label: "Whole school" },
  { id: "review", label: "Publish" },
];

async function TimetableViews({ sp }: { sp: Search }) {
  const view = VIEWS.some((v) => v.id === sp.view) ? sp.view! : "class";
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-[14px] font-extrabold">
        {VIEWS.map((v) => (
          <Link key={v.id} href={`/principal/classes?tab=timetable&view=${v.id}`}
            className="inline-flex min-h-[44px] items-center rounded-xl px-3"
            style={v.id === view ? { background: "#14213D", color: "#ffffff" } : { background: "#ffffff", color: "#475569", border: "2px solid #CBD5E1" }}>
            {v.label}
          </Link>
        ))}
      </div>
      {view === "class" && <TimetableTab sectionId={sp.section} />}
      {view === "teacher" && <TeacherWeek teacherId={sp.teacher} />}
      {view === "school" && <SchoolDay day={Number(sp.day) || 0} />}
      {view === "review" && <ReviewRound />}
    </div>
  );
}

async function TeacherWeek({ teacherId }: { teacherId?: string }) {
  const supabase = await createClient();
  const teachers = await teachersList();
  const t = teachers.find((x) => x.id === teacherId) ?? teachers[0];
  if (!t) return <div className="card"><p className="muted">Add teachers first.</p></div>;
  const cells = await liveWeek(supabase, { teacher: t.id });
  return (
    <section className="card">
      <form className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="timetable" /><input type="hidden" name="view" value="teacher" />
        <label className="field">Teacher<select className="input" name="teacher" defaultValue={t.id}>{teachers.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select></label>
        <button className="btn-ghost" type="submit">Show</button>
      </form>
      <h2 className="h2">{t.full_name} · {cells.length} periods a week</h2>
      <WeekGrid cells={cells} show="section" today={weekdayOf(todayPK())} />
    </section>
  );
}

// Every section side by side for one day, so gaps and clashes are easy to spot.
async function SchoolDay({ day }: { day: number }) {
  const supabase = await createClient();
  const d = day >= 1 && day <= 6 ? day : Math.min(weekdayOf(todayPK()), 6);
  const [{ data: sections }, { data: periods }, { data: slots }] = await Promise.all([
    supabase.from("sections").select("id, name, classes(name, sort)"),
    supabase.from("periods").select("id, name, starts_at, sort, timing_profiles!inner(is_active)").eq("timing_profiles.is_active", true).eq("kind", "class").order("sort"),
    supabase.from("timetable_slots").select("section_id, period_id, subjects(name), profiles(full_name)").eq("weekday", d),
  ]);
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const list = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  type S = { section_id: string; period_id: string; subjects: { name: string } | null; profiles: { full_name: string } | null };
  const at = new Map(((slots ?? []) as unknown as S[]).map((s) => [`${s.section_id}-${s.period_id}`, s]));
  const free = list.length * (periods ?? []).length - (slots ?? []).length;
  return (
    <section className="card">
      <div className="flex flex-wrap gap-2">
        {DAYS.map((x, i) => (
          <Link key={x} href={`/principal/classes?tab=timetable&view=school&day=${i + 1}`} className={`pill ${i + 1 === d ? "pill-blue" : "pill-gray"}`}>{x}</Link>
        ))}
      </div>
      <h2 className="h2">Whole school · {DAYS[d - 1]} · {free > 0 ? `${free} free periods` : "every period filled"}</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate text-[12px]" style={{ borderSpacing: 4 }}>
          <thead><tr><th className="muted text-left">Class</th>{(periods ?? []).map((p) => <th key={p.id} className="muted">{p.name}<div className="font-normal">{time(p.starts_at)}</div></th>)}</tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td className="whitespace-nowrap font-black"><Link href={`/principal/classes?tab=timetable&section=${s.id}`}>{s.classes.name.replace("Class ", "")}-{s.name}</Link></td>
                {(periods ?? []).map((p) => {
                  const c = at.get(`${s.id}-${p.id}`);
                  return (
                    <td key={p.id} className="rounded-lg p-1 text-center font-extrabold" style={c ? { background: "var(--blue-soft)" } : { border: "2px dashed var(--line)", color: "var(--muted)" }}>
                      {c ? <>{c.subjects?.name}<div className="font-bold opacity-75">{c.profiles?.full_name?.split(" ")[0] ?? "No teacher"}</div></> : "Free"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function ReviewRound() {
  const supabase = await createClient();
  const { data: round } = await supabase.from("timetable_rounds").select("id, status, message, sent_at, confirmed_at")
    .neq("status", "replaced").order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const { data: acks } = round
    ? await supabase.from("timetable_acks").select("teacher_id, status, note, responded_at, profiles(full_name)").eq("round_id", round.id)
    : { data: [] };
  type Ack = { teacher_id: string; status: string; note: string | null; responded_at: string | null; profiles: { full_name: string } | null };
  const list = ((acks ?? []) as unknown as Ack[]).sort((a, b) => (a.status === "issue" ? -1 : 0) - (b.status === "issue" ? -1 : 0) || (a.profiles?.full_name ?? "").localeCompare(b.profiles?.full_name ?? ""));
  const n = (st: string) => list.filter((a) => a.status === st).length;
  const reviewing = round?.status === "review";
  return (
    <div className="flex flex-col gap-5">
      <section className="card">
        <h2 className="h2">How it works</h2>
        <p className="muted">1. Set each class&apos;s week. 2. Send it to the teachers: each one sees their own periods and taps Accept or reports a problem. 3. Fix what they report, then Confirm. Parents and students only see the timetable after you confirm.</p>
        {round && (
          <div className={reviewing ? "notice-ok" : "muted"}>
            {reviewing
              ? `Sent ${shortDate(round.sent_at.slice(0, 10))}: ${n("accepted")} accepted, ${n("issue")} reported a problem, ${n("pending")} not answered yet.`
              : `Last confirmed ${shortDate((round.confirmed_at ?? round.sent_at).slice(0, 10))}.`}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <form action={sendTimetableForReview} className="flex flex-1 flex-wrap items-end gap-2">
            <label className="field flex-1">Note for teachers (optional)<input className="input" name="message" placeholder="e.g. Winter timing from Monday" /></label>
            <button className="btn-ghost" type="submit">{reviewing ? "Send again to all teachers" : "Send to teachers"}</button>
          </form>
          <form action={confirmTimetable}>
            <button className="btn" type="submit">Confirm and show to parents</button>
          </form>
        </div>
        {reviewing && n("pending") + n("issue") > 0 && <p className="muted">You can confirm before everyone answers; teachers who haven&apos;t answered still see their periods.</p>}
      </section>
      {list.length > 0 && (
        <section className="card">
          <h2 className="h2">Teachers&apos; answers</h2>
          {list.map((a) => (
            <div key={a.teacher_id} className="row-box">
              <span className={`pill ${a.status === "accepted" ? "pill-green" : a.status === "issue" ? "pill-red" : "pill-gray"}`}>
                {a.status === "accepted" ? "Accepted" : a.status === "issue" ? "Problem" : "Waiting"}
              </span>
              <div className="flex-1">
                <Link href={`/principal/classes?tab=timetable&view=teacher&teacher=${a.teacher_id}`} className="font-extrabold">{a.profiles?.full_name}</Link>
                {a.note && <div className="text-sm font-bold">{a.note}</div>}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

async function TimetableTab({ sectionId }: { sectionId?: string }) {
  const supabase = await createClient();
  const { data: sections } = await supabase.from("sections").select("id, name, classes(name, sort)");
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const list = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const section = list.find((x) => x.id === sectionId) ?? list[0];
  if (!section) return <div className="card"><p className="muted">Add a class first.</p></div>;
  const [{ data: periods }, { data: slots }, { data: subjects }, teachers, { data: subjectTeachers }] = await Promise.all([
    supabase.from("periods").select("id, name, starts_at, sort, timing_profiles!inner(is_active)").eq("timing_profiles.is_active", true).eq("kind", "class").order("sort"),
    supabase.from("timetable_slots").select("weekday, period_id, subject_id, teacher_id, subjects(name), profiles(full_name)").eq("section_id", section.id),
    supabase.from("subjects").select("id, name").order("name"),
    teachersList(),
    supabase.from("section_subjects").select("subject_id, teacher_id, subjects(name), profiles(full_name)").eq("section_id", section.id),
  ]);
  type Slot = { weekday: number; period_id: string; subject_id: string; teacher_id: string | null; subjects: { name: string }; profiles: { full_name: string } | null };
  const at = new Map(((slots ?? []) as unknown as Slot[]).map((x) => [`${x.weekday}-${x.period_id}`, x]));
  const freeCount = Math.max(0, (periods ?? []).length * 5 - ((slots ?? []) as unknown as { weekday: number }[]).filter((x) => x.weekday <= 5).length);
  const back = `/principal/classes?tab=timetable&section=${section.id}`;
  const cellSel = { minHeight: 40, fontSize: 13, fontWeight: 800, padding: "0 4px", width: "100%" } as const;
  return (
    <div className="flex flex-col gap-4">
      <section className="card">
        <div className="flex flex-wrap items-center gap-2.5">
          <form className="flex flex-wrap items-center gap-2.5">
            <input type="hidden" name="tab" value="timetable" />
            <select className="input" style={{ minHeight: 56, fontSize: 17, fontWeight: 900 }} name="section" defaultValue={section.id} aria-label="Class">
              {list.map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}
            </select>
            <button className="btn-ghost" style={{ minHeight: 56, fontSize: 16 }} type="submit">Show</button>
          </form>
          {freeCount > 0 && (periods ?? []).length > 0 ? <span className="tagx y">{freeCount} free</span> : (periods ?? []).length > 0 && <span className="tagx g">All filled</span>}
          <span className="flex-1" />
          <Link href={`/print/timetable?section=${section.id}`} target="_blank" className="btn-ghost" style={{ minHeight: 56, fontSize: 16 }}>Print this section</Link>
        </div>
        {(periods ?? []).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2.5">
            <form action={autoFillSection} className="flex-1">
              <input type="hidden" name="section_id" value={section.id} />
              <button className="btn w-full" style={{ minHeight: 64, fontSize: 18 }} type="submit">Fill free periods</button>
            </form>
            <form action={confirmTimetable} className="flex-1">
              <input type="hidden" name="section_id" value={section.id} />
              <button className="btn w-full" style={{ minHeight: 64, fontSize: 18, background: "#16A34A" }} type="submit">Publish this section</button>
            </form>
          </div>
        )}
        {(subjects ?? []).length === 0 && (
          <form action={addNewSubjectToSection} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="back" value={back} />
            <label className="field flex-1" style={{ fontSize: 16 }}>No subjects yet. Add the first one<input className="input" style={{ minHeight: 56, fontSize: 17 }} name="name" required placeholder="English" /></label>
            <button className="btn" style={{ minHeight: 56, fontSize: 16 }} type="submit">Add subject</button>
          </form>
        )}
        {teachers.length === 0 && <p className="mt-3 text-[16px] font-extrabold text-[#B91C1C]">No teachers yet. Add teachers in Human Resources, then come back here.</p>}
        {(periods ?? []).length === 0 ? (
          <div className="mt-3 rounded-[14px] border-2 border-dashed border-[#94A3B8] p-6 text-center text-[18px] font-black text-[#475569]">Tap Set up timetable above first. The grid will appear here.</div>
        ) : (
          <>
          <p className="muted mt-3 text-[15px] font-bold">School timing is set once above. Here pick a subject and teacher in any box, then tap Set. Or tap Fill free periods and check. Publish this section when ready; parents and students of this section will see it.</p>
          <form action={copyTimetable} className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border-2 border-[#CBD5E1] p-3">
            <input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="mode" value="from" />
            <label className="field flex-1">Copy timetable from another section
              <select className="input" name="source_section">
                {list.filter((x) => x.id !== section.id).map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}
              </select>
            </label>
            <button className="btn-ghost" type="submit">Copy to this section</button>
          </form>
          <div className="overflow-x-auto">
            <div className="grid min-w-[820px] gap-1.5" style={{ gridTemplateColumns: "86px repeat(5, minmax(138px, 1fr))" }}>
              <div />
              {DAYS.slice(0, 5).map((d) => <div key={d} className="text-center text-[16px] font-black text-[#14213D]">{d}</div>)}
              {(periods ?? []).map((pr) => (
                <Row key={pr.id} label={`${pr.name} · ${time(pr.starts_at)}`}>
                  {DAYS.slice(0, 5).map((_, i) => {
                    const slot = at.get(`${i + 1}-${pr.id}`);
                    return (
                      <form key={i} action={setSlot} className="flex flex-col gap-1 rounded-xl p-1.5"
                        style={slot ? { background: "#DBEAFE", border: "2px solid #2563EB" } : { border: "2px dashed #94A3B8", background: "#ffffff" }}>
                        <input type="hidden" name="section_id" value={section.id} />
                        <input type="hidden" name="weekday" value={i + 1} />
                        <input type="hidden" name="period_id" value={pr.id} />
                        <select className="input" style={cellSel} name="subject_id" defaultValue={slot?.subject_id ?? ""} aria-label="Subject">
                          <option value="">Free</option>
                          {(subjects ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        <select className="input" style={cellSel} name="teacher_id" defaultValue={slot?.teacher_id ?? ""} aria-label="Teacher">
                          <option value="">No teacher</option>
                          {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
                        </select>
                        <button type="submit" className="rounded-lg text-[13px] font-black text-white" style={{ minHeight: 36, background: slot ? "#2563EB" : "#475569" }}>Set</button>
                      </form>
                    );
                  })}
                </Row>
              ))}
            </div>
          </div>
          </>
        )}
        <details className="mt-4 rounded-[14px] border-2 border-[#CBD5E1] p-3">
          <summary className="cursor-pointer text-[15px] font-black text-[#475569]">More options</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <form action={copyTimetable} className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--page)" }}>
              <input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="mode" value="day" />
              <b>Copy one day to other days</b>
              <label className="field">Copy from<select className="input" name="from_day">{DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
              <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1 text-sm font-bold"><input type="checkbox" name="to_day" value={i + 1} />{d}</label>)}</div>
              <button className="btn-ghost" type="submit">Copy day</button>
            </form>
            <form action={copyTimetable} className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--page)" }}>
              <input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="mode" value="section" />
              <b>Copy this week to another class</b>
              <label className="field">Copy to<select className="input" name="target_section">{list.filter((x) => x.id !== section.id).map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}</select></label>
              <button className="btn-ghost" type="submit">Copy week</button>
            </form>
            <form action={addNewSubjectToSection} className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--page)" }}>
              <input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="back" value={back} />
              <b>Add a new subject</b>
              <input className="input" name="name" required placeholder="Arabic" aria-label="New subject name" />
              <button className="btn-ghost" type="submit">Add subject</button>
            </form>
            <form action={assignSubjectTeacher} className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--page)" }}>
              <input type="hidden" name="section_id" value={section.id} />
              <b>Subject teacher for this class</b>
              <div className="flex flex-wrap gap-1.5">
                {((subjectTeachers ?? []) as unknown as { subject_id: string; subjects: { name: string }; profiles: { full_name: string } | null }[]).map((r) => (
                  <span key={r.subject_id} className="pill pill-gray">{r.subjects.name}: {r.profiles?.full_name ?? "none"}</span>
                ))}
              </div>
              <label className="field">Subject<select className="input" name="subject_id">{(subjects ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label className="field">Teacher<select className="input" name="teacher_id"><option value="">None</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}</select></label>
              <button className="btn-ghost" type="submit">Assign</button>
            </form>
          </div>
          <p className="muted mt-2 text-[13px] font-bold">Saturday periods, if any, stay as they are. A teacher is never booked in two classes at the same time.</p>
        </details>
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (<><div className="muted self-center text-xs">{label}</div>{children}</>);
}
