import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import Link from "next/link";
import { PhotoField } from "@/components/photo-field";
import { PageHead } from "@/components/ilm";
import { headers } from "next/headers";
import { admitStudent, moveAdmission, saveEntryTest, uploadEntryPaper } from "../actions";
import { uploadStudentDocument, viewStudentDocument } from "./actions";
import { ShareAdmissionLink } from "./share-link";
import { fetchAll } from "@/lib/fetch-all";
import { editStudentRecord } from "../classes/actions";
import { NewAdmissionForm } from "./new-admission-form";

// Admissions, simple approved flow with Version 2 light premium home:
// white cards, top colour border, icon box, title and one-line subtitle.
// Home is only 6 cards, nothing stacked below. Each card opens only its
// own screen (?view=...) with a back link. Academics stays in the sidebar.
export default async function AdmissionsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; q?: string; class?: string; view?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const view = ["new", "test", "online", "report", "search", "documents"].includes(sp.view ?? "") ? sp.view : null;
  const supabase = await createClient();
  const today = todayPK();
  const weekAgo = new Date(today + "T00:00:00Z"); weekAgo.setUTCDate(weekAgo.getUTCDate() - 6);
  const weekFrom = weekAgo.toISOString().slice(0, 10);
  const monthFrom = today.slice(0, 8) + "01";

  const [{ data: classes }, { data: sections }, { data: admitted }, { data: openRows }] = await Promise.all([
    supabase.from("classes").select("id, name, sort").order("sort").order("name"),
    supabase.from("sections").select("id, name, class_id, classes(name, sort)"),
    supabase.from("admissions").select("id, child_name, guardian_name, phone, status, created_at, applying_class_id, classes(name)")
      .eq("status", "admitted").order("created_at", { ascending: false }).limit(500),
    supabase.from("admissions").select("*, classes(name)").in("status", ["inquiry", "test", "offered"]).order("created_at", { ascending: false }).limit(100),
  ]);
  const { data: nextId } = await supabase.rpc("peek_student_code");
  type Sec = { id: string; name: string; class_id: string; classes: { name: string; sort: number } };
  const secs = ((sections ?? []) as unknown as Sec[])
    .sort((a, b) => (a.classes.sort - b.classes.sort) || a.classes.name.localeCompare(b.classes.name) || a.name.localeCompare(b.name))
    .map((s) => ({ id: s.id, name: s.name, class_id: s.class_id, className: s.classes.name }));

  type Adm = { id: string; child_name: string; guardian_name: string; phone: string; status: string; created_at: string; applying_class_id: string | null; classes: { name: string } | null };
  const adm = (admitted ?? []) as unknown as Adm[];
  const inRange = (from: string) => adm.filter((r) => r.created_at.slice(0, 10) >= from);
  const report = [
    { label: "Today", rows: inRange(today) },
    { label: "This week", rows: inRange(weekFrom) },
    { label: "This month", rows: inRange(monthFrom) },
  ];

  // Entry test sample paper for the chosen class (placeholder until Shahid uploads).
  const testClassId = sp.class || classes?.[0]?.id || "";
  const testClass = (classes ?? []).find((c) => c.id === testClassId);
  let paper: { title: string; file_url: string } | null = null;
  let paperTableMissing = false;
  if (testClassId) {
    const { data, error } = await supabase.from("entry_test_papers").select("title, file_url").eq("class_id", testClassId).maybeSingle();
    paper = data ?? null;
    paperTableMissing = !!error;
  }

  // Search students by name, registration number or phone.
  const q = (sp.q ?? "").trim();
  type Found = { id: string; full_name: string; father_name: string | null; phone: string | null; photo_url: string | null; date_of_birth: string | null; roll_no: string | null; admission_no: string | null; section_id: string; family_id: string; monthly_fee_paisa: number | null };
  let found: Found[] = [];
  const famPhone = new Map<string, string>();
  if (q) {
    const like = `%${q.replace(/[%_]/g, "")}%`;
    const [{ data: byName }, { data: fams }] = await Promise.all([
      supabase.from("students").select("id, full_name, father_name, phone, photo_url, date_of_birth, roll_no, admission_no, section_id, family_id, monthly_fee_paisa")
        .eq("status", "enrolled").or(`full_name.ilike.${like},admission_no.ilike.${like},phone.ilike.${like}`).limit(30),
      supabase.from("families").select("id, phone, reminder_phone").or(`phone.ilike.${like},reminder_phone.ilike.${like}`).limit(30),
    ]);
    found = (byName ?? []) as Found[];
    const famIds = (fams ?? []).map((f) => f.id);
    if (famIds.length) {
      const { data: byFam } = await supabase.from("students")
        .select("id, full_name, father_name, phone, photo_url, date_of_birth, roll_no, admission_no, section_id, family_id, monthly_fee_paisa")
        .eq("status", "enrolled").in("family_id", famIds).limit(30);
      for (const s of (byFam ?? []) as Found[]) if (!found.some((x) => x.id === s.id)) found.push(s);
    }
    const allFamIds = [...new Set(found.map((s) => s.family_id))];
    if (allFamIds.length) {
      const { data: ff } = await supabase.from("families").select("id, phone, reminder_phone").in("id", allFamIds);
      for (const f of ff ?? []) famPhone.set(f.id, f.reminder_phone || f.phone);
    }
  }
  const secLabel = (id: string) => { const s = secs.find((x) => x.id === id); return s ? `${s.className}-${s.name}` : "Section not set"; };

  // Online applications (public form / website) wait here for approval.
  // Approving uses the same admit flow as the entry test list below.
  const isOnline = (a: { source?: string | null }) => a.source === "online" || a.source === "website";
  const onlineRows = (openRows ?? []).filter(isOnline);
  const waitingRows = (openRows ?? []).filter((a) => !isOnline(a));
  const hdrs = await headers();
  const host = (hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "").split(",")[0].trim();
  const applyUrl = host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}/apply` : "/apply";

  // Documents: every student file needs B-Form, father CNIC and previous result.
  const REQUIRED_DOCS = [
    { kind: "b_form", label: "B-Form" },
    { kind: "guardian_cnic", label: "Father CNIC" },
    { kind: "previous_result", label: "Previous result" },
  ];
  type Doc = { id: string; student_id: string; kind: string; file_path: string | null };
  const [allStudents, allDocs] = await Promise.all([
    fetchAll<{ id: string; full_name: string; section_id: string }>((f, to) =>
      supabase.from("students").select("id, full_name, section_id").eq("status", "enrolled")
        .order("full_name").range(f, to) as unknown as PromiseLike<{ data: { id: string; full_name: string; section_id: string }[] | null; error: unknown }>),
    fetchAll<Doc>((f, to) =>
      supabase.from("student_documents").select("id, student_id, kind, file_path")
        .in("kind", REQUIRED_DOCS.map((d) => d.kind)).order("created_at", { ascending: false }).range(f, to) as unknown as PromiseLike<{ data: Doc[] | null; error: unknown }>),
  ]);
  const docOf = new Map<string, Doc>();
  for (const d of allDocs) if (!docOf.has(`${d.student_id}:${d.kind}`)) docOf.set(`${d.student_id}:${d.kind}`, d);
  const missingOf = (studentId: string) => REQUIRED_DOCS.filter((d) => !docOf.get(`${studentId}:${d.kind}`)?.file_path);
  const missingStudents = allStudents.filter((s) => missingOf(s.id).length > 0);


  // Instant analytics under the 6 cards (home only): most-admissions class
  // this month, entry-test waiting, and fee collected from this month's new
  // admission families today / this month. All real rows, nothing invented.
  const monthClassCount = new Map<string, number>();
  for (const r of report[2].rows) { const n = r.classes?.name; if (n) monthClassCount.set(n, (monthClassCount.get(n) ?? 0) + 1); }
  const mostClass = [...monthClassCount.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  let admFeeToday = 0;
  let admFeeMonth = 0;
  if (!view) {
    const { data: newKids } = await supabase.from("students").select("family_id").gte("admitted_on", monthFrom).limit(1000);
    const famIds = [...new Set((newKids ?? []).map((k) => k.family_id).filter(Boolean))] as string[];
    const monthStart = new Date(monthFrom + "T00:00:00+05:00").getTime();
    const todayStart = new Date(today + "T00:00:00+05:00").getTime();
    for (let i = 0; i < famIds.length; i += 100) {
      const { data: pays } = await supabase.from("payments").select("amount_paisa, received_at")
        .in("family_id", famIds.slice(i, i + 100))
        .gte("received_at", new Date(monthStart).toISOString()).limit(2000);
      for (const pay of pays ?? []) {
        const amt = Number(pay.amount_paisa ?? 0);
        admFeeMonth += amt;
        if (new Date(pay.received_at).getTime() >= todayStart) admFeeToday += amt;
      }
    }
  }
  const rs = (paisa: number) => "Rs. " + Math.round(paisa / 100).toLocaleString("en-IN");

  const iconProps = { width: 38, height: 38, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  const cards = [
    {
      href: "/principal/admissions?view=new", title: "New Admission", sub: "Photo, fee, roll auto", color: "#16A34A",
      icon: <svg {...iconProps}><path d="M12 5v14M5 12h14" /></svg>,
    },
    {
      href: "/principal/admissions?view=test", title: "Entry Test", sub: "Sample paper, marks", color: "#7C3AED",
      icon: <svg {...iconProps}><path d="M9 4h6M9 2h6a1 1 0 0 1 1 1v1H8V3a1 1 0 0 1 1-1Z" /><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" /><path d="m9 15 2 2 4-4" /></svg>,
    },
    {
      href: "/principal/admissions?view=online", title: "Online Form", sub: onlineRows.length ? `${onlineRows.length} waiting for approval` : "Link share, approvals", color: "#0891B2",
      icon: <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></svg>,
    },
    {
      href: "/principal/admissions?view=report", title: "Admissions Report", sub: "Daily, weekly, monthly", color: "#2563EB",
      icon: <svg {...iconProps}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
    },
    {
      href: "/principal/admissions?view=search", title: "Search Student", sub: "Name, roll, phone", color: "#D97706",
      icon: <svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>,
    },
    {
      href: "/principal/admissions?view=documents", title: "Documents", sub: "B-Form, CNIC, result", color: "#DB2777",
      icon: <svg {...iconProps}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg>,
    },
  ];
  return (
    <>
      {view ? (
        <PageHead kick="Academics" title="Admissions" sub="One task on this screen. Use the back button for the other tasks." />
      ) : (
        <header className="mb-1 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[12px] font-black uppercase tracking-[0.18em] text-[#2563EB]">Academics</div>
            <h1 className="text-[30px] font-black leading-tight text-[#14213D]">Admissions</h1>
            <p className="text-[13px] text-[#64748B]">Today {report[0].rows.length} new admission{report[0].rows.length === 1 ? "" : "s"} · This month {report[2].rows.length}</p>
          </div>
          <div className="rounded-full bg-[#14213D] px-4 py-2 text-[13px] font-black text-white">{me.campus_name}</div>
        </header>
      )}
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Saved.</div>}

      {!view && (
        <nav aria-label="Admissions" className="grid grid-cols-2 gap-3.5 lg:grid-cols-3">
          {cards.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,0.10)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(20,33,61,0.14)]"
              style={{ borderTop: `7px solid ${c.color}` }}
            >
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[20px] shadow-sm" style={{ background: c.color, color: "#FFFFFF" }}>{c.icon}</span>
              <b className="mt-3.5 block text-[20px] font-black leading-snug text-[#14213D]">{c.title}</b>
              <span className="mt-1 block text-[13px] text-[#64748B]">{c.sub}</span>
            </Link>
          ))}
        </nav>
      )}

      {!view && (
        <section aria-label="Admissions analytics" className="mt-4 rounded-[22px] bg-[#14213D] p-[22px] text-white shadow-[0_10px_24px_rgba(20,33,61,0.18)]">
          <div className="text-[12px] font-black uppercase tracking-[0.18em] text-[#7DD3FC]">Admissions Analytics</div>
          <h2 className="text-[24px] font-black leading-tight">Instant Report</h2>
          <div className="mt-4 grid gap-3 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className="rounded-[18px] bg-white p-[18px] text-[#14213D]">
              <b className="text-[16px]">New Admissions</b>
              <div className="mt-3 flex gap-8 text-center">
                <div><div className="text-[32px] font-black leading-none">{report[0].rows.length}</div><span className="text-[11px] font-bold text-[#64748B]">Today</span></div>
                <div><div className="text-[32px] font-black leading-none">{report[1].rows.length}</div><span className="text-[11px] font-bold text-[#64748B]">This Week</span></div>
                <div><div className="text-[32px] font-black leading-none">{report[2].rows.length}</div><span className="text-[11px] font-bold text-[#64748B]">This Month</span></div>
              </div>
            </div>
            <Link href="/principal/admissions?view=online" className="block rounded-[18px] bg-white p-[18px] text-[#14213D]">
              <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[16px] bg-[#0891B2] text-white"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></svg></span>
              <div className="mt-2 text-[30px] font-black leading-none">{onlineRows.length}</div>
              <b className="text-[15px]">Online Waiting</b>
              <div className="text-[12px] text-[#64748B]">Waiting for approval</div>
            </Link>
            <Link href="/principal/admissions?view=documents" className="block rounded-[18px] bg-[#FEF3C7] p-[18px] text-[#92400E]">
              <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[16px] bg-[#F59E0B] text-white"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2 20h20Z" /><path d="M12 10v4M12 17.5v.5" /></svg></span>
              <div className="mt-2 text-[30px] font-black leading-none">{missingStudents.length}</div>
              <b className="text-[15px]">Documents Missing</b>
              <div className="text-[12px]">B-Form / CNIC / Result</div>
            </Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-[16px] bg-[#1E3A5F] p-4">
              <b className="text-[15px]">Most Admissions</b>
              <div className="mt-1 text-[13px] text-[#BFDBFE]">{mostClass ? `${mostClass[0]} · ${mostClass[1]} this month` : "No admissions this month yet"}</div>
            </div>
            <Link href="/principal/admissions?view=test" className="block rounded-[16px] bg-[#1E3A5F] p-4">
              <b className="text-[15px]">Entry Test Waiting</b>
              <div className="mt-1 text-[13px] text-[#BFDBFE]">{waitingRows.length} waiting to admit</div>
            </Link>
            <div className="rounded-[16px] bg-[#1E3A5F] p-4">
              <b className="text-[15px]">New Admission Fee</b>
              <div className="mt-1 text-[13px] text-[#BFDBFE]">Today {rs(admFeeToday)} · This month {rs(admFeeMonth)}</div>
            </div>
          </div>
        </section>
      )}
      {view && (
        <Link href="/principal/admissions" className="inline-flex min-h-[48px] items-center rounded-full bg-white px-5 text-[15px] font-black text-[#14213D] shadow-sm">← Admissions</Link>
      )}

      {view === "report" && (
      <section id="report" className="grid scroll-mt-6 gap-3 sm:grid-cols-3">
        {report.map((r) => (
          <div key={r.label} className="card">
            <div className="text-[12px] font-black text-[#64748B]">{r.label.toUpperCase()}</div>
            <div className="text-[30px] font-black leading-tight">{r.rows.length}</div>
            <div className="muted text-[13px]">new admissions</div>
            {r.label === "This month" && r.rows.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                {r.rows.slice(0, 8).map((a) => (
                  <div key={a.id} className="flex justify-between gap-2 border-t border-[#E5E7EB] py-1 text-[13px]">
                    <b>{a.child_name}</b><span className="muted">{a.classes?.name ?? ""} · {a.created_at.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </section>
      )}

      {view === "online" && (
      <section id="online" className="card scroll-mt-6">
        <h2 className="h2">Online Admission Form</h2>
        <p className="muted text-[13px]">Share this link with parents. Applications come here for approval, then go through the normal entry test and admit flow. The form opens on the school web address.</p>
        <div className="mt-3"><ShareAdmissionLink url={applyUrl} school={me.campus_name} /></div>
        {onlineRows.length === 0
          ? <p className="muted mt-3 text-[13px]">No online applications waiting.</p>
          : (
            <div className="mt-4 flex flex-col gap-2">
              <h3 className="text-[16px] font-black">Online applications waiting ({onlineRows.length})</h3>
              {onlineRows.map((a) => (
                <div key={a.id} className="rounded-xl border-2 border-[#A5F3FC] bg-white p-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <b>{a.child_name}</b>
                    <span className="muted text-[13px]">{a.classes?.name ?? "Class not set"} · {a.guardian_name} · {a.phone}{a.enquiry_ref ? ` · Ref ${a.enquiry_ref}` : ""} · {String(a.created_at).slice(0, 10)}</span>
                  </div>
                  {a.notes && <p className="muted mt-1 whitespace-pre-line text-[13px]">{a.notes}</p>}
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <form action={admitStudent} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="admission_id" value={a.id} />
                      <label className="field">Section
                        <select className="input" name="section_id" required>
                          {secs.filter((s) => !a.applying_class_id || s.class_id === a.applying_class_id).map((s) => <option key={s.id} value={s.id}>{s.className}-{s.name}</option>)}
                        </select>
                      </label>
                      <label className="field">Discount by Admin (Rs.)<input className="input w-32" name="discount_rs" inputMode="numeric" placeholder="0" /></label>
                      <label className="flex min-h-[48px] items-center gap-2 text-[13px] font-extrabold"><input type="checkbox" name="first_challan" defaultChecked className="h-4 w-4" /> First challan</label>
                      <button className="btn min-h-[48px]" style={{ background: "#16A34A" }} type="submit">Approve → Admit</button>
                    </form>
                    <form action={moveAdmission}>
                      <input type="hidden" name="admission_id" value={a.id} />
                      <input type="hidden" name="status" value="declined" />
                      <button className="btn-ghost min-h-[48px]" style={{ color: "#DC2626" }} type="submit">Reject</button>
                    </form>
                  </div>
                  <p className="muted mt-1 text-[12px]">Entry test first? Use the Entry Test screen, or approve directly here.</p>
                </div>
              ))}
            </div>
          )}
      </section>
      )}

      {view === "new" && (
      <section id="new" className="card scroll-mt-6">
        <h2 className="h2">New Admission</h2>
        <p className="muted text-[13px]">Photo, names and phones. Fee is set by class: Play to Class 4 Rs. 1,800, Class 5 to 8 Rs. 2,100, Pre 9 and Matric Rs. 2,500.</p>
        <NewAdmissionForm campusId={me.campus_id} sections={secs} nextId={nextId ?? null} />
      </section>
      )}

      {view === "test" && (
      <section id="test" className="card scroll-mt-6">
        <h2 className="h2">Entry Test</h2>
        <form method="get" action="/principal/admissions" className="mt-2 flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value="test" />
          <label className="field">Class
            <select className="input" name="class" defaultValue={testClassId}>
              {(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className="btn" type="submit">Show sample paper</button>
        </form>
        <div className="mt-3 rounded-xl border-2 border-dashed border-[#C4B5FD] p-4">
          <b>Sample paper: {testClass ? `${testClass.name} Entry Test` : "choose a class"}</b>
          {paper
            ? <div className="mt-2 flex flex-wrap gap-2">
                <a className="btn" style={{ background: "#7C3AED" }} href={paper.file_url} target="_blank" rel="noreferrer">Print Paper</a>
                <span className="muted self-center text-[13px]">{paper.title}</span>
              </div>
            : <p className="muted mt-1 text-[13px]">No sample paper uploaded for this class yet. Upload it once and it stays here for every entry test.{paperTableMissing ? " Run SQL 20261231000003 first." : ""}</p>}
          <form action={uploadEntryPaper} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="class_id" value={testClassId} />
            <label className="field">Upload sample paper<input className="input" type="file" name="paper" accept=".pdf,image/*" required /></label>
            <button className="btn-ghost min-h-[48px]" type="submit">Upload paper</button>
          </form>
        </div>

        <form action={saveEntryTest} className="mt-4 grid gap-3 md:grid-cols-2">
          <input type="hidden" name="class_id" value={testClassId} />
          <label className="field">Student name<input className="input" name="child_name" required /></label>
          <label className="field">Father name<input className="input" name="guardian_name" /></label>
          <label className="field">Father phone / WhatsApp<input className="input" name="phone" inputMode="tel" placeholder="03001234567" /></label>
          <label className="field">Student phone<input className="input" name="student_phone" inputMode="tel" placeholder="Optional" /></label>
          <label className="field">Marks obtained<input className="input" name="test_marks" inputMode="numeric" required /></label>
          <label className="field">Total marks<input className="input" name="test_total" inputMode="numeric" defaultValue="100" /></label>
          <label className="field">Result
            <select className="input" name="test_result" defaultValue="pass"><option value="pass">Pass</option><option value="fail">Fail</option></select>
          </label>
          <button className="btn min-h-[52px] self-end" style={{ background: "#7C3AED" }} type="submit">Save Entry Test</button>
        </form>

        {waitingRows.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            <h3 className="text-[16px] font-black">Waiting to admit</h3>
            {waitingRows.map((a) => (
              <div key={a.id} className="rounded-xl border-2 border-[#E2E8F0] bg-white p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <b>{a.child_name}</b>
                  <span className="muted text-[13px]">{a.classes?.name ?? "Class not set"} · {a.guardian_name} · {a.phone}{a.notes ? ` · ${a.notes}` : ""}</span>
                </div>
                <form action={admitStudent} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="admission_id" value={a.id} />
                  <label className="field">Section
                    <select className="input" name="section_id" required>
                      {secs.filter((s) => !a.applying_class_id || s.class_id === a.applying_class_id).map((s) => <option key={s.id} value={s.id}>{s.className}-{s.name}</option>)}
                    </select>
                  </label>
                  <label className="field">Discount by Admin (Rs.)<input className="input w-32" name="discount_rs" inputMode="numeric" placeholder="0" /></label>
                  <label className="flex min-h-[48px] items-center gap-2 text-[13px] font-extrabold"><input type="checkbox" name="first_challan" defaultChecked className="h-4 w-4" /> First challan</label>
                  <button className="btn min-h-[48px]" type="submit">Pass → Admit</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {view === "search" && (
      <section id="search" className="card scroll-mt-6">
        <h2 className="h2">Search Student</h2>
        <form method="get" action="/principal/admissions" className="mt-2 flex flex-wrap gap-2">
          <input type="hidden" name="view" value="search" />
          <input className="input min-w-[240px] flex-1" name="q" defaultValue={q} placeholder="Name, registration number or phone" />
          <button className="btn min-h-[48px]" style={{ background: "#F59E0B" }} type="submit">Search</button>
        </form>
        {q && found.length === 0 && <p className="muted mt-3">No student found for “{q}”.</p>}
        <div className="mt-3 flex flex-col gap-2">
          {found.map((s) => (
            <div key={s.id} className="rounded-xl border-2 border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                <b className="w-28">{s.admission_no ?? "—"}</b>
                <b className="min-w-[140px] flex-1">{s.full_name}</b>
                <span>{secLabel(s.section_id)} · Roll {s.roll_no ?? "—"}</span>
                <span className="muted">{s.monthly_fee_paisa ? `Fee Rs. ${Math.round(s.monthly_fee_paisa / 100).toLocaleString("en-IN")}` : "Fee not set"}</span>
                <Link href={`/principal/students/${s.id}`} className="font-black text-[#2563EB]">Open</Link>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-[13px] font-black text-[#7C3AED]">Edit student / change section</summary>
                <form action={editStudentRecord} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="student_id" value={s.id} />
                  <input type="hidden" name="back_to" value={`/principal/admissions?view=search&q=${encodeURIComponent(q)}`} />
                  <PhotoField campusId={me.campus_id} initial={s.photo_url ?? ""} />
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="field">Student name<input className="input" name="full_name" defaultValue={s.full_name} required /></label>
                    <label className="field">Father name<input className="input" name="father_name" defaultValue={s.father_name ?? ""} /></label>
                    <label className="field">Student phone<input className="input" name="student_phone" defaultValue={s.phone ?? ""} inputMode="tel" /></label>
                    <label className="field">Father phone / WhatsApp<input className="input" name="father_phone" defaultValue={famPhone.get(s.family_id) ?? ""} inputMode="tel" /></label>
                    <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" defaultValue={s.date_of_birth ?? ""} /></label>
                    <label className="field">Class and section
                      <select className="input" name="section_id" defaultValue={s.section_id}>
                        {secs.map((x) => <option key={x.id} value={x.id}>{x.className}-{x.name}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="muted text-[12px]">Section change gives a new roll number in that section. Registration number {s.admission_no ?? ""} stays the same.</p>
                  <button className="btn min-h-[48px] self-start" type="submit">Save changes</button>
                </form>
              </details>
            </div>
          ))}
        </div>
      </section>
      )}

      {view === "documents" && (
      <section id="documents" className="card">
        <h2 className="h2">Documents</h2>
        <p className="muted text-[13px]">Search one student first. Every student file needs B-Form, father CNIC and previous result.</p>
        <form method="get" action="/principal/admissions" className="mt-3 flex flex-wrap gap-2">
          <input type="hidden" name="view" value="documents" />
          <input className="input min-w-[240px] flex-1" name="q" defaultValue={q} placeholder="Student name, registration number or phone" />
          <button className="btn min-h-[52px]" style={{ background: "#DB2777" }} type="submit">Search</button>
        </form>
        {!q && <p className="muted mt-3 text-[13px]">{missingStudents.length} of {allStudents.length} students are missing a document. Search a student to upload.</p>}
        {q && found.length === 0 && <p className="muted mt-3">No student found for “{q}”.</p>}
        <div className="mt-3 flex flex-col gap-2">
          {found.map((s) => (
            <div key={s.id} className="rounded-xl border-2 border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                <b className="min-w-[140px] flex-1">{s.full_name}</b>
                <span>{secLabel(s.section_id)}</span>
                <span className="muted">{s.admission_no ?? ""}</span>
              </div>
              <div className="mt-2 flex flex-col gap-1.5">
                {REQUIRED_DOCS.map((d) => {
                  const doc = docOf.get(`${s.id}:${d.kind}`);
                  return (
                    <div key={d.kind} className="flex flex-wrap items-center gap-2 text-[13px]">
                      <b className="w-32">{d.label}</b>
                      {doc?.file_path ? (
                        <>
                          <span className="font-black text-[#16A34A]">Uploaded ✓</span>
                          <form action={viewStudentDocument}>
                            <input type="hidden" name="document_id" value={doc.id} />
                            <input type="hidden" name="back_to" value={`/principal/admissions?view=documents&q=${encodeURIComponent(q)}`} />
                            <button className="font-black text-[#2563EB]" type="submit">View</button>
                          </form>
                        </>
                      ) : (
                        <>
                          <span className="font-black text-[#DC2626]">Missing</span>
                          <form action={uploadStudentDocument} className="flex flex-wrap items-center gap-1.5">
                            <input type="hidden" name="student_id" value={s.id} />
                            <input type="hidden" name="kind" value={d.kind} />
                            <input type="hidden" name="back_to" value={`/principal/admissions?view=documents&q=${encodeURIComponent(q)}`} />
                            <input className="input w-auto" type="file" name="file" accept=".pdf,image/jpeg,image/png,image/webp" required aria-label={`Upload ${d.label} for ${s.full_name}`} />
                            <button className="btn-ghost min-h-[40px]" type="submit">Upload</button>
                          </form>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
      )}
    </>
  );
}
