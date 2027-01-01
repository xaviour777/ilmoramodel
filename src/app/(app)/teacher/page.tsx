import { requireRole } from "@/lib/me";
import { GetStarted } from "@/components/school-setup";
import { AttendanceTabs } from "@/components/attendance-tabs";
import { createClient } from "@/lib/supabase/server";
import { mySections } from "@/lib/teacher";
import { SectionPicker } from "@/components/section-picker";
import { Icon } from "@/components/icons";
import { shortDate, time, todayPK } from "@/lib/format";
import { saveAttendance } from "./actions";
import Link from "next/link";
import { myTimetableAsk, TimetableAsk } from "@/components/timetable-ask";
import { effectivePapers } from "@/lib/section-exam";
import { TodayStrip } from "@/components/today-strip";

type Search = { section?: string; date?: string; saved?: string; error?: string; alerts?: string };

const STATUS = [
  { v: "present", k: "p", label: "P", name: "Present" },
  { v: "absent", k: "a", label: "A", name: "Absent" },
  { v: "late", k: "l", label: "L", name: "Late" },
  { v: "leave", k: "v", label: "LV", name: "On leave" },
] as const;

export default async function TeacherAttendance({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const sections = await mySections(me.id);
  const date = sp.date ?? todayPK();
  const section = sections.find((s) => s.id === sp.section) ?? sections[0];
  const supabase = await createClient();

  const weekday = ((new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7) + 1; // 1 = Monday
  const [{ data: students }, { data: marks }, { data: slots }] = await Promise.all([
    section
      ? supabase.from("students").select("id, full_name, roll_no").eq("section_id", section.id).eq("status", "enrolled").order("roll_no")
      : Promise.resolve({ data: [] as { id: string; full_name: string; roll_no: string }[] }),
    section
      ? supabase.from("attendance").select("student_id, status, marked_at").eq("section_id", section.id).eq("date", date)
      : Promise.resolve({ data: [] as { student_id: string; status: string; marked_at: string | null }[] }),
    supabase.from("timetable_slots")
      .select("id, periods!inner(name, starts_at, ends_at, sort, timing_profiles!inner(is_active)), subjects(name), sections(name, classes(name))")
      .eq("teacher_id", me.id).eq("weekday", weekday).eq("periods.timing_profiles.is_active", true),
  ]);

  const ask = await myTimetableAsk(supabase, me.id);
  // Published date sheets for my sections, so a sheet the office puts
  // out shows in the teacher app at once (same rule as parents).
  const mySectionIds = sections.map((x) => x.id);
  const myClassIds = [...new Set(sections.map((x) => x.classId))];
  const [sheetPapersRes, sheetPublishRes] = await Promise.all([
    myClassIds.length
      ? supabase.from("exam_papers").select("exam_id, class_id, section_id, subject_id, paper_date, starts_at, syllabus, subjects(name), exams(name, status)")
          .in("class_id", myClassIds).gte("paper_date", todayPK()).order("paper_date")
      : Promise.resolve({ data: [], error: null }),
    mySectionIds.length
      ? supabase.from("exam_sections").select("exam_id, section_id, date_sheet_published_at").in("section_id", mySectionIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  type SheetPaper = { exam_id: string; class_id: string; section_id: string | null; subject_id: string; paper_date: string; starts_at: string | null; syllabus: string | null; subjects: { name: string }; exams: { name: string; status: string } };
  const sheetPapers = (sheetPapersRes.error ? [] : (sheetPapersRes.data ?? [])) as unknown as SheetPaper[];
  const sheetPublished = new Set(((sheetPublishRes.error ? [] : sheetPublishRes.data ?? []) as { exam_id: string; section_id: string; date_sheet_published_at: string | null }[])
    .filter((r) => r.date_sheet_published_at).map((r) => `${r.exam_id}:${r.section_id}`));
  const mySheets = sections.flatMap((sec) =>
    [...new Set(sheetPapers.map((x) => x.exam_id))].flatMap((examId) =>
      effectivePapers(sheetPapers.filter((x) => x.exam_id === examId), sec.id, sec.classId)
        .filter((x) => sheetPublished.has(`${examId}:${sec.id}`) || (sheetPublishRes.error && x.exams.status !== "draft"))
        .map((x) => ({ ...x, sectionLabel: sec.label })),
    ),
  ).sort((a, b) => a.paper_date.localeCompare(b.paper_date)).slice(0, 12);
  const { data: subFor } = await supabase.from("substitutions")
    .select("id, absent_teacher_id, timetable_slots(periods(name, starts_at, sort), subjects(name), sections(name, classes(name)))")
    .eq("substitute_id", me.id).eq("date", date);
  type Sub = { id: string; timetable_slots: { periods: { name: string; starts_at: string; sort: number }; subjects: { name: string } | null; sections: { name: string; classes: { name: string } } | null } | null };
  const subs = ((subFor ?? []) as unknown as Sub[]).filter((x) => x.timetable_slots).sort((a, b) => a.timetable_slots!.periods.sort - b.timetable_slots!.periods.sort);
  const mark = new Map((marks ?? []).map((m) => [m.student_id, m.status as string]));
  const already = (marks ?? []).length > 0;
  const isToday = date === todayPK();
  const longDate = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const savedAt = (marks ?? []).map((m) => m.marked_at).filter(Boolean).sort().pop();
  const savedTime = savedAt ? new Date(savedAt).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Karachi" }) : "";
  const counts = { present: 0, absent: 0, late: 0, leave: 0 } as Record<string, number>;
  for (const s of students ?? []) counts[mark.get(s.id) ?? "present"]++;

  type Slot = { id: string; periods: { name: string; starts_at: string; ends_at: string; sort: number }; subjects: { name: string } | null; sections: { name: string; classes: { name: string } } | null };
  const today = ((slots ?? []) as unknown as Slot[]).sort((a, b) => a.periods.sort - b.periods.sort);

  return (
    <>
      {me.role === "teacher" && <TodayStrip me={me} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">Assalam-o-Alaikum, {me.full_name.split(" ")[0]}</h1>
          <p className="muted text-base">{shortDate(date)} · {today.length} periods today</p>
        </div>
        <form className="flex items-end gap-2">
          {section && <input type="hidden" name="section" value={section.id} />}
          <label className="field">Date<input className="input" type="date" name="date" defaultValue={date} max={todayPK()} /></label>
          <button className="btn-ghost" type="submit">Go</button>
        </form>
      </div>

      {/* Prinqo AI: today's tasks first, then attendance. English only, solid colours. */}
      <section className="rounded-[18px] border border-[#e3e7f2] bg-white p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-[20px] font-black">Today&apos;s 3 tasks</h2>
          <span className="rounded-full bg-[#2563EB] px-3 py-1 text-[12px] font-black tracking-wide text-white">PRINQO AI</span>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex min-h-[56px] items-center gap-3 rounded-[16px] border-2 border-[#e5e7eb] bg-white px-3 py-2 text-[16px] font-extrabold" style={{ borderLeft: `6px solid ${already ? "#178a4c" : "#8F0709"}` }}>
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-[16px] font-black text-white" style={{ background: already ? "#16A34A" : "#2563EB" }}>{already ? "✓" : "1"}</span>
            <span className="min-w-0 flex-1">
              <span className="block">{section ? `${section.label} attendance ${already ? "is submitted" : "— mark it now"}` : "Mark attendance"}</span>
              <span className="muted block text-[14px]">{section ? `${(students ?? []).length} students · ${counts.present} present, ${counts.absent} absent${already && savedTime && isToday ? ` · submitted at ${savedTime}` : ""}` : "No class assigned yet"}</span>
            </span>
            <span className="flex-none rounded-full bg-[#2563EB] px-4 py-2 text-[14px] font-black text-white">{already ? "Done" : "Mark attendance"}</span>
          </div>
          <div className="flex min-h-[56px] items-center gap-3 rounded-[16px] border-2 border-[#e5e7eb] bg-white px-3 py-2 text-[16px] font-extrabold" style={{ borderLeft: "6px solid #F97316" }}>
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-[16px] font-black text-white" style={{ background: "#F97316" }}>2</span>
            <span className="min-w-0 flex-1">
              <span className="block">{subs.length > 0 ? `${subs.length} extra period${subs.length === 1 ? "" : "s"} today · substitute` : "No extra period today"}</span>
              <span className="muted block text-[14px]">{subs.length > 0 ? subs.map((x) => `${x.timetable_slots!.periods.name} ${time(x.timetable_slots!.periods.starts_at)}${x.timetable_slots!.sections ? ` · ${x.timetable_slots!.sections.classes.name} ${x.timetable_slots!.sections.name}` : ""}`).join(" · ") : "You have not been given an absent teacher's class"}</span>
            </span>
            <span className="flex-none rounded-full bg-[#2563EB] px-4 py-2 text-[14px] font-black text-white">{subs.length > 0 ? "View" : "OK"}</span>
          </div>
          <div className="flex min-h-[56px] items-center gap-3 rounded-[16px] border-2 border-[#e5e7eb] bg-white px-3 py-2 text-[16px] font-extrabold" style={{ borderLeft: "6px solid #0284C7" }}>
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-[16px] font-black text-white" style={{ background: "#0284C7" }}>3</span>
            <span className="min-w-0 flex-1">
              <span className="block">{today.length > 0 ? `${today.length} period${today.length === 1 ? "" : "s"} to teach today` : "No periods on your timetable today"}</span>
              <span className="muted block text-[14px]">{today.length > 0 ? `First period ${time(today[0].periods.starts_at)}${today[0].sections ? ` · ${today[0].sections.classes.name}-${today[0].sections.name}` : ""}${today[0].subjects?.name ? ` · ${today[0].subjects.name}` : ""}` : "Use the time for homework and marks"}{ask?.status === "pending" ? " · Timetable request reply pending" : ""}</span>
            </span>
            <span className="flex-none rounded-full bg-[#2563EB] px-4 py-2 text-[14px] font-black text-white">{today.length > 0 ? "View periods" : "OK"}</span>
          </div>
        </div>
      </section>

      {mySheets.length > 0 && (
        <section className="rounded-[18px] border-2 border-[#7C3AED] bg-[#F5F3FF] p-4">
          <h2 className="text-[20px] font-black">Date sheet — my classes</h2>
          <div className="mt-2 flex flex-col gap-1.5">
            {mySheets.map((x, i) => (
              <div key={i} className="flex flex-wrap justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[15px] font-bold">
                <span>{x.sectionLabel} · {x.exams.name}</span>
                <span>{shortDate(x.paper_date)} · {x.subjects.name}{x.syllabus ? ` · Syllabus: ${x.syllabus}` : ""}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <AttendanceTabs current="mark" />
      {me.role === "teacher" && <GetStarted role="teacher" />}
      {(today.length > 0 || subs.length > 0) && (
        <section className="rounded-[18px] border border-[#e3e7f2] bg-white p-4">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-[17px] font-black">Today&apos;s periods</h2>
            <Link href="/teacher/timetable" className="text-[13px] font-extrabold text-[#0369a1]">Full week →</Link>
          </div>
          {today.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 border-b border-[#eef1f7] py-2.5 text-[13.5px]">
              <span><b>{t.periods.name}</b> · {time(t.periods.starts_at)}–{time(t.periods.ends_at)}<span className="muted block text-[14px]">{t.sections ? `${t.sections.classes.name}-${t.sections.name}` : ""}{t.subjects?.name ? ` · ${t.subjects.name}` : ""}</span></span>
            </div>
          ))}
          {subs.map((x) => { const t = x.timetable_slots!; return (
            <div key={x.id} className="flex items-center justify-between gap-2 border-b border-[#eef1f7] py-2.5 text-[13.5px] last:border-0">
              <span><b>{t.periods.name}</b> · {time(t.periods.starts_at)}<span className="muted block text-[14px]">{t.sections ? `${t.sections.classes.name} ${t.sections.name}` : ""}{t.subjects?.name ? ` · ${t.subjects.name}` : ""}</span></span>
              <span className="flex-none rounded-full bg-[#fdecec] px-2.5 py-1 text-[11.5px] font-black text-[#b4232a]">Extra period</span>
            </div>
          ); })}
        </section>
      )}

      {ask?.status === "pending" && <TimetableAsk ack={ask} compact />}
      {subs.length > 0 && (
        <section className="card" style={{ borderColor: "var(--orange)", background: "var(--orange-soft)" }}>
          <h2 className="h2">Extra periods {date === todayPK() ? "today" : `on ${shortDate(date)}`} · substitution</h2>
          {subs.map((x) => { const t = x.timetable_slots!; return (
            <div key={x.id} className="flex justify-between gap-2 font-extrabold"><span>{t.periods.name} · {time(t.periods.starts_at)}</span><span>{t.sections ? `${t.sections.classes.name} ${t.sections.name}` : ""} · {t.subjects?.name ?? ""}</span></div>
          ); })}
        </section>
      )}
      {sections.length === 0 ? (
        <div className="card"><p className="muted">You aren&apos;t assigned to any section yet. Ask the principal to add you as a class or subject teacher.</p></div>
      ) : (
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
          <section className="card flex-[2]">
            <SectionPicker sections={sections} current={section!.id} base="/teacher" extra={`&date=${date}`} />
            {/* which day, in big letters: an old date is easy to miss in the small date box */}
            <div className="rounded-2xl border-2 p-3" style={isToday ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" } : { borderColor: "var(--orange)", background: "var(--orange-soft)" }}>
              <div className="eyebrow">{isToday ? "Attendance for today" : "Old date · not today"}</div>
              <div className="text-xl font-black">{longDate}</div>
              {!isToday && <Link href={`/teacher?section=${section!.id}`} className="text-sm font-extrabold underline">Go back to today</Link>}
            </div>
            {/* saved or not: everyone is shown as present before saving, so say clearly that nothing is saved yet */}
            {already
              ? <div className="notice-ok">Submitted{savedTime && isToday ? ` at ${savedTime}` : ""}. You can still change it and press Update.</div>
              : <div className="notice-bad"><b>Not submitted yet.</b> Everyone shows as present, but nothing is saved until you press <b>Submit attendance</b> at the bottom.</div>}
            <h2 className="h2 text-2xl">Mark attendance · {section!.label}</h2>
            {sp.saved && <div className="notice-ok">Saved.{Number(sp.alerts) > 0 ? ` A message is going to the parents of ${sp.alerts} absent student${sp.alerts === "1" ? "" : "s"}.` : ""}</div>}
            {sp.error && <div className="notice-bad">{sp.error}</div>}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Count n={counts.present} label="Present" bg="#16A34A" ink="#ffffff" />
              <Count n={counts.absent} label="Absent" bg="#DC2626" ink="#ffffff" />
              <Count n={counts.late} label="Late" bg="#F97316" ink="#ffffff" />
              <Count n={counts.leave} label="On leave" bg="#7C3AED" ink="#ffffff" />
            </div>
            <form action={saveAttendance} className="flex flex-col gap-2" data-guide="t-attendance">
              <input type="hidden" name="section_id" value={section!.id} />
              <input type="hidden" name="date" value={date} />
              {(students ?? []).map((s) => {
                const cur = mark.get(s.id) ?? "present";
                return (
                  <fieldset key={s.id} className="row-box">
                    <legend className="sr-only">{s.full_name}</legend>
                    <input type="hidden" name="student_id" value={s.id} />
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-black" style={{ background: "var(--blue-soft)", color: "var(--blue-ink)" }}>
                      {s.full_name.split(" ").map((w: string) => w[0]).slice(0, 2).join("")}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-extrabold">{s.full_name}</div>
                      <div className="muted text-xs">Roll {s.roll_no}</div>
                    </div>
                    <div className="flex gap-1.5">
                      {STATUS.map((o) => (
                        <label key={o.v} className={`seg ${o.k}`} title={o.name}>
                          <input type="radio" name={`status_${s.id}`} value={o.v} defaultChecked={cur === o.v} aria-label={`${s.full_name}: ${o.name}`} />
                          <span>{o.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
              <div className="sticky bottom-20 z-10 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 bg-white p-3 lg:bottom-3" style={{ borderColor: already ? "var(--line)" : "var(--red)" }}>
                <span className="muted">Everyone starts as present. Tap only the ones who aren&apos;t.</span>
                <div className="flex gap-2">
                  <button className="btn-ghost" type="reset">Undo changes</button>
                  <button className="btn" type="submit">{already ? "Update attendance" : `Submit attendance · ${(students ?? []).length}`}</button>
                </div>
              </div>
            </form>
          </section>

          <section className="card flex-1" style={{ borderTop: "6px solid #F97316" }}>
            <h2 className="h2">Good to know</h2>
            <div className="mt-2 flex items-center gap-2 text-[15px] font-extrabold"><Icon.flame /> Mark each class in the first 10 minutes of period 1.</div>
            <Link href="/teacher/timetable" className="mt-3 inline-block rounded-full bg-[#2563EB] px-4 py-2 text-[14px] font-black text-white">Full week timetable</Link>
          </section>
        </div>
      )}
    </>
  );
}

function Count({ n, label, bg, ink }: { n: number; label: string; bg: string; ink: string }) {
  return (
    <div className="rounded-2xl p-3 text-center" style={{ background: bg, color: ink }}>
      <div className="text-[32px] leading-9 font-black tabular-nums">{n}</div>
      <div className="text-[13px] font-black uppercase tracking-wide">{label}</div>
    </div>
  );
}
