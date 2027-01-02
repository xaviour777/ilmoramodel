/* eslint-disable @next/next/no-img-element -- student photos come from the school photos bucket */
import Link from "next/link";
import type { ReactNode } from "react";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct, rupees } from "@/lib/format";
import { PageHead, Chips, Empty } from "@/components/ilm";
import { fetchAll } from "@/lib/fetch-all";
import {
  bulkFamilies, bulkFinalText, classGroups, classSectionLabel, enrichAttendance,
  fetchStudents, loadListContext, parentPhone, parseIds, parseReport, parseView,
  reportCount, REPORTS, sectionLabel, STATUS_LABEL, type StudentRow,
} from "@/lib/student-lists";
import { addStudent } from "./actions";
import { moveBulkSection, previewBulkWhatsApp, sendBulkWhatsApp } from "./bulk-actions";

type Search = {
  view?: string; q?: string; class?: string; section?: string; f?: string; page?: string;
  sel?: string; bulk?: string; msg?: string; add?: string; error?: string;
  moved?: string; move_skipped?: string; move_to?: string;
  msg_sent?: string; msg_queued?: string; msg_failed?: string; msg_nonum?: string;
  msg_families?: string; msg_students?: string; msg_channels?: string;
};
const PAGE = 50;
const num = (v: string | undefined) => Math.max(0, Number(v) || 0);
const ini = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

