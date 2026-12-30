import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { time, todayPK } from "@/lib/format";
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
      <h2 className="h2">Date sheet</h2>
      <FamilyExams kids={kids} />
    </div>
  );
}
