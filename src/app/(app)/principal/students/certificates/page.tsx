import Link from "next/link";
import { headers } from "next/headers";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { Tabs } from "@/components/tabs";
import { SendButton } from "@/components/send-button";
import { mobilePK } from "@/lib/messages";
import { shortDate, todayPK } from "@/lib/format";
import { positions, ordinal } from "@/lib/exam-flow";
import { CERT_LABEL } from "@/lib/student360";
import { CERT_TITLE, isCertKind } from "@/lib/certificates";
import { issueAchievements, issueCert, refuseCertRequest, saveSignature } from "./actions";

type Sp = { tab?: string; kind?: string; month?: string; q?: string; exam?: string; class?: string; error?: string; saved?: string };
const TABS = [["requests", "Requests"], ["register", "Register"], ["achievements", "Achievements"], ["signature", "Signature"]] as const;

// Student certificates for the whole campus: requests from parents and teachers, every certificate issued,
// achievement certificates for many students at once, and the principal's signature for the print.
export default async function CertificatesPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const tab = TABS.some(([t]) => t === sp.tab) ? sp.tab! : "requests";
  const supabase = await createClient();
  const { count: waiting } = await supabase.from("certificate_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="v7-head">
          <div className="kick"><Link href="/principal/students" className="hover:underline">Students</Link></div>
          <h1 className="h1">Certificates</h1>
          <p className="muted text-base">Parents ask from their app, class teachers add a conduct remark, the office issues and prints. Every certificate has a QR that anyone can scan to check it.</p>
        </div>
      </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">{sp.saved === "refused" ? "Refused. The parent sees your note." : "Saved."}</div>}
      <Tabs current={tab} tabs={TABS.map(([t, l]) => ({ id: t, label: t === "requests" && waiting ? `${l} · ${waiting}` : l, href: `/principal/students/certificates?tab=${t}` }))} />
      {tab === "requests" && <Requests />}
      {tab === "register" && <Register sp={sp} />}
      {tab === "achievements" && <Achievements sp={sp} />}
      {tab === "signature" && <Signature canEdit={me.role !== "accountant"} campusId={me.campus_id} />}
    </>
  );
}

async function Requests() {
  const supabase = await createClient();
  const { data } = await supabase.from("certificate_requests")
    .select("id, student_id, kind, title, reason, requested_role, teacher_remark, created_at, profiles!certificate_requests_requested_by_fkey(full_name), students(full_name, family_id, sections(name, classes(name)))")
    .eq("status", "pending").order("created_at").limit(200);
  type R = { id: string; student_id: string; kind: string; title: string | null; reason: string | null; requested_role: string | null; teacher_remark: string | null; created_at: string;
    profiles: { full_name: string } | null; students: { full_name: string; family_id: string | null; sections: { name: string; classes: { name: string } } | null } | null };
  const rows = (data ?? []) as unknown as R[];
  const fams = [...new Set(rows.map((r) => r.students?.family_id).filter(Boolean))] as string[];
  const { data: bal } = fams.length ? await supabase.from("family_balances").select("family_id, balance_paisa").in("family_id", fams) : { data: [] };
  const owed = new Map((bal ?? []).map((b) => [b.family_id, Number(b.balance_paisa)]));
  const back = "/principal/students/certificates?tab=requests";
  if (!rows.length) return <section className="card"><p className="muted">No requests waiting. Parents ask from their app (Leave and requests), teachers from My class → Certificates.</p></section>;
  return (
    <section className="card flex flex-col gap-1">
      {rows.map((r) => {
        const due = owed.get(r.students?.family_id ?? "") ?? 0;
        return (
          <div key={r.id} className="flex flex-col gap-2 border-t-2 border-[#E2E8F0] py-3 first:border-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/principal/students/${r.student_id}?tab=certificates`} className="font-black hover:underline">{r.students?.full_name}{r.students?.sections ? ` · ${r.students.sections.classes.name} ${r.students.sections.name}` : ""}</Link>
              <span className="pill pill-orange">{CERT_LABEL[r.kind] ?? r.kind}{r.title ? `: ${r.title}` : ""}</span>
            </div>
            <div className="muted text-sm">Asked by {r.profiles?.full_name ?? "—"} ({r.requested_role}) on {shortDate(r.created_at.slice(0, 10))}{r.reason ? ` · "${r.reason}"` : ""}</div>
            {r.kind === "character" && <div className="text-sm">{r.teacher_remark ? <>Class teacher: <i>&ldquo;{r.teacher_remark}&rdquo;</i></> : <span className="muted">Class teacher has not written a remark yet.</span>}</div>}
            {(r.kind === "leaving" || r.kind === "fee") && due > 0 && <div className="notice-warn text-sm">Family owes Rs {Math.round(due / 100).toLocaleString("en-PK")}. Collect first{r.kind === "leaving" ? ", or the principal can issue it anyway from the student's page" : ""}.</div>}
            <div className="flex flex-wrap gap-2">
              <form action={issueCert}>
                <input type="hidden" name="student_id" value={r.student_id} /><input type="hidden" name="kind" value={r.kind} /><input type="hidden" name="request_id" value={r.id} />
                <input type="hidden" name="back" value={`/principal/students/${r.student_id}?tab=certificates`} />
                <button className="btn" style={{ minHeight: 48 }} type="submit">Issue and print</button>
              </form>
              <form action={refuseCertRequest} className="flex flex-1 gap-2">
                <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="back" value={back} />
                <input className="input flex-1" style={{ minHeight: 48 }} name="note" placeholder="Why refused (the parent sees it)" />
                <button className="btn-ghost" style={{ minHeight: 48 }} type="submit">Refuse</button>
              </form>
            </div>
          </div>
        );
      })}
    </section>
  );
}