function href(base: string, params: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

// Students: All Students (search, filters, tick-and-act), Class Lists,
// Section Lists (roll order, print and CSV) and Reports / Export.
export default async function StudentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const view = parseView(sp.view);
  const report = parseReport(sp.f);
  const supabase = await createClient();
  const ctx = await loadListContext(supabase);
  const groups = classGroups(ctx);
  const section = ctx.sections.find((s) => s.id === sp.section);
  const effectiveClass = section?.classId ?? sp.class;
  const selIds = parseIds([sp.sel]);
  const selSet = new Set(selIds);

  const [{ count: signups }, { count: certWaiting }] = await Promise.all([
    supabase.from("signup_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("certificate_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  // Siblings: enrolled students who share a family with another enrolled student
  const famRows = await fetchAll<{ family_id: string | null }>((a, b) =>
    supabase.from("students").select("family_id").eq("status", "enrolled").order("id").range(a, b) as never);
  const famCount = new Map<string, number>();
  for (const r of famRows) if (r.family_id) famCount.set(r.family_id, (famCount.get(r.family_id) ?? 0) + 1);
  const siblings = famRows.filter((r) => r.family_id && (famCount.get(r.family_id) ?? 0) > 1).length;

  // All Students rows for the current search and filter
  const page = Math.max(0, Number(sp.page) || 0);
  const allRows = view === "all"
    ? await fetchStudents(supabase, ctx, { q: sp.q, classId: sp.class, sectionId: sp.section, report })
    : [];
  const pageRows = allRows.slice(page * PAGE, page * PAGE + PAGE);
  if (view === "all") await enrichAttendance(supabase, pageRows);

  // Section list rows, in roll order
  const sectionRows = view === "sections" && section
    ? await fetchStudents(supabase, ctx, { sectionId: section.id, order: "roll" })
    : [];

  // Step two of messaging parents: who gets it, and the exact text
  const confirmRows = view === "all" && sp.bulk === "confirm" && selIds.length
    ? await fetchStudents(supabase, ctx, { ids: selIds })
    : [];
  const confirm = confirmRows.length ? bulkFamilies(confirmRows) : null;

  // Add-student form: the next student ID, and the roll prefix that goes with it
  const { data: nextId } = view === "all" ? await supabase.rpc("peek_student_code") : { data: null };
  const idParts = typeof nextId === "string" ? nextId.match(/^(.*-)(\d+)$/) : null;
  const rollPrefix = idParts?.[1] ?? "", rollNext = idParts?.[2] ?? "";

  const listParams = {
    view: "all", q: sp.q, class: effectiveClass, section: sp.section,
    f: report === "all" ? undefined : report,
  };
  const back = href("/principal/students", { ...listParams, page: page ? String(page) : undefined });
  const filterParams = { q: sp.q, class: effectiveClass, section: sp.section, f: report === "all" ? undefined : report };
  const moveTo = ctx.sections.find((s) => s.id === sp.move_to);
  const msgReport = sp.msg_students !== undefined;

  return (
    <>
      <PageHead kick="People" title="Students" sub="Every list of students in one place: search, class lists, section lists, reports and export.">
        <Link href="/principal/students/requests" className="btn-ghost">Sign-up requests{signups ? ` · ${signups}` : ""}</Link>
        <Link href="/principal/students/certificates" className="btn-ghost">Certificates{certWaiting ? ` · ${certWaiting}` : ""}</Link>
        <Link href="/principal/students/board" className="btn-ghost">Board registration</Link>
        <Link href="/principal/students?view=all&add=1#add" className="btn">Add student</Link>
      </PageHead>

      {/* V4: principal sees the state first, then the action */}
      <section className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <div className="col-span-full rounded-[22px] p-[22px] text-white min-[900px]:col-span-2" style={{ background: "#14213D" }}>
          <div className="text-[42px] leading-none font-black tabular-nums">{ctx.enrolled.toLocaleString("en-IN")}</div>
          <div className="mt-1 text-[17px] font-black">Enrolled Students</div>
          <div className="mt-2 text-[13px] leading-6 font-bold" style={{ color: "#BFDBFE" }}>
            {ctx.sections.length} sections · {siblings} siblings · {ctx.newThisSession} new this session<br />
            Fee due {ctx.owingFam.size} families ({rupees(ctx.owingTotalPaisa)}) · At risk {ctx.atRisk} students
          </div>
        </div>
        <Link href="/principal/students?view=all" className="block rounded-[20px] bg-white p-[22px] shadow-[0_10px_24px_rgba(20,33,61,.10)]"
          style={{ borderTop: "7px solid #2563EB", outline: view === "all" ? "3px solid #14213D" : undefined }}>
          <IconBox color="#2563EB"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></IconBox>
          <span className="mt-3 block text-[19px] font-black">Find Student</span>
          <span className="muted block text-[12px]">Name, roll, phone, reg no</span>
        </Link>
        <Link href="/principal/students?view=all&f=absent" className="block rounded-[20px] p-[22px] shadow-[0_10px_24px_rgba(20,33,61,.08)]" style={{ background: "#FEF3C7" }}>
          <IconBox color="#F59E0B"><path d="M12 3 2 20h20L12 3Z" /><path d="M12 10v4M12 17.5v.5" /></IconBox>
          <span className="mt-3 block text-[19px] font-black">Attention List</span>
          <span className="block text-[12px] font-bold" style={{ color: "#92400E" }}>
            {ctx.atRisk} at risk · Absent often, below 50%, fee due
          </span>
        </Link>
      </section>
      <section className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        {([
          ["classes", "#7C3AED", "Class Lists", "Strength, print, Excel", <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15Z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></>],
          ["sections", "#16A34A", "Section Lists", "Roll order, phone, fee", <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></>],
          ["reports", "#DB2777", "Reports", "Left, struck off, passed out, export", <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>],
        ] as const).map(([id, color, label, sub, icon]) => (
          <Link key={id} href={`/principal/students?view=${id}`} className="block rounded-[18px] bg-white p-[18px] shadow-[0_8px_20px_rgba(20,33,61,.08)]"
            style={{ borderTop: `7px solid ${color}`, outline: view === id ? "3px solid #14213D" : undefined }}>
            <span className="flex items-center gap-3">
              <IconBox color={color} small>{icon}</IconBox>
              <span>
                <span className="block text-[18px] font-black">{label}</span>
                <span className="muted block text-[12px]">{sub}</span>
              </span>
            </span>
          </Link>
        ))}
      </section>

      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.moved !== undefined && (
        <div className="notice-ok">
          Moved {num(sp.moved)} student{num(sp.moved) === 1 ? "" : "s"}{moveTo ? ` to ${sectionLabel(moveTo)}` : ""}.
          {num(sp.move_skipped) ? ` ${num(sp.move_skipped)} skipped: already in that section, or not studying.` : ""}
          {" "}The move is recorded, so it can be undone from Classes.
        </div>
      )}
      {msgReport && (
        <div className={num(sp.msg_failed) || sp.msg_channels === "0" ? "notice-warn" : "notice-ok"}>
          Message to parents of {num(sp.msg_students)} ticked student{num(sp.msg_students) === 1 ? "" : "s"} ({num(sp.msg_families)} families):
          {" "}{num(sp.msg_sent)} sent, {num(sp.msg_queued)} still queued, {num(sp.msg_failed)} failed,
          {" "}{num(sp.msg_nonum)} with no mobile number on file.
          {sp.msg_channels === "0" && " No WhatsApp or SMS sending number is connected, so queued messages are waiting in the outbox and have not gone out."}
          {sp.msg_channels !== "0" && num(sp.msg_queued) > 0 && " Queued messages go out with the next delivery run."}
        </div>
      )}


      {view === "all" && (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <form className="flex min-w-[280px] flex-[1_1_420px] flex-wrap gap-2" method="get">
              <input type="hidden" name="view" value="all" />
              {report !== "all" && <input type="hidden" name="f" value={report} />}
              <input className="input min-w-[200px] flex-1" name="q" defaultValue={sp.q} aria-label="Search students"
                placeholder="Name, roll no, reg no or parent phone" />
              <select className="input w-36" name="class" defaultValue={effectiveClass ?? ""} aria-label="Class">
                <option value="">All classes</option>
                {groups.map((g) => <option key={g.classId} value={g.classId}>{g.className}</option>)}
              </select>
              <select className="input w-40" name="section" defaultValue={sp.section ?? ""} aria-label="Section">
                <option value="">All sections</option>
                <option value="none">No class yet</option>
                {groups.map((g) => (
                  <optgroup key={g.classId} label={g.className}>
                    {g.sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
                  </optgroup>
                ))}
              </select>
              <button className="btn-ghost" type="submit">Search</button>
              {(sp.q || sp.class || sp.section) && <Link href={href("/principal/students", { view: "all", f: listParams.f })} className="btn-ghost">Clear</Link>}
            </form>
            <Chips label="Filter students" current={report} items={REPORTS.map((r) => ({
              id: r.id,
              label: r.id === "all" ? "All" : `${r.label} (${reportCount(ctx, r.id)})`,
              href: href("/principal/students", { view: "all", q: sp.q, class: effectiveClass, section: sp.section, f: r.id === "all" ? undefined : r.id }),
            }))} />
          </div>

          {confirm && sp.msg && (
            <section className="card flex flex-col gap-3" style={{ borderColor: "#F97316", borderTop: "7px solid #F97316" }}>
              <h2 className="h2">Check before sending to parents</h2>
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                {[
                  ["Students ticked", confirmRows.length],
                  ["Families", confirm.families.length],
                  ["Will receive it", confirm.withNumber],
                  ["No mobile number", confirm.noNumber + confirm.noFamilyStudents],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-[14px] border-2 border-[#CBD5E1] p-3">
                    <div className="kick" style={{ fontSize: 10 }}>{label}</div>
                    <div className="text-[24px] font-black tabular-nums">{value}</div>
                  </div>
                ))}
              </div>
              <p className="muted text-[14px]">
                One message per family, on WhatsApp, or on SMS where the family asked for SMS.
                {confirm.noNumber + confirm.noFamilyStudents > 0
                  ? " Families with no mobile number on file will not get it. Add their number on the student profile, then send again."
                  : ""}
              </p>
              <div>
                <div className="kick mb-1.5">Exact message parents receive</div>
                <div className="whitespace-pre-wrap rounded-[14px] border-2 border-[#CBD5E1] bg-[#F8FAFC] p-4 text-[15px] font-bold">
                  {bulkFinalText(sp.msg, me.campus_name)}
                </div>
              </div>
              <form className="flex flex-wrap gap-2">
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="sel" value={selIds.join(",")} />
                <input type="hidden" name="message" value={sp.msg} />
                <button className="btn" type="submit" formAction={sendBulkWhatsApp} disabled={!confirm.withNumber}
                  style={!confirm.withNumber ? { opacity: 0.5 } : undefined}>
                  Confirm and send to {confirm.withNumber} famil{confirm.withNumber === 1 ? "y" : "ies"}
                </button>
                <Link href={href("/principal/students", { ...listParams, page: page ? String(page) : undefined, sel: selIds.join(",") })} className="btn-ghost">
                  Cancel, send nothing
                </Link>
              </form>
            </section>
          )}

          <form className="flex flex-col gap-4">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="selected_only" value="1" />
            <section className="card flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="h2">Ticked students</h2>
                <span className="flex flex-wrap gap-3 text-[13px] font-black">
                  <Link href={href("/principal/students", { ...listParams, page: page ? String(page) : undefined, sel: pageRows.map((r) => r.id).join(",") })} className="text-[#2563EB]">Tick this page</Link>
                  {selIds.length > 0 && <Link href={back} className="text-[#2563EB]">Clear ticks</Link>}
                </span>
              </div>
              <p className="muted text-[13px]">
                Tick students in the list below, then message their parents, move them to another section, or export them.
                Ticks apply to this page. Nothing is deleted from here.
              </p>
              <label className="field">Message for parents
                <textarea key={sp.msg ?? ""} className="input" name="message" rows={3} maxLength={500}
                  defaultValue={sp.msg ?? ""} placeholder="Assalam o Alaikum. School will remain closed tomorrow." />
              </label>
              <div className="flex flex-wrap items-end gap-2.5">
                <button className="btn" type="submit" formAction={previewBulkWhatsApp}>WhatsApp parents</button>
                <button className="btn-ghost" type="submit" formMethod="get" formAction="/principal/students/export.csv">Export ticked as CSV</button>
                <label className="field min-w-[200px]">Move ticked to section
                  <select className="input" name="to_section_id" defaultValue="" aria-label="Move ticked students to section">
                    <option value="">Choose section</option>
                    {groups.map((g) => (
                      <optgroup key={g.classId} label={g.className}>
                        {g.sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="field min-w-[180px]">Reason (optional)
                  <input className="input" name="reason" placeholder="Section balancing" />
                </label>
                <button className="btn-ghost" type="submit" formAction={moveBulkSection}>Move students</button>
              </div>
              <p className="muted text-[13px]">
                WhatsApp parents is two steps: first you see how many families will get it and the exact message, and only then you confirm.
              </p>
            </section>

            <section className="card">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="h2">{report === "all" ? "All students" : REPORTS.find((r) => r.id === report)?.label} · {allRows.length}</h2>
                <span className="flex flex-wrap gap-2">
                  <Link href={href("/print/student-list", filterParams)} target="_blank" className="btn-ghost">Print list</Link>
                  <Link href={href("/principal/students/export.csv", filterParams)} className="btn-ghost">Export CSV</Link>
                  {section && <Link href={`/print/board-list?section=${section.id}`} target="_blank" className="btn-ghost">Board list</Link>}
                </span>
              </div>
              <div className="hidden gap-2 px-2 pb-1 md:flex">
                <span className="w-8" /><span className="kick flex-1">Student</span>
                <span className="kick w-20 text-right">Attend.</span>
                <span className="kick w-28 text-right">Fee due</span><span className="w-24" />
              </div>
              {pageRows.map((r) => <StudentLine key={r.id} r={r} checked={selSet.has(r.id)} />)}
              {pageRows.length === 0 && <Empty>No student matches.</Empty>}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="muted text-[12px]">
                  Showing {pageRows.length} of {allRows.length} · attendance last 30 days · fee due is the family balance
                </span>
                <span className="flex gap-3">
                  {page > 0 && <Link href={href("/principal/students", { ...listParams, page: page - 1 ? String(page - 1) : undefined })} className="text-[13px] font-black text-[#2563EB]">‹ Previous</Link>}
                  {(page + 1) * PAGE < allRows.length && <Link href={href("/principal/students", { ...listParams, page: String(page + 1) })} className="text-[13px] font-black text-[#2563EB]">Next ›</Link>}
                </span>
              </div>
            </section>
          </form>

          <details id="add" open={sp.add === "1"} className="card scroll-mt-6">
            <summary className="h2 cursor-pointer">Add a student</summary>
            <form action={addStudent} className="mt-3 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="muted text-[13px]">
                  For a child already admitted. Student ID will be <b>{nextId ?? "given automatically"}</b>.
                </p>
                <Link href="/principal/admissions" className="text-[13px] font-black text-[#2563EB]">New family? Use Admissions →</Link>
              </div>
              <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
                <label className="field">Student name<input className="input" name="full_name" required /></label>
                <label className="field">Class
                  <select className="input" name="section_id" required>
                    {ctx.sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
                  </select>
                </label>
                {rollPrefix ? (
                  <label className="field">Roll no
                    <span className="flex items-stretch">
                      <span className="input flex w-auto items-center rounded-r-none border-r-0 bg-[#f8fafc] font-black">{rollPrefix}</span>
                      <input className="input min-w-0 flex-1 rounded-l-none" name="roll_digits" inputMode="numeric" pattern="[0-9]*" defaultValue={rollNext} aria-label="Roll number digits" />
                    </span>
                    <input type="hidden" name="roll_prefix" value={rollPrefix} />
                  </label>
                ) : <label className="field">Roll no<input className="input" name="roll_no" /></label>}
                <label className="field">Gender
                  <select className="input" name="gender" defaultValue=""><option value="">Not set</option><option value="male">Boy</option><option value="female">Girl</option></select>
                </label>
                <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" /></label>
                <label className="field">Father / guardian<input className="input" name="guardian_name" /></label>
                <label className="field">Father occupation<input className="input" name="guardian_occupation" placeholder="Shopkeeper, teacher, farmer" /></label>
                <label className="field">B-form no<input className="input" name="b_form" inputMode="numeric" placeholder="35202-1234567-1" /></label>
                <label className="field">Monthly fee (Rs)<input className="input" name="monthly_fee" inputMode="numeric" placeholder="3000" /></label>
                <label className="field">Parent mobile<input className="input" name="phone" inputMode="tel" required placeholder="03001234567" /></label>
                <label className="field">Student mobile (if any)<input className="input" name="student_phone" inputMode="tel" placeholder="03001234567" /></label>
                <label className="field">Address<input className="input" name="address" /></label>
              </div>
              <button className="btn self-start" type="submit">Add student</button>
            </form>
          </details>
        </>
      )}

      {view === "classes" && (
        <>
          <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
            {groups.map((g) => (
              <section key={g.classId} className="card flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="h2">Class {g.className}</h2>
                  <span className="tagx g">{g.strength} students</span>
                </div>
                {g.sections.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-[14px] border-2 border-[#E2E8F0] px-3 py-2">
                    <span className="min-w-[110px] flex-1">
                      <span className="block font-black">{sectionLabel(s)}</span>
                      <span className="muted block text-[12px]">
                        {ctx.sectionCounts.get(s.id) ?? 0} students{s.capacity ? ` · room for ${s.capacity}` : ""}
                      </span>
                    </span>
                    <Link href={`/principal/students?view=sections&section=${s.id}`} className="btn-ghost">List</Link>
                    <Link href={`/print/student-list?section=${s.id}`} target="_blank" className="btn-ghost">Print</Link>
                    <Link href={`/principal/students/export.csv?section=${s.id}`} className="btn-ghost">CSV</Link>
                  </div>
                ))}
                {g.sections.length === 0 && <p className="muted text-[13px]">No sections yet.</p>}
                <div className="flex flex-wrap gap-2">
                  <Link href={`/print/student-list?class=${g.classId}`} target="_blank" className="btn">Print whole class</Link>
                  <Link href={`/principal/students/export.csv?class=${g.classId}`} className="btn-ghost">Class CSV</Link>
                  <Link href={`/principal/students?view=all&class=${g.classId}`} className="btn-ghost">Open in All Students</Link>
                </div>
              </section>
            ))}
          </div>
          {groups.length === 0 && <Empty>No classes yet. Add classes and sections first.</Empty>}
          {ctx.noSection > 0 && (
            <div className="notice-warn">
              {ctx.noSection} enrolled student{ctx.noSection === 1 ? " has" : "s have"} no class yet.{" "}
              <Link href="/principal/students?view=all&section=none" className="font-black text-[#2563EB]">See them and move them into a section</Link>
            </div>
          )}
        </>
      )}

      {view === "sections" && (
        <>
          <form className="card flex flex-wrap items-end gap-2.5" method="get">
            <input type="hidden" name="view" value="sections" />
            <label className="field min-w-[180px]">Class
              <select className="input" name="class" defaultValue={effectiveClass ?? ""} aria-label="Class">
                <option value="">All classes</option>
                {groups.map((g) => <option key={g.classId} value={g.classId}>{g.className}</option>)}
              </select>
            </label>
            <label className="field min-w-[200px]">Section
              <select className="input" name="section" defaultValue={sp.section ?? ""} aria-label="Section">
                <option value="">Choose a section</option>
                {(effectiveClass ? groups.filter((g) => g.classId === effectiveClass) : groups).map((g) => (
                  <optgroup key={g.classId} label={g.className}>
                    {g.sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)} · {ctx.sectionCounts.get(s.id) ?? 0} students</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <button className="btn" type="submit">Show list</button>
            {section && (
              <span className="flex flex-wrap gap-2">
                <Link href={`/print/student-list?section=${section.id}`} target="_blank" className="btn-ghost">Print list</Link>
                <Link href={`/print/student-list?section=${section.id}&phone=0`} target="_blank" className="btn-ghost">Print without phone</Link>
                <Link href={`/principal/students/export.csv?section=${section.id}`} className="btn-ghost">Export CSV</Link>
                <Link href={`/print/attendance-sheet?section=${section.id}`} target="_blank" className="btn-ghost">Attendance sheet (no phone)</Link>
                <Link href={`/principal/students?view=all&section=${section.id}`} className="btn-ghost">Message or move students</Link>
              </span>
            )}
          </form>

          {section ? (
            <section className="card">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="h2">Class {sectionLabel(section)} · {sectionRows.length} students, roll order</h2>
                <span className="muted text-[13px]">Fee due is the family balance</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b-2 border-[#CBD5E1] text-left">
                      <th className="kick px-2 py-2">Roll</th><th className="kick px-2 py-2">Reg No</th>
                      <th className="kick px-2 py-2">Student</th><th className="kick px-2 py-2">Father</th>
                      <th className="kick px-2 py-2">Parent phone</th><th className="kick px-2 py-2 text-right">Fee due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionRows.map((r) => (
                      <tr key={r.id} className="border-b border-[#E2E8F0] hover:bg-[#F8FAFC]">
                        <td className="px-2 py-2 font-black tabular-nums">{r.rollNo ?? "—"}</td>
                        <td className="px-2 py-2 tabular-nums">{r.regNo ?? "—"}</td>
                        <td className="px-2 py-2">
                          <Link href={`/principal/students/${r.id}`} className="font-black text-[#14213D] hover:text-[#2563EB]">{r.fullName}</Link>
                        </td>
                        <td className="px-2 py-2">{r.fatherName ?? "—"}</td>
                        <td className="px-2 py-2 tabular-nums">{parentPhone(r) ?? "—"}</td>
                        <td className="px-2 py-2 text-right font-black tabular-nums" style={r.feeDuePaisa ? { color: "#B45309" } : undefined}>
                          {r.feeDuePaisa ? rupees(r.feeDuePaisa) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sectionRows.length === 0 && <Empty>No enrolled student in this section yet.</Empty>}
            </section>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              {(effectiveClass ? groups.filter((g) => g.classId === effectiveClass) : groups)
                .flatMap((g) => g.sections).map((s) => (
                  <Link key={s.id} href={`/principal/students?view=sections&section=${s.id}`}
                    className="card block hover:border-[#2563EB]">
                    <span className="block text-[18px] font-black">Class {sectionLabel(s)}</span>
                    <span className="muted block text-[13px]">{ctx.sectionCounts.get(s.id) ?? 0} students · roll order list, print and CSV</span>
                  </Link>
                ))}
            </div>
          )}
          {ctx.sections.length === 0 && <Empty>No sections yet. Add classes and sections first.</Empty>}
        </>
      )}

      {view === "reports" && (
        <>
          <p className="muted text-[14px]">
            Open a report as a list you can search and act on, print it for the office or a meeting, or export it as CSV for Excel.
            CSV and print carry parent phone numbers unless you choose the no-phone version.
          </p>
          <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
            {REPORTS.map((r) => {
              const params = { f: r.id === "all" ? undefined : r.id };
              return (
                <section key={r.id} className="card flex flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="h2">{r.label}</h2>
                    <span className="text-[28px] leading-8 font-black tabular-nums">{reportCount(ctx, r.id)}</span>
                  </div>
                  <p className="muted flex-1 text-[14px]">{r.about}</p>
                  <div className="flex flex-wrap gap-2">
                    <Link href={href("/principal/students", { view: "all", ...params })} className="btn">Open list</Link>
                    <Link href={href("/print/student-list", params)} target="_blank" className="btn-ghost">Print</Link>
                    <Link href={href("/principal/students/export.csv", params)} className="btn-ghost">CSV</Link>
                    <Link href={href("/principal/students/export.csv", { ...params, phone: "0" })} className="btn-ghost">CSV, no phone</Link>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

function IconBox({ color, small, children }: { color: string; small?: boolean; children: ReactNode }) {
  const size = small ? 52 : 64;
  return (
    <span className="flex flex-none items-center justify-center" style={{ width: size, height: size, borderRadius: 18, background: color }}>
      <svg width={small ? 26 : 32} height={small ? 26 : 32} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
    </span>
  );
}

function StudentLine({ r, checked }: { r: StudentRow; checked: boolean }) {
  const tag: [string, string] = r.status !== "enrolled" ? [STATUS_LABEL[r.status] ?? r.status, r.status === "struck_off" ? "r" : ""]
    : r.absencesRecent >= 3 ? ["Absent often", "r"]
    : r.average != null && r.average < 0.5 ? ["Below 50%", "y"]
    : r.feeDuePaisa > 0 ? ["Fee due", "y"] : ["Good", "g"];
  const phone = parentPhone(r);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[14px] px-2 py-2 hover:bg-[#F8FAFC]">
      <label className="flex w-8 flex-none items-center justify-center" aria-label={`Tick ${r.fullName}`}>
        <input key={`${r.id}-${checked}`} type="checkbox" name="sel" value={r.id} defaultChecked={checked}
          className="h-5 w-5 accent-[#14213D]" />
      </label>
      <Link href={`/principal/students/${r.id}`} className="flex min-w-[240px] flex-1 items-center gap-2.5">
        {r.photoUrl
          ? <img src={r.photoUrl} alt="" className="h-10 w-10 flex-none rounded-full object-cover" />
          : <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#7C3AED] text-[14px] font-black text-white">{ini(r.fullName)}</span>}
        <span className="min-w-0">
          <span className="block truncate font-black">{r.fullName}</span>
          <span className="muted block truncate text-[12px]">
            {r.regNo ? `Reg ${r.regNo} · ` : ""}{classSectionLabel(r)}{r.rollNo ? ` · Roll ${r.rollNo}` : ""}
            {r.fatherName ? ` · ${r.fatherName}` : ""}{phone ? ` · ${phone}` : ""}
          </span>
        </span>
      </Link>
      <span className="w-20 text-right">
        <span className="kick block md:hidden" style={{ fontSize: 9 }}>Attend.</span>
        <span className="font-black tabular-nums">{r.attendanceRate == null ? "—" : pct(r.attendanceRate)}</span>
      </span>
      <span className="w-28 text-right">
        <span className="kick block md:hidden" style={{ fontSize: 9 }}>Fee due</span>
        <span className="font-black tabular-nums" style={r.feeDuePaisa ? { color: "#B45309" } : undefined}>
          {r.feeDuePaisa ? rupees(r.feeDuePaisa) : "—"}
        </span>
      </span>
      <span className={`tagx ${tag[1]} w-24 justify-center text-center`}>{tag[0]}</span>
    </div>
  );
}
