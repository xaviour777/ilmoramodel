import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { mySections, mySubjects } from "@/lib/teacher";
import { pct, shortDate, todayPK } from "@/lib/format";
import { AcademicsTop } from "@/components/academics-top";
import { Bar, Chips, Empty } from "@/components/ilm";
import { HomeworkForm, type SectionOpt, type SubjectOpt } from "./form";
import { addCalendarDay, addChapter, deleteCalendarDay, deleteChapter, deleteHomework, setChapterStatus } from "./actions";

type Search = { tab?: string; saved?: string; error?: string; cls?: string; subj?: string };
const input = "input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]";
const field = "field text-[15px] font-extrabold text-[#14213D]";
const card = "card bg-white rounded-2xl border border-[#E2E8F0] shadow-sm";
const STATUS: Record<string, [string, string]> = {
  not_started: ["Not started", "#475569"],
  in_progress: ["In progress", "#D97706"],
  done: ["Done", "#16A34A"],
};
const KIND: Record<string, [string, string]> = {
  holiday: ["Holiday · school closed", "#DC2626"],
  vacation: ["Vacation · school closed", "#7C3AED"],
  event: ["Event · school open", "#0284C7"],
};

// Academics: Homework & Syllabus, with the school calendar (holidays and events)
// that the timetable and attendance days follow.
export default async function HomeworkSyllabusPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const tab = ["syllabus", "calendar"].includes(sp.tab ?? "") ? sp.tab! : "homework";
  const supabase = await createClient();
  const today = todayPK();
  const isAdmin = me.role !== "teacher";

  // Sections and subjects this person may give homework to.
  let sections: SectionOpt[] = [];
  let subjects: SubjectOpt[] = [];
  if (isAdmin) {
    const [{ data: secs }, { data: subs }] = await Promise.all([
      supabase.from("sections").select("id, name, class_id, classes(name, sort)").eq("campus_id", me.campus_id),
      supabase.from("section_subjects").select("section_id, subject_id, subjects(name)").eq("campus_id", me.campus_id),
    ]);
    sections = ((secs ?? []) as unknown as { id: string; name: string; class_id: string; classes: { name: string; sort: number } }[])
      .sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name))
      .map((s) => ({ id: s.id, label: `${s.classes.name}-${s.name}`, classId: s.class_id }));
    subjects = ((subs ?? []) as unknown as { section_id: string; subject_id: string; subjects: { name: string } | null }[])
      .filter((s) => s.subjects)
      .map((s) => ({ sectionId: s.section_id, subjectId: s.subject_id, name: s.subjects!.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } else {
    const mine = await mySections(me.id);
    sections = mine.map((s) => ({ id: s.id, label: s.label, classId: s.classId }));
    subjects = (await mySubjects(me.id, mine)).map((s) => ({ sectionId: s.section_id, subjectId: s.subject_id, name: s.subjects.name }));
  }
  const sectionLabel = new Map(sections.map((s) => [s.id, s.label]));

  const [{ data: tasks }, { data: days }] = await Promise.all([
    supabase.from("homework").select("id, section_id, title, instructions, due_on, attachment_url, subjects(name), profiles(full_name)")
      .eq("campus_id", me.campus_id).gte("due_on", today).order("due_on").limit(60),
    supabase.from("holidays").select("id, title, starts_on, ends_on, kind, note")
      .eq("campus_id", me.campus_id).gte("ends_on", today).order("starts_on").limit(40),
  ]);
  const closedToday = (days ?? []).find((d) => d.kind !== "event" && d.starts_on <= today && d.ends_on >= today);
  const eventToday = (days ?? []).find((d) => d.kind === "event" && d.starts_on <= today && d.ends_on >= today);

  return (
    <>
      <div>
        <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#16A34A] pl-3">Homework &amp; Syllabus</h1>
        <p className="muted text-base">Give homework with a photo or file, track syllabus chapters, and keep the school calendar of holidays and events.</p>
      </div>
      {isAdmin && <AcademicsTop current="homework" />}
      <Chips label="Homework and syllabus" current={tab} items={[
        { id: "homework", label: "Homework", href: "/principal/homework?tab=homework" },
        { id: "syllabus", label: "Syllabus chapters", href: "/principal/homework?tab=syllabus" },
        { id: "calendar", label: "School calendar", href: "/principal/homework?tab=calendar" },
      ]} />
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.saved}</div>}
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {closedToday && (
        <div className="rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">
          School is closed today: {closedToday.title} ({shortDate(closedToday.starts_on)}{closedToday.ends_on !== closedToday.starts_on ? ` to ${shortDate(closedToday.ends_on)}` : ""}).
          The timetable is paused and attendance is not expected for these days.
        </div>
      )}
      {!closedToday && eventToday && (
        <div className="rounded-2xl border-2 border-[#0284C7] bg-white p-4 text-[16px] font-bold text-[#14213D]">
          School event today: {eventToday.title}. School is open; attendance and timetable run as normal unless the principal says otherwise.
        </div>
      )}

      {tab === "homework" && (
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
          {sections.length
            ? <HomeworkForm sections={sections} subjects={subjects} today={today} />
            : <Empty>{isAdmin ? "No classes yet. Add classes and sections first." : "No class is assigned to you yet. The principal assigns classes in Classes & Sections."}</Empty>}
          <section className={`${card} border-t-4 border-t-[#F97316] flex-1`}>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Homework due from today</h2>
            {(tasks ?? []).length === 0 && <p className="muted">Nothing due. Give the first homework on the left.</p>}
            {((tasks ?? []) as unknown as { id: string; section_id: string; title: string; instructions: string | null; due_on: string; attachment_url: string | null; subjects: { name: string } | null; profiles: { full_name: string } | null }[]).map((t) => (
              <div key={t.id} className="flex flex-col gap-1.5 rounded-2xl border-2 border-[#E2E8F0] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-extrabold text-[#475569]">
                      {sectionLabel.get(t.section_id) ?? "Class"}{t.subjects ? ` · ${t.subjects.name}` : ""} · due {shortDate(t.due_on)}{t.profiles ? ` · ${t.profiles.full_name}` : ""}
                    </div>
                    <div className="text-lg font-black text-[#14213D]">{t.title}</div>
                    {t.instructions && <p className="muted text-[15px]">{t.instructions}</p>}
                    {t.attachment_url && (
                      <a href={t.attachment_url} target="_blank" rel="noreferrer" className="text-[15px] font-extrabold text-[#2563EB] underline">Open attachment</a>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Link href={`/teacher/homework/${t.id}`} className="btn-ghost inline-flex min-h-[44px] items-center rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]">Check work</Link>
                    <form action={deleteHomework}>
                      <input type="hidden" name="homework_id" value={t.id} />
                      <button type="submit" className="btn-ghost inline-flex min-h-[44px] items-center rounded-xl border-2 border-[#FECACA] bg-white px-4 text-[15px] font-extrabold text-[#B91C1C]">Delete</button>
                    </form>
                  </div>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === "syllabus" && <Syllabus me={me} isAdmin={isAdmin} sp={sp} />}
      {tab === "calendar" && (
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
          {isAdmin ? (
            <form action={addCalendarDay} className={`${card} border-t-4 border-t-[#DB2777] xl:w-[400px]`}>
              <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Add holiday or event</h2>
              <label className={field}>Title<input className={input} name="title" required placeholder="Eid holidays, Sports Day, Winter vacation" /></label>
              <label className={field}>Kind
                <select className={input} name="kind" defaultValue="holiday">
                  <option value="holiday">Holiday (school closed)</option>
                  <option value="vacation">Vacation (school closed)</option>
                  <option value="event">Event (school open)</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={field}>First day<input className={input} type="date" name="starts_on" required defaultValue={today} /></label>
                <label className={field}>Last day<input className={input} type="date" name="ends_on" /></label>
              </div>
              <label className={field}>Note<input className={input} name="note" placeholder="Optional" /></label>
              <p className="muted text-[14px]">Holidays and vacations pause the timetable and attendance is not expected. To message parents, use Notices &amp; holidays.</p>
              <button className="btn inline-flex min-h-[52px] w-full items-center justify-center rounded-xl px-5 text-[17px] font-extrabold" type="submit">Add to calendar</button>
            </form>
          ) : (
            <p className="muted xl:w-[400px]">Only the principal adds holidays and events. You can see the school calendar here.</p>
          )}
          <section className={`${card} border-t-4 border-t-[#0284C7] flex-1`}>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Coming up</h2>
            {(days ?? []).length === 0 && <p className="muted">No holidays or events planned yet.</p>}
            {(days ?? []).map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#E2E8F0] p-3.5">
                <div>
                  <div className="text-lg font-black text-[#14213D]">{d.title}</div>
                  <div className="text-[14px] font-bold text-[#475569]">
                    {shortDate(d.starts_on)}{d.ends_on !== d.starts_on ? ` to ${shortDate(d.ends_on)}` : ""}{d.note ? ` · ${d.note}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex rounded-full px-3 py-1 text-[13px] font-black text-white" style={{ background: (KIND[d.kind] ?? KIND.event)[1] }}>
                    {(KIND[d.kind] ?? KIND.event)[0]}
                  </span>
                  {isAdmin && (
                    <form action={deleteCalendarDay}>
                      <input type="hidden" name="holiday_id" value={d.id} />
                      <button type="submit" className="btn-ghost inline-flex min-h-[44px] items-center rounded-xl border-2 border-[#FECACA] bg-white px-3 text-[14px] font-extrabold text-[#B91C1C]">Delete</button>
                    </form>
                  )}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </>
  );
}

// Syllabus chapters: add chapters, mark status, and (for the principal) one
// progress report for every class and subject. The full whole-year lesson plan
// stays in Lesson plans; this is the simple chapter tracker.
async function Syllabus({ me, isAdmin, sp }: { me: { id: string; campus_id: string }; isAdmin: boolean; sp: Search }) {
  const supabase = await createClient();
  let pairQ = supabase.from("section_subjects")
    .select("subject_id, subjects(name), sections!inner(class_id, classes(name, sort))")
    .eq("campus_id", me.campus_id);
  if (!isAdmin) pairQ = pairQ.eq("teacher_id", me.id);
  const [{ data: subs }, { data: chapters, error: chError }] = await Promise.all([
    pairQ,
    supabase.from("syllabus_chapters").select("id, class_id, subject_id, chapter_no, title, pages, status")
      .eq("campus_id", me.campus_id).order("chapter_no").limit(2000),
  ]);
  type P = { subject_id: string; subjects: { name: string }; sections: { class_id: string; classes: { name: string; sort: number } } };
  const pairs = [...new Map(((subs ?? []) as unknown as P[]).map((s) => [`${s.sections.class_id}|${s.subject_id}`, {
    cls: s.sections.class_id, subj: s.subject_id, className: s.sections.classes.name, subject: s.subjects.name, sort: s.sections.classes.sort,
  }])).values()].sort((a, b) => a.sort - b.sort || a.subject.localeCompare(b.subject));
  const pick = pairs.find((p) => p.cls === sp.cls && p.subj === sp.subj) ?? pairs[0];
  type Ch = { id: string; class_id: string; subject_id: string; chapter_no: number; title: string; pages: string | null; status: string };
  const all = (chapters ?? []) as Ch[];
  const mine = pick ? all.filter((c) => c.class_id === pick.cls && c.subject_id === pick.subj) : [];
  const done = mine.filter((c) => c.status === "done").length;

  // Principal report: progress for every class and subject that has chapters.
  const report = pairs.map((p) => {
    const rows = all.filter((c) => c.class_id === p.cls && c.subject_id === p.subj);
    const d = rows.filter((c) => c.status === "done").length;
    const doing = rows.find((c) => c.status === "in_progress");
    return { ...p, total: rows.length, done: d, at: doing ? `Ch ${doing.chapter_no}` : d ? `Ch ${Math.max(...rows.filter((c) => c.status === "done").map((c) => c.chapter_no))} done` : "Not started" };
  }).filter((r) => r.total > 0);

  if (chError) {
    return <Empty>Syllabus chapters need SQL 20261231000004 (homework_calendar) run once in Supabase. Homework and the school calendar work without it.</Empty>;
  }
  if (!pairs.length) {
    return <Empty>{isAdmin ? "No subjects are set for any class yet. Set them in Classes & Sections." : "No subjects are assigned to you yet. The principal assigns them in Classes & Sections."}</Empty>;
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Class and subject">
        {pairs.slice(0, 60).map((p) => {
          const rows = all.filter((c) => c.class_id === p.cls && c.subject_id === p.subj);
          const d = rows.filter((c) => c.status === "done").length;
          const on = pick && p.cls === pick.cls && p.subj === pick.subj;
          return (
            <Link key={p.cls + p.subj} scroll={false}
              href={`/principal/homework?tab=syllabus&cls=${p.cls}&subj=${p.subj}`}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl border-2 px-3 text-[14px] font-extrabold ${on ? "border-[#14213D] bg-[#14213D] text-white" : "border-[#CBD5E1] bg-white text-[#14213D]"}`}>
              {p.className} · {p.subject}
              <span className="text-[12px] font-black">{rows.length ? pct(d / rows.length) : "no chapters"}</span>
            </Link>
          );
        })}
      </div>

      {pick && (
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
          <form action={addChapter} className={`${card} border-t-4 border-t-[#7C3AED] xl:w-[400px]`}>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Add chapter</h2>
            <p className="muted text-[15px]">{pick.className} · {pick.subject}. Adding the same chapter number again updates it.</p>
            <input type="hidden" name="class_id" value={pick.cls} />
            <input type="hidden" name="subject_id" value={pick.subj} />
            <div className="grid grid-cols-2 gap-3">
              <label className={field}>Chapter no.
                <input className={input} type="number" name="chapter_no" min={1} required defaultValue={mine.length ? Math.max(...mine.map((c) => c.chapter_no)) + 1 : 1} />
              </label>
              <label className={field}>Pages<input className={input} name="pages" placeholder="12-18" /></label>
            </div>
            <label className={field}>Chapter title<input className={input} name="title" required placeholder="Force and motion" /></label>
            <label className={field}>Status
              <select className={input} name="status" defaultValue="not_started">
                <option value="not_started">Not started</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </select>
            </label>
            <button className="btn inline-flex min-h-[52px] w-full items-center justify-center rounded-xl px-5 text-[17px] font-extrabold" type="submit">Save chapter</button>
            <p className="muted text-[14px]">Want the whole book planned lesson by lesson? <Link className="font-extrabold text-[#2563EB] underline" href={`/teacher/plans/syllabus?cls=${pick.cls}&subj=${pick.subj}`}>Open the full lesson plan</Link>.</p>
          </form>

          <section className={`${card} border-t-4 border-t-[#16A34A] flex-1`}>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{pick.className} · {pick.subject} chapters</h2>
            <div className="flex items-center gap-3">
              <div className="flex-1"><Bar value={mine.length ? done / mine.length : 0} /></div>
              <b className="text-[#14213D]">{mine.length ? pct(done / mine.length) : "0%"} done ({done} of {mine.length})</b>
            </div>
            {mine.length === 0 && <p className="muted">No chapters yet. Add chapter 1 on the left.</p>}
            {mine.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#E2E8F0] p-3.5">
                <div>
                  <div className="text-[16px] font-black text-[#14213D]">Chapter {c.chapter_no}: {c.title}</div>
                  <div className="text-[14px] font-bold" style={{ color: (STATUS[c.status] ?? STATUS.not_started)[1] }}>
                    {(STATUS[c.status] ?? STATUS.not_started)[0]}{c.pages ? ` · pages ${c.pages}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["in_progress", "done", "not_started"] as const).filter((s) => s !== c.status).map((s) => (
                    <form key={s} action={setChapterStatus}>
                      <input type="hidden" name="chapter_id" value={c.id} />
                      <input type="hidden" name="status" value={s} />
                      <button type="submit" className="btn-ghost inline-flex min-h-[44px] items-center rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[14px] font-extrabold text-[#14213D]">
                        {s === "done" ? "Mark done" : s === "in_progress" ? "Start" : "Reset"}
                      </button>
                    </form>
                  ))}
                  <form action={deleteChapter}>
                    <input type="hidden" name="chapter_id" value={c.id} />
                    <button type="submit" className="btn-ghost inline-flex min-h-[44px] items-center rounded-xl border-2 border-[#FECACA] bg-white px-3 text-[14px] font-extrabold text-[#B91C1C]">Delete</button>
                  </form>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {isAdmin && (
        <section className={`${card} border-t-4 border-t-[#14213D]`}>
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Syllabus report: every class and subject</h2>
          {report.length === 0 && <p className="muted">No chapters added anywhere yet. Progress for each class and subject will show here.</p>}
          {report.map((r) => (
            <div key={r.cls + r.subj} className="flex flex-wrap items-center gap-3 border-t-2 border-[#E2E8F0] py-3">
              <Link scroll={false} href={`/principal/homework?tab=syllabus&cls=${r.cls}&subj=${r.subj}`}
                className="min-w-[180px] text-[16px] font-black text-[#14213D] underline">{r.className} · {r.subject}</Link>
              <div className="min-w-[140px] flex-1"><Bar value={r.total ? r.done / r.total : 0} color={r.done === r.total ? "#16A34A" : "#2563EB"} /></div>
              <span className="text-[15px] font-extrabold text-[#14213D]">{pct(r.done / r.total)} · {r.done} of {r.total} chapters done · {r.at}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
