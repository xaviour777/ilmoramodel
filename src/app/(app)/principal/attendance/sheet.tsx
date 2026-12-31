import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { shortDate, todayPK } from "@/lib/format";
import { mobilePK } from "@/lib/messages";
import { saveDayAttendance, whatsappAbsentDay } from "./actions";

// Monthly Attendance Sheet, exactly as approved:
// Class -> Section -> Month -> Year. Roll, Reg No, Student, 1-31 P/A/L, totals, %.
// NO phone number on the sheet or print. Click any date to mark/edit that day.
export type SheetSearch = { class?: string; section?: string; month?: string; year?: string; day?: string; report?: string; saved?: string; error?: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LETTER: Record<string, string> = { present: "P", late: "P", absent: "A", leave: "L" };
const COLOR: Record<string, string> = { P: "#16A34A", A: "#DC2626", L: "#D97706" };

export async function AttendanceSheet({ sp }: { sp: SheetSearch }) {
  const supabase = await createClient();
  const today = todayPK();
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : Number(today.slice(0, 4));
  const month = Math.min(12, Math.max(1, Number(sp.month) || Number(today.slice(5, 7))));
  const mm = String(month).padStart(2, "0");
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = `${year}-${mm}-01`;
  const last = `${year}-${mm}-${String(daysInMonth).padStart(2, "0")}`;

  const [{ data: classes }, { data: sections }] = await Promise.all([
    supabase.from("classes").select("id, name, program, sort").order("sort").order("name"),
    supabase.from("sections").select("id, name, class_id, class_teacher_id, profiles!sections_class_teacher_id_fkey(full_name)"),
  ]);
  type Cls = { id: string; name: string; program: string | null; sort: number };
  type Sec = { id: string; name: string; class_id: string; profiles: { full_name: string } | null };
  const cls = (classes ?? []) as Cls[];
  const secs = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.name.localeCompare(b.name));
  const chosenClass = cls.find((c) => c.id === sp.class) ?? cls.find((c) => secs.some((s) => s.class_id === c.id)) ?? cls[0];
  const classSecs = chosenClass ? secs.filter((s) => s.class_id === chosenClass.id) : [];
  const chosenSec = classSecs.find((s) => s.id === sp.section) ?? classSecs[0];

  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day >= first && sp.day <= last
    ? sp.day
    : today >= first && today <= last ? today : "";
  const q = (o: Partial<SheetSearch>) => "/principal/attendance?" + new URLSearchParams(
    Object.entries({ class: chosenClass?.id, section: chosenSec?.id, month: mm, year: String(year), ...o }).filter(([, v]) => v) as [string, string][]);

  type Kid = { id: string; full_name: string; father_name: string | null; roll_no: string | null; admission_no: string | null; family_id: string };
  const kids: Kid[] = chosenSec ? ((await supabase.from("students")
    .select("id, full_name, father_name, roll_no, admission_no, family_id")
    .eq("section_id", chosenSec.id).eq("status", "enrolled").order("roll_no").order("full_name")).data ?? []) as Kid[] : [];
  const [{ data: att }, { data: hols }] = chosenSec ? await Promise.all([
    supabase.from("attendance").select("student_id, date, status").eq("section_id", chosenSec.id).gte("date", first).lte("date", last),
    supabase.from("holidays").select("title, starts_on, ends_on").lte("starts_on", last).gte("ends_on", first),
  ]) : [{ data: [] }, { data: [] }];
  const mark = new Map((att ?? []).map((a) => [`${a.student_id}|${a.date}`, a.status]));
  const holiday = new Set<string>();
  for (const h of hols ?? []) for (let d = h.starts_on; d <= h.ends_on; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) holiday.add(d);
  const dates = Array.from({ length: daysInMonth }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, "0")}`);
  const totals = (id: string) => {
    let p = 0, a = 0, l = 0;
    for (const d of dates) { const s = mark.get(`${id}|${d}`); if (s === "present" || s === "late") p++; else if (s === "absent") a++; else if (s === "leave") l++; }
    return { p, a, l, pct: p + a + l ? Math.round((p / (p + a + l)) * 100) : null };
  };
  const absentKids = day ? kids.filter((k) => mark.get(`${k.id}|${day}`) === "absent") : [];

  let reportRows: { name: string; status: string }[] = [];
  if (sp.report && day && absentKids.length) {
    const famIds = [...new Set(absentKids.map((s) => s.family_id))];
    const [{ data: fams }, { data: msgs }] = await Promise.all([
      supabase.from("families").select("id, phone, reminder_phone").in("id", famIds),
      supabase.from("messages").select("family_id, status, error, created_at").eq("kind", "absent").in("family_id", famIds)
        .like("dedupe_key", `absent:f:%:${day}%`).order("created_at", { ascending: false }),
    ]);
    const famById = new Map((fams ?? []).map((f) => [f.id, f]));
    const msgByFam = new Map<string, { status: string; error: string | null }>();
    for (const m of msgs ?? []) if (!msgByFam.has(m.family_id)) msgByFam.set(m.family_id, m);
    reportRows = absentKids.map((s) => {
      const fam = famById.get(s.family_id);
      const phone = mobilePK(fam?.reminder_phone ?? fam?.phone);
      const m = msgByFam.get(s.family_id);
      return { name: s.full_name, status: !phone ? "No WhatsApp number" : m?.status === "sent" ? "Sent" : m?.status === "failed" ? `Failed${m.error ? `: ${m.error}` : ""}` : m ? "Queued" : "Not sent yet" };
    });
  }

  const sel = "input w-full font-bold";
  return (
    <section className="card">
      <h2 className="h2">Attendance Sheet</h2>
      <p className="muted text-[14px]">Choose class and section. Click any date number to mark or correct that day.</p>
      {sp.error && <div className="notice-err mt-2">{sp.error}</div>}
      {sp.saved === "day" && <div className="notice-ok mt-2">Attendance saved. Month totals are updated.</div>}

      <form method="get" action="/principal/attendance" className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label className="field">Class
          <select name="class" defaultValue={chosenClass?.id} className={sel}>
            {cls.map((c) => <option key={c.id} value={c.id}>{c.name}{c.program ? ` ${c.program}` : ""}</option>)}
          </select></label>
        <label className="field">Section
          <select name="section" defaultValue={chosenSec?.id} className={sel}>
            {classSecs.map((s) => <option key={s.id} value={s.id}>{chosenClass?.name}-{s.name}</option>)}
          </select></label>
        <label className="field">Month
          <select name="month" defaultValue={mm} className={sel}>
            {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
          </select></label>
        <label className="field">Year
          <select name="year" defaultValue={String(year)} className={sel}>
            {[year - 1, year, year + 1].filter((y, i, a) => a.indexOf(y) === i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select></label>
        <button className="btn self-end" type="submit">Show sheet</button>
      </form>

      {!chosenSec ? <p className="muted mt-3">No section in this class yet.</p> : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <b className="text-[17px]">{chosenClass?.name}-{chosenSec.name} · {MONTHS[month - 1]} {year}</b>
            <span className="muted text-[13px]">Strength {kids.length}{chosenSec.profiles?.full_name ? ` · Teacher ${chosenSec.profiles.full_name}` : ""}</span>
            <span className="ml-auto flex flex-wrap gap-2">
              <Link href={q({ month: today.slice(5, 7), year: today.slice(0, 4), day: today })} className="btn" style={{ background: "#16A34A" }}>Mark today attendance</Link>
              <a href={`/print/attendance-sheet?section=${chosenSec.id}&month=${mm}&year=${year}`} target="_blank" rel="noreferrer" className="btn" style={{ background: "#2563EB" }}>Print attendance sheet</a>
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="bg-[#14213D] text-white">
                  <th className="p-2 text-left">Roll</th><th className="p-2 text-left">Reg No</th><th className="p-2 text-left">Student</th>
                  {dates.map((d) => {
                    const sun = new Date(d + "T00:00:00Z").getUTCDay() === 0;
                    return (
                      <th key={d} className="p-0 text-center" style={{ background: d === day ? "#16A34A" : sun || holiday.has(d) ? "#475569" : undefined }}>
                        <Link href={q({ day: d })} className="block px-1 py-2 font-black text-white" title={`${shortDate(d)} — click to mark/edit`}>
                          {Number(d.slice(8))}
                        </Link>
                      </th>
                    );
                  })}
                  <th className="p-2">P</th><th className="p-2">A</th><th className="p-2">L</th><th className="p-2">%</th>
                </tr>
              </thead>
              <tbody>
                {kids.map((k) => {
                  const t = totals(k.id);
                  return (
                    <tr key={k.id} className="border-b border-[#E5E7EB]">
                      <td className="p-2 font-bold">{k.roll_no ?? "—"}</td>
                      <td className="p-2 whitespace-nowrap">{k.admission_no ?? "—"}</td>
                      <td className="p-2 whitespace-nowrap"><b>{k.full_name}</b></td>
                      {dates.map((d) => {
                        const s = mark.get(`${k.id}|${d}`);
                        const letter = s ? LETTER[s] : "";
                        const sun = new Date(d + "T00:00:00Z").getUTCDay() === 0;
                        return <td key={d} className="p-1 text-center font-black" style={{ color: letter ? COLOR[letter] : undefined, background: d === day ? "#ECFDF5" : sun || holiday.has(d) ? "#F1F5F9" : undefined }}>{letter || "—"}</td>;
                      })}
                      <td className="p-2 text-center font-black">{t.p}</td>
                      <td className="p-2 text-center font-black">{t.a}</td>
                      <td className="p-2 text-center font-black">{t.l}</td>
                      <td className="p-2 text-center font-black">{t.pct == null ? "—" : `${t.pct}%`}</td>
                    </tr>
                  );
                })}
                {kids.length === 0 && <tr><td colSpan={dates.length + 7} className="muted p-3">No students in this section yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="muted mt-2 text-[12px]">P = Present · A = Absent · L = Leave. Grey dates are Sundays/holidays. No phone number on this sheet or print.</p>

          {day && (
            <div className="mt-4 rounded-2xl border-2 border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <h3 className="text-[18px] font-black">
                {day === today ? "Mark today" : "Mark / correct this day"} — {shortDate(day)} · {chosenClass?.name}-{chosenSec.name}
              </h3>
              {day > today ? <p className="muted text-[14px]">This date is in the future. Attendance cannot be marked yet.</p> : (
                <>
                  <form action={saveDayAttendance}>
                    <input type="hidden" name="class_id" value={chosenClass?.id} />
                    <input type="hidden" name="section_id" value={chosenSec.id} />
                    <input type="hidden" name="date" value={day} />
                    <div className="mt-2 flex flex-col">
                      {kids.map((k) => (
                        <div key={k.id} className="flex flex-wrap items-center gap-2 border-b border-[#DCFCE7] py-2">
                          <span className="w-10 text-[13px] font-bold text-[#64748B]">{k.roll_no ?? "—"}</span>
                          <span className="w-24 text-[13px] text-[#64748B]">{k.admission_no ?? "—"}</span>
                          <b className="min-w-[140px] flex-1 text-[15px]">{k.full_name}</b>
                          <input type="hidden" name="student_id" value={k.id} />
                          <select name={`status_${k.id}`} defaultValue={mark.get(`${k.id}|${day}`) ?? "present"} className="input w-auto font-bold" aria-label={`Attendance for ${k.full_name} on ${day}`}>
                            <option value="present">P · Present</option>
                            <option value="absent">A · Absent</option>
                            <option value="leave">L · Leave</option>
                            <option value="late">Late</option>
                            <option value="">— Not marked</option>
                          </select>
                        </div>
                      ))}
                    </div>
                    {kids.length > 0 && <button className="btn mt-3" type="submit">Save {shortDate(day)} attendance</button>}
                  </form>
                  <form action={whatsappAbsentDay} className="mt-3">
                    <input type="hidden" name="class_id" value={chosenClass?.id} />
                    <input type="hidden" name="section_id" value={chosenSec.id} />
                    <input type="hidden" name="date" value={day} />
                    <button className="btn" style={{ background: "#047857" }} type="submit">
                      WhatsApp absent parents ({absentKids.length} absent on {shortDate(day)})
                    </button>
                  </form>
                  {sp.report && (
                    <div className="mt-3 rounded-xl bg-white p-4">
                      <h4 className="text-[16px] font-black">Absent WhatsApp report · {shortDate(day)}</h4>
                      <p className="text-[14px]">Absent students: <b>{absentKids.length}</b> · Sent: <b className="text-[#16A34A]">{reportRows.filter((r) => r.status === "Sent").length}</b> · No WhatsApp: <b className="text-[#DC2626]">{reportRows.filter((r) => r.status === "No WhatsApp number").length}</b> · Failed: <b>{reportRows.filter((r) => r.status.startsWith("Failed")).length}</b></p>
                      {reportRows.map((r, i) => (
                        <div key={i} className="flex justify-between gap-3 border-t border-[#E5E7EB] py-1.5 text-[14px]"><span>{r.name}</span><b>{r.status}</b></div>
                      ))}
                      {absentKids.length === 0 && <p className="text-[14px]">No student is marked absent on this day, so nothing was sent.</p>}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
