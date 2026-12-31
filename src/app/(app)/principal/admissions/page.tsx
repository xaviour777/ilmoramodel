import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import Link from "next/link";
import { PhotoField } from "@/components/photo-field";
import { PageHead } from "@/components/ilm";
import { admitStudent, saveEntryTest, uploadEntryPaper } from "../actions";
import { editStudentRecord } from "../classes/actions";
import { NewAdmissionForm } from "./new-admission-form";

// Admissions, simple approved flow: only admission buttons on this screen.
// New Admission -> Entry Test -> Report -> Search. Academics buttons stay in the sidebar.
export default async function AdmissionsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; q?: string; class?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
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

  const adm = admitted ?? [];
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

  const btn = "flex min-h-[56px] items-center justify-center rounded-xl px-3 text-center text-[16px] font-black text-white";
  return (
    <>
      <PageHead kick="Academics" title="Admissions" sub="New admission, entry test, report and search. One simple screen." />
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Saved.</div>}

      <nav aria-label="Admissions" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <a href="#new" className={btn} style={{ background: "#16A34A" }}>+ New Admission</a>
        <a href="#test" className={btn} style={{ background: "#7C3AED" }}>Entry Test</a>
        <a href="#report" className={btn} style={{ background: "#2563EB" }}>Admissions Report</a>
        <a href="#search" className={btn} style={{ background: "#F59E0B" }}>Search Student</a>
      </nav>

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

      <section id="new" className="card scroll-mt-6">
        <h2 className="h2">New Admission</h2>
        <p className="muted text-[13px]">Photo, names and phones. Fee is set by class: Play to Class 4 Rs. 1,800, Class 5 to 8 Rs. 2,100, Pre 9 and Matric Rs. 2,500.</p>
        <NewAdmissionForm campusId={me.campus_id} sections={secs} nextId={nextId ?? null} />
      </section>

      <section id="test" className="card scroll-mt-6">
        <h2 className="h2">Entry Test</h2>
        <form method="get" action="/principal/admissions" className="mt-2 flex flex-wrap items-end gap-2">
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

        {(openRows ?? []).length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            <h3 className="text-[16px] font-black">Waiting to admit</h3>
            {(openRows ?? []).map((a) => (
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

      <section id="search" className="card scroll-mt-6">
        <h2 className="h2">Search Student</h2>
        <form method="get" action="/principal/admissions" className="mt-2 flex flex-wrap gap-2">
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
                  <input type="hidden" name="back_to" value={`/principal/admissions?q=${encodeURIComponent(q)}#search`} />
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
    </>
  );
}
