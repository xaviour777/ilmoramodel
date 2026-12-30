import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { rupees, todayPK } from "@/lib/format";
import { allRows } from "@/lib/outbox";
import { BulkForm, type BulkRow } from "./bulk-form";

// Bulk fee entry: type the paper register in, class by class. One row per
// family challan for the chosen month, in the signed-in person's own campus
// (an accountant only ever sees their own campus, exactly as at the fee desk).
// Only challans with money still outstanding are listed; a family with no
// challan for the month is taken at the fee desk, or after Make challans.

type Search = { month?: string; class?: string; section?: string };
type Invoice = {
  id: string; family_id: string; challan_no: string;
  invoice_lines: { amount_paisa: number }[];
  payments: { amount_paisa: number }[];
};
type Kid = {
  full_name: string; roll_no: string | null; family_id: string; section_id: string | null;
  sections: { name: string; class_id: string; classes: { name: string; sort: number } } | null;
};

const monthLabel = (m: string) =>
  new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function BulkFeeEntry({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const today = todayPK();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
  const billing = `${month}-01`;

  const { data: classes } = await supabase.from("classes")
    .select("id, name, sort").eq("campus_id", me.campus_id).order("sort").order("name");
  const classList = classes ?? [];
  const cls = classList.find((c) => c.id === sp.class) ?? null;
  const { data: sectionRows } = classList.length
    ? await supabase.from("sections").select("id, name, class_id").in("class_id", classList.map((c) => c.id)).order("name")
    : { data: [] as { id: string; name: string; class_id: string }[] };
  const sections = (sectionRows ?? []).filter((s) => !cls || s.class_id === cls.id);
  const section = sections.find((s) => s.id === sp.section) ?? null;
  const className = new Map(classList.map((c) => [c.id, c.name]));

  const invoices = await allRows<Invoice>((a, b) =>
    supabase.from("invoices")
      .select("id, family_id, challan_no, invoice_lines(amount_paisa), payments(amount_paisa)")
      .eq("campus_id", me.campus_id).eq("billing_month", billing)
      .order("id").range(a, b));

  const familyIds = [...new Set(invoices.map((i) => i.family_id))];
  const families = new Map<string, { name: string; phone: string | null }>();
  const balances = new Map<string, number>();
  const kidsOf = new Map<string, Kid[]>();
  for (let i = 0; i < familyIds.length; i += 150) {
    const part = familyIds.slice(i, i + 150);
    const [f, b, k] = await Promise.all([
      supabase.from("families").select("id, name, phone").in("id", part),
      supabase.from("family_balances").select("family_id, balance_paisa").in("family_id", part),
      supabase.from("students")
        .select("full_name, roll_no, family_id, section_id, sections(name, class_id, classes(name, sort))")
        .eq("status", "enrolled").in("family_id", part).order("full_name"),
    ]);
    for (const x of f.data ?? []) families.set(x.id, { name: x.name, phone: x.phone });
    for (const x of b.data ?? []) balances.set(x.family_id, Number(x.balance_paisa));
    for (const x of (k.data ?? []) as unknown as Kid[])
      kidsOf.set(x.family_id, [...(kidsOf.get(x.family_id) ?? []), x]);
  }

  const allRowsOut: (BulkRow & { sortKey: string })[] = [];
  let paidInFull = 0;
  for (const inv of invoices) {
    const challan = (inv.invoice_lines ?? []).reduce((t, l) => t + Number(l.amount_paisa), 0);
    const paid = (inv.payments ?? []).reduce((t, p) => t + Number(p.amount_paisa), 0);
    const outstanding = challan - paid;
    if (outstanding <= 0) { if (challan > 0) paidInFull++; continue; }
    const kids = kidsOf.get(inv.family_id) ?? [];
    // Class / section filter: the family is listed when a child is in it.
    if (section && !kids.some((k) => k.section_id === section.id)) continue;
    if (!section && cls && !kids.some((k) => k.sections?.class_id === cls.id)) continue;
    const fam = families.get(inv.family_id);
    const shownKids = kids.filter((k) =>
      section ? k.section_id === section.id : cls ? k.sections?.class_id === cls.id : true);
    const childLabel = (k: Kid) =>
      `${k.full_name}${k.sections ? ` · ${k.sections.classes.name}-${k.sections.name}` : ""}${k.roll_no ? ` (Roll ${k.roll_no})` : ""}`;
    const otherKids = kids.length - shownKids.length;
    const first = shownKids[0] ?? kids[0];
    allRowsOut.push({
      invoice_id: inv.id,
      family_id: inv.family_id,
      family_name: fam?.name ?? "Family",
      phone: fam?.phone ?? null,
      challan_no: inv.challan_no,
      children: (shownKids.length ? shownKids.map(childLabel).join(", ") : "No enrolled child found") +
        (otherKids > 0 ? ` · +${otherKids} more child${otherKids === 1 ? "" : "ren"} in other classes` : ""),
      search_text: [fam?.name, fam?.phone, inv.challan_no,
        ...kids.flatMap((k) => [k.full_name, k.roll_no ?? ""])].join(" ").toLowerCase(),
      challan_paisa: challan,
      paid_paisa: paid,
      outstanding_paisa: outstanding,
      balance_paisa: balances.get(inv.family_id) ?? outstanding,
      // Class order, then section, then roll number, then name — register order.
      sortKey: [
        String(first?.sections?.classes.sort ?? 999).padStart(4, "0"),
        first?.sections?.name ?? "",
        String(Number(first?.roll_no) || 9999).padStart(5, "0"),
        first?.full_name ?? fam?.name ?? "",
      ].join("|"),
    });
  }
  allRowsOut.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const rows: BulkRow[] = allRowsOut.map(({ sortKey, ...r }) => { void sortKey; return r; });
  const totalOutstanding = rows.reduce((t, r) => t + r.outstanding_paisa, 0);
  const totalPaid = rows.reduce((t, r) => t + r.paid_paisa, 0);
  const where = section
    ? `${className.get(section.class_id) ?? ""}-${section.name}`
    : cls ? cls.name : "All classes";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div>
          <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0F766E] pl-3">Bulk fee entry</h1>
          <p className="muted text-base">
            Type the register in, class by class: tick who paid, check the amount, press Save once.
            Every row gets its own numbered receipt.
          </p>
        </div>
        <FeesTabs current="bulk" salaries={me.role === "accountant"} />
      </div>

      <form method="get" className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0F766E] shadow-sm">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Campus
            <div className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] flex items-center text-base font-black">{me.campus_name}</div>
            <span className="muted text-[15px] font-bold">Your own campus. Fees are taken for this campus only.</span>
          </div>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Month
            <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" type="month" name="month" defaultValue={month} />
            <span className="muted text-[15px] font-bold">The challan month, not the payment date.</span>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Class
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" name="class" defaultValue={cls?.id ?? ""}>
              <option value="">All classes</option>
              {classList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Section
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" name="section" defaultValue={section?.id ?? ""}>
              <option value="">All sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>{className.get(s.class_id) ?? ""}-{s.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold min-h-12 px-6 text-base">Show list</button>
          <span className="text-base font-extrabold">
            {where} · {monthLabel(month)} · {rows.length} famil{rows.length === 1 ? "y" : "ies"} still to pay ·{" "}
            {rupees(totalOutstanding)} outstanding
            {totalPaid > 0 ? ` · ${rupees(totalPaid)} already paid on these challans` : ""}
            {paidInFull > 0 ? ` · ${paidInFull} challan${paidInFull === 1 ? "" : "s"} already paid in full (not listed)` : ""}
          </span>
        </div>
      </form>

      {rows.length === 0 ? (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#DB2777] shadow-sm">
          <p className="text-lg font-black">
            Nobody is outstanding for {where} in {monthLabel(month)} at {me.campus_name}.
          </p>
          <p className="muted text-base">
            If challans for this month are not made yet, make them first in{" "}
            <Link href="/accounts/setup" className="underline">Fees and challans</Link>, then come back here.
            A family paying old dues with no challan this month is taken at the{" "}
            <Link href="/accounts?view=desk" className="underline">fee desk</Link>.
          </p>
        </section>
      ) : (
        // Keyed by the filters, so changing class/month starts a fresh screen
        // (new session id, amounts back to the full outstanding).
        <BulkForm key={`${month}|${cls?.id ?? ""}|${section?.id ?? ""}`} rows={rows} today={today} />
      )}
    </>
  );
}
