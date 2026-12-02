import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { stateOf } from "@/lib/super";
import { todayPK, shortDate } from "@/lib/format";
import { PageHead, Stats, Stat, Empty, Insight } from "@/components/ilm";
import { setStatus, setDemo } from "../actions";

type D = { id: string; kind: string; ref_name: string | null; ref_phone: string | null; ref_email: string | null; ref_type: string | null; school_name: string; contact_name: string; phone: string; email: string | null; city: string | null; students: string | null; campuses: number | null;
  message: string | null; preferred_time: string | null; source: string | null; status: string; admin_note: string | null; school_id: string | null; school: string | null; created_at: string };

const REF_TYPE: Record<string, string> = { school_owner: "school owner", principal: "principal", teacher: "teacher", influencer: "influencer", other: "other" };

type O = { id: string; name: string; status: string; trial_ends_on: string | null; created_at: string; classes: number; students: number; teachers: number; fee_rows: number; attendance_days_14: number; payments: number };

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("super_onboarding");
  const demos = ((await supabase.rpc("super_demo_requests")).data ?? []) as D[];
  const openDemos = demos.filter((d) => d.status === "new" || d.status === "contacted");
  const doneDemos = demos.filter((d) => d.status === "approved" || d.status === "rejected").slice(0, 10);
  const today = todayPK();
  const rows = ((data ?? []) as O[]).map((s) => {
    const steps = [s.classes > 0, s.students > 0, s.teachers > 0, s.fee_rows > 0, s.attendance_days_14 > 0];
    return { ...s, st: stateOf(s, today), steps, ready: Math.round((steps.filter(Boolean).length / steps.length) * 100) };
  });
  const trials = rows.filter((s) => s.st.id === "trial" || s.st.id === "expired");
  const stuck = rows.filter((s) => s.students === 0);
  const live = rows.filter((s) => s.ready === 100);
  const tag = (ok: boolean, v: string) => <span className={`tagx ${ok ? "g" : "r"}`}>{v}</span>;
  const btn = { minHeight: 34, padding: "0 10px", fontSize: 12 } as const;

  return (
    <>
      <PageHead kick="Platform" title="Onboarding and trials" sub="From a new school to one that uses Prinqo every day.">
        <Link href="/super/new" className="btn">Add a school</Link>
      </PageHead>
      {(sp.error || error) && <div className="notice-bad">{sp.error ?? error?.message}</div>}
      {sp.saved && <div className="notice-ok">Saved.</div>}
      <Stats>
        <Stat label="On trial" value={rows.filter((s) => s.st.id === "trial").length} sub={`${rows.filter((s) => s.st.id === "expired").length} trial ended`} />
        <Stat label="Fully set up" value={live.length} tone="#15803d" sub={`of ${rows.length} schools`} />
        <Stat label="Stuck in setup" value={stuck.length} tone={stuck.length ? "#c2410c" : undefined} sub="no students added" />
        <Stat label="Trials to paid" value={rows.filter((s) => s.st.id === "active").length} sub="schools now active" />
      </Stats>

      <section className="card" id="demos">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="h2">Demo requests and referrals from the website</h2>
          <span className="muted text-[12px]">{demos.filter((d) => d.status === "new").length} new · Create school makes a new, empty school with its own logins</span></div>
        {openDemos.length === 0 && <div className="mt-2"><Empty>No demo request or referral waiting.</Empty></div>}
        {openDemos.map((d) => {
          const wa = `https://wa.me/92${d.phone.replace(/^0/, "")}`;
          return (
            <div key={d.id} className="flex flex-wrap items-start gap-2.5 border-t-2 border-[#f1f5f9] py-2.5">
              <div className="min-w-0 flex-[1_1_260px]">
                <div className="font-black">{d.school_name} <span className={`tagx ${d.status === "new" ? "r" : "g"}`}>{d.status === "new" ? "New" : "Contacted"}</span>
                  {d.kind !== "demo" && <span className="tagx g ml-1">{d.kind === "referral" ? "Referral" : "Wants to be an affiliate"}</span>}</div>
                <div className="text-[13px]">{d.contact_name} · <a className="font-bold text-[#0369a1]" href={`tel:${d.phone}`}>{d.phone}</a> · <a className="font-bold text-[#15803d]" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>{d.email ? ` · ${d.email}` : ""}</div>
                <div className="muted text-[12px]">{[d.city, d.students && `${d.students} students`, d.campuses && `${d.campuses} campus${d.campuses === 1 ? "" : "es"}`, d.preferred_time && `call: ${d.preferred_time}`, `asked ${shortDate(d.created_at.slice(0, 10))}`].filter(Boolean).join(" · ")}</div>
                {d.kind === "referral" && d.ref_name && <div className="mt-1 text-[13px]">Referred by <b>{d.ref_name}</b>{d.ref_type ? ` (${REF_TYPE[d.ref_type] ?? d.ref_type})` : ""} · <a className="font-bold text-[#0369a1]" href={`tel:${d.ref_phone}`}>{d.ref_phone}</a>{d.ref_email ? ` · ${d.ref_email}` : ""}</div>}
                {d.kind === "affiliate" && d.ref_type && <div className="mt-1 text-[13px]">Is a {REF_TYPE[d.ref_type] ?? d.ref_type}</div>}
                {d.message && <div className="mt-1 text-[13px]">“{d.message}”</div>}
                {d.admin_note && <div className="muted mt-1 text-[12px]">Note: {d.admin_note}</div>}
              </div>
              <form action={setDemo} className="flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={d.id} />
                <input className="input" style={{ minHeight: 34, width: 170, fontSize: 12 }} name="note" placeholder="Note (optional)" />
                {d.status === "new" && <button className="btn-ghost" style={btn} type="submit" name="status" value="contacted">Contacted</button>}
                <button className="btn-ghost" style={btn} type="submit" name="status" value="rejected">Not now</button>
              </form>
              {d.kind !== "affiliate" && <Link href={`/super/new?demo=${d.id}`} className="btn" style={btn}>Create school</Link>}
            </div>
          );
        })}
        {doneDemos.length > 0 && (
          <details className="mt-2"><summary className="muted cursor-pointer text-[12px] font-bold">Done ({doneDemos.length})</summary>
            {doneDemos.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-2 border-t-2 border-[#f1f5f9] py-2 text-[13px]">
                <span className="font-bold">{d.school_name}</span><span className="muted">{d.contact_name} · {d.phone}{d.ref_name ? ` · referred by ${d.ref_name}` : ""}</span>
                {d.status === "approved" && d.school_id
                  ? <Link href={`/super/${d.school_id}`} className="tagx g">School made: {d.school ?? "open"}</Link>
                  : <span className="tagx r">Not now</span>}
              </div>
            ))}
          </details>
        )}
      </section>

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="h2">Setup checklist per school</h2><span className="muted text-[12px]">what each school has done</span></div>
        <div className="tbl mt-2.5 overflow-x-auto"><table className="w-full min-w-[860px]">
          <thead><tr>{["School", "Status", "Classes", "Students", "Teachers", "Fee setup", "Attendance (14 days)", "Ready"].map((h) => <th key={h} className="text-left">{h}</th>)}</tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id}>
              <td><Link href={`/super/${s.id}`} className="font-black text-[#0369a1]">{s.name}</Link><span className="muted block text-[12px]">added {shortDate(s.created_at.slice(0, 10))}</span></td>
              <td><span className={`tagx ${s.st.tone}`}>{s.st.label}</span></td>
              <td>{tag(s.classes > 0, s.classes > 0 ? "Done" : "No")}</td>
              <td>{tag(s.students > 0, String(s.students))}</td>
              <td>{tag(s.teachers > 0, String(s.teachers))}</td>
              <td>{tag(s.fee_rows > 0, s.fee_rows > 0 ? "Done" : "No")}</td>
              <td>{tag(s.attendance_days_14 > 0, s.attendance_days_14 > 0 ? `${s.attendance_days_14} days` : "No")}</td>
              <td className="font-black">{s.ready}%</td>
            </tr>
          ))}</tbody>
        </table></div>
        {rows.length === 0 && <Empty>No schools yet.</Empty>}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">Trials</h2>
          {trials.length === 0 && <div className="mt-2"><Empty>No school is on trial.</Empty></div>}
          {trials.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2.5 border-t-2 border-[#f1f5f9] py-2.5">
              <div className="min-w-0 flex-[1_1_200px]"><Link href={`/super/${s.id}`} className="font-black text-[#0369a1]">{s.name}</Link>
                <div className="muted text-[12px]">{s.trial_ends_on ? `ends ${shortDate(s.trial_ends_on)}` : "no end date"} · {s.ready}% set up</div></div>
              <form action={setStatus}><input type="hidden" name="school_id" value={s.id} /><input type="hidden" name="status" value="trial" /><input type="hidden" name="days" value="7" />
                <input type="hidden" name="from" value={s.st.id === "trial" ? s.trial_ends_on ?? "" : ""} /><input type="hidden" name="label" value="trial +7 days" /><input type="hidden" name="back" value="/super/onboarding" />
                <button className="btn-ghost" style={btn} type="submit">+7 days</button></form>
              <form action={setStatus}><input type="hidden" name="school_id" value={s.id} /><input type="hidden" name="status" value="active" /><input type="hidden" name="label" value="activated" /><input type="hidden" name="back" value="/super/onboarding" />
                <button className="btn" style={btn} type="submit">Activate</button></form>
            </div>
          ))}
        </section>
        <Insight title="Convert more trials">
          <ul className="ml-4 list-disc">
            <li>{stuck.length ? `${stuck.length} school${stuck.length === 1 ? " has" : "s have"} no students yet. Help them import the student list first: nothing else works without it.` : "Every school has added students."}</li>
            <li>{rows.filter((s) => s.students > 0 && s.fee_rows === 0).length} school(s) have students but no fee setup. Fee challans are what owners pay for, so set fees up on the first call.</li>
          </ul>
        </Insight>
      </div>
    </>
  );
}
