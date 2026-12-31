import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { shortDate, todayPK } from "@/lib/format";
import { askCertificate, askLeave, bookMeeting, cancelMeeting } from "./actions";
import { CERT_TITLE, PARENT_KINDS, REQ_STATUS, isCertKind } from "@/lib/certificates";

const STATUS: Record<string, [string, string]> = { pending: ["Waiting", "bg-[#F97316]"], approved: ["Approved", "bg-[#16A34A]"], rejected: ["Refused", "bg-[#DC2626]"] };
const when = (ts: string) => new Date(ts).toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// A parent asks for a child's leave and books a parent-teacher meeting.
export default async function ParentRequests({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("parent");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();
  const [{ data: kids }, { data: leave }, { data: slots }, { data: staff }] = await Promise.all([
    supabase.from("students").select("id, full_name, section_id, sections(name, class_teacher_id, classes(name))").eq("status", "enrolled").order("full_name"),
    supabase.from("student_leave").select("id, student_id, from_on, to_on, reason, status, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("ptm_slots").select("id, teacher_id, starts_at, minutes, place, student_id, note").gte("starts_at", new Date().toISOString()).order("starts_at").limit(200),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const [{ data: certReqs }, { data: certs }] = await Promise.all([
    supabase.from("certificate_requests").select("id, student_id, kind, title, status, office_note, cert_id, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("student_certificates").select("id, student_id, kind, title, serial_no, issued_on").order("issued_on", { ascending: false }).limit(30),
  ]);
  type Kid = { id: string; full_name: string; section_id: string | null; sections: { name: string; class_teacher_id: string | null; classes: { name: string } } | null };
  const list = (kids ?? []) as unknown as Kid[];
  const vans = (await Promise.all(list.map(async (k) => ({ k, v: ((await supabase.rpc("my_child_van", { p_student: k.id })).data ?? [])[0] as { name: string; plate: string | null; driver_name: string | null; driver_phone: string | null; route: string | null; stop: string | null } | undefined })))).filter((x) => x.v);
  const name = new Map((staff ?? []).map((p) => [p.id, p.full_name]));
  const kidName = new Map(list.map((k) => [k.id, k.full_name.split(" ")[0]]));
  const mine = (slots ?? []).filter((s) => s.student_id);
  const open = (slots ?? []).filter((s) => !s.student_id);
  const byTeacher = [...open.reduce((m, s) => m.set(s.teacher_id, [...(m.get(s.teacher_id) ?? []), s]), new Map<string, typeof open>()).entries()];
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #7C3AED" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#7C3AED" }} aria-hidden="true">📋</span><span className="text-base font-black uppercase tracking-widest">Parent</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Leave, Meetings and Certificates</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Ask for leave or a certificate for your child, and book a time to meet a teacher.</p>
      </div>
      {sp.error && <div className="notice-bad rounded-2xl p-4 text-base font-bold">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl p-4 text-base font-bold">{sp.saved === "leave" ? "Sent. The principal or Admin will approve or refuse it. Approved days show L in attendance." : sp.saved === "certificate" ? "Sent to the school office. You will see here when it is ready." : sp.saved === "booked" ? "Booked. The teacher sees it in their app." : "Cancelled."}</div>}
      {vans.length > 0 && <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#2563EB]">
        <h2 className="text-2xl font-black text-[#14213D]">School van</h2>
        {vans.map(({ k, v }) => (
          <div key={k.id} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4 flex-wrap">
            <div className="flex-1"><div className="font-extrabold">{k.full_name.split(" ")[0]} · {v!.name}{v!.plate ? ` (${v!.plate})` : ""}</div><div className="text-base font-semibold text-[#475569] text-base">{v!.stop ? `Stop: ${v!.stop} · ` : ""}{v!.route ?? ""}</div></div>
            {v!.driver_phone && <a className="btn-ghost min-h-12 px-5 text-base font-black min-h-10 px-3 text-base" href={`tel:${v!.driver_phone.replace(/[^\d+]/g, "")}`}>Call {v!.driver_name ?? "driver"}</a>}
          </div>
        ))}
      </section>}
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <form action={askLeave} className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#7C3AED]">
          <h2 className="text-2xl font-black text-[#14213D]">Ask for leave</h2>
          {list.length === 0 ? <p className="text-base font-semibold text-[#475569]">No children linked to your account yet.</p> : (
            <>
              <label className="field text-base font-black text-[#14213D]">Child<select className="input min-h-14 text-base font-semibold" name="student_id">{list.map((k) => <option key={k.id} value={k.id}>{k.full_name}{k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="field text-base font-black text-[#14213D]">From<input className="input min-h-14 text-base font-semibold" type="date" name="from_on" required min={today} defaultValue={today} /></label>
                <label className="field text-base font-black text-[#14213D]">To<input className="input min-h-14 text-base font-semibold" type="date" name="to_on" min={today} /></label>
              </div>
              <label className="field text-base font-black text-[#14213D]">Reason<input className="input min-h-14 text-base font-semibold" name="reason" required placeholder="Fever, family wedding…" /></label>
              <button className="btn min-h-14 px-6 text-base font-black self-start" type="submit">Send request</button>
            </>
          )}
          {(leave ?? []).length > 0 && <h3 className="mt-2 text-xl font-black text-[#14213D]">Your requests</h3>}
          {(leave ?? []).map((l) => (
            <div key={l.id} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4">
              <div className="flex-1"><div className="font-extrabold">{kidName.get(l.student_id)} · {shortDate(l.from_on)}{l.to_on !== l.from_on ? ` – ${shortDate(l.to_on)}` : ""}</div><div className="text-base font-semibold text-[#475569] text-base">{l.reason}</div></div>
              <span className={`inline-flex min-h-9 items-center rounded-full px-3 text-base font-black text-white ${STATUS[l.status][1]}`}>{STATUS[l.status][0]}</span>
            </div>
          ))}
        </form>
        <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#0284C7]">
          <h2 className="text-2xl font-black text-[#14213D]">Parent-teacher meeting</h2>
          {mine.length > 0 && <h3 className="text-xl font-black text-[#14213D]">Your bookings</h3>}
          {mine.map((s) => (
            <form key={s.id} action={cancelMeeting} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4">
              <input type="hidden" name="slot_id" value={s.id} />
              <div className="flex-1"><div className="font-extrabold">{when(s.starts_at)} · {name.get(s.teacher_id)}</div><div className="text-base font-semibold text-[#475569] text-base">For {kidName.get(s.student_id!) ?? "your child"} · {s.minutes} min{s.place ? ` · ${s.place}` : ""}</div></div>
              <button className="btn-ghost min-h-12 px-5 text-base font-black min-h-10 px-3 text-base" type="submit">Cancel</button>
            </form>
          ))}
          {byTeacher.length === 0 && <p className="text-base font-semibold text-[#475569]">No meeting times open right now. Teachers add times before a PTM day.</p>}
          {byTeacher.map(([tid, times]) => (
            <form key={tid} action={bookMeeting} className="flex flex-col gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4" style={{ borderTop: "8px solid #DB2777" }}>
              <div className="font-black">{name.get(tid) ?? "Teacher"}</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="field text-base font-black text-[#14213D]">Time<select className="input min-h-14 text-base font-semibold" name="slot_id">{times.map((s) => <option key={s.id} value={s.id}>{when(s.starts_at)}{s.place ? ` · ${s.place}` : ""}</option>)}</select></label>
                <label className="field text-base font-black text-[#14213D]">About<select className="input min-h-14 text-base font-semibold" name="student_id">{list.map((k) => <option key={k.id} value={k.id}>{k.full_name.split(" ")[0]}</option>)}</select></label>
              </div>
              <label className="field text-base font-black text-[#14213D]">What to talk about (optional)<input className="input min-h-14 text-base font-semibold" name="note" placeholder="Maths marks, behaviour…" /></label>
              <button className="btn-ghost min-h-12 px-5 text-base font-black self-start" type="submit">Book</button>
            </form>
          ))}
        </section>
      </div>
      <form action={askCertificate} className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#16A34A] max-w-2xl">
        <h2 className="text-2xl font-black text-[#14213D]">Ask for a certificate</h2>
        {list.length === 0 ? <p className="text-base font-semibold text-[#475569]">No children linked to your account yet.</p> : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="field text-base font-black text-[#14213D]">Child<select className="input min-h-14 text-base font-semibold" name="student_id">{list.map((k) => <option key={k.id} value={k.id}>{k.full_name}</option>)}</select></label>
              <label className="field text-base font-black text-[#14213D]">Certificate<select className="input min-h-14 text-base font-semibold" name="kind">{PARENT_KINDS.map((k) => <option key={k} value={k}>{CERT_TITLE[k]}</option>)}</select></label>
            </div>
            <label className="field text-base font-black text-[#14213D]">What is it for? (optional)<input className="input min-h-14 text-base font-semibold" name="reason" placeholder="New school admission, passport, visa…" /></label>
            <p className="text-base font-semibold text-[#475569] text-base">School leaving and fee clearance certificates are given once all fees are paid.</p>
            <button className="btn min-h-14 px-6 text-base font-black self-start" type="submit">Send to the office</button>
          </>
        )}
        {(certReqs ?? []).length > 0 && <h3 className="mt-2 text-xl font-black text-[#14213D]">Your requests</h3>}
        {(certReqs ?? []).map((r) => (
          <div key={r.id} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4">
            <div className="flex-1"><div className="font-extrabold">{kidName.get(r.student_id) ?? "Child"} · {isCertKind(r.kind) ? CERT_TITLE[r.kind] : r.kind}</div>
              <div className="text-base font-semibold text-[#475569] text-base">{shortDate(r.created_at.slice(0, 10))}{r.status === "issued" ? " · collect the signed copy from the office" : ""}{r.office_note ? ` · ${r.office_note}` : ""}</div></div>
            {r.status === "issued" && r.cert_id && <a className="btn-ghost min-h-12 px-5 text-base font-black min-h-10 px-3 text-base" href={`/print/certificate/${r.student_id}?cert=${r.cert_id}`} target="_blank">View</a>}
            <span className={`inline-flex min-h-9 items-center rounded-full px-3 text-base font-black text-white ${REQ_STATUS[r.status]?.[1]}`}>{REQ_STATUS[r.status]?.[0]}</span>
          </div>
        ))}
        {(certs ?? []).filter((c) => !(certReqs ?? []).some((r) => r.cert_id === c.id)).length > 0 && <h3 className="mt-2 text-xl font-black text-[#14213D]">Certificates from the school</h3>}
        {(certs ?? []).filter((c) => !(certReqs ?? []).some((r) => r.cert_id === c.id)).map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-white p-4">
            <div className="flex-1"><div className="font-extrabold">{kidName.get(c.student_id) ?? "Child"} · {isCertKind(c.kind) ? CERT_TITLE[c.kind] : c.kind}{c.title ? `: ${c.title}` : ""}</div><div className="text-base font-semibold text-[#475569] text-base">{c.serial_no} · {shortDate(c.issued_on)}</div></div>
            <a className="btn-ghost min-h-12 px-5 text-base font-black min-h-10 px-3 text-base" href={`/print/certificate/${c.student_id}?cert=${c.id}`} target="_blank">View</a>
          </div>
        ))}
      </form>
    </>
  );
}
