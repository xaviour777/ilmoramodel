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
      {me.role === "teacher" && <GetStarted role="teacher" />}
      <AttendanceTabs current="mark" />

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
              <Count n={counts.present} label="Present" bg="var(--green-soft)" ink="var(--green-ink)" />
              <Count n={counts.absent} label="Absent" bg="var(--red-soft)" ink="var(--red-ink)" />
              <Count n={counts.late} label="Late" bg="var(--orange-soft)" ink="var(--orange-ink)" />
              <Count n={counts.leave} label="On leave" bg="var(--purple-soft)" ink="var(--purple-ink)" />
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

          <section className="card flex-1">
            <div className="flex items-center justify-between gap-2"><h2 className="h2">Today&apos;s periods</h2><Link href="/teacher/timetable" className="text-sm font-extrabold">Full week</Link></div>
            {today.length === 0 && <p className="muted">No periods on the timetable for you today.</p>}
            {today.map((t) => (
              <div key={t.id} className="row-box">
                <b className="w-12 text-sm tabular-nums">{time(t.periods.starts_at)}</b>
                <div className="flex-1">
                  <div className="font-extrabold">{t.sections ? `${t.sections.classes.name}-${t.sections.name}` : ""} {t.subjects?.name}</div>
                  <div className="muted text-xs">{t.periods.name} · until {time(t.periods.ends_at)}</div>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 muted"><Icon.flame /> Mark each class in the first 10 minutes of period 1.</div>
          </section>
        </div>
      )}
    </>
  );
}

function Count({ n, label, bg, ink }: { n: number; label: string; bg: string; ink: string }) {
  return (
    <div className="rounded-2xl p-3 text-center" style={{ background: bg, color: ink }}>
      <div className="text-2xl font-black tabular-nums">{n}</div>
      <div className="text-xs font-extrabold uppercase tracking-wide">{label}</div>
    </div>
  );
}
