import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { shortDate, todayPK } from "@/lib/format";
import { decideLeave, openSlots, removeSlot } from "./actions";

const when = (ts: string) => new Date(ts).toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// The class teacher decides children's leave; any teacher opens meeting times for parents.
export default async function TeacherRequests({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: leave }, { data: slots }] = await Promise.all([
    supabase.from("student_leave").select("id, from_on, to_on, reason, status, created_at, students(full_name, roll_no, sections(name, classes(name)))").order("status").order("created_at", { ascending: false }).limit(50),
    supabase.from("ptm_slots").select("id, starts_at, minutes, place, note, students(full_name, sections(name, classes(name)))").eq("teacher_id", me.id).gte("starts_at", new Date(Date.now() - 864e5).toISOString()).order("starts_at"),
  ]);
  type L = { id: string; from_on: string; to_on: string; reason: string; status: string; students: { full_name: string; roll_no: string | null; sections: { name: string; classes: { name: string } } | null } | null };
  type S = { id: string; starts_at: string; minutes: number; place: string | null; note: string | null; students: { full_name: string; sections: { name: string; classes: { name: string } } | null } | null };
  const L = (leave ?? []) as unknown as L[];
  const pending = L.filter((l) => l.status === "pending");
  const booked = ((slots ?? []) as unknown as S[]).filter((s) => s.students);
  const open = ((slots ?? []) as unknown as S[]).filter((s) => !s.students);
  const saved = sp.saved?.startsWith("slots-") ? `${sp.saved.slice(6)} meeting times opened.` : sp.saved ? "Done." : null;
  return (
    <>
      <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0F766E] pl-3">Leave requests and meetings</h1><p className="muted text-base">Approve children&apos;s leave (the days are marked as leave in attendance), and open times for parents to meet you.</p></div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{saved}</div>}
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Children&apos;s leave · {pending.length} waiting</h2>
          {L.length === 0 && <p className="muted">No requests from parents.</p>}
          {L.map((l) => (
            <form key={l.id} action={decideLeave} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-wrap">
              <input type="hidden" name="leave_id" value={l.id} />
              <div className="min-w-40 flex-1"><div className="font-extrabold">{l.students?.full_name}{l.students?.sections ? ` · ${l.students.sections.classes.name}-${l.students.sections.name}` : ""}</div>
                <div className="muted text-[14px]">{shortDate(l.from_on)}{l.to_on !== l.from_on ? ` – ${shortDate(l.to_on)}` : ""} · {l.reason}</div></div>
              {l.status === "pending" ? <>
                <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold min-h-10 px-4 text-[15px]" name="status" value="approved" type="submit">Approve</button>
                <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-4 text-[15px]" name="status" value="rejected" type="submit">Refuse</button>
              </> : <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${l.status === "approved" ? "pill-green" : "pill-red"}`}>{l.status === "approved" ? "Approved" : "Refused"}</span>}
            </form>
          ))}
        </section>
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Parent-teacher meetings</h2>
          <form action={openSlots} className="grid grid-cols-2 items-end gap-2 md:grid-cols-3">
            <label className="field text-[15px] font-extrabold text-[#14213D]">Day<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="date" name="day" required min={todayPK()} /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">From<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="time" name="from" required defaultValue="09:00" /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">To<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="time" name="to" required defaultValue="12:00" /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Each meeting (min)<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="minutes" min={5} max={60} defaultValue={10} /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Place<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="place" placeholder="Room 12" /></label>
            <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Open times</button>
          </form>
          {booked.length > 0 && <h3 className="mt-2 font-black">Booked · {booked.length}</h3>}
          {booked.map((s) => (
            <div key={s.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm"><div className="flex-1"><div className="font-extrabold">{when(s.starts_at)} · {s.students?.full_name}{s.students?.sections ? ` (${s.students.sections.classes.name}-${s.students.sections.name})` : ""}</div>
              {s.note && <div className="muted text-[14px]">{s.note}</div>}</div></div>
          ))}
          {open.length > 0 && <h3 className="mt-2 font-black">Still open · {open.length}</h3>}
          {open.slice(0, 30).map((s) => (
            <form key={s.id} action={removeSlot} className="flex items-center justify-between gap-2 text-[15px] font-bold"><input type="hidden" name="slot_id" value={s.id} /><span>{when(s.starts_at)}{s.place ? ` · ${s.place}` : ""}</span><button className="muted text-[14px] underline" type="submit">Remove</button></form>
          ))}
          {booked.length + open.length === 0 && <p className="muted">No meeting times yet.</p>}
        </section>
      </div>
    </>
  );
}
