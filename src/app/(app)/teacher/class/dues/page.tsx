import Link from "next/link";
import { moduleOn } from "@/lib/modules";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { Tabs } from "@/components/tabs";
import { mobilePK, showPhone, whatsappLink } from "@/lib/messages";
import { rupees, shortDate } from "@/lib/format";
import { classTabs } from "../extra-tabs";
import { classSections } from "../sections";

type Due = { student_id: string; full_name: string; roll_no: string | null; family_id: string; family_name: string; phone: string | null; balance_paisa: number; unpaid_months: number; oldest_month: string | null; last_paid_on: string | null };
const monthName = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

// The class teacher's list of children whose family still owes fees, so they can remind parents
// at pickup or on WhatsApp. Read-only: payments are taken by the office.
export default async function ClassDues({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const me = await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const sections = await classSections(me);
  const sec = sections.find((s) => s.id === sp.section) ?? sections[0];
  if (!sec) return <><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Fees due</h1><p className="muted">You don&apos;t teach any section yet. The principal makes you class teacher in Classes.</p></>;
  const tabs = classTabs(sec.id, await moduleOn("passport"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_dues", { p_section: sec.id });
  const rows = (data ?? []) as Due[];
  const total = rows.reduce((t, r) => t + Number(r.balance_paisa), 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Fees due</h1><p className="muted text-base">Children of {sec.label} whose family still owes fees. The office takes the payment; you can remind the parent.</p></div>
        <Tabs current="dues" tabs={tabs} />
      </div>
      <div className="flex flex-wrap gap-2">{sections.map((s) => <Link key={s.id} href={`/teacher/class/dues?section=${s.id}`} className="chip inline-flex min-h-[36px] items-center rounded-full border-2 border-[#CBD5E1] bg-white px-3 text-[14px] font-extrabold text-[#14213D]" style={s.id === sec.id ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" } : undefined}>{s.label}</Link>)}</div>
      {error ? <p className="notice-warn rounded-2xl border-2 border-[#F97316] bg-white p-4 text-[16px] font-bold text-[#14213D]">Only the class teacher of {sec.label} can see its fees.</p> : (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{rows.length ? `${rows.length} ${rows.length === 1 ? "child" : "children"} · ${rupees(total)} due` : `Nobody in ${sec.label} owes fees`}</h2>
          {rows.length > 0 && <p className="muted text-[15px]">Brothers and sisters share one family account, so the amount is for the whole family.</p>}
          {rows.map((r) => {
            const phone = mobilePK(r.phone);
            const text = `Assalam o Alaikum. ${me.campus_name}: the family of ${r.full_name} (${sec.label}) still has ${rupees(Number(r.balance_paisa))} fee to pay. Please pay at the school office, or by JazzCash / Easypaisa. Thank you.`;
            return (
              <div key={r.student_id} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="font-extrabold">{r.full_name}{r.roll_no ? <span className="muted text-[14px]"> · {r.roll_no}</span> : null}</div>
                  <div className="muted text-[14px]">
                    {r.family_name}{phone ? ` · ${showPhone(phone)}` : ""}
                    {r.unpaid_months ? ` · ${r.unpaid_months} unpaid month${r.unpaid_months === 1 ? "" : "s"}${r.oldest_month ? ` since ${monthName(r.oldest_month)}` : ""}` : " · earlier dues"}
                    {` · last paid ${r.last_paid_on ? shortDate(r.last_paid_on) : "never"}`}
                  </div>
                </div>
                <b className="tabular-nums">{rupees(Number(r.balance_paisa))}</b>
                {phone && <a href={whatsappLink(phone, text)} target="_blank" rel="noreferrer" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]">Remind on WhatsApp</a>}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
