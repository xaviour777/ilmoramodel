import Link from "next/link";
import { moduleOn } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { Tabs } from "@/components/tabs";
import { shortDate } from "@/lib/format";
import { CERT_TITLE, REQ_STATUS, isCertKind } from "@/lib/certificates";
import { classTabs } from "../extra-tabs";
import { classSections } from "../sections";
import { saveCertRemark, teacherAskCertificate } from "./actions";

// Certificates for the class teacher: write the conduct remark when a parent asks for a character
// certificate, and ask the office for achievement certificates (position, sports, competitions).
export default async function ClassCertificates({ searchParams }: { searchParams: Promise<{ section?: string; saved?: string; error?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const sections = await classSections(me);
  const sec = sections.find((s) => s.id === sp.section) ?? sections[0];
  if (!sec) return <><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#16A34A] pl-3">Certificates</h1><p className="muted">You don&apos;t teach any section yet.</p></>;
  const tabs = classTabs(sec.id, await moduleOn("passport"));
  const supabase = await createClient();
  const [{ data: kids }, { data: reqs }, { data: certs }] = await Promise.all([
    supabase.from("students").select("id, full_name").eq("section_id", sec.id).eq("status", "enrolled").order("full_name"),
    supabase.from("certificate_requests").select("id, student_id, kind, title, reason, status, teacher_remark, requested_role, created_at").eq("section_id", sec.id).order("created_at", { ascending: false }).limit(60),
    supabase.from("student_certificates").select("id, student_id, kind, title, serial_no, issued_on, students!inner(section_id)").eq("students.section_id", sec.id).order("issued_on", { ascending: false }).limit(40),
  ]);
  const name = new Map((kids ?? []).map((k) => [k.id, k.full_name]));
  const pending = (reqs ?? []).filter((r) => r.status === "pending");
  const title = (k: string) => (isCertKind(k) ? CERT_TITLE[k] : k);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#16A34A] pl-3">Certificates</h1><p className="muted text-base">{sec.label}: add your remark when a parent asks for a character certificate, and ask the office for achievement certificates.</p></div>
        <Tabs current="certificates" tabs={tabs} />
      </div>
      <div className="flex flex-wrap gap-2">{sections.map((s) => <Link key={s.id} href={`/teacher/class/certificates?section=${s.id}`} className="chip inline-flex min-h-[36px] items-center rounded-full border-2 border-[#CBD5E1] bg-white px-3 text-[14px] font-extrabold text-[#14213D]" style={s.id === sec.id ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" } : undefined}>{s.label}</Link>)}</div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.saved === "remark" ? "Remark saved. It prints on the certificate." : "Sent to the office."}</div>}

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm flex flex-col gap-2">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Waiting at the office ({pending.length})</h2>
          {pending.length === 0 && <p className="muted">Nothing waiting for {sec.label}.</p>}
          {pending.map((r) => (
            <div key={r.id} className="flex flex-col gap-2 border-t-2 border-[#f1f5f9] pt-2 first:border-0 first:pt-0">
              <div className="font-black">{name.get(r.student_id) ?? "Child"} · {title(r.kind)}{r.title ? `: ${r.title}` : ""}</div>
              <div className="muted text-[15px]">Asked by the {r.requested_role} on {shortDate(r.created_at.slice(0, 10))}{r.reason ? ` · ${r.reason}` : ""}</div>
              {r.kind === "character" && (
                <form action={saveCertRemark} className="flex flex-wrap gap-2">
                  <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="section" value={sec.id} />
                  <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] flex-1" name="remark" defaultValue={r.teacher_remark ?? ""} placeholder="Conduct remark, e.g. Punctual, respectful, helps others" required />
                  <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" type="submit">{r.teacher_remark ? "Update remark" : "Add remark"}</button>
                </form>
              )}
            </div>
          ))}
          {(reqs ?? []).some((r) => r.status !== "pending") && <h3 className="mt-2 font-black">Done</h3>}
          {(reqs ?? []).filter((r) => r.status !== "pending").slice(0, 15).map((r) => (
            <div key={r.id} className="muted flex justify-between gap-2 text-[15px]"><span>{name.get(r.student_id) ?? "Child"} · {title(r.kind)}{r.title ? `: ${r.title}` : ""}</span><span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${REQ_STATUS[r.status]?.[1]}`}>{REQ_STATUS[r.status]?.[0]}</span></div>
          ))}
        </section>

        <form action={teacherAskCertificate} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm flex flex-col gap-2">
          <input type="hidden" name="section" value={sec.id} />
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Ask the office for a certificate</h2>
          <div className="grid gap-2 md:grid-cols-2">
            <label className="field text-[15px] font-extrabold text-[#14213D] text-[15px]">Certificate<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="kind" defaultValue="achievement">
              {(["achievement", "character", "bonafide"] as const).map((k) => <option key={k} value={k}>{CERT_TITLE[k]}</option>)}
            </select></label>
            <label className="field text-[15px] font-extrabold text-[#14213D] text-[15px]">Title (for achievement)<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="title" placeholder="e.g. Best Attendance, Science Fair 1st" /></label>
          </div>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-[15px]">Note to the office (optional)<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="reason" /></label>
          <div className="flex max-h-80 flex-col gap-1 overflow-auto">
            {(kids ?? []).map((k) => <label key={k.id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm"><input type="checkbox" name="pick" value={k.id} className="h-7 w-7" /><span className="font-extrabold">{k.full_name}</span></label>)}
          </div>
          <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-start" type="submit">Send to the office</button>
          <p className="muted text-[14px]">Exam position certificates can also be made by the office from the results, all at once.</p>
        </form>
      </div>

      {(certs ?? []).length > 0 && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Issued to {sec.label}</h2>
          {(certs ?? []).map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#f1f5f9] py-2 first:border-0">
              <span className="font-extrabold">{name.get(c.student_id) ?? "Child"} · {title(c.kind)}{c.title ? `: ${c.title}` : ""} <span className="muted text-[14px]">{c.serial_no} · {shortDate(c.issued_on)}</span></span>
              <Link href={`/print/certificate/${c.student_id}?cert=${c.id}`} target="_blank" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" style={{ minHeight: 34 }}>View</Link>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
