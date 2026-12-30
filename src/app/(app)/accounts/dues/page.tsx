import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { SendButton } from "@/components/send-button";
import { allRows, familiesByIds, withRecommendations } from "@/lib/outbox";
import { loadMessagingConfig, readyChannels } from "@/lib/deliver";
import { feeReminderText, showPhone, CHANNEL_LABEL } from "@/lib/messages";
import { rupees, shortDate, todayPK } from "@/lib/format";
import { remindDues } from "../actions";
import { switchCampus } from "@/app/(app)/mode-actions";

type Search = { class?: string; q?: string; sort?: string; page?: string; reminded?: string; skipped?: string; sent?: string; error?: string };
type Kid = { id: string; full_name: string; roll_no: string | null; family_id: string; sections: { name: string; class_id: string; classes: { name: string; sort: number } } };
type Inv = { family_id: string; billing_month: string; invoice_lines: { amount_paisa: number }[]; payments: { amount_paisa: number }[] };
const PAGE = 50;
const monthName = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

// Outstanding: who still owes fees, child by child and family by family, with a WhatsApp reminder on each row.
export default async function Outstanding({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();
  const month = today.slice(0, 8) + "01";

  const [{ data: classes }, owing] = await Promise.all([
    supabase.from("classes").select("id, name").eq("campus_id", me.campus_id).order("sort").order("name"),
    allRows<{ family_id: string; name: string; balance_paisa: number }>((a, b) =>
      supabase.from("family_balances").select("family_id, name, balance_paisa").eq("campus_id", me.campus_id).gt("balance_paisa", 0).order("family_id").range(a, b)),
  ]);
  const cls = (classes ?? []).find((c) => c.id === sp.class) ?? null;
  const ids = owing.map((o) => o.family_id);

  // children, unpaid challans and last payment of every family that owes
  const kids: Kid[] = [];
  const invs: Inv[] = [];
  const lastPay = new Map<string, { received_at: string; amount_paisa: number }>();
  for (let i = 0; i < ids.length; i += 150) {
    const part = ids.slice(i, i + 150);
    const [k, v, p] = await Promise.all([
      supabase.from("students").select("id, full_name, roll_no, family_id, sections!inner(name, class_id, classes(name, sort))").eq("status", "enrolled").in("family_id", part),
      supabase.from("invoices").select("family_id, billing_month, invoice_lines(amount_paisa), payments(amount_paisa)").in("family_id", part).order("billing_month"),
      supabase.from("payments").select("family_id, received_at, amount_paisa").in("family_id", part).order("received_at", { ascending: false }).limit(2000),
    ]);
    kids.push(...((k.data ?? []) as unknown as Kid[]));
    invs.push(...((v.data ?? []) as unknown as Inv[]));
    for (const x of p.data ?? []) if (!lastPay.has(x.family_id)) lastPay.set(x.family_id, { received_at: x.received_at, amount_paisa: Number(x.amount_paisa) });
  }
  const unpaid = new Map<string, string[]>();
  for (const v of invs) {
    const due = v.invoice_lines.reduce((t, l) => t + Number(l.amount_paisa), 0) - v.payments.reduce((t, p) => t + Number(p.amount_paisa), 0);
    if (due > 0) unpaid.set(v.family_id, [...(unpaid.get(v.family_id) ?? []), v.billing_month]);
  }
  const kidsOf = new Map<string, Kid[]>();
  for (const k of kids) kidsOf.set(k.family_id, [...(kidsOf.get(k.family_id) ?? []), k]);

  const all = owing.map((o) => ({ ...o, balance: Number(o.balance_paisa), kids: kidsOf.get(o.family_id) ?? [], months: unpaid.get(o.family_id) ?? [], pay: lastPay.get(o.family_id) }));
  const total = all.reduce((t, r) => t + r.balance, 0);
  const old = all.filter((r) => r.months.some((m) => m < month));
  const neverPaid = all.filter((r) => !r.pay);

  // per class totals (a family with children in two classes counts in both)
  const byClass = new Map<string, { families: number; amount: number }>();
  for (const r of all) for (const cid of new Set(r.kids.map((k) => k.sections.class_id))) {
    const x = byClass.get(cid) ?? { families: 0, amount: 0 }; x.families++; x.amount += r.balance; byClass.set(cid, x);
  }

  const q = (sp.q ?? "").trim().toLowerCase();
  const sort = sp.sort === "old" ? "old" : sp.sort === "name" ? "name" : "big";
  const shown = all
    .filter((r) => !cls || r.kids.some((k) => k.sections.class_id === cls.id))
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.kids.some((k) => k.full_name.toLowerCase().includes(q) || (k.roll_no ?? "").toLowerCase().includes(q)))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "old" ? (a.months[0] ?? "9999").localeCompare(b.months[0] ?? "9999") || b.balance - a.balance : b.balance - a.balance);
  const shownTotal = shown.reduce((t, r) => t + r.balance, 0);
  const page = Math.max(0, Number(sp.page) || 0);
  const slice = shown.slice(page * PAGE, page * PAGE + PAGE);

  // the director (owner) also sees every campus at a glance; for anyone else the call is refused and nothing shows
  const campusesP = !me.is_owner ? Promise.resolve({ data: null }) : supabase.rpc("owner_campuses", { p_from: month, p_to: today });
  const [recs, config, { data: inv }, { data: camps }, { data: linkedRaw }] = await Promise.all([
    withRecommendations(supabase, await familiesByIds(supabase, slice.map((r) => r.family_id)), true),
    loadMessagingConfig(supabase),
    supabase.from("invoices").select("due_on").order("billing_month", { ascending: false }).limit(1).maybeSingle(),
    campusesP,
    slice.length ? supabase.rpc("household_dues", { p_families: slice.map((r) => r.family_id) }) : Promise.resolve({ data: [] }),
  ]);
  const linked = new Map<string, { campus_name: string; balance_paisa: number }[]>();
  for (const l of (linkedRaw ?? []) as { family_id: string; campus_name: string; balance_paisa: number }[]) linked.set(l.family_id, [...(linked.get(l.family_id) ?? []), l]);
  const campuses = ((camps ?? []) as { id: string; name: string; outstanding: number; owing_families: number }[]);
  const recOf = new Map(recs.map((r) => [r.id, r.rec]));
  const waReady = readyChannels(config).includes("whatsapp");
  const link = (o: Partial<Search>) => "/accounts/dues?" + new URLSearchParams(Object.entries({ class: cls?.id, q: sp.q, sort, ...o }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#14213D] pl-3">Outstanding</h1>
          <p className="muted text-base">Fees still to come in: which family owes how much, for which children and months. Send a reminder from any row.</p>
        </div>
        <FeesTabs current="dues" salaries={me.role === "accountant"} />
      </div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.reminded && (
        <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">
          {sp.reminded === "0" ? "No reminder made: no mobile number, or nobody owes here." : `${sp.reminded} reminder${sp.reminded === "1" ? "" : "s"} made.`}
          {Number(sp.sent) > 0 ? ` ${sp.sent} sent on WhatsApp.` : sp.reminded !== "0" ? " They wait in Messages → Outbox: tap Send there, or connect WhatsApp in Settings to send by themselves." : ""}
          {Number(sp.skipped) > 0 ? ` ${sp.skipped} skipped (no mobile, or reminded in the last 3 days).` : ""}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#14213D] shadow-sm"><span className="muted">Outstanding</span><b style={{ color: total ? "var(--red-ink)" : undefined }}>{rupees(total)}</b><span className="muted text-[14px]">{all.length} families</span></div>
        <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#2563EB] shadow-sm"><span className="muted">Children</span><b>{kids.length}</b><span className="muted text-[14px]">in families that owe</span></div>
        <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#7C3AED] shadow-sm"><span className="muted">From earlier months</span><b>{old.length}</b><span className="muted text-[14px]">{rupees(old.reduce((t, r) => t + r.balance, 0))} not paid before {monthName(month)}</span></div>
        <div className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm"><span className="muted">Never paid</span><b>{neverPaid.length}</b><span className="muted text-[14px]">no payment on record</span></div>
      </div>

      {campuses.length > 1 && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">All campuses · now showing {me.campus_name}</h2>
            <span className="muted text-[15px]">{rupees(campuses.reduce((t, c) => t + Number(c.outstanding), 0))} outstanding · {campuses.reduce((t, c) => t + Number(c.owing_families), 0)} families. Tap a campus, then a class, to see each child and family.</span>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {campuses.map((c) => {
              const inner = <><span className="muted">{c.name}</span><b>{rupees(Number(c.outstanding))}</b><span className="muted text-[14px]">{c.owing_families} families{c.id === me.campus_id ? " · showing below" : " · tap to open"}</span></>;
              return c.id === me.campus_id || !me.combined
                ? <div key={c.id} className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#F97316] shadow-sm" style={c.id === me.campus_id ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" } : undefined}>{inner}</div>
                : (
                  <form key={c.id} action={switchCampus}>
                    <input type="hidden" name="campus" value={c.id} /><input type="hidden" name="next" value="/accounts/dues" />
                    <button type="submit" className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm w-full text-left hover:border-[var(--blue-ring)]">{inner}</button>
                  </form>
                );
            })}
          </div>
        </section>
      )}

      {all.length === 0 && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <p className="font-bold">Nobody owes anything at {me.campus_name}.</p>
          <p className="muted text-[15px]">Dues appear here once there are fees to pay: set class fees and make this month&apos;s challans in <Link href="/accounts/setup" className="underline">Fees and challans</Link>, and type what families owed before Prinqo in <Link href="/accounts/old-dues" className="underline">Old dues</Link>.</p>
        </section>
      )}

      {all.length > 0 && !cls && byClass.size > 0 && (
          <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#475569] shadow-sm">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{me.campus_name}: by class</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {(classes ?? []).filter((c) => byClass.has(c.id)).map((c) => (
                <Link key={c.id} href={link({ class: c.id, page: undefined })} className="tile bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#14213D] shadow-sm hover:border-[var(--blue-ring)]">
                  <span className="muted">{c.name}</span><b>{rupees(byClass.get(c.id)!.amount)}</b><span className="muted text-[14px]">{byClass.get(c.id)!.families} families · tap to see children</span>
                </Link>
              ))}
            </div>
          </section>
      )}

      {all.length > 0 && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#2563EB] shadow-sm">
          <div className="flex flex-wrap gap-2">
            <Link href={link({ class: undefined, page: undefined })} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${!cls ? "pill-blue" : "pill-gray"}`}>All classes</Link>
            {(classes ?? []).filter((c) => byClass.has(c.id)).map((c) => (
              <Link key={c.id} href={link({ class: c.id, page: undefined })} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${c.id === cls?.id ? "pill-blue" : "pill-gray"}`}>{c.name} · {rupees(byClass.get(c.id)!.amount)}</Link>
            ))}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <form className="flex flex-wrap items-center gap-2" action="/accounts/dues">
              {cls && <input type="hidden" name="class" value={cls.id} />}
              <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-10 py-1 text-[15px]" name="q" defaultValue={sp.q ?? ""} placeholder="Child, family or roll no" aria-label="Search" />
              <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-10 py-1 text-[15px]" name="sort" defaultValue={sort} aria-label="Order">
                <option value="big">Biggest dues first</option><option value="old">Oldest dues first</option><option value="name">By name</option>
              </select>
              <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]" type="submit">Show</button>
            </form>
            <form action={remindDues}>
              {cls && <input type="hidden" name="class_id" value={cls.id} />}
              <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold min-h-10 px-4 text-[15px]" type="submit">Remind all {cls ? `in ${cls.name}` : "families"} on WhatsApp</button>
            </form>
          </div>
          <p className="muted text-[15px]">{shown.length} famil{shown.length === 1 ? "y" : "ies"}{cls ? ` with a child in ${cls.name}` : ""} · {rupees(shownTotal)}. &ldquo;Remind all&rdquo; skips families reminded in the last 3 days.</p>

          <div className="overflow-x-auto">
            <table className="tbl w-full text-[15px]">
              <thead><tr><th>Children</th><th>Family</th><th className="text-right">Owes</th><th>Unpaid months</th><th>Last paid</th><th /></tr></thead>
              <tbody>
                {slice.map((r) => {
                  const rec = recOf.get(r.family_id);
                  const body = feeReminderText({ familyName: r.name, balancePaisa: r.balance, dueOn: inv?.due_on ?? null, campus: me.campus_name });
                  return (
                    <tr key={r.family_id}>
                      <td>{r.kids.length ? r.kids.map((k) => <div key={k.id} className="font-bold">{k.full_name} <span className="muted text-[14px]">{k.sections.classes?.name}-{k.sections.name}{k.roll_no ? ` · ${k.roll_no}` : ""}</span></div>) : <span className="muted">No enrolled child</span>}</td>
                      <td><Link href={`/accounts?view=desk&family=${r.family_id}`} className="font-bold hover:underline">{r.name}</Link>{rec?.phone && <div className="muted text-[14px]">{showPhone(rec.phone)}</div>}
                        {(linked.get(r.family_id) ?? []).map((l) => <div key={l.campus_name} className="text-[14px] font-bold" style={{ color: "#b45309" }}>Also {l.campus_name}: {Number(l.balance_paisa) > 0 ? `${rupees(Number(l.balance_paisa))} due` : "paid"}</div>)}</td>
                      <td className="text-right font-black tabular-nums">{rupees(r.balance)}</td>
                      <td className="text-[15px]">{r.months.length ? r.months.map(monthName).join(", ") : <span className="muted">Earlier dues</span>}</td>
                      <td className="muted text-[15px]">{r.pay ? `${rupees(r.pay.amount_paisa)} · ${shortDate(r.pay.received_at.slice(0, 10))}` : "Never"}</td>
                      <td>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {rec?.recentlySent && <span className="pill pill-gray inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black bg-[#475569] text-white" title={rec.recentlySent}>Reminded lately</span>}
                          {!rec?.phone || !rec.channel ? <span className="muted text-[14px]">No mobile</span>
                            : waReady && rec.channel === "whatsapp" ? (
                              <form action={remindDues}>
                                <input type="hidden" name="family_id" value={r.family_id} />{cls && <input type="hidden" name="class_id" value={cls.id} />}
                                <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]" type="submit">Remind</button>
                              </form>
                            ) : <SendButton channel={rec.channel} phone={rec.phone} body={body} kind="fee_reminder" familyId={r.family_id} label={`Remind on ${CHANNEL_LABEL[rec.channel]}`} />}
                          <Link href={`/accounts?view=desk&family=${r.family_id}`} className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]">Collect</Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && <p className="muted">Nobody found.</p>}
          <div className="flex justify-between">
            {page > 0 ? <Link href={link({ page: String(page - 1) })} className="eyebrow text-[14px] font-extrabold text-[#475569]">‹ Previous</Link> : <span />}
            {(page + 1) * PAGE < shown.length && <Link href={link({ page: String(page + 1) })} className="eyebrow text-[14px] font-extrabold text-[#475569]">Next ›</Link>}
          </div>
        </section>
      )}
    </>
  );
}
