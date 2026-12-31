import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { ClassesTabs } from "@/components/classes-tabs";
import { Tabs } from "@/components/tabs";
import { Empty } from "@/components/ilm";
import { pct, rupees, shortDate, todayPK } from "@/lib/format";
import { CHOICE_LABEL, feeReminderText, mobilePK, whatsappLink } from "@/lib/messages";
import { saveFamily, saveStudent, saveStudentDetails } from "../actions";
import {
  addBehaviourNote, addContact, addDocument, assignTransport, changeStatus, deleteBehaviourNote,
  deleteContact, deleteDocument, mergeStudents, openDocument,
} from "../student360-actions";
import { issueCert, refuseCertRequest } from "../certificates/actions";
import { REQ_STATUS } from "@/lib/certificates";
import { CERT_LABEL, DOC_KINDS, MOVE_LABEL, STATUS_LABEL } from "@/lib/student360";
import { PhotoUpload } from "@/components/photo-upload";
import { BOARD_GROUPS, boardMissing } from "@/lib/board-form";

type Search = { saved?: string; error?: string; challan?: string; tab?: string; dues?: string; kind?: string; left?: string; dup?: string };
// Exactly five main tabs. Everything the old ten tabs held lives inside one of these,
// and old ?tab= links still land in the right place.
const TABS = [["profile", "Profile"], ["study", "Study"], ["fee", "Fee"], ["family", "Family & Docs"], ["history", "History"]] as const;
const LEGACY_TAB: Record<string, string> = {
  overview: "profile", profile: "profile", attendance: "study", results: "study", study: "study",
  fees: "fee", fee: "fee", contacts: "family", documents: "family", certificates: "family", family: "family",
  history: "history", status: "history",
};
const d = (v?: string | null) => (v ? new Date(v.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const KIND: Record<string, string> = { charge: "Fee charged", payment: "Payment", concession: "Concession", fine: "Fine", reversal: "Reversal", opening_balance: "Opening balance" };
const MSG_KIND: Record<string, string> = { fee_reminder: "Fee reminder", notice: "Notice", holiday: "Holiday", homework: "Homework", receipt: "Receipt", absent: "Absence", day_close: "Day close", payslip: "Payslip", flow: "Automatic message", student_update: "Student update" };
const digits = (v?: string | null) => (v ?? "").replace(/\D/g, "");

// One student's full 360 profile in five tabs: Profile, Study, Fee, Family & Docs, History.
// A student who left keeps everything.
export default async function StudentProfile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const { id } = await params;
  const sp = await searchParams;
  const tab = LEGACY_TAB[sp.tab ?? ""] ?? "profile";
  const supabase = await createClient();
  // select * on purpose: the newer profile columns (mother/guardian/emergency/health)
  // simply read as empty until their database update has run, so nothing crashes.
  const { data: s } = await supabase.from("students")
    .select("*, families(id, name, phone, address, reminder_phone, reminder_channel), sections(name, classes(name))").eq("id", id).maybeSingle();
  if (!s) notFound();
  const fam = s.families as { id: string; name: string; phone: string | null; address: string | null; reminder_phone: string | null; reminder_channel: string };
  const [{ data: year }, { data: bal }, { data: contacts }, { data: docs }, { data: marks }] = await Promise.all([
    supabase.from("academic_sessions").select("name, starts_on, ends_on").eq("is_current", true).maybeSingle(),
    supabase.from("family_balances").select("balance_paisa").eq("family_id", s.family_id).maybeSingle(),
    supabase.from("student_contacts").select("*").eq("student_id", id).order("sort").order("created_at"),
    supabase.from("student_documents").select("*").eq("student_id", id).order("created_at", { ascending: false }),
    supabase.from("marks").select("obtained, is_absent, subjects(name), exams(id, name, total_marks, starts_on, status)").eq("student_id", id),
  ]);
  const since = year?.starts_on ?? new Date(Date.parse(todayPK()) - 365 * 86400000).toISOString().slice(0, 10);
  const { data: att } = await supabase.from("attendance").select("date, status").eq("student_id", id).gte("date", since).order("date");
  const a = att ?? [];
  const present = a.filter((x) => x.status === "present" || x.status === "late").length;
  type M = { obtained: number | null; is_absent: boolean; subjects: { name: string } | null; exams: { id: string; name: string; total_marks: number; starts_on: string | null; status: string } };
  const published = ((marks ?? []) as unknown as M[]).filter((m) => m.exams.status === "results");
  const byExam = new Map<string, { name: string; got: number; out: number; date: string; subjects: { n: string; v: string }[] }>();
  const bySubject = new Map<string, { got: number; out: number; papers: number }>();
  for (const m of published) {
    const e = byExam.get(m.exams.id) ?? { name: m.exams.name, got: 0, out: 0, date: m.exams.starts_on ?? "", subjects: [] };
    e.got += Number(m.obtained ?? 0); e.out += m.exams.total_marks;
    e.subjects.push({ n: m.subjects?.name ?? "", v: m.is_absent ? "Absent" : `${m.obtained ?? "–"}/${m.exams.total_marks}` });
    byExam.set(m.exams.id, e);
    if (m.subjects?.name && !m.is_absent) {
      const sub = bySubject.get(m.subjects.name) ?? { got: 0, out: 0, papers: 0 };
      sub.got += Number(m.obtained ?? 0); sub.out += m.exams.total_marks; sub.papers += 1;
      bySubject.set(m.subjects.name, sub);
    }
  }
  const exams = [...byExam.values()].sort((x, y) => x.date.localeCompare(y.date));
  const subjectStats = [...bySubject.entries()]
    .map(([name, v]) => ({ name, papers: v.papers, rate: v.out ? v.got / v.out : 0 }))
    .sort((x, y) => y.rate - x.rate);
  const avg = exams.length ? exams.reduce((t, e) => t + (e.out ? e.got / e.out : 0), 0) / exams.length : null;
  const today = todayPK();
  const expiring = (docs ?? []).filter((x) => x.expires_on && x.expires_on <= new Date(Date.parse(today) + 30 * 86400000).toISOString().slice(0, 10));
  const studying = s.status === "enrolled";
  const pill = studying ? "pill-green" : s.status === "passed_out" ? "pill-blue" : "pill-gray";
  const balance = Number(bal?.balance_paisa ?? 0);
  // Quick actions: the father's number is the family number on file; WhatsApp uses the
  // reminder number when the family gave a different one.
  const fatherPhone = fam.phone ?? (s.guardian_phone as string | null) ?? null;
  const waPhone = mobilePK(fam.reminder_phone) ?? mobilePK(fam.phone) ?? mobilePK(s.guardian_phone as string | null);
  const waText = `Assalam o Alaikum. This is ${me.campus_name} about ${s.full_name}.`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {s.photo_url ? <img src={s.photo_url} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <span className="ilm-tile t-g text-[24px] font-black" style={{ width: 64, height: 64, borderRadius: 18 }}>{s.full_name[0]}</span>}
          <div className="min-w-0">
            <Link href="/principal/students" className="eyebrow">‹ All students</Link>
            <h1 className="h1">{s.full_name}</h1>
            <p className="muted text-base">GR {s.admission_no ?? "—"}{s.legacy_admission_no ? ` (old ${s.legacy_admission_no})` : ""} · {s.sections ? `${s.sections.classes.name}-${s.sections.name}` : "No class"}{s.roll_no ? ` · Roll ${s.roll_no}` : ""} · <span className={`pill ${pill}`}>{STATUS_LABEL[s.status] ?? s.status}</span>{s.left_on ? ` since ${d(s.left_on)}` : ""}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/print/student/${id}`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>Print 360 sheet</Link>
          <ClassesTabs current="" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Quick actions">
        {fatherPhone
          ? <a href={`tel:${fatherPhone.replace(/[^\d+]/g, "")}`} className="btn" style={{ minHeight: 48 }}>Call Father</a>
          : <span className="btn opacity-50" style={{ minHeight: 48 }} title="No family phone number on file">Call Father</span>}
        {waPhone
          ? <a href={whatsappLink(waPhone, waText)} target="_blank" rel="noreferrer" className="btn" style={{ minHeight: 48 }}>WhatsApp</a>
          : <span className="btn opacity-50" style={{ minHeight: 48 }} title="No mobile number on file">WhatsApp</span>}
        <Link href={`/principal/students/${id}?tab=profile#edit`} className="btn-ghost" style={{ minHeight: 48 }}>Edit</Link>
        <Link href={`/print/id-card/${id}`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>Print ID Card</Link>
        <Link href={`/principal/students/${id}?tab=family#certificates`} className="btn-ghost" style={{ minHeight: 48 }}>Certificates</Link>
      </div>

      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved === "admitted" && (
        <div className="notice-ok">
          Admitted. Fill the details below for the board form.
          {sp.challan && <> <Link href={`/print/challans?month=${today.slice(0, 7)}&family=${sp.challan}`} target="_blank" className="underline">Print the first challan</Link>.</>}
        </div>
      )}
      {sp.saved === "merged" && <div className="notice-ok">Duplicate merged into this record.</div>}
      {sp.saved && sp.saved !== "admitted" && sp.saved !== "merged" && <div className="notice-ok">Saved.</div>}
      {!studying && <div className="notice-warn">This student is not on the active lists any more ({STATUS_LABEL[s.status]}{s.leave_reason ? `: ${s.leave_reason}` : ""}). Every record is kept, so certificates still carry the real dates.</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link href={`?tab=study#attendance`} className="tile hover:border-[var(--blue-ring)]"><span className="muted">Attendance {year?.name ? `(${year.name})` : "this year"}</span><b>{a.length ? pct(present / a.length) : "–"}</b><span className="muted text-xs">{present} of {a.length} days</span></Link>
        <Link href={`?tab=fee`} className="tile hover:border-[var(--blue-ring)]"><span className="muted">Family fee balance</span><b>{rupees(balance)}</b><span className="muted text-xs">{balance > 0 ? "due" : "nothing due"}</span></Link>
        <Link href={`?tab=study#results`} className="tile hover:border-[var(--blue-ring)]"><span className="muted">Published results</span><b>{avg != null ? pct(avg) : "–"}</b><span className="muted text-xs">{exams.length} exam{exams.length === 1 ? "" : "s"}</span></Link>
        <Link href={`?tab=family#documents`} className="tile hover:border-[var(--blue-ring)]"><span className="muted">Documents</span><b>{(docs ?? []).length}</b><span className="muted text-xs" style={expiring.length ? { color: "var(--orange-ink)" } : undefined}>{expiring.length ? `${expiring.length} expiring or expired` : "on file"}</span></Link>
      </div>

      <Tabs current={tab} tabs={TABS.map(([t, l]) => ({ id: t, label: l, href: `/principal/students/${id}?tab=${t}` }))} />

      {tab === "profile" && <ProfileTab s={s} fam={fam} contacts={contacts ?? []} id={id} campusId={me.campus_id} />}
      {tab === "study" && <StudyTab id={id} sectionId={(s.section_id as string | null) ?? null} rows={a} since={since} exams={exams} subjectStats={subjectStats} today={today} />}
      {tab === "fee" && <FeeTab s={s} fam={fam} id={id} balance={balance} campusName={me.campus_name} />}
      {tab === "family" && <FamilyTab s={s} fam={fam} contacts={contacts ?? []} docs={docs ?? []} id={id} sp={sp} isAdmin={me.role !== "accountant"} studying={studying} today={today} />}
      {tab === "history" && <HistoryTab s={s} fam={fam} id={id} status={s.status} dup={sp.dup ?? ""} />}
    </>
  );
}

type Stu = Record<string, unknown> & { id: string; full_name: string; status: string; admitted_on: string; family_id: string };
type Fam = { id: string; name: string; phone: string | null; address: string | null; reminder_phone: string | null; reminder_channel: string };
type Contact = { id: string; name: string; relation: string; phone: string | null; cnic: string | null; is_emergency: boolean; can_pick_up: boolean; note: string | null };
type Exam = { name: string; got: number; out: number; date: string; subjects: { n: string; v: string }[] };
type Doc = { id: string; kind: string; title: string | null; number: string | null; issued_on: string | null; expires_on: string | null; file_path: string | null; verified: boolean };

function SubNav({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([href, label]) => <a key={href} href={href} className="btn-ghost" style={{ minHeight: 44 }}>{label}</a>)}
    </div>
  );
}

