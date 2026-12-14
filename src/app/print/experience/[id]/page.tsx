import { notFound } from "next/navigation";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { rupees, shortDate, todayPK } from "@/lib/format";
import { printSchool } from "@/lib/print-school";
import { CertPage, DesignPicker, pickDesign } from "@/components/letterhead";
import { PrintButton } from "../../paper-check/[id]/print-button";

type Search = { kind?: string; design?: string; to?: string; taught?: string; note?: string };
const TITLE: Record<string, string> = { experience: "Experience Certificate", salary: "Salary Certificate", noc: "No Objection Certificate" };
const ROLE: Record<string, string> = { principal: "Principal", teacher: "Teacher", accountant: "Accountant", owner: "Director" };
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Letters for a staff member, printed by the principal: experience certificate, salary certificate, NOC.
// The facts come from the staff record (joining date, designation, CNIC, salary); the last working day,
// classes taught and an extra line are typed above the page and are not saved.
export default async function StaffLetter({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const { id } = await params;
  const q = await searchParams;
  const kind = TITLE[q.kind ?? ""] ? q.kind! : "experience";
  const design = pickDesign(q.design, "simple");
  const supabase = await createClient();
  const [{ data: p }, { data: d }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, role, employee_code, is_active, campuses(name, city)").eq("id", id).maybeSingle(),
    supabase.from("staff_details").select("designation, cnic, gender, father_or_husband, marital_status, joining_date, basic_salary_paisa, allowance_paisa").eq("profile_id", id).maybeSingle(),
  ]);
  if (!p || !ROLE[p.role]) notFound();
  const camp = p.campuses as unknown as { name: string; city: string | null } | null;
  const school = await printSchool(camp?.name ?? me.campus_name, camp?.city);
  const today = todayPK();
  const to = isDate(q.to) ? q.to! : "";
  const female = d?.gender === "female";
  const [he, his, him] = d?.gender === "male" ? ["he", "his", "him"] : female ? ["she", "her", "her"] : ["they", "their", "them"];
  const title = d?.gender === "male" ? "Mr." : female ? (d?.marital_status === "married" ? "Mrs." : "Ms.") : "";
  const rel = d?.father_or_husband ? `, ${female ? (d?.marital_status === "married" ? "wife of" : "daughter of") : d?.gender === "male" ? "son of" : "child of"} ${d.father_or_husband}` : "";
  const post = d?.designation || ROLE[p.role];
  const who = `${title ? `${title} ` : ""}${p.full_name}${rel}${d?.cnic ? `, CNIC ${d.cnic}` : ""}`;
  const where = `${school.name}, ${school.campus}`;
  const since = d?.joining_date ? shortDate(d.joining_date) : null;
  const until = to ? shortDate(to) : p.is_active ? "date" : null;
  const taught = (q.taught ?? "").trim().slice(0, 160);
  const note = (q.note ?? "").trim().slice(0, 300);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const pay = Number(d?.basic_salary_paisa ?? 0) + Number(d?.allowance_paisa ?? 0);

  const paras: string[] = kind === "experience" ? [
    `This is to certify that ${who} ${to || !p.is_active ? "served" : "has been serving"} at ${where} as ${post}${since ? ` from ${since}` : ""}${until ? (until === "date" ? " till date" : ` to ${until}`) : ""}.`,
    taught ? `During this period ${he} taught ${taught}.` : "",
    `${cap(he)} ${he === "they" ? "were" : "was"} found hardworking, punctual and sincere in ${his} duties. ${cap(his)} conduct with students, parents and colleagues remained good throughout.`,
    note,
    `We wish ${him} success in ${his} future career.`,
  ] : kind === "salary" ? [
    `This is to certify that ${who} is working at ${where} as ${post}${since ? ` since ${since}` : ""}.`,
    pay ? `${cap(his)} present monthly salary is ${rupees(pay)}${Number(d?.allowance_paisa) ? ` (basic ${rupees(Number(d?.basic_salary_paisa))} and allowances ${rupees(Number(d?.allowance_paisa))})` : ""}.` : `${cap(his)} monthly salary is as per school record.`,
    note,
    `This certificate is issued on ${his} request for whatever purpose it may serve.`,
  ] : [
    `This is to certify that ${who} is working at ${where} as ${post}${since ? ` since ${since}` : ""}.`,
    `The school has no objection to ${his} ${note || "applying for higher studies or another post"}.`,
    `This certificate is issued on ${his} request.`,
  ];

  const keep = (o: Partial<Search>) => `/print/experience/${id}?${new URLSearchParams(Object.entries({ kind, design, to: q.to, taught: q.taught, note: q.note, ...o }).filter(([, v]) => v) as [string, string][]).toString()}`;
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } @page { size: A4; margin: 0 } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-col gap-3 rounded-2xl bg-white p-4" style={{ fontFamily: "system-ui, sans-serif" }}>
        <div className="flex flex-wrap gap-2">
          {Object.entries(TITLE).map(([k, v]) => <a key={k} href={keep({ kind: k })} className={`pill ${k === kind ? "pill-blue" : "pill-gray"}`}>{v}</a>)}
        </div>
        <DesignPicker current={design} href={(dd) => keep({ design: dd })} />
        <form className="grid gap-2 sm:grid-cols-3" action={`/print/experience/${id}`}>
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="design" value={design} />
          {kind === "experience" && <label className="field text-sm">Last working day (empty = till date)<input className="input" type="date" name="to" defaultValue={to} max={today} /></label>}
          {kind === "experience" && <label className="field text-sm">Subjects / classes taught<input className="input" name="taught" defaultValue={q.taught ?? ""} placeholder="Mathematics to Class 9 and 10" maxLength={160} /></label>}
          <label className="field text-sm">{kind === "noc" ? "No objection to" : "Extra line (optional)"}<input className="input" name="note" defaultValue={q.note ?? ""} maxLength={300} placeholder={kind === "noc" ? "applying for M.Ed at a university" : ""} /></label>
          <div className="flex items-end gap-2 sm:col-span-3"><button className="btn-ghost" type="submit">Update letter</button><PrintButton /></div>
        </form>
        {(!d?.joining_date || !d?.cnic || !d?.gender) && <p className="text-sm" style={{ color: "#b45309" }}>Missing in the staff record: {[!d?.joining_date && "joining date", !d?.cnic && "CNIC", !d?.gender && "gender"].filter(Boolean).join(", ")}. Add it in Staff → {p.full_name} for a complete letter.</p>}
      </div>
      <CertPage design={design} school={school} title={TITLE[kind]}
        meta={<><span>Ref. {kind.slice(0, 3).toUpperCase()}-{p.employee_code ?? p.id.slice(0, 6)}-{today.replace(/-/g, "")}</span><span>Date: {shortDate(today)}</span></>}
        footer={<div style={{ display: "flex", justifyContent: "flex-end" }}><div style={{ textAlign: "center", fontSize: "11pt" }}><div style={{ borderTop: "1px solid #000", width: "60mm", paddingTop: 4 }}>Principal · signature & stamp</div></div></div>}>
        {paras.filter(Boolean).map((t, i) => <p key={i} style={{ margin: "0 0 4mm" }}>{t}</p>)}
      </CertPage>
    </div>
  );
}
