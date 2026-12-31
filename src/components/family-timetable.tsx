import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pct, shortDate, time, todayPK } from "@/lib/format";
import { publishedWeek, weekdayOf } from "@/lib/timetable";
import { WeekGrid } from "@/components/week-grid";
import { FamilyExams } from "@/components/family-exams";

type Kid = { id: string; full_name: string; section_id: string | null; sections: { name: string; class_id: string; classes: { name: string } } | null };

// Parent and student: the published class timetable (today first, whole
// week below) and under it the published date sheet with syllabus.
export async function FamilyTimetable({ kids, mine = false }: { kids: Kid[]; mine?: boolean }) {
  const supabase = await createClient();
  const dayNo = weekdayOf(todayPK());
  if (!kids.length) return <p className="muted">No children linked to this account yet.</p>;
  const weeks = await Promise.all(kids.map(async (k) => (k.section_id ? publishedWeek(supabase, k.section_id) : null)));
  // School calendar (holidays/events) and syllabus chapter progress for each child's class.
  // Both stay empty until the principal adds them; a missing chapters table (SQL
  // 20261231000004 not run yet) simply shows nothing.
  const today = todayPK();
  const [{ data: days }, { data: chapters }] = await Promise.all([
    supabase.from("holidays").select("id, title, starts_on, ends_on, kind, note").gte("ends_on", today).order("starts_on").limit(12),
    supabase.from("syllabus_chapters").select("class_id, status, subjects(name)").limit(2000),
  ]);
  const closedToday = (days ?? []).find((d) => d.kind !== "event" && d.starts_on <= today && d.ends_on >= today);
  return (
    <div className="flex flex-col gap-5">
      {kids.map((k, i) => {
        const week = weeks[i];
        const todays = (week?.cells ?? []).filter((c) => c.weekday === dayNo).sort((a, b) => a.sort - b.sort);
        return (
          <section key={k.id} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h2">{mine ? "My timetable" : `${k.full_name} timetable`}{k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}</h2>
              {k.section_id && <Link href={`/print/timetable?section=${k.section_id}`} target="_blank" className="btn-ghost min-h-10 px-3 text-sm">Print timetable</Link>}
            </div>
            {!week || week.cells.length === 0 ? (
              <p className="muted">The school has not published the timetable yet. It shows here as soon as the principal confirms it.</p>
            ) : (
              <>
                <b>{dayNo <= 6 ? "Today" : "Monday"}</b>
                <div className="flex flex-col gap-1.5">
                  {(dayNo <= 6 ? todays : week.cells.filter((c) => c.weekday === 1).sort((a, b) => a.sort - b.sort)).map((c) => (
                    <div key={c.sort} className="flex items-center gap-3 rounded-xl bg-[#F0FDF9] p-2.5 text-sm font-bold text-[#14213D]">
                      <span className="tabular-nums font-black">{time(c.starts_at)} to {time(c.ends_at)}</span>
                      <span className="flex-1">{c.subject}</span>
                      <span className="text-xs font-bold text-[#475569]">{c.teacher ?? ""}</span>
                    </div>
                  ))}
                  {dayNo <= 6 && todays.length === 0 && <p className="muted">No classes today.</p>}
                </div>
                <details>
                  <summary className="cursor-pointer font-extrabold">Whole week</summary>
                  <div className="mt-2"><WeekGrid cells={week.cells} today={dayNo} /></div>
                </details>
              </>
            )}
          </section>
        );
      })}
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
        <h2 className="h2">School calendar</h2>
        {closedToday && <p className="font-extrabold text-[#B91C1C]">School is closed today: {closedToday.title}. No classes and no attendance today.</p>}
        {(days ?? []).length === 0 && <p className="muted">No holidays or events planned yet.</p>}
        {(days ?? []).map((d) => (
          <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFC] p-2.5 text-sm font-bold text-[#14213D]">
            <span>{d.title}{d.note ? ` · ${d.note}` : ""}</span>
            <span className="text-xs font-extrabold text-[#475569]">
              {shortDate(d.starts_on)}{d.ends_on !== d.starts_on ? ` to ${shortDate(d.ends_on)}` : ""} · {d.kind === "event" ? "Event, school open" : "School closed"}
            </span>
          </div>
        ))}
      </section>
      {kids.map((k) => {
        const classId = k.sections?.class_id;
        const rows = ((chapters ?? []) as unknown as { class_id: string; status: string; subjects: { name: string } | null }[])
          .filter((c) => classId && c.class_id === classId);
        if (!rows.length) return null;
        const bySubject = [...new Map(rows.map((c) => [c.subjects?.name ?? "Subject", rows.filter((x) => (x.subjects?.name ?? "Subject") === (c.subjects?.name ?? "Subject"))])).entries()];
        return (
          <section key={k.id} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#7C3AED] shadow-sm">
            <h2 className="h2">{mine ? "My syllabus" : `${k.full_name} syllabus`}</h2>
            {bySubject.map(([name, list]) => {
              const done = list.filter((c) => c.status === "done").length;
              return (
                <div key={name} className="flex flex-wrap items-center gap-3 text-sm font-bold text-[#14213D]">
                  <span className="min-w-[140px] font-extrabold">{name}</span>
                  <span className="h-3 min-w-[120px] flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                    <span className="block h-full rounded-full bg-[#16A34A]" style={{ width: `${Math.round((done / list.length) * 100)}%` }} />
                  </span>
                  <span>{pct(done / list.length)} · {done} of {list.length} chapters done</span>
                </div>
              );
            })}
          </section>
        );
      })}
      <h2 className="h2">Date sheet</h2>
      <FamilyExams kids={kids} />
    </div>
  );
}