// ---------------- Profile: photo, identity, family contacts summary, health, edit ----------------
function ProfileTab({ s, fam, contacts, id, campusId }: { s: Stu; fam: Fam; contacts: Contact[]; id: string; campusId: string }) {
  const v = (k: string) => (s[k] as string | null) ?? "";
  const facts: [string, unknown][] = [
    ["Father", s.father_name], ["Father / family mobile", fam.phone], ["Mother", s.mother_name], ["Mother's mobile", s.mother_phone],
    ["Guardian", s.guardian_name ? `${s.guardian_name}${s.guardian_relation ? ` (${s.guardian_relation})` : ""}` : null], ["Guardian's mobile", s.guardian_phone],
    ["Emergency contact", s.emergency_name], ["Emergency mobile", s.emergency_phone],
    ["Date of birth", s.date_of_birth ? d(String(s.date_of_birth)) : null], ["Gender", s.gender], ["B-form", s.b_form],
    ["Blood group", s.blood_group], ["Admitted", d(s.admitted_on)], ["Previous school", s.previous_school],
    ["Address", s.address ?? fam.address],
  ];
  return (
    <div className="flex flex-col gap-5">
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm">
        <h2 className="h2 text-[22px] font-black text-[#14213D]">Student photo</h2>
        <p className="muted mb-3 text-[15px]">Upload one photo here. It will show on the student list, result card and admit card.</p>
        <PhotoUpload kind="student" id={id} campusId={campusId} name={s.full_name} url={(s.photo_url as string | null) ?? null} />
      </section>

      {(v("allergy_note") || v("medical_note")) && (
        <div className="notice-warn">
          <b>Health:</b>{v("allergy_note") ? <> Allergy: {v("allergy_note")}.</> : null}{v("medical_note") ? <> {v("medical_note")}</> : null}
          {v("blood_group") ? <> Blood group {v("blood_group")}.</> : null}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <h2 className="h2">Identity and family</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {facts.filter(([, val]) => val).map(([k, val]) => <Fragment key={k}><dt className="muted font-bold">{k}</dt><dd className="font-extrabold">{String(val)}</dd></Fragment>)}
          </dl>
          {facts.every(([, val]) => !val) && <p className="muted text-sm">Nothing filled in yet. Use Edit below.</p>}
        </section>
        <section className="card">
          <div className="flex items-center justify-between"><h2 className="h2">Guardians &amp; emergency</h2><Link href={`/principal/students/${id}?tab=family#contacts`} className="btn-ghost" style={{ minHeight: 48 }}>Manage</Link></div>
          <div className="flex justify-between font-extrabold"><span>{fam.name} (family)</span><span className="tabular-nums">{fam.phone ?? "no phone"}</span></div>
          {v("emergency_name") && <div className="flex justify-between text-sm font-bold"><span>{v("emergency_name")} · emergency</span><span className="tabular-nums">{v("emergency_phone")}</span></div>}
          {contacts.map((c) => <div key={c.id} className="flex justify-between text-sm font-bold"><span>{c.name} · {c.relation}{c.is_emergency ? " · emergency" : ""}{c.can_pick_up ? " · may pick up" : ""}</span><span className="tabular-nums">{c.phone ?? ""}</span></div>)}
          {contacts.length === 0 && !v("emergency_name") && <p className="muted text-sm">No emergency contact yet. Add one so the school can always reach someone.</p>}
          <h3 className="mt-3 font-black">Health</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="muted font-bold">Blood group</dt><dd className="font-extrabold">{v("blood_group") || "—"}</dd>
            <dt className="muted font-bold">Allergy</dt><dd className="font-extrabold">{v("allergy_note") || "None noted"}</dd>
            <dt className="muted font-bold">Medical note</dt><dd className="font-extrabold">{v("medical_note") || "None noted"}</dd>
            {v("disability") && <><dt className="muted font-bold">Disability</dt><dd className="font-extrabold">{v("disability")}</dd></>}
          </dl>
        </section>
      </div>

      <div id="edit" className="scroll-mt-24"><EditForms s={s} fam={fam} id={id} /></div>
    </div>
  );
}

async function EditForms({ s, fam, id }: { s: Stu; fam: Fam; id: string }) {
  const supabase = await createClient();
  const { data: sections } = await supabase.from("sections").select("id, name, classes(name, sort)");
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const secs = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const v = (k: string) => (s[k] as string | null) ?? "";
  const missing = boardMissing(s as never, fam.phone);
  return (
    <>
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <form action={saveStudent} className="card">
          <h2 className="h2">Edit student</h2>
          <input type="hidden" name="student_id" value={id} />
          <label className="field">Full name<input className="input" name="full_name" required defaultValue={s.full_name} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">Class
              <select className="input" name="section_id" defaultValue={v("section_id")}>
                <option value="">No class</option>
                {secs.map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}
              </select>
            </label>
            <label className="field">Roll no<input className="input" name="roll_no" defaultValue={v("roll_no")} /></label>
            <div className="field">GR no (given automatically)<div className="input flex items-center bg-[#f8fafc] font-black">{v("admission_no") || "—"}</div></div>
            <label className="field">Gender
              <select className="input" name="gender" defaultValue={v("gender")}><option value="">Not set</option><option value="male">Boy</option><option value="female">Girl</option></select>
            </label>
            <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" defaultValue={v("date_of_birth")} /></label>
            <label className="field">Student&apos;s mobile<input className="input" name="student_phone" inputMode="tel" placeholder="03001234567" defaultValue={v("phone")} /></label>
          </div>
          <p className="muted">To mark a student as left, struck off or passed out, use the History tab, so the date and reason are kept.</p>
          <button className="btn self-start" type="submit">Save student</button>
        </form>

        <form action={saveFamily} className="card">
          <h2 className="h2">Edit family</h2>
          <input type="hidden" name="student_id" value={id} /><input type="hidden" name="family_id" value={fam.id} />
          <label className="field">Family name<input className="input" name="name" required defaultValue={fam.name} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">Parent&apos;s mobile<input className="input" name="phone" inputMode="tel" defaultValue={fam.phone ?? ""} /></label>
            <label className="field">Reminder number<input className="input" name="reminder_phone" inputMode="tel" defaultValue={fam.reminder_phone ?? ""} /></label>
          </div>
          <label className="field">Send reminders by
            <select className="input" name="reminder_channel" defaultValue={fam.reminder_channel}>{Object.entries(CHOICE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="field">Address<input className="input" name="address" defaultValue={fam.address ?? ""} /></label>
          <button className="btn self-start" type="submit">Save family</button>
        </form>
      </div>

      <form action={saveStudentDetails} className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="h2">Full record and board form</h2>
          <span className={`pill ${missing.length ? "pill-orange" : "pill-green"}`}>{missing.length ? `${missing.length} missing for the board form` : "Ready for the board form"}</span>
        </div>
        {missing.length > 0 && <p className="text-sm font-bold" style={{ color: "var(--orange-ink)" }}>Missing: {missing.join(", ")}.</p>}
        <input type="hidden" name="student_id" value={id} />
        <div className="grid gap-3 md:grid-cols-3">
          <label className="field">Father&apos;s name<input className="input" name="father_name" defaultValue={v("father_name")} /></label>
          <label className="field">Father&apos;s CNIC<input className="input" name="father_cnic" defaultValue={v("father_cnic")} placeholder="35202-1234567-1" /></label>
          <label className="field">B-form no<input className="input" name="b_form" defaultValue={v("b_form")} placeholder="35202-1234567-1" /></label>
          <label className="field">Mother&apos;s name<input className="input" name="mother_name" defaultValue={v("mother_name")} /></label>
          <label className="field">Mother&apos;s mobile<input className="input" name="mother_phone" inputMode="tel" placeholder="03001234567" defaultValue={v("mother_phone")} /></label>
          <label className="field">Father&apos;s work<input className="input" name="guardian_occupation" defaultValue={v("guardian_occupation")} /></label>
          <label className="field">Guardian&apos;s name (if not father)<input className="input" name="guardian_name" defaultValue={v("guardian_name")} /></label>
          <label className="field">Guardian&apos;s mobile<input className="input" name="guardian_phone" inputMode="tel" placeholder="03001234567" defaultValue={v("guardian_phone")} /></label>
          <label className="field">Guardian&apos;s relation
            <select className="input" name="guardian_relation" defaultValue={v("guardian_relation")}>
              <option value="">Not set</option>
              {["father", "mother", "uncle", "aunt", "grandparent", "brother", "sister", "other"].map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
            </select>
          </label>
          <label className="field">Emergency contact name<input className="input" name="emergency_name" defaultValue={v("emergency_name")} /></label>
          <label className="field">Emergency mobile<input className="input" name="emergency_phone" inputMode="tel" placeholder="03001234567" defaultValue={v("emergency_phone")} /></label>
          <label className="field">Blood group<input className="input" name="blood_group" defaultValue={v("blood_group")} placeholder="B+" /></label>
          <label className="field">Religion<input className="input" name="religion" defaultValue={v("religion")} placeholder="Islam" /></label>
          <label className="field">Nationality<input className="input" name="nationality" defaultValue={v("nationality") || "Pakistani"} /></label>
          <label className="field">Group (Class 9)
            <select className="input" name="board_group" defaultValue={v("board_group")}><option value="">Not chosen</option>{Object.entries(BOARD_GROUPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="field">Board registration no<input className="input" name="board_reg_no" defaultValue={v("board_reg_no")} /></label>
          <label className="field">Previous school<input className="input" name="previous_school" defaultValue={v("previous_school")} /></label>
          <label className="field">Last class passed<input className="input" name="last_class_passed" defaultValue={v("last_class_passed")} /></label>
          <label className="field">Identification mark<input className="input" name="identification_mark" defaultValue={v("identification_mark")} placeholder="Mole on left cheek" /></label>
          <label className="field">Disability, if any<input className="input" name="disability" defaultValue={v("disability")} /></label>
        </div>
        <label className="field">Health / medical note<input className="input" name="medical_note" placeholder="e.g. asthma, uses inhaler; spectacles" defaultValue={v("medical_note")} /></label>
        <label className="field">Allergy note<input className="input" name="allergy_note" placeholder="e.g. peanut allergy; penicillin" defaultValue={v("allergy_note")} /></label>
        <label className="field">Address (as on B-form)<input className="input" name="address" defaultValue={v("address")} /></label>
        <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="hafiz_quran" defaultChecked={Boolean(s.hafiz_quran)} className="h-5 w-5" /> Hafiz-e-Quran</label>
        <button className="btn self-start" type="submit">Save record</button>
        <p className="muted">The board&apos;s own form can change each year; check its notice before sending. The section&apos;s full list is on the Students page (choose the class, then Board list).</p>
      </form>
    </>
  );
}

// ---------------- Study: attendance, results, homework, weak / strong subjects ----------------
function StudyTab({ id, sectionId, rows, since, exams, subjectStats, today }: {
  id: string; sectionId: string | null; rows: { date: string; status: string }[]; since: string;
  exams: Exam[]; subjectStats: { name: string; papers: number; rate: number }[]; today: string;
}) {
  const strong = subjectStats.filter((x) => x.rate >= 0.75).slice(0, 4);
  const weak = [...subjectStats].reverse().filter((x) => x.rate < 0.6).slice(0, 4);
  return (
    <div className="flex flex-col gap-5">
      <SubNav items={[["#attendance", "Attendance"], ["#results", "Results"], ["#homework", "Homework"]]} />
      <section className="card">
        <h2 className="h2">Strong and weak subjects</h2>
        {subjectStats.length === 0 ? <p className="muted">No published marks yet, so there is nothing to judge from.</p> : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="font-black" style={{ color: "var(--green-ink)" }}>Strong (75% or more)</h3>
              {strong.length === 0 && <p className="muted text-sm">None yet. Best is {subjectStats[0].name} at {pct(subjectStats[0].rate)}.</p>}
              {strong.map((x) => <div key={x.name} className="flex justify-between font-bold"><span>{x.name}</span><span className="tabular-nums">{pct(x.rate)} · {x.papers} paper{x.papers === 1 ? "" : "s"}</span></div>)}
            </div>
            <div>
              <h3 className="font-black" style={{ color: "var(--red-ink)" }}>Needs work (below 60%)</h3>
              {weak.length === 0 && <p className="muted text-sm">None. Every subject is at 60% or more.</p>}
              {weak.map((x) => <div key={x.name} className="flex justify-between font-bold"><span>{x.name}</span><span className="tabular-nums">{pct(x.rate)} · {x.papers} paper{x.papers === 1 ? "" : "s"}</span></div>)}
            </div>
          </div>
        )}
        <p className="muted text-xs">Worked out from published exam marks only.</p>
      </section>
      <div id="attendance" className="scroll-mt-24"><Attendance rows={rows} since={since} /></div>
      <div id="results" className="scroll-mt-24"><Results exams={exams} id={id} /></div>
      <div id="homework" className="scroll-mt-24"><Homework id={id} sectionId={sectionId} today={today} /></div>
    </div>
  );
}

function Attendance({ rows, since }: { rows: { date: string; status: string }[]; since: string }) {
  const months = new Map<string, Record<string, number>>();
  for (const r of rows) { const k = r.date.slice(0, 7); const m = months.get(k) ?? {}; m[r.status] = (m[r.status] ?? 0) + 1; months.set(k, m); }
  const recent = rows.filter((r) => r.status !== "present").slice(-15).reverse();
  return (
    <div className="grid gap-5 xl:grid-cols-[3fr_2fr] xl:items-start">
      <section className="card overflow-x-auto">
        <h2 className="h2">Attendance by month since {d(since)}</h2>
        {months.size === 0 ? <Empty>No attendance marked yet.</Empty> : (
          <table className="tbl"><thead><tr><th>Month</th><th className="text-right">Present</th><th className="text-right">Late</th><th className="text-right">Absent</th><th className="text-right">Leave</th><th className="text-right">Rate</th></tr></thead>
            <tbody>{[...months.entries()].map(([k, m]) => {
              const tot = Object.values(m).reduce((a, b) => a + b, 0);
              return <tr key={k}><td>{new Date(k + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</td>
                {["present", "late", "absent", "leave"].map((x) => <td key={x} className="text-right tabular-nums">{m[x] ?? 0}</td>)}
                <td className="text-right font-black tabular-nums">{pct(((m.present ?? 0) + (m.late ?? 0)) / tot)}</td></tr>;
            })}</tbody></table>
        )}
      </section>
      <section className="card">
        <h2 className="h2">Recent absences and lates</h2>
        {recent.length === 0 && <p className="muted">None.</p>}
        {recent.map((r) => <div key={r.date} className="flex justify-between font-bold"><span>{shortDate(r.date)}</span><span className={`pill ${r.status === "absent" ? "pill-red" : "pill-orange"}`}>{r.status}</span></div>)}
      </section>
    </div>
  );
}

function Results({ exams, id }: { exams: Exam[]; id: string }) {
  return (
    <section className="card flex flex-col gap-3">
      <div className="flex items-center justify-between"><h2 className="h2">Results history</h2><Link href={`/print/report-card/${id}`} className="btn-ghost" style={{ minHeight: 48 }}>Print report card</Link></div>
      {exams.length === 0 && <Empty>No published results yet. Marks show here once the exam&apos;s results are published.</Empty>}
      {exams.map((e) => (
        <div key={e.name} className="rounded-[14px] border-2 border-[#E2E8F0] p-3">
          <div className="flex justify-between font-black tabular-nums"><span>{e.name}{e.date ? <span className="muted font-bold"> · {d(e.date)}</span> : null}</span><span>{e.got} / {e.out} · {e.out ? pct(e.got / e.out) : ""}</span></div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">{e.subjects.map((x) => <span key={x.n}>{x.n}: <span className="tabular-nums">{x.v}</span></span>)}</div>
        </div>
      ))}
    </section>
  );
}

async function Homework({ id, sectionId, today }: { id: string; sectionId: string | null; today: string }) {
  if (!sectionId) return <section className="card"><h2 className="h2">Homework</h2><Empty>This student has no class, so no homework is set for them.</Empty></section>;
  const supabase = await createClient();
  const { data: hw } = await supabase.from("homework")
    .select("id, title, instructions, due_on, total_marks, subjects(name)")
    .eq("section_id", sectionId).order("due_on", { ascending: false }).limit(40);
  type Hw = { id: string; title: string; instructions: string | null; due_on: string; total_marks: number | null; subjects: { name: string } | null };
  const list = (hw ?? []) as unknown as Hw[];
  const { data: subs } = list.length
    ? await supabase.from("homework_submissions").select("homework_id, submitted_at, checked_at, marks, remark").eq("student_id", id).in("homework_id", list.map((h) => h.id))
    : { data: [] };
  type Sub = { homework_id: string; submitted_at: string | null; checked_at: string | null; marks: number | null; remark: string | null };
  const subOf = new Map(((subs ?? []) as unknown as Sub[]).map((x) => [x.homework_id, x]));
  const done = list.filter((h) => subOf.get(h.id)?.submitted_at).length;
  const checked = list.filter((h) => subOf.get(h.id)?.checked_at).length;
  const missing = list.filter((h) => h.due_on < today && !subOf.get(h.id)?.submitted_at).length;
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="h2">Homework and submissions</h2>
      {list.length === 0 ? <Empty>No homework set for this class yet.</Empty> : (
        <>
          <p className="text-sm font-bold">{list.length} set · {done} handed in · {checked} checked{missing ? <> · <span style={{ color: "var(--red-ink)" }}>{missing} missing (past due date)</span></> : null}</p>
          {list.map((h) => {
            const sub = subOf.get(h.id);
            const state = sub?.checked_at ? ["Checked", "pill-green"] : sub?.submitted_at ? ["Handed in", "pill-blue"] : h.due_on < today ? ["Missing", "pill-red"] : ["To do", "pill-orange"];
            return (
              <div key={h.id} className="flex flex-wrap items-center gap-2 border-t-2 border-[#E2E8F0] py-2 first:border-0">
                <div className="min-w-0 flex-1">
                  <div className="font-black">{h.subjects?.name ? `${h.subjects.name} · ` : ""}{h.title}</div>
                  <div className="muted text-sm">Due {d(h.due_on)}{sub?.submitted_at ? ` · handed in ${d(sub.submitted_at.slice(0, 10))}` : ""}{sub?.remark ? ` · “${sub.remark}”` : ""}</div>
                </div>
                {sub?.marks != null && <span className="font-black tabular-nums">{sub.marks}{h.total_marks ? ` / ${h.total_marks}` : ""}</span>}
                <span className={`pill ${state[1]}`}>{state[0]}</span>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

// ---------------- Fee: monthly fee, discount, challans, ledger, WhatsApp reminder ----------------
async function FeeTab({ s, fam, id, balance, campusName }: { s: Stu; fam: Fam; id: string; balance: number; campusName: string }) {
  const supabase = await createClient();
  const [{ data: ledger }, { data: invs }, disc] = await Promise.all([
    supabase.from("ledger_entries").select("id, kind, amount_paisa, note, created_at").eq("family_id", fam.id).order("created_at").limit(2000),
    supabase.from("invoices")
      .select("id, challan_no, billing_month, due_on, invoice_lines(id, description, amount_paisa, student_id), payments(amount_paisa)")
      .eq("family_id", fam.id).order("billing_month", { ascending: false }).limit(24),
    // Discount columns are read on their own so this tab still works if that update has not run.
    supabase.from("families").select("sibling_discount_percent, family_discount_percent, discount_reason").eq("id", fam.id).maybeSingle(),
  ]);
  let run = 0;
  const rows = (ledger ?? []).map((x) => { run += Number(x.amount_paisa); return { ...x, run }; }).reverse();
  type Inv = { id: string; challan_no: string; billing_month: string; due_on: string; invoice_lines: { id: string; description: string; amount_paisa: number; student_id: string | null }[]; payments: { amount_paisa: number }[] };
  const invoices = (invs ?? []) as unknown as Inv[];
  const monthlyFee = s.monthly_fee_paisa == null ? null : Number(s.monthly_fee_paisa);
  const discount = disc.error ? null : (disc.data as { sibling_discount_percent: number | null; family_discount_percent: number | null; discount_reason: string | null } | null);
  const waPhone = mobilePK(fam.reminder_phone) ?? mobilePK(fam.phone);
  const reminder = balance > 0 && waPhone
    ? whatsappLink(waPhone, feeReminderText({ familyName: fam.name, balancePaisa: balance, dueOn: invoices[0]?.due_on ?? null, campus: campusName }))
    : null;
  return (
    <div className="flex flex-col gap-5">
      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2">Fee · {fam.name}</h2>
          <div className="flex flex-wrap gap-2">
            {reminder && <a href={reminder} target="_blank" rel="noreferrer" className="btn" style={{ minHeight: 48 }}>WhatsApp fee reminder</a>}
            <Link href={`/accounts?family=${fam.id}`} className="btn-ghost" style={{ minHeight: 48 }}>Open fee desk</Link>
            <Link href={`/print/certificate/${id}?type=fee`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>Fee clearance</Link>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="muted font-bold">Monthly fee (this child)</dt>
          <dd className="font-extrabold">{monthlyFee != null && monthlyFee > 0 ? rupees(monthlyFee) : "Class fee (no individual fee set)"}
            {Boolean(s.custom_fee) && <span className="pill pill-orange ml-2">Custom fee</span>}
            {s.custom_fee_reason ? <span className="muted font-bold"> · {String(s.custom_fee_reason)}</span> : null}</dd>
          <dt className="muted font-bold">Discount</dt>
          <dd className="font-extrabold">{discount == null
            ? "See the fee desk"
            : [
                Number(discount.family_discount_percent ?? 0) > 0 ? `${discount.family_discount_percent}% family discount` : null,
                discount.sibling_discount_percent != null ? `${discount.sibling_discount_percent}% sibling discount` : null,
                discount.discount_reason,
              ].filter(Boolean).join(" · ") || "No discount set"}</dd>
          <dt className="muted font-bold">Family balance</dt>
          <dd className="font-extrabold">{rupees(balance)}{balance > 0 ? " due" : " — nothing due"}</dd>
        </dl>
        <p className="muted text-xs">Fees and discounts are changed on the fee desk, so every change is recorded. Fees are kept per family, so challans and the ledger below cover every child in the family.</p>
        {balance > 0 && !waPhone && <p className="text-sm font-bold" style={{ color: "var(--orange-ink)" }}>No mobile number on file, so no WhatsApp reminder can be sent. Add one in the Profile tab.</p>}
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="h2">Challans</h2>
        {invoices.length === 0 && <Empty>No challan made for this family yet.</Empty>}
        {invoices.map((inv) => {
          const total = inv.invoice_lines.reduce((t, l) => t + Number(l.amount_paisa), 0);
          const paid = inv.payments.reduce((t, p) => t + Number(p.amount_paisa), 0);
          const left = total - paid;
          return (
            <div key={inv.id} className="flex flex-wrap items-center gap-2 border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
              <div className="min-w-0 flex-1">
                <div className="font-black">{new Date(inv.billing_month + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })} · Challan {inv.challan_no}</div>
                <div className="muted text-sm">Due {d(inv.due_on)} · total {rupees(total)} · paid {rupees(paid)}{left > 0 ? <> · <b style={{ color: "var(--red-ink)" }}>{rupees(left)} left</b></> : " · fully paid"}</div>
                <div className="muted text-xs">{inv.invoice_lines.map((l) => `${l.description}: ${rupees(Number(l.amount_paisa))}`).join(" · ")}</div>
              </div>
              <span className={`pill ${left > 0 ? "pill-red" : "pill-green"}`}>{left > 0 ? "Unpaid" : "Paid"}</span>
              <Link href={`/print/challans?month=${inv.billing_month.slice(0, 7)}&family=${fam.id}`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>Print challan</Link>
            </div>
          );
        })}
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="h2">Fee ledger</h2>
        <p className="muted text-sm">Plus is money owed, minus is money paid or forgiven.</p>
        {rows.length === 0 ? <Empty>No fee entries yet.</Empty> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Date</th><th>Entry</th><th>Note</th><th className="text-right">Amount</th><th className="text-right">Balance</th></tr></thead>
            <tbody>{rows.slice(0, 300).map((x) => (
              <tr key={x.id}><td className="whitespace-nowrap">{d(new Date(x.created_at).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }))}</td><td>{KIND[x.kind] ?? x.kind}</td><td className="muted">{x.note ?? ""}</td>
                <td className="text-right tabular-nums" style={{ color: Number(x.amount_paisa) < 0 ? "var(--green-ink)" : undefined }}>{Number(x.amount_paisa) < 0 ? "−" : "+"}{rupees(Math.abs(Number(x.amount_paisa)))}</td>
                <td className="text-right font-black tabular-nums">{rupees(x.run)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

// ---------------- Family & Docs: siblings, guardians, documents, certificates ----------------
async function FamilyTab({ s, fam, contacts, docs, id, sp, isAdmin, studying, today }: {
  s: Stu; fam: Fam; contacts: Contact[]; docs: Doc[]; id: string; sp: Search; isAdmin: boolean; studying: boolean; today: string;
}) {
  const supabase = await createClient();
  const { data: siblings } = await supabase.from("students")
    .select("id, full_name, status, admission_no, roll_no, photo_url, sections(name, classes(name))")
    .eq("family_id", fam.id).neq("id", id).order("full_name");
  type Sib = { id: string; full_name: string; status: string; admission_no: string | null; roll_no: string | null; photo_url: string | null; sections: { name: string; classes: { name: string } } | null };
  const sibs = (siblings ?? []) as unknown as Sib[];
  return (
    <div className="flex flex-col gap-5">
      <SubNav items={[["#siblings", "Siblings"], ["#contacts", "Guardians"], ["#documents", "Documents"], ["#certificates", "Certificates"]]} />
      <section className="card scroll-mt-24" id="siblings">
        <h2 className="h2">Brothers and sisters here</h2>
        {sibs.length === 0 && <p className="muted">No other child from this family is on record.</p>}
        {sibs.map((b) => (
          <div key={b.id} className="flex flex-wrap items-center gap-3 border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {b.photo_url ? <img src={b.photo_url} alt="" className="h-11 w-11 rounded-xl object-cover" /> : <span className="ilm-tile t-g text-[16px] font-black" style={{ width: 44, height: 44, borderRadius: 12 }}>{b.full_name[0]}</span>}
            <div className="min-w-0 flex-1">
              <Link href={`/principal/students/${b.id}`} className="font-black underline">{b.full_name}</Link>
              <div className="muted text-sm">GR {b.admission_no ?? "—"}{b.sections ? ` · ${b.sections.classes.name}-${b.sections.name}` : " · No class"}{b.roll_no ? ` · Roll ${b.roll_no}` : ""}</div>
            </div>
            <span className={`pill ${b.status === "enrolled" ? "pill-green" : "pill-gray"}`}>{STATUS_LABEL[b.status] ?? b.status}</span>
          </div>
        ))}
      </section>
      <div id="contacts" className="scroll-mt-24"><Contacts id={id} fam={fam} contacts={contacts} /></div>
      <div id="documents" className="scroll-mt-24"><Documents s={s} id={id} docs={docs} today={today} /></div>
      <div id="certificates" className="scroll-mt-24"><Certificates id={id} sp={sp} isAdmin={isAdmin} studying={studying} /></div>
    </div>
  );
}

function Contacts({ id, fam, contacts }: { id: string; fam: Fam; contacts: Contact[] }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
      <section className="card flex flex-col gap-2">
        <h2 className="h2">Guardians and emergency contacts</h2>
        <p className="muted text-sm">The family&apos;s login and fee contact is {fam.name}, {fam.phone ?? "no phone"}. Add others the school may call, and who may collect the child.</p>
        {contacts.length === 0 && <Empty>No contacts added yet.</Empty>}
        {contacts.map((c) => (
          <form key={c.id} action={deleteContact} className="flex flex-wrap items-center gap-2 border-t-2 border-[#E2E8F0] py-2">
            <input type="hidden" name="id" value={c.id} /><input type="hidden" name="student_id" value={id} />
            <div className="min-w-0 flex-1"><div className="font-black">{c.name} <span className="muted font-bold">· {c.relation}</span></div>
              <div className="text-sm font-bold tabular-nums">{c.phone ?? "no phone"}{c.cnic ? ` · CNIC ${c.cnic}` : ""}</div>
              <div className="flex gap-1.5">{c.is_emergency && <span className="pill pill-orange">Emergency</span>}{c.can_pick_up && <span className="pill pill-green">May pick up</span>}</div>
              {c.note && <div className="muted text-xs">{c.note}</div>}</div>
            {c.phone && <a href={`tel:${c.phone}`} className="btn-ghost" style={{ minHeight: 48 }}>Call</a>}
            <button className="btn-ghost" style={{ minHeight: 48 }} type="submit">Remove</button>
          </form>
        ))}
      </section>
      <form action={addContact} className="card">
        <h2 className="h2">Add a contact</h2>
        <input type="hidden" name="student_id" value={id} />
        <div className="grid grid-cols-2 gap-3">
          <label className="field">Name<input className="input" name="name" required /></label>
          <label className="field">Relation<select className="input" name="relation" defaultValue="guardian">{["father", "mother", "guardian", "uncle", "aunt", "grandparent", "brother", "sister", "driver", "neighbour", "other"].map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></label>
          <label className="field">Mobile<input className="input" name="phone" inputMode="tel" placeholder="03001234567" /></label>
          <label className="field">CNIC<input className="input" name="cnic" placeholder="35202-1234567-1" /></label>
        </div>
        <label className="field">Note<input className="input" name="note" placeholder="e.g. call only if parents don't answer" /></label>
        <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="is_emergency" defaultChecked className="h-5 w-5" /> Emergency contact</label>
        <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="can_pick_up" className="h-5 w-5" /> Allowed to pick up the child</label>
        <button className="btn self-start" type="submit">Add contact</button>
      </form>
    </div>
  );
}

function Documents({ s, id, docs, today }: { s: Stu; id: string; docs: Doc[]; today: string }) {
  const soon = new Date(Date.parse(today) + 30 * 86400000).toISOString().slice(0, 10);
  const has = (kind: string) => docs.some((x) => x.kind === kind);
  // A number typed on the record counts as "on record"; the scan is still worth collecting.
  const checklist: { label: string; state: "ok" | "number" | "missing" | "na"; note: string }[] = [
    { label: "B-Form", state: has("b_form") ? "ok" : s.b_form ? "number" : "missing", note: has("b_form") ? "Copy on file" : s.b_form ? `Number on record (${String(s.b_form)}), copy not uploaded` : "Not on file" },
    { label: "Guardian CNIC", state: has("guardian_cnic") ? "ok" : s.father_cnic ? "number" : "missing", note: has("guardian_cnic") ? "Copy on file" : s.father_cnic ? "Father's CNIC number on record, copy not uploaded" : "Not on file" },
    { label: "Previous result card", state: has("previous_result") ? "ok" : s.previous_school ? "missing" : "na", note: has("previous_result") ? "Copy on file" : s.previous_school ? `Joined from ${String(s.previous_school)} — result card not on file` : "No previous school on record" },
  ];
  const missingCount = checklist.filter((c) => c.state === "missing").length;
  return (
    <div className="flex flex-col gap-5">
      <section className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="h2">Document checklist</h2>
          <span className={`pill ${missingCount ? "pill-red" : "pill-green"}`}>{missingCount ? `${missingCount} missing` : "Complete"}</span>
        </div>
        {checklist.map((c) => (
          <div key={c.label} className="flex flex-wrap items-center gap-2 border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
            <div className="min-w-0 flex-1"><span className="font-black">{c.label}</span> <span className="muted text-sm">· {c.note}</span></div>
            <span className={`pill ${c.state === "ok" ? "pill-green" : c.state === "number" ? "pill-orange" : c.state === "missing" ? "pill-red" : "pill-gray"}`}>
              {c.state === "ok" ? "On file" : c.state === "number" ? "Number only" : c.state === "missing" ? "Missing" : "Not needed"}
            </span>
          </div>
        ))}
      </section>
      <div className="grid gap-5 xl:grid-cols-[3fr_2fr] xl:items-start">
        <section className="card flex flex-col gap-1">
          <h2 className="h2">Documents on file</h2>
          {docs.length === 0 && <Empty>No documents yet. Add the B-form, birth certificate and a guardian CNIC.</Empty>}
          {docs.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-2 border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
              <div className="min-w-0 flex-1">
                <div className="font-black">{DOC_KINDS[x.kind] ?? x.kind}{x.title ? ` · ${x.title}` : ""}{x.verified && <span className="pill pill-green ml-2">Checked</span>}</div>
                <div className="muted text-sm">{x.number ? `No. ${x.number} · ` : ""}{x.issued_on ? `issued ${d(x.issued_on)} · ` : ""}{x.expires_on ? <span style={x.expires_on < today ? { color: "var(--red-ink)" } : x.expires_on <= soon ? { color: "var(--orange-ink)" } : undefined}>{x.expires_on < today ? "expired" : "expires"} {d(x.expires_on)}</span> : "no expiry"}</div>
              </div>
              {x.file_path && <form action={openDocument}><input type="hidden" name="path" value={x.file_path} /><input type="hidden" name="student_id" value={id} /><button className="btn-ghost" style={{ minHeight: 48 }} type="submit">View</button></form>}
              <form action={deleteDocument}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="student_id" value={id} /><button className="btn-ghost" style={{ minHeight: 48 }} type="submit">Remove</button></form>
            </div>
          ))}
        </section>
        <form action={addDocument} className="card">
          <h2 className="h2">Add a document</h2>
          <input type="hidden" name="student_id" value={id} />
          <label className="field">Document<select className="input" name="kind" defaultValue="b_form">{Object.entries(DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">Title (optional)<input className="input" name="title" /></label>
            <label className="field">Number<input className="input" name="number" /></label>
            <label className="field">Issued on<input className="input" type="date" name="issued_on" /></label>
            <label className="field">Expires on<input className="input" type="date" name="expires_on" /></label>
          </div>
          <label className="field">Scan or photo (JPG, PNG or PDF, up to 5 MB)<input className="input" type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" /></label>
          <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="verified" className="h-5 w-5" /> I have checked the original</label>
          <button className="btn self-start" type="submit">Add document</button>
          <p className="muted text-xs">Files are private: only the principal and the office can open them, through a link that works for two minutes.</p>
        </form>
      </div>
    </div>
  );
}

async function Certificates({ id, sp, isAdmin, studying }: { id: string; sp: Search; isAdmin: boolean; studying: boolean }) {
  const supabase = await createClient();
  const [{ data }, { data: reqs }] = await Promise.all([
    supabase.from("student_certificates").select("id, kind, serial_no, issued_on, title, dues_paisa, override_by, profiles!student_certificates_issued_by_fkey(full_name)").eq("student_id", id).order("created_at", { ascending: false }),
    supabase.from("certificate_requests").select("id, kind, title, reason, requested_role, teacher_remark, status, office_note, created_at, profiles!certificate_requests_requested_by_fkey(full_name)").eq("student_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  const rows = (data ?? []) as unknown as { id: string; kind: string; serial_no: string; issued_on: string; title: string | null; dues_paisa: number; override_by: string | null; profiles: { full_name: string } | null }[];
  type Rq = { id: string; kind: string; title: string | null; reason: string | null; requested_role: string | null; teacher_remark: string | null; status: string; office_note: string | null; created_at: string; profiles: { full_name: string } | null };
  const requests = (reqs ?? []) as unknown as Rq[];
  const pending = requests.filter((r) => r.status === "pending");
  const back = `/principal/students/${id}?tab=family`;
  const hidden = (kind: string, extra?: React.ReactNode) => (<><input type="hidden" name="student_id" value={id} /><input type="hidden" name="kind" value={kind} /><input type="hidden" name="back" value={back} />{extra}</>);
  return (
    <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
      <div className="flex flex-col gap-5">
        {sp.left && <div className="notice-warn">The student is marked as left. Issue the school leaving certificate now? <a href="#issue" className="underline">Yes, below</a></div>}
        {sp.dues && (
          <form action={issueCert} className="notice-warn flex flex-col gap-2">
            {hidden(sp.kind === "fee" ? "fee" : "leaving")}
            <span>Dues of {rupees(Number(sp.dues))} are outstanding. <Link href={`/principal/students/${id}?tab=fee`} className="underline">Collect them first</Link>.</span>
            {sp.kind === "leaving" && (isAdmin ? (
              <>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="override" className="h-5 w-5" required /> Issue the leaving certificate anyway (the dues are printed on it)</label>
                <button className="btn self-start" type="submit">Issue anyway</button>
              </>
            ) : <span className="text-sm">Only the principal can issue it anyway.</span>)}
          </form>
        )}
        {pending.length > 0 && (
          <section className="card flex flex-col gap-2">
            <h2 className="h2">Asked for ({pending.length})</h2>
            {pending.map((r) => (
              <div key={r.id} className="flex flex-col gap-2 border-t-2 border-[#E2E8F0] pt-2 first:border-0 first:pt-0">
                <div className="font-black">{CERT_LABEL[r.kind] ?? r.kind}{r.title ? `: ${r.title}` : ""}</div>
                <div className="muted text-sm">By {r.profiles?.full_name ?? "—"} ({r.requested_role}) · {d(r.created_at.slice(0, 10))}{r.reason ? ` · ${r.reason}` : ""}</div>
                {r.kind === "character" && <div className="text-sm">{r.teacher_remark ? <>Class teacher: <i>&ldquo;{r.teacher_remark}&rdquo;</i></> : <span className="muted">No remark from the class teacher yet.</span>}</div>}
                <div className="flex flex-wrap gap-2">
                  <form action={issueCert}>{hidden(r.kind, <input type="hidden" name="request_id" value={r.id} />)}<button className="btn" style={{ minHeight: 48 }} type="submit">Issue and print</button></form>
                  <form action={refuseCertRequest} className="flex gap-2"><input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="back" value={back} />
                    <input className="input" style={{ minHeight: 48 }} name="note" placeholder="Why refused (parent sees it)" /><button className="btn-ghost" style={{ minHeight: 48 }} type="submit">Refuse</button></form>
                </div>
              </div>
            ))}
          </section>
        )}
        <section className="card flex flex-col gap-2" id="issue">
          <h2 className="h2">Issue a certificate</h2>
          <p className="muted text-sm">Each certificate gets its own serial number and a QR that anyone can scan to check it. Leaving and fee clearance stop if dues are outstanding.</p>
          <div className="flex flex-wrap gap-2">
            {(["leaving", "character", "bonafide", "fee"] as const).filter((k) => studying || k !== "bonafide").map((k) => (
              <form key={k} action={issueCert}>{hidden(k)}<button className={sp.left && k === "leaving" ? "btn" : "btn-ghost"} type="submit">{CERT_LABEL[k]}</button></form>
            ))}
          </div>
          <form action={issueCert} className="flex flex-col gap-2 border-t-2 border-[#E2E8F0] pt-2">
            {hidden("character")}
            <label className="field text-sm">Character certificate with a conduct remark<input className="input" name="remark" placeholder="e.g. Punctual, helpful and respectful" /></label>
            <button className="btn-ghost self-start" type="submit">Issue with remark</button>
          </form>
          <form action={issueCert} className="flex flex-col gap-2 border-t-2 border-[#E2E8F0] pt-2">
            {hidden("achievement")}
            <label className="field text-sm">Achievement<input className="input" name="title" required placeholder="e.g. 1st Position, Annual Exam 2026" /></label>
            <button className="btn-ghost self-start" type="submit">Issue achievement</button>
          </form>
          <div className="flex flex-wrap gap-3 text-sm font-extrabold">
            <Link href={`/print/id-card/${id}`} target="_blank" className="underline">Print ID card</Link>
            <Link href="/principal/students/certificates" className="underline">All certificates and requests</Link>
          </div>
        </section>
      </div>
      <section className="card flex flex-col gap-1">
        <h2 className="h2">Issued</h2>
        {rows.length === 0 && <p className="muted">None yet.</p>}
        {rows.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#E2E8F0] py-2 first:border-0">
            <div><div className="font-black">{CERT_LABEL[c.kind] ?? c.kind}{c.title ? `: ${c.title}` : ""} · {c.serial_no}</div>
              <div className="muted text-sm">{d(c.issued_on)}{c.profiles ? ` · by ${c.profiles.full_name}` : ""}{c.override_by ? ` · issued with ${rupees(Number(c.dues_paisa))} due` : ""}</div></div>
            <div className="flex gap-2">
              <Link href={`/print/certificate/${id}?cert=${c.id}`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>Print</Link>
              <Link href={`/print/certificate/${id}?cert=${c.id}&lang=ur`} target="_blank" className="btn-ghost" style={{ minHeight: 48 }}>اردو</Link>
            </div>
          </div>
        ))}
        {requests.some((r) => r.status !== "pending") && <h3 className="mt-3 font-black">Earlier requests</h3>}
        {requests.filter((r) => r.status !== "pending").map((r) => (
          <div key={r.id} className="muted flex justify-between gap-2 text-sm"><span>{CERT_LABEL[r.kind] ?? r.kind} · {r.profiles?.full_name ?? ""}{r.office_note ? ` · ${r.office_note}` : ""}</span><span className={`pill ${REQ_STATUS[r.status]?.[1]}`}>{REQ_STATUS[r.status]?.[0]}</span></div>
        ))}
      </section>
    </div>
  );
}

// ---------------- History: enrolment, status, messages, behaviour, transport, duplicates ----------------
function HistoryTab({ s, fam, id, status, dup }: { s: Stu; fam: Fam; id: string; status: string; dup: string }) {
  return (
    <div className="flex flex-col gap-5">
      <SubNav items={[["#enrolment", "Enrolment"], ["#status", "Leave / re-join"], ["#messages", "Messages"], ["#behaviour", "Behaviour"], ["#transport", "Transport"], ["#duplicate", "Duplicate record"]]} />
      <div id="enrolment" className="scroll-mt-24"><Enrolment id={id} admitted={s.admitted_on} /></div>
      <div id="status" className="scroll-mt-24"><StatusTab id={id} status={status} /></div>
      <div id="messages" className="scroll-mt-24"><Communication fam={fam} /></div>
      <div id="behaviour" className="scroll-mt-24"><Behaviour id={id} /></div>
      <div id="transport" className="scroll-mt-24"><Transport id={id} /></div>
      <div id="duplicate" className="scroll-mt-24"><DuplicateMerge s={s} fam={fam} id={id} dup={dup} /></div>
    </div>
  );
}

async function Enrolment({ id, admitted }: { id: string; admitted: string }) {
  const supabase = await createClient();
  const [{ data: moves }, { data: secs }, { data: sessions }] = await Promise.all([
    supabase.from("student_moves").select("id, kind, from_section_id, to_section_id, from_status, to_status, program, reason, note, effective_on, created_at, undone_at, profiles(full_name)").eq("student_id", id).order("effective_on").order("created_at"),
    supabase.from("sections").select("id, name, classes(name), campuses(name)"),
    supabase.from("academic_sessions").select("name, starts_on, ends_on").order("starts_on"),
  ]);
  type S = { id: string; name: string; classes: { name: string }; campuses: { name: string } | null };
  const sec = new Map(((secs ?? []) as unknown as S[]).map((x) => [x.id, `${x.classes.name}-${x.name}`]));
  const sessionOf = (day: string) => (sessions ?? []).find((x) => day >= x.starts_on && day <= x.ends_on)?.name ?? "";
  type Mv = { id: string; kind: string; from_section_id: string | null; to_section_id: string | null; from_status: string; to_status: string; program: string | null; reason: string | null; note: string | null; effective_on: string; undone_at: string | null; profiles: { full_name: string } | null };
  const list = (moves ?? []) as unknown as Mv[];
  const first = list[0]?.from_section_id ? sec.get(list[0].from_section_id) : undefined;
  return (
    <section className="card flex flex-col gap-0">
      <h2 className="h2 mb-2">Enrolment history</h2>
      <ol className="relative ml-2 border-l-2 border-[#CBD5E1]">
        <li className="mb-4 ml-4"><span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full bg-[var(--green)]" />
          <div className="font-black">Admitted{first ? ` to ${first}` : ""}</div><div className="muted text-sm">{d(admitted)}{sessionOf(admitted) ? ` · session ${sessionOf(admitted)}` : ""}</div></li>
        {list.map((m) => (
          <li key={m.id} className="mb-4 ml-4" style={m.undone_at ? { opacity: 0.5 } : undefined}>
            <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full" style={{ background: m.kind === "leave" || m.kind === "strike_off" ? "var(--red)" : m.kind === "pass_out" ? "var(--blue)" : "var(--orange)" }} />
            <div className="font-black">{MOVE_LABEL[m.kind] ?? m.kind}{m.kind === "status" ? `: ${STATUS_LABEL[m.from_status]} → ${STATUS_LABEL[m.to_status]}` : ""}
              {m.to_section_id && m.to_section_id !== m.from_section_id ? ` · ${sec.get(m.from_section_id ?? "") ?? "—"} → ${sec.get(m.to_section_id) ?? "—"}` : m.from_section_id ? ` · ${sec.get(m.from_section_id) ?? ""}` : ""}
              {m.program ? ` (${m.program})` : ""}{m.undone_at ? " · undone" : ""}</div>
            <div className="muted text-sm">{d(m.effective_on)}{sessionOf(m.effective_on) ? ` · session ${sessionOf(m.effective_on)}` : ""}{m.reason ? ` · ${m.reason}` : ""}{m.note ? ` · ${m.note}` : ""}{m.profiles ? ` · by ${m.profiles.full_name}` : ""}</div>
          </li>
        ))}
      </ol>
      {list.length === 0 && <p className="muted text-sm">No promotions or moves yet.</p>}
    </section>
  );
}

async function StatusTab({ id, status }: { id: string; status: string }) {
  const supabase = await createClient();
  const { data: sections } = status === "enrolled" ? { data: [] } : await supabase.from("sections").select("id, name, classes(name, sort)");
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const secs = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  return (
    <form action={changeStatus} className="card max-w-2xl">
      <input type="hidden" name="student_id" value={id} />
      {status === "enrolled" ? (
        <>
          <h2 className="h2">Student leaving the school</h2>
          <p className="muted text-sm">The student drops off attendance, marks and class lists. Nothing is deleted: fees, results, attendance and history stay, and certificates can still be issued.</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What happened">
            {[["leave", "Left (withdrawn)", "v"], ["strike_off", "Struck off", "a"], ["pass_out", "Passed out", "p"]].map(([v, l, c], i) => (
              <label key={v} className={`seg ${c}`}><input type="radio" name="kind" value={v} defaultChecked={i === 0} /><span className="px-3">{l}</span></label>
            ))}
          </div>
          <label className="field">Reason<input className="input" name="reason" required placeholder="e.g. family moved to Karachi / fees unpaid 6 months / completed Class 10" /></label>
        </>
      ) : (
        <>
          <h2 className="h2">Bring back to studying</h2>
          <p className="muted text-sm">For a student who returns. The earlier leaving stays in the history.</p>
          <input type="hidden" name="kind" value="rejoin" />
          <label className="field">Class<select className="input" name="section_id" defaultValue="">{[<option key="" value="">Same class as before</option>, ...secs.map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)]}</select></label>
          <input type="hidden" name="reason" value="Re-joined" />
        </>
      )}
      <label className="field">Date<input className="input" type="date" name="effective_on" defaultValue={todayPK()} /></label>
      <label className="field">Note (optional)<input className="input" name="note" /></label>
      <button className="btn self-start" type="submit">{status === "enrolled" ? "Confirm" : "Re-join"}</button>
    </form>
  );
}

async function Communication({ fam }: { fam: Fam }) {
  const supabase = await createClient();
  const { data } = await supabase.from("messages")
    .select("id, channel, kind, body, status, to_phone, error, created_at, sent_at")
    .eq("family_id", fam.id).order("created_at", { ascending: false }).limit(30);
  type Msg = { id: string; channel: string; kind: string; body: string; status: string; to_phone: string; error: string | null; created_at: string; sent_at: string | null };
  const list = (data ?? []) as unknown as Msg[];
  return (
    <section className="card flex flex-col gap-2">
      <h2 className="h2">Messages to the family</h2>
      <p className="muted text-sm">WhatsApp and SMS sent to {fam.name}. Messages are kept per family, so this also covers brothers and sisters.</p>
      {list.length === 0 && <Empty>No message sent to this family yet.</Empty>}
      {list.map((m) => (
        <div key={m.id} className="border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black">{MSG_KIND[m.kind] ?? m.kind}</span>
            <span className="pill pill-blue">{m.channel === "whatsapp" ? "WhatsApp" : "SMS"}</span>
            <span className={`pill ${m.status === "sent" ? "pill-green" : m.status === "failed" ? "pill-red" : "pill-orange"}`}>{m.status}</span>
            <span className="muted text-sm">{d((m.sent_at ?? m.created_at).slice(0, 10))} · to {m.to_phone}</span>
          </div>
          <p className="mt-1 text-sm whitespace-pre-wrap">{m.body}</p>
          {m.error && <p className="text-sm font-bold" style={{ color: "var(--red-ink)" }}>{m.error}</p>}
        </div>
      ))}
    </section>
  );
}

async function Behaviour({ id }: { id: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from("behaviour_notes")
    .select("id, kind, note, share_with_parents, created_at, profiles:teacher_id(full_name)")
    .eq("student_id", id).order("created_at", { ascending: false }).limit(50);
  type Note = { id: string; kind: string; note: string; share_with_parents: boolean; created_at: string; profiles: { full_name: string } | null };
  const list = (data ?? []) as unknown as Note[];
  return (
    <div className="grid gap-5 xl:grid-cols-[3fr_2fr] xl:items-start">
      <section className="card flex flex-col gap-1">
        <h2 className="h2">Behaviour and achievements</h2>
        {list.length === 0 && <Empty>No note yet. Add the first achievement or concern.</Empty>}
        {list.map((n) => (
          <form key={n.id} action={deleteBehaviourNote} className="flex flex-wrap items-start gap-2 border-t-2 border-[#E2E8F0] py-2.5 first:border-0">
            <input type="hidden" name="id" value={n.id} /><input type="hidden" name="student_id" value={id} />
            <span className={`pill ${n.kind === "praise" ? "pill-green" : "pill-orange"}`}>{n.kind === "praise" ? "Achievement" : "Concern"}</span>
            <div className="min-w-0 flex-1">
              <div className="font-bold">{n.note}</div>
              <div className="muted text-sm">{d(n.created_at.slice(0, 10))}{n.profiles ? ` · by ${n.profiles.full_name}` : ""}{n.share_with_parents ? " · shared with parents" : ""}</div>
            </div>
            <button className="btn-ghost" style={{ minHeight: 44 }} type="submit">Remove</button>
          </form>
        ))}
      </section>
      <form action={addBehaviourNote} className="card">
        <h2 className="h2">Add a note</h2>
        <input type="hidden" name="student_id" value={id} />
        <label className="field">Kind
          <select className="input" name="kind" defaultValue="praise">
            <option value="praise">Achievement / praise</option>
            <option value="concern">Behaviour concern</option>
          </select>
        </label>
        <label className="field">Note<textarea className="input" name="note" required rows={3} placeholder="e.g. Won the class reading competition / Late three days this week" /></label>
        <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="share_with_parents" className="h-5 w-5" /> Parents may see this note</label>
        <button className="btn self-start" type="submit">Add note</button>
      </form>
    </div>
  );
}

async function Transport({ id }: { id: string }) {
  const supabase = await createClient();
  const [{ data: mine }, { data: vans }, { data: stops }, { data: routes }] = await Promise.all([
    supabase.from("van_students")
      .select("van_id, stop_id, legs, stop, vans:van_id(name, plate, transport_routes:route_id(name)), transport_stops:stop_id(name, pickup_time, drop_time)")
      .eq("student_id", id).maybeSingle(),
    supabase.from("vans").select("id, name, plate, route_id, transport_routes:route_id(name)").eq("active", true).order("name"),
    supabase.from("transport_stops").select("id, name, route_id, pickup_time, drop_time").order("sort").order("name"),
    supabase.from("transport_routes").select("id, name").order("name"),
  ]);
  type Mine = { van_id: string; stop_id: string | null; legs: string; stop: string | null; vans: { name: string; plate: string | null; transport_routes: { name: string } | null } | null; transport_stops: { name: string; pickup_time: string | null; drop_time: string | null } | null };
  const cur = mine as unknown as Mine | null;
  type Van = { id: string; name: string; plate: string | null; route_id: string | null; transport_routes: { name: string } | null };
  const vanList = (vans ?? []) as unknown as Van[];
  const routeName = new Map((routes ?? []).map((r) => [r.id, r.name]));
  return (
    <section className="card">
      <h2 className="h2">Transport</h2>
      {cur?.vans ? (
        <p className="text-base font-bold">
          {cur.vans.name}{cur.vans.plate ? ` (${cur.vans.plate})` : ""}
          {cur.vans.transport_routes ? ` · Route ${cur.vans.transport_routes.name}` : ""}
          {cur.transport_stops ? ` · Stop ${cur.transport_stops.name}` : cur.stop ? ` · Stop ${cur.stop}` : ""}
          {cur.transport_stops?.pickup_time ? ` · pick up ${cur.transport_stops.pickup_time.slice(0, 5)}` : ""}
          {cur.transport_stops?.drop_time ? ` · drop ${cur.transport_stops.drop_time.slice(0, 5)}` : ""}
          {" "}· {cur.legs === "pick" ? "Morning only" : cur.legs === "drop" ? "Afternoon only" : "Both ways"}
        </p>
      ) : <p className="muted">Not on school transport.</p>}
      {vanList.length === 0 ? <p className="muted text-sm">No active vehicle yet. Add one in Care → Transport first.</p> : (
        <form action={assignTransport} className="mt-2">
          <input type="hidden" name="student_id" value={id} />
          <div className="grid gap-3 md:grid-cols-3">
            <label className="field">Vehicle
              <select className="input" name="van_id" defaultValue={cur?.van_id ?? ""}>
                <option value="">No transport</option>
                {vanList.map((van) => <option key={van.id} value={van.id}>{van.name}{van.plate ? ` (${van.plate})` : ""}{van.transport_routes ? ` · ${van.transport_routes.name}` : ""}</option>)}
              </select>
            </label>
            <label className="field">Stop
              <select className="input" name="stop_id" defaultValue={cur?.stop_id ?? ""}>
                <option value="">No stop chosen</option>
                {(stops ?? []).map((st) => <option key={st.id} value={st.id}>{st.name}{routeName.get(st.route_id) ? ` · ${routeName.get(st.route_id)}` : ""}</option>)}
              </select>
            </label>
            <label className="field">Journeys
              <select className="input" name="legs" defaultValue={cur?.legs ?? "both"}>
                <option value="both">Both ways</option>
                <option value="pick">Morning pick-up only</option>
                <option value="drop">Afternoon drop only</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn" type="submit">{cur ? "Save transport" : "Assign transport"}</button>
            {cur && <button className="btn-ghost" type="submit" name="unassign" value="1">Remove from transport</button>}
          </div>
          <p className="muted text-xs">Pick the stop on the vehicle&apos;s own route. Choosing “No transport” removes the student from the van list.</p>
        </form>
      )}
    </section>
  );
}

// The same child admitted twice: find likely copies by name, B-form and family phone,
// then merge the copy into this record. Merging is deliberate: reason + tick + button.
async function DuplicateMerge({ s, fam, id, dup }: { s: Stu; fam: Fam; id: string; dup: string }) {
  const supabase = await createClient();
  const cols = "id, full_name, admission_no, b_form, date_of_birth, status, leave_reason, family_id, created_at, sections(name, classes(name)), families(name, phone)";
  type Cand = { id: string; full_name: string; admission_no: string | null; b_form: string | null; date_of_birth: string | null; status: string; leave_reason: string | null; family_id: string; created_at: string; sections: { name: string; classes: { name: string } } | null; families: { name: string; phone: string | null } | null };
  const found = new Map<string, Cand>();
  const add = (rows: unknown) => { for (const r of (rows ?? []) as Cand[]) if (r.id !== id) found.set(r.id, r); };
  const firstName = s.full_name.trim().split(/\s+/)[0] ?? "";
  const jobs: PromiseLike<{ data: unknown }>[] = [];
  if (firstName.length >= 3) jobs.push(supabase.from("students").select(cols).ilike("full_name", `%${firstName}%`).neq("id", id).limit(60) as never);
  if (s.b_form) jobs.push(supabase.from("students").select(cols).eq("b_form", String(s.b_form)).neq("id", id).limit(20) as never);
  const q = dup.replace(/[,()%]/g, " ").trim();
  if (q) {
    jobs.push(supabase.from("students").select(cols).or(`full_name.ilike.%${q}%,b_form.ilike.%${q}%,admission_no.ilike.%${q}%`).neq("id", id).limit(30) as never);
    const { data: fams } = await supabase.from("families").select("id").ilike("phone", `%${q}%`).limit(30);
    if (fams?.length) jobs.push(supabase.from("students").select(cols).in("family_id", fams.map((f) => f.id)).neq("id", id).limit(30) as never);
  }
  if (fam.phone) {
    const { data: fams } = await supabase.from("families").select("id").eq("phone", fam.phone).limit(30);
    if (fams?.length) jobs.push(supabase.from("students").select(cols).in("family_id", fams.map((f) => f.id)).neq("id", id).limit(30) as never);
  }
  for (const r of await Promise.all(jobs)) add(r.data);

  const myTokens = new Set(s.full_name.toLowerCase().split(/\s+/).filter(Boolean));
  const scored = [...found.values()].map((c) => {
    const reasons: string[] = [];
    let score = 0;
    if (s.b_form && digits(c.b_form) && digits(c.b_form) === digits(String(s.b_form))) { score += 50; reasons.push("same B-form"); }
    if (fam.phone && digits(c.families?.phone) && digits(c.families?.phone) === digits(fam.phone)) { score += 40; reasons.push("same family phone"); }
    if (c.family_id === fam.id) { score += 30; reasons.push("same family"); }
    if (s.date_of_birth && c.date_of_birth === s.date_of_birth) { score += 20; reasons.push("same date of birth"); }
    const tokens = c.full_name.toLowerCase().split(/\s+/).filter(Boolean);
    const shared = tokens.filter((t) => myTokens.has(t)).length;
    if (c.full_name.trim().toLowerCase() === s.full_name.trim().toLowerCase()) { score += 40; reasons.push("same name"); }
    else if (shared) { score += shared * 10; reasons.push("similar name"); }
    return { c, score, reasons };
  }).filter((x) => q || x.score >= 40).sort((x, y) => y.score - x.score).slice(0, 8);

  return (
    <section className="card flex flex-col gap-3">
      <div>
        <h2 className="h2">Duplicate record?</h2>
        <p className="muted text-sm">
          If this same child was admitted twice, merge the copy into this record ({s.full_name}, GR {String(s.admission_no ?? "—")}).
          Attendance, marks, homework, documents, certificates and history move here; the copy is marked left (merged) and kept for
          traceability, never deleted. Fees and families are not touched — if the two records are in different families, settle the fee
          side by hand on the fee desk. Brothers and sisters share a family and phone,
          so they also appear below — never merge a brother or sister. If you are not sure both records are the same child, do not merge.
          If the other record is the one to keep, open it and merge from there instead.
        </p>
      </div>
      <form method="get" className="flex flex-wrap gap-2">
        <input type="hidden" name="tab" value="history" />
        <input className="input" style={{ maxWidth: 360 }} name="dup" defaultValue={dup} placeholder="Search by name, phone, B-form or GR no" />
        <button className="btn-ghost" type="submit">Search</button>
        {dup && <Link href={`/principal/students/${id}?tab=history#duplicate`} className="btn-ghost" style={{ minHeight: 48 }}>Clear</Link>}
      </form>
      {scored.length === 0 && <Empty>{q ? "No student matches that search." : "No likely duplicate found by name, B-form or family phone."}</Empty>}
      {scored.map(({ c, reasons }) => (
        <div key={c.id} className="rounded-[14px] border-2 border-[#E2E8F0] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/principal/students/${c.id}`} className="font-black underline">{c.full_name}</Link>
            <span className={`pill ${c.status === "enrolled" ? "pill-green" : "pill-gray"}`}>{STATUS_LABEL[c.status] ?? c.status}</span>
            {c.leave_reason === "merged" && <span className="pill pill-blue">Already merged</span>}
            {reasons.map((r) => <span key={r} className="pill pill-orange">{r}</span>)}
          </div>
          <div className="muted text-sm">
            GR {c.admission_no ?? "—"}{c.sections ? ` · ${c.sections.classes.name}-${c.sections.name}` : " · No class"}
            {c.date_of_birth ? ` · born ${d(c.date_of_birth)}` : ""}{c.b_form ? ` · B-form ${c.b_form}` : ""}
            {c.families ? ` · ${c.families.name}${c.families.phone ? `, ${c.families.phone}` : ""}` : ""} · admitted record made {d(c.created_at.slice(0, 10))}
          </div>
          {c.leave_reason === "merged" ? <p className="muted mt-2 text-sm">This record was already merged into another record, so it cannot be merged again.</p> : (
          <form action={mergeStudents} className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="keep_id" value={id} />
            <input type="hidden" name="lose_id" value={c.id} />
            <label className="field">Why are these the same child?
              <input className="input" name="reason" required placeholder="e.g. admitted twice in August, same B-form and father" />
            </label>
            <label className="flex items-start gap-2.5 text-sm font-extrabold">
              <input type="checkbox" name="confirm" required className="mt-0.5 h-5 w-5" />
              <span>I checked both records. They are the same child, not a brother or sister. Merge GR {c.admission_no ?? "—"} into this record. This cannot be undone from this screen.</span>
            </label>
            <button className="btn self-start" type="submit">Merge duplicate into this student</button>
          </form>)}
        </div>
      ))}
    </section>
  );
}
