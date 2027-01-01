import Link from "next/link";
import { GetStarted } from "@/components/school-setup";
import { FeeFlowNav, FeeMoreLinks } from "@/components/fee-flow-nav";
import { PageHead } from "@/components/ilm";
import { FeesOverview } from "./overview";
import { randomUUID } from "crypto";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { LiveRefresh } from "@/components/live-refresh";
import { rupees, shortDate, todayPK } from "@/lib/format";
import { SendButton } from "@/components/send-button";
import { CHANNEL_LABEL, CHOICE_LABEL, feeReminderText, showPhone, type Channel } from "@/lib/messages";
import { withRecommendations, type FamilyContact } from "@/lib/outbox";
import { recordPayment, setReminderContact } from "./actions";
import { monthFeeLines } from "@/lib/challan";
import { AutoSend } from "@/components/auto-send";
import { DeskAmount } from "@/components/desk-amount";
import { LiveSearch } from "@/components/live-search";
import { loadMessagingConfig, readyChannels } from "@/lib/deliver";
import { TodayStrip } from "@/components/today-strip";

// The school takes fees only in cash or through JazzCash and Easypaisa.
const MODES = [["cash", "Cash"], ["jazzcash", "JazzCash"], ["easypaisa", "Easypaisa"], ["bank_deposit", "Bank"]];
const MODE_LABEL: Record<string, string> = { cash: "Cash", jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_deposit: "Bank deposit", cheque: "Cheque", onebill: "1Bill", raast: "Raast", card: "Card" };

// Find a family by parent name or phone, or by a child's name, roll no or B-form.
async function searchFamilies(supabase: Awaited<ReturnType<typeof createClient>>, q: string) {
  const t = q.replace(/[%,()*]/g, "").trim();
  // one letter: names that start with it; more: anywhere in the name
  const like = t.length === 1 ? `${t}%` : `%${t}%`;
  const [{ data: fams, error: e1 }, { data: kids, error: e2 }, { data: challans }] = await Promise.all([
    supabase.from("families").select("id, name, phone").or(["name", "phone", "reminder_phone"].map((c) => `${c}.ilike.${like}`).join(",")).order("name").limit(8),
    supabase.from("students").select("family_id, full_name, roll_no, sections(name, classes(name)), families(id, name, phone)")
      .or(["full_name", "father_name", "roll_no", "b_form", "admission_no"].map((c) => `${c}.ilike.${like}`).join(",")).eq("status", "enrolled").order("full_name").limit(15),
    supabase.from("invoices").select("family_id, challan_no, families(id, name, phone)").ilike("challan_no", like).limit(8),
  ]);
  type Kid = { family_id: string; full_name: string; roll_no: string | null; sections: { name: string; classes: { name: string } } | null; families: { id: string; name: string; phone: string } | null };
  const out = new Map<string, { id: string; name: string; phone: string; kids?: string }>();
  for (const f of fams ?? []) out.set(f.id, f);
  for (const k of (kids ?? []) as unknown as Kid[]) {
    if (!k.families) continue;
    const label = `${k.full_name}${k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}`;
    const cur = out.get(k.families.id) ?? { ...k.families };
    out.set(k.families.id, { ...cur, kids: cur.kids ? `${cur.kids}, ${label}` : label });
  }
  for (const c of (challans ?? []) as unknown as { challan_no: string; families: { id: string; name: string; phone: string } | null }[]) {
    if (!c.families) continue;
    const cur = out.get(c.families.id) ?? { ...c.families };
    out.set(c.families.id, { ...cur, kids: cur.kids ? `${cur.kids} · Challan ${c.challan_no}` : `Challan ${c.challan_no}` });
  }
  return { data: [...out.values()].slice(0, 12), error: e1?.message ?? e2?.message };
}

