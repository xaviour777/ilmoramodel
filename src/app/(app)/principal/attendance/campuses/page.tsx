import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct, shortDate, todayPK } from "@/lib/format";
import { LiveRefresh } from "@/components/live-refresh";
import { PageHead } from "@/components/ilm";
import { switchCampus } from "@/app/(app)/mode-actions";

type Row = { campus_id: string; campus_name: string; students: number; sections: number; sections_marked: number; marked: number; present: number; absent: number; late: number; on_leave: number; week_marked: number; week_present: number };
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Director: every campus's attendance for one day on one screen, with how many classes are still not marked.
export default async function AllCampusesAttendance({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const me = await requireRole("principal", "owner");
  if (!me.is_owner) redirect("/principal/attendance");
  const sp = await searchParams;
  const today = todayPK();
  const day = isDate(sp.date) && sp.date! <= today ? sp.date! : today;
  const prev = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10);
  const next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("owner_attendance_day", { p_date: day });
  const rows = (data ?? []) as Row[];
  const sum = (f: (r: Row) => number) => rows.reduce((t, r) => t + Number(f(r)), 0);
  const marked = sum((r) => r.marked), present = sum((r) => r.present);
  const tone = (v: number | null) => v == null ? undefined : v >= 0.9 ? "#15803d" : v >= 0.8 ? "#b45309" : "#b91c1c";

  return (
    <>
      <PageHead kick="Daily" title="Attendance · all campuses" sub={`${shortDate(day)}${day === today ? " (today)" : ""}. Each campus: how many came, how many are absent, and which classes have not marked yet.`}>
        <LiveRefresh tables={["attendance"]} />
        <Link href="/principal/attendance" className="btn-ghost">This campus</Link>
      </PageHead>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/principal/attendance/campuses?date=${prev}`} className="pill pill-gray">‹ {shortDate(prev)}</Link>
        {day !== today && <Link href="/principal/attendance/campuses" className="pill pill-blue">Today</Link>}
        {day < today && <Link href={`/principal/attendance/campuses?date=${next}`} className="pill pill-gray">{shortDate(next)} ›</Link>}
      </div>
      {error && <div className="notice-bad">{error.message}</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="tile"><span className="muted">Present</span><b style={{ color: tone(marked ? present / marked : null) }}>{marked ? pct(present / marked) : "—"}</b><span className="muted text-xs">{present} of {marked} marked</span></div>
        <div className="tile"><span className="muted">Absent</span><b>{sum((r) => r.absent)}</b><span className="muted text-xs">{sum((r) => r.on_leave)} on leave · {sum((r) => r.late)} late</span></div>
        <div className="tile"><span className="muted">Classes marked</span><b>{sum((r) => r.sections_marked)} / {sum((r) => r.sections)}</b><span className="muted text-xs">classes with children</span></div>
        <div className="tile"><span className="muted">Students</span><b>{sum((r) => r.students)}</b><span className="muted text-xs">{sum((r) => r.students) - marked > 0 ? `${sum((r) => r.students) - marked} not marked yet` : "all marked"}</span></div>
      </div>

      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Campus</th><th className="text-right">Present</th><th className="text-right">Absent</th><th className="text-right">Leave</th><th className="text-right">Classes marked</th><th className="text-right">Last 7 days</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const rate = r.marked ? r.present / r.marked : null;
                const week = r.week_marked ? r.week_present / r.week_marked : null;
                const left = r.sections - r.sections_marked;
                return (
                  <tr key={r.campus_id}>
                    <td className="font-black">{r.campus_name}<div className="muted text-xs font-normal">{r.students} students</div></td>
                    <td className="text-right font-black tabular-nums" style={{ color: tone(rate) }}>{rate == null ? "—" : `${pct(rate)} · ${r.present}`}</td>
                    <td className="text-right tabular-nums">{r.absent}</td>
                    <td className="text-right tabular-nums">{r.on_leave}</td>
                    <td className="text-right tabular-nums">{r.sections_marked} / {r.sections}{left > 0 && <div className="text-xs font-bold" style={{ color: "var(--red-ink)" }}>{left} not marked</div>}</td>
                    <td className="text-right tabular-nums" style={{ color: tone(week) }}>{week == null ? "—" : pct(week)}</td>
                    <td className="text-right">
                      {me.combined && r.campus_id !== me.campus_id
                        ? <form action={switchCampus}><input type="hidden" name="campus" value={r.campus_id} /><button className="btn-ghost min-h-[48px] px-3 text-sm" type="submit">Open</button></form>
                        : r.campus_id === me.campus_id ? <Link href="/principal/attendance" className="btn-ghost min-h-[48px] px-3 text-sm">Open</Link> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && !error && <p className="muted">No campuses found.</p>}
        <p className="muted text-xs">Open switches you to that campus. Present counts late arrivals too.</p>
      </section>
    </>
  );
}