async function Register({ sp }: { sp: Sp }) {
  const supabase = await createClient();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : "";
  let q = supabase.from("student_certificates")
    .select("id, student_id, kind, serial_no, issued_on, title, override_by, profiles!student_certificates_issued_by_fkey(full_name), students(full_name, families(phone, reminder_phone))")
    .order("created_at", { ascending: false }).limit(300);
  if (sp.kind && isCertKind(sp.kind)) q = q.eq("kind", sp.kind);
  if (month) {
    const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
    q = q.gte("issued_on", `${month}-01`).lt("issued_on", next);
  }
  const { data } = await q;
  type C = { id: string; student_id: string; kind: string; serial_no: string; issued_on: string; title: string | null; override_by: string | null; profiles: { full_name: string } | null;
    students: { full_name: string; families: { phone: string | null; reminder_phone: string | null } | null } | null };
  const term = (sp.q ?? "").toLowerCase();
  const rows = ((data ?? []) as unknown as C[]).filter((c) => !term || c.students?.full_name.toLowerCase().includes(term) || c.serial_no.toLowerCase().includes(term));
  const h = await headers();
  const site = `https://${h.get("x-school-domain") ?? h.get("host") ?? ""}`;
  return (
    <section className="card flex flex-col gap-2">
      <form className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="register" />
        <label className="field text-xs">Kind<select className="input" name="kind" defaultValue={sp.kind ?? ""}><option value="">All</option>{Object.entries(CERT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field text-xs">Month<input className="input" type="month" name="month" defaultValue={month} max={todayPK().slice(0, 7)} /></label>
        <label className="field flex-1 text-xs">Name or serial<input className="input" name="q" defaultValue={sp.q ?? ""} /></label>
        <button className="btn-ghost" type="submit">Show</button>
      </form>
      <p className="muted text-sm">{rows.length} certificate{rows.length === 1 ? "" : "s"}{rows.length === 300 ? " (latest 300)" : ""}</p>
      <table className="tbl">
        <thead><tr><th>Serial</th><th>Student</th><th>Certificate</th><th>Date</th><th>By</th><th /></tr></thead>
        <tbody>
          {rows.map((c) => {
            const phone = mobilePK(c.students?.families?.reminder_phone ?? c.students?.families?.phone ?? "");
            const name = isCertKind(c.kind) ? CERT_TITLE[c.kind] : c.kind;
            return (
              <tr key={c.id}>
                <td className="tabular-nums">{c.serial_no}</td>
                <td><Link href={`/principal/students/${c.student_id}?tab=certificates`} className="hover:underline">{c.students?.full_name}</Link></td>
                <td>{CERT_LABEL[c.kind] ?? c.kind}{c.title ? `: ${c.title}` : ""}{c.override_by ? <span className="pill pill-orange ml-1">dues</span> : null}</td>
                <td className="whitespace-nowrap">{shortDate(c.issued_on)}</td>
                <td className="muted">{c.profiles?.full_name ?? ""}</td>
                <td className="flex flex-wrap gap-1.5">
                  <Link href={`/print/certificate/${c.student_id}?cert=${c.id}`} target="_blank" className="btn-ghost" style={{ minHeight: 48, fontSize: 15 }}>Print</Link>
                  {phone && <SendButton channel="whatsapp" phone={phone} kind="notice" label="WhatsApp"
                    body={`Assalam o Alaikum. The ${name}${c.title ? ` (${c.title})` : ""} for ${c.students?.full_name} is ready, serial ${c.serial_no}. Please collect it from the school office. Verify it here: ${site}/verify/cert/${c.id}`} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

async function Achievements({ sp }: { sp: Sp }) {
  const supabase = await createClient();
  const [{ data: exams }, { data: classes }] = await Promise.all([
    supabase.from("exams").select("id, name, starts_on").order("starts_on", { ascending: false }).limit(30),
    supabase.from("classes").select("id, name, sort").order("sort"),
  ]);
  const cls = (classes ?? []).find((c) => c.id === sp.class);
  const exam = (exams ?? []).find((e) => e.id === sp.exam);
  let list: { id: string; full_name: string; section: string; total: number; pos: number }[] = [];
  if (cls) {
    const { data: kids } = await supabase.from("students").select("id, full_name, sections!inner(name, class_id)").eq("status", "enrolled").eq("sections.class_id", cls.id).order("full_name");
    const base = ((kids ?? []) as unknown as { id: string; full_name: string; sections: { name: string } }[]).map((k) => ({ id: k.id, full_name: k.full_name, section: k.sections.name, total: 0 }));
    if (exam && base.length) {
      const { data: marks } = await supabase.from("marks").select("student_id, obtained, is_absent").eq("exam_id", exam.id).in("student_id", base.map((b) => b.id));
      const tot = new Map<string, number>();
      for (const m of marks ?? []) if (!m.is_absent && m.obtained != null) tot.set(m.student_id, (tot.get(m.student_id) ?? 0) + Number(m.obtained));
      list = positions(base.map((b) => ({ ...b, total: tot.get(b.id) ?? 0 })).filter((b) => tot.has(b.id)));
    } else list = base.map((b) => ({ ...b, pos: 0 }));
  }
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_2fr] xl:items-start">
      <form className="card flex flex-col gap-2">
        <input type="hidden" name="tab" value="achievements" />
        <h2 className="h2">Who gets one?</h2>
        <label className="field text-sm">Class<select className="input" name="class" defaultValue={sp.class ?? ""} required><option value="">Choose…</option>{(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field text-sm">Exam (for 1st, 2nd, 3rd position)<select className="input" name="exam" defaultValue={sp.exam ?? ""}><option value="">No exam: I&apos;ll pick students</option>{(exams ?? []).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <button className="btn-ghost self-start" type="submit">Show students</button>
        <p className="muted text-sm">With an exam, the top three by total marks are ticked and titled for you. Without one, tick anyone and write the title (sports day, best attendance, competition).</p>
      </form>
      {cls && (
        <form action={issueAchievements} className="card flex flex-col gap-2">
          <h2 className="h2">{cls.name}{exam ? ` · ${exam.name}` : ""}</h2>
          {list.length === 0 ? <p className="muted">{exam ? "No marks entered for this class in this exam." : "No students in this class."}</p> : (
            <>
              {!exam && <label className="field text-sm">Title for everyone ticked<input className="input" name="title" placeholder="e.g. Best Attendance 2026, Sports Day 100m 1st" /></label>}
              <div className="flex flex-col gap-1">
                {list.map((k) => (
                  <label key={k.id} className="row-box flex-wrap">
                    <input type="checkbox" name="pick" value={k.id} className="h-5 w-5" defaultChecked={exam ? k.pos <= 3 : false} />
                    <span className="min-w-40 flex-1 font-extrabold">{k.full_name} <span className="muted text-xs">{k.section}{exam ? ` · ${k.total} marks · ${ordinal(k.pos)}` : ""}</span></span>
                    {exam && <input className="input min-h-[48px] flex-1 py-1 text-sm" name={`title:${k.id}`} defaultValue={k.pos <= 3 ? `${ordinal(k.pos)} Position in ${cls.name}, ${exam.name}` : ""} placeholder="Title" aria-label={`Title for ${k.full_name}`} />}
                  </label>
                ))}
              </div>
              <button className="btn self-start" type="submit">Issue and print all ticked</button>
            </>
          )}
        </form>
      )}
    </div>
  );
}

async function Signature({ canEdit, campusId }: { canEdit: boolean; campusId: string }) {
  const supabase = await createClient();
  const { data: c } = await supabase.from("campuses").select("name, principal_name, principal_signature_url").eq("id", campusId).maybeSingle();
  return (
    <form action={saveSignature} className="card flex max-w-xl flex-col gap-3">
      <h2 className="h2">Principal&apos;s signature · {c?.name}</h2>
      <p className="muted text-sm">Printed above the signature line on every certificate of this campus. Sign on white paper, take a photo, crop it close. The stamp is still put by hand.</p>
      {c?.principal_signature_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={c.principal_signature_url} alt="Signature" style={{ height: 70, width: "auto", alignSelf: "flex-start", background: "#fff", padding: 6, borderRadius: 8 }} />
        : <p className="muted text-sm">No signature yet: certificates show an empty line to sign by hand.</p>}
      <label className="field">Name under the signature<input className="input" name="principal_name" defaultValue={c?.principal_name ?? ""} placeholder="e.g. Saim Ahmed" disabled={!canEdit} /></label>
      <label className="field">Signature picture (PNG or JPG, under 1 MB)<input className="input" type="file" name="signature" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} /></label>
      {canEdit ? (
        <div className="flex gap-2">
          <button className="btn" type="submit">Save</button>
          {c?.principal_signature_url && <button className="btn-ghost" type="submit" name="remove" value="1">Remove picture</button>}
        </div>
      ) : <p className="muted text-sm">Only the principal can change this.</p>}
    </form>
  );
}