export default async function FeeDesk({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; family?: string; saved?: string; error?: string; receipt?: string; wa?: string }> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  // principals open on the overview; the accounts office opens on the desk
  // everyone opens on the desk, so taking a fee is one tap away; the overview is a tab
  const overview = sp.view === "overview";
  if (overview) return (
    <>
      <PageHead kick="Money" title="Fees" sub="Make challans, take payments by cash, JazzCash or Easypaisa, and follow up on defaulters.">
        <Link href="/accounts?view=desk" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]">Collect fee</Link>
        <Link href="/accounts/setup" className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold">Make challans</Link>
      </PageHead>
      <FeeFlowNav current="report" /><FeeMoreLinks />
      <FeesOverview />
    </>
  );
  const supabase = await createClient();
  const today = todayPK();
  const dayStart = new Date(today + "T00:00:00+05:00").toISOString();

  const [{ data: todayPayments }, { data: owing }, results] = await Promise.all([
    supabase.from("payments").select("amount_paisa, mode").gte("received_at", dayStart),
    supabase.from("family_balances").select("family_id, name, balance_paisa").gt("balance_paisa", 0).order("balance_paisa", { ascending: false }).limit(8),
    sp.q
      ? searchFamilies(supabase, sp.q)
      : Promise.resolve({ data: [] as { id: string; name: string; phone: string; kids?: string }[], error: undefined as string | undefined }),
  ]);
  const total = (todayPayments ?? []).reduce((t, p) => t + Number(p.amount_paisa), 0);
  const cash = (todayPayments ?? []).filter((p) => p.mode === "cash").reduce((t, p) => t + Number(p.amount_paisa), 0);

  let family: FamilyContact | null = null;
  let balance = 0;
  let lines: { id: string; description: string; amount_paisa: number }[] = [];
  let invoice: { id: string; challan_no: string; due_on: string; billing_month: string } | null = null;
  let history: { id: string; amount_paisa: number; mode: string; received_at: string; receipt_no: string | null }[] = [];
  // one family found: open it straight away
  const famId = sp.family ?? ((results.data ?? []).length === 1 ? results.data[0].id : undefined);
  if (famId) {
    const [f, b, inv, pays] = await Promise.all([
      supabase.from("families").select("id, name, phone, reminder_phone, reminder_channel").eq("id", famId).single(),
      supabase.from("family_balances").select("balance_paisa").eq("family_id", famId).single(),
      supabase.from("invoices").select("id, challan_no, due_on, billing_month, invoice_lines(id, description, amount_paisa)").eq("family_id", famId).order("billing_month", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("payments").select("id, amount_paisa, mode, received_at, receipt_no").eq("family_id", famId).order("received_at", { ascending: false }).limit(5),
    ]);
    family = f.data; balance = Number(b.data?.balance_paisa ?? 0);
    if (inv.data) { invoice = inv.data; lines = inv.data.invoice_lines; }
    history = pays.data ?? [];
  }
  // no challan this month yet: show what this month's fee is, child by child, and make it when paid
  const month = today.slice(0, 7);
  const needMonth = !!family && (!invoice || !invoice.billing_month.startsWith(month));
  const preview = needMonth && family ? await monthFeeLines(supabase, family.id) : [];
  const previewTotal = preview.reduce((t, l) => t + l.amount_paisa, 0);
  const [{ data: kids }, { data: linked }] = family
    ? await Promise.all([
        supabase.from("students").select("full_name, roll_no, sections(name, classes(name))").eq("family_id", family.id).eq("status", "enrolled").order("full_name"),
        supabase.rpc("household_dues", { p_families: [family.id] }),
      ])
    : [{ data: [] }, { data: [] }];
  type Linked = { other_family: string; campus_name: string; other_name: string; children: string | null; balance_paisa: number };
  const rec = family ? (await withRecommendations(supabase, [family], true))[0].rec : null;
  const justPaid = sp.receipt ? history.find((p) => p.id === sp.receipt) : undefined;
  const receiptText = justPaid && family
    ? `${me.campus_name}: received ${rupees(Number(justPaid.amount_paisa))} from ${family.name} by ${MODE_LABEL[justPaid.mode] ?? justPaid.mode} on ${new Date(justPaid.received_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" })}. Receipt ${justPaid.receipt_no ?? ""}. ${balance > 0 ? `Still due: ${rupees(balance)}.` : "Nothing is due now."} Thank you.`
    : null;
  const reminder = family && balance > 0
    ? feeReminderText({ familyName: family.name, balancePaisa: balance, dueOn: invoice?.due_on ?? null, campus: me.campus_name })
    : "";

  const [{ count: waiting }, config] = await Promise.all([
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("status", "queued"),
    loadMessagingConfig(supabase),
  ]);
  const canSend = readyChannels(config).length > 0;
  const { data: owedRows } = await supabase.from("family_balances").select("balance_paisa").gt("balance_paisa", 0).limit(20000);
  const owedTotal = (owedRows ?? []).reduce((t, r) => t + Number(r.balance_paisa), 0);
  const owedFamilies = (owedRows ?? []).length;
  // Fee analytics: this month collected against this month billed.
  const monthStart = new Date(month + "-01T00:00:00+05:00").toISOString();
  const [{ data: monthPayments }, { data: monthInvoices }] = await Promise.all([
    supabase.from("payments").select("amount_paisa").gte("received_at", monthStart).limit(20000),
    supabase.from("invoices").select("invoice_lines(amount_paisa)").gte("billing_month", month + "-01").lt("billing_month", month + "-32").limit(20000),
  ]);
  const monthCollected = (monthPayments ?? []).reduce((t, r) => t + Number(r.amount_paisa), 0);
  const monthBilled = (monthInvoices ?? []).reduce((t, inv) => t + (inv.invoice_lines ?? []).reduce((u: number, l: { amount_paisa: number }) => u + Number(l.amount_paisa), 0), 0);
  const collectionPct = monthBilled > 0 ? Math.round((monthCollected / monthBilled) * 100) : null;
  return (
    <>
      {me.role === "accountant" && <TodayStrip me={me} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#DB2777] pl-3">Fee desk</h1><p className="muted text-base">{shortDate(today)}</p></div>
        <div className="flex items-center gap-3">
          <LiveRefresh tables={["payments"]} />
          {canSend && <AutoSend waiting={waiting ?? 0} />}
        </div>
      </div>
      <FeeFlowNav current="submit" /><FeeMoreLinks />
      <section aria-label="Fee analytics" className="rounded-[22px] bg-[#14213D] p-[22px] text-white">
        <div className="text-[12px] font-black tracking-[0.14em] text-[#7DD3FC]">FEE ANALYTICS</div>
        <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            [rupees(total), "Collected Today", cash > 0 ? `${rupees(cash)} cash at counter` : "No cash yet today"],
            [String(owedFamilies), "Families Pending", "Still to pay"],
            [rupees(owedTotal), "Outstanding", `${waiting ?? 0} messages waiting`],
            [collectionPct === null ? "—" : `${collectionPct}%`, "Collection", "This month"],
          ].map(([value, label, sub]) => (
            <div key={label} className="rounded-[16px] bg-[#1E3A5F] p-4">
              <div className="text-[26px] font-black">{value}</div>
              <div className="font-black">{label}</div>
              <div className="text-[12px] font-bold text-[#BFDBFE]">{sub}</div>
            </div>
          ))}
        </div>
      </section>
      {me.role === "accountant" && <GetStarted role="accountant" />}
      {/* Prinqo AI: today tasks first, then the money report, from the real numbers above. */}
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
        <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D] mb-2.5">Today&apos;s 3 tasks</h2>
        <div className="flex flex-col gap-2">
          {[
            cash > 0 && { title: "Deposit the cash in the bank", detail: `${rupees(cash)} cash is at the counter. Deposit it before the deadline.`, href: "/accounts/day-close", action: "Day close", accent: "#8F0709" },
            owedFamilies > 0 && { title: `${owedFamilies} families still owe fees`, detail: `${rupees(owedTotal)} is still outstanding. Send reminders or open the call list.`, href: "/accounts/dues", action: "See outstanding", accent: "#e8a13a" },
            (waiting ?? 0) > 0 && { title: `${waiting} messages still to send`, detail: "Receipts and fee reminders are waiting in the queue.", href: "/accounts/messages", action: "Messages", accent: "#2AADE3" },
            total === 0 && { title: "No fee has come in yet today", detail: "Search for a family and take the first payment. The receipt is made for you.", href: "/accounts?view=desk", action: "Collect fee", accent: "#2AADE3" },
          ].filter(Boolean).slice(0, 3).map((t, i) => t && (
            <Link key={t.title} href={t.href} className="flex min-h-[60px] items-center gap-3 rounded-[16px] border-2 border-[#e5e7eb] bg-white px-3 py-2 text-[16px] font-extrabold hover:bg-[#f8fafc]" style={{ borderLeft: `6px solid ${t.accent}` }}>
              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[#191260] text-[14px] font-black text-white">{i + 1}</span>
              <span className="min-w-0 flex-1"><span className="block">{t.title}</span><span className="muted block text-[14px]">{t.detail}</span></span>
              <span className="flex-none rounded-full bg-[#191260] px-3 py-1.5 text-[12px] font-black text-white">{t.action}</span>
            </Link>
          ))}
          {cash === 0 && owedFamilies === 0 && !(waiting ?? 0) && total > 0 && <p className="muted">All clear. Cash deposit, outstanding fees and messages: nothing is left.</p>}
        </div>
      </section>
      <section>
        <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D] mb-2.5">Money report</h2>
        <div className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <div className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#475569] shadow-sm" style={{ borderTop: "6px solid #16A34A" }}>
            <div className="text-[16px] font-black">💰 How fees came in today</div>
            <div className="mt-3 flex h-4 overflow-hidden rounded-full bg-[#eef1f7]">
              {total > 0 && <div style={{ width: `${(cash / total) * 100}%`, background: "#178a4c" }} />}
              {total > 0 && <div style={{ width: `${((total - cash) / total) * 100}%`, background: "#2AADE3" }} />}
            </div>
            <div className="mt-2.5 flex flex-col gap-1 text-[15px] font-extrabold">
              <div className="flex justify-between"><span>💵 Cash</span><span className="tabular-nums">{rupees(cash)}</span></div>
              <div className="flex justify-between"><span>📱 JazzCash / Easypaisa</span><span className="tabular-nums">{rupees(total - cash)}</span></div>
              <div className="flex justify-between border-t pt-1"><span>Total today · {todayPayments?.length ?? 0} receipts</span><span className="tabular-nums" style={{ color: "#178a4c" }}>{rupees(total)}</span></div>
            </div>
          </div>
          <Link href="/accounts/dues" className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#14213D] shadow-sm block" style={{ borderTop: "6px solid #DC2626" }}>
            <div className="text-[16px] font-black">⚠️ Total outstanding</div>
            <div className="mt-2 text-[32px] leading-10 font-black tabular-nums" style={{ color: owedTotal ? "#b4232a" : "#178a4c" }}>{rupees(owedTotal)}</div>
            <p className="muted mt-1 text-[12.5px]">{owedFamilies ? `${owedFamilies} families still owe fees. The biggest balances are in Largest balances below. Tap to open the call list.` : "No family owes anything. Well done!"}</p>
          </Link>
        </div>
      </section>
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#2563EB] shadow-sm flex-[2]">
          <div data-guide="a-find">
            <LiveSearch label="Submit Fee — find student" placeholder="Student name, registration no, challan no, father or phone" keep={{ view: "desk" }} />
          </div>
          {!famId && (results.data ?? []).map((r) => (
            <Link key={r.id} href={`/accounts?view=desk&family=${r.id}`} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm hover:border-[var(--blue-ring)]"><span className="flex-1"><b>{r.name}</b>{r.kids && <span className="muted block text-[15px]">{r.kids}</span>}</span><span className="muted">{r.phone}</span></Link>
          ))}
          {sp.saved === "contact" && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Reminder number saved.</div>}
          {sp.saved === "discount" && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">Discount saved on the challan.</div>}
          {sp.saved && sp.saved !== "contact" && sp.saved !== "discount" && (
            <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D] flex flex-wrap items-center gap-2">
              <span className="flex-1">Payment saved.</span>
              {sp.receipt && <Link href={`/print/receipt/${sp.receipt}`} target="_blank" className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold min-h-10 px-3 text-[15px]">Print receipt</Link>}
              {sp.wa === "1" && <span className="pill pill-green inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black bg-[#16A34A] text-white">Receipt sent on WhatsApp ✓</span>}
              {sp.wa !== "1" && sp.receipt && receiptText && rec?.phone && <SendButton channel="whatsapp" phone={rec.phone} body={receiptText} kind="receipt" familyId={family?.id} label="Receipt on WhatsApp" />}
            </div>
          )}
          {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
          {family && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 p-3.5" style={{ borderColor: "var(--blue-ring)", background: "var(--blue-soft)" }}>
                <div className="flex-1">
                  <div className="text-lg font-black">{family.name} <span className="text-[15px] font-bold">· {(kids ?? []).length} child{(kids ?? []).length === 1 ? "" : "ren"}</span></div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[15px] font-bold" style={{ color: "#075A85" }}>
                    {((kids ?? []) as unknown as { full_name: string; roll_no: string | null; sections: { name: string; classes: { name: string } } | null }[]).map((k, i) => (
                      <span key={i} className="rounded-full bg-white px-2.5 py-0.5">{k.full_name}{k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}</span>
                    ))}
                  </div>
                </div>
                <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${balance > 0 ? "pill-orange" : "pill-green"}`}>{balance > 0 ? `${rupees(balance)} due` : "All paid"}</span>
              </div>
              {((linked ?? []) as Linked[]).map((l) => (
                <div key={l.other_family} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm text-[15px]">
                  <span className="flex-1"><b>Also at {l.campus_name}:</b> {l.children || l.other_name}</span>
                  <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${Number(l.balance_paisa) > 0 ? "pill-orange" : "pill-green"}`}>{Number(l.balance_paisa) > 0 ? `${rupees(Number(l.balance_paisa))} due there` : "All paid there"}</span>
                </div>
              ))}
              {invoice && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="eyebrow text-[14px] font-extrabold text-[#475569]">Challan {invoice.challan_no} · due {shortDate(invoice.due_on)}</span>
                    <Link href={`/print/challans?month=${invoice.billing_month.slice(0, 7)}&family=${family.id}`} target="_blank" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-9 px-3 text-[15px]">Print challan</Link>
                  </div>
                  {lines.map((l) => (
                    <div key={l.id} className="flex justify-between gap-3 font-extrabold tabular-nums" style={l.amount_paisa < 0 ? { color: "var(--green-ink)" } : undefined}>
                      <span>{l.description}</span><span>{rupees(l.amount_paisa)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t-2 pt-2 text-xl font-black" style={{ borderColor: "var(--line)" }}><span>Balance now</span><span>{rupees(balance)}</span></div>
                </div>
              )}
              {preview.length > 0 && (
                <div className="flex flex-col gap-2 rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                  <div className="eyebrow text-[14px] font-extrabold text-[#475569]">This month&apos;s fee · challan is made when you save</div>
                  {preview.map((l, i) => (
                    <div key={i} className="flex justify-between gap-3 font-extrabold tabular-nums"><span>{l.child}</span><span>{rupees(l.amount_paisa)}</span></div>
                  ))}
                  <div className="flex justify-between border-t-2 pt-2 text-lg font-black" style={{ borderColor: "var(--line)" }}><span>To pay now{balance > 0 ? " (with old balance)" : ""}</span><span>{rupees(balance + previewTotal)}</span></div>
                </div>
              )}
              {needMonth && !preview.length && <p className="muted text-[15px]">No monthly fee is set for these children yet. The class teacher can write it in My class → Students, or set class fees in Fees and challans. You can still take money now; it is kept as advance.</p>}
              <form action={recordPayment} className="flex flex-col gap-3">
                <input type="hidden" name="family_id" value={family.id} />
                <input type="hidden" name="invoice_id" value={preview.length ? "" : invoice?.id ?? ""} />
                {preview.length > 0 && <input type="hidden" name="this_month" value="1" />}
                <input type="hidden" name="idempotency_key" value={randomUUID()} />
                <fieldset className="field text-[15px] font-extrabold text-[#14213D]"><legend className="mb-1.5">Paid by</legend>
                  <div className="flex flex-wrap gap-2">
                    {MODES.map(([v, l], i) => (
                      <label key={v} className="seg p"><input type="radio" name="mode" value={v} defaultChecked={i === 0} /><span className="px-3.5">{l}</span></label>
                    ))}
                  </div>
                </fieldset>
                <DeskAmount due={Math.max(0, Math.round((balance + previewTotal) / 100))} canDiscount={!!invoice || preview.length > 0} />
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="field text-[15px] font-extrabold text-[#14213D]">Receipt no.<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="receipt_no" placeholder="Made by itself if empty" /></label>
                  <label className="field text-[15px] font-extrabold text-[#14213D]">Reference<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="reference" placeholder="JazzCash, Easypaisa or Bank transaction ID" /></label>
                </div>
                <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-start" type="submit">Submit Fee + Print Receipt</button>
                <p className="rounded-[14px] border border-[#c9e6f8] bg-[#eef6fd] p-3 text-[12.5px] font-semibold text-[#174a66]">Rule: a saved payment cannot be edited. If there is a mistake, a reversal entry is made and the old record stays. Pressing Save twice still saves only one payment.</p>
              </form>
              {rec && (
                <div className="flex flex-col gap-2.5 rounded-2xl border-2 p-3.5" style={{ borderColor: "var(--line)" }}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-black">Fee reminder</h3>
                    {rec.channel && <span className="pill pill-green inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black bg-[#16A34A] text-white">Prinqo suggests {CHANNEL_LABEL[rec.channel]}</span>}
                  </div>
                  <p className="muted">{rec.reason}{rec.phone ? ` To ${showPhone(rec.phone)}.` : ""}</p>
                  {rec.recentlySent && <p className="text-[15px] font-extrabold" style={{ color: "var(--orange-ink)" }}>{rec.recentlySent}</p>}
                  {rec.phone && reminder && (
                    <>
                      <p className="rounded-xl p-3 text-[15px] font-semibold" style={{ background: "var(--page)" }}>{reminder}</p>
                      <div className="flex flex-wrap gap-2">
                        {(["whatsapp", "sms"] as Channel[]).map((c) => (
                          <SendButton key={c} channel={c} phone={rec.phone!} body={reminder} kind="fee_reminder" familyId={family!.id} primary={c === rec.channel} />
                        ))}
                      </div>
                    </>
                  )}
                  {rec.phone && !reminder && <p className="muted">Nothing is due, so no reminder is needed.</p>}
                  <form action={setReminderContact} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_auto]">
                    <input type="hidden" name="family_id" value={family.id} />
                    <label className="field text-[15px] font-extrabold text-[#14213D]">Reminder number<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="reminder_phone" inputMode="tel" defaultValue={family.reminder_phone ?? ""} placeholder={family.phone ?? "03001234567"} /></label>
                    <label className="field text-[15px] font-extrabold text-[#14213D]">Send reminders by
                      <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="reminder_channel" defaultValue={family.reminder_channel}>
                        {Object.entries(CHOICE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                    <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" type="submit">Save</button>
                  </form>
                </div>
              )}
              {history.length > 0 && <h3 className="font-black">Recent payments</h3>}
              {history.map((p) => (
                <div key={p.id} className="flex justify-between text-[15px] font-bold"><span>{new Date(p.received_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" })} · {MODE_LABEL[p.mode] ?? p.mode} {p.receipt_no ?? ""} · <Link href={`/print/receipt/${p.id}`} target="_blank" className="underline">receipt</Link></span><span>{rupees(Number(p.amount_paisa))}</span></div>
              ))}
            </>
          )}
          {results.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">Search failed: {results.error}</div>}
          {sp.q && !results.error && !(results.data ?? []).length && <p className="muted">Nobody found for &ldquo;{sp.q}&rdquo;. Try part of the name, the roll no or the phone number.</p>}
          {!family && !sp.q && <p className="muted">Start typing. The family opens with all its children, this month&apos;s fee and the amount to take.</p>}
        </section>
        {(owing ?? []).length > 0 && <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#7C3AED] shadow-sm flex-1">
          <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Largest balances</h2>
          {(owing ?? []).map((o) => (
            <Link key={o.family_id} href={`/accounts?view=desk&family=${o.family_id}`} className="flex justify-between gap-2 font-extrabold hover:underline">
              <span>{o.name}</span><span className="tabular-nums">{rupees(Number(o.balance_paisa))}</span>
            </Link>
          ))}
        </section>}
      </div>
    </>
  );
}
