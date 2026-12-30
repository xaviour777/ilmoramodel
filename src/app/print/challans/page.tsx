import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { allRows } from "@/lib/outbox";
import { rupees, shortDate } from "@/lib/format";
import { PrintButton } from "../paper-check/[id]/print-button";
import { printSchool } from "@/lib/print-school";

// a whole month of challans for a big school is a lot of rows
export const maxDuration = 60;

// Two copies on one A4 portrait sheet (Shahid, 2026-12-30): Parent copy on
// top, Office copy below, dashed cut line between. Each copy is a clear
// bordered box filling its half of the page, so start and end are obvious.
const PRINT_CSS = `
@page { size: A4 portrait; margin: 0; }
@media print {
  .no-print { display: none !important; }
  .print-root { padding: 0 !important; background: #fff !important; }
  .sheet { box-shadow: none !important; margin: 0 !important; break-after: page; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;
const COPIES = ["Parent Copy", "Office Copy"];
const NAVY = "#14213D";
const MAROON = "#7F1D2D";

type Inv = { id: string; family_id: string; challan_no: string; due_on: string; billing_month: string; created_at?: string | null };
type Line = { invoice_id: string; student_id: string | null; description: string; amount_paisa: number };
type Kid = {
  id: string; full_name: string; father_name: string | null; family_id: string;
  custom_fee?: boolean; custom_fee_reason?: string | null;
  sections: { name: string; classes: { name: string } | null } | null;
};

// Amount in words for the total, Pakistani style (lakh / crore).
function amountWords(paisa: number): string {
  const n = Math.round(Math.abs(paisa) / 100);
  if (n === 0) return "Zero rupees only";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x: number) => (x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? " " + ones[x % 10] : ""));
  const three = (x: number) => (x >= 100 ? ones[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " : "") : "") + (x % 100 ? two(x % 100) : "");
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000), lakh = Math.floor((n % 10000000) / 100000),
    thousand = Math.floor((n % 100000) / 1000), rest = n % 1000;
  if (crore) parts.push(two(crore) + " Crore");
  if (lakh) parts.push(two(lakh) + " Lakh");
  if (thousand) parts.push(two(thousand) + " Thousand");
  if (rest) parts.push(three(rest));
  return parts.join(" ") + " rupees only";
}

const maskPhone = (p: string | null) => (p ? "•••• " + p.replace(/\D/g, "").slice(-4) : "");

export default async function PrintChallans({ searchParams }: { searchParams: Promise<{ month?: string; family?: string }> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const { month, family } = await searchParams;
  const supabase = await createClient();
  const ok = /^\d{4}-\d{2}$/.test(month ?? "");
  const { data: campus } = await supabase.from("campuses").select("name, schools(name)").eq("id", me.campus_id).maybeSingle();
  const school = (campus?.schools as unknown as { name: string } | null)?.name ?? "";
  const brand = await printSchool(campus?.name ?? me.campus_name, null, school);

  // Wallet numbers parents pay into, only when the office has set them.
  const { data: wallets } = await supabase.from("school_wallets")
    .select("jazzcash_number, jazzcash_title, easypaisa_number, easypaisa_title, note")
    .eq("campus_id", me.campus_id).maybeSingle();

  let invoices: Inv[] = [];
  if (ok) {
    invoices = await allRows<Inv>((a, b) => {
      let q = supabase.from("invoices").select("id, family_id, challan_no, due_on, billing_month, created_at").eq("billing_month", `${month}-01`);
      if (family) q = q.eq("family_id", family);
      return q.order("challan_no").order("id").range(a, b);
    });
  }
  const famIds = [...new Set(invoices.map((i) => i.family_id))];
  const invIds = invoices.map((i) => i.id);
  const fams = new Map<string, { name: string; phone: string | null }>();
  const balance = new Map<string, number>();
  const lines = new Map<string, Line[]>();
  const kidsByFamily = new Map<string, Kid[]>();
  // .in() lists go in the URL, so ask in slices
  for (let i = 0; i < famIds.length; i += 150) {
    const ids = famIds.slice(i, i + 150);
    const [{ data: f }, { data: b }] = await Promise.all([
      supabase.from("families").select("id, name, phone").in("id", ids),
      supabase.from("family_balances").select("family_id, balance_paisa").in("family_id", ids),
    ]);
    for (const x of f ?? []) fams.set(x.id, x);
    for (const x of b ?? []) balance.set(x.family_id, Number(x.balance_paisa));
    // Children with class and section, so every slip names the class.
    // custom_fee columns arrive with the discounts migration; retry without.
    let kidsRes = await supabase.from("students")
      .select("id, full_name, father_name, family_id, custom_fee, custom_fee_reason, sections(name, classes(name))")
      .in("family_id", ids).eq("status", "enrolled").order("admitted_on").order("id");
    if (kidsRes.error)
      kidsRes = await supabase.from("students")
        .select("id, full_name, father_name, family_id, sections(name, classes(name))")
        .in("family_id", ids).eq("status", "enrolled").order("admitted_on").order("id") as typeof kidsRes;
    for (const k of (kidsRes.data ?? []) as unknown as Kid[])
      kidsByFamily.set(k.family_id, [...(kidsByFamily.get(k.family_id) ?? []), k]);
  }
  for (let i = 0; i < invIds.length; i += 150) {
    const ids = invIds.slice(i, i + 150);
    const rows = await allRows<Line>((a, b) =>
      supabase.from("invoice_lines").select("invoice_id, student_id, description, amount_paisa").in("invoice_id", ids).order("id").range(a, b) as never);
    for (const l of rows) lines.set(l.invoice_id, [...(lines.get(l.invoice_id) ?? []), l]);
  }
  const monthName = ok ? new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "";

  const slip = (inv: Inv, copy: string) => {
    const fam = fams.get(inv.family_id);
    const ls = lines.get(inv.id) ?? [];
    const kids = kidsByFamily.get(inv.family_id) ?? [];
    const thisMonth = ls.reduce((t, l) => t + Number(l.amount_paisa), 0);
    const total = Math.max(balance.get(inv.family_id) ?? thisMonth, 0);
    const earlier = total - thisMonth;
    const original = ls.filter((l) => Number(l.amount_paisa) > 0).reduce((t, l) => t + Number(l.amount_paisa), 0);
    const discount = -ls.filter((l) => Number(l.amount_paisa) < 0).reduce((t, l) => t + Number(l.amount_paisa), 0);
    const father = kids.find((k) => k.father_name)?.father_name;
    // One row per child: class, original fee, discount, payable. Lines with no
    // child (rare office adjustments) keep their own description row.
    const rows = kids
      .map((k) => {
        const mine = ls.filter((l) => l.student_id === k.id);
        if (!mine.length) return null;
        const orig = mine.filter((l) => Number(l.amount_paisa) > 0).reduce((t, l) => t + Number(l.amount_paisa), 0);
        const off = -mine.filter((l) => Number(l.amount_paisa) < 0).reduce((t, l) => t + Number(l.amount_paisa), 0);
        const cls = k.sections ? `${k.sections.classes?.name ?? ""}${k.sections.name ? "-" + k.sections.name : ""}` : "—";
        const notes = mine.filter((l) => Number(l.amount_paisa) < 0).map((l) => l.description.replace(/,.*$/, ""));
        if (k.custom_fee) notes.push("Custom fee" + (k.custom_fee_reason ? `: ${k.custom_fee_reason}` : ""));
        return { name: k.full_name, cls, orig, off, pay: orig - off, note: notes.join(" · ") };
      })
      .filter(Boolean) as { name: string; cls: string; orig: number; off: number; pay: number; note: string }[];
    const loose = ls.filter((l) => !l.student_id || !kids.some((k) => k.id === l.student_id));
    const issued = inv.created_at ? shortDate(String(inv.created_at).slice(0, 10)) : "";
    const cell: React.CSSProperties = { padding: "1.1mm 1.4mm", borderBottom: "0.4mm solid #d9dee7", verticalAlign: "top" };
    const num: React.CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
    return (
      <div key={copy} style={{ flex: 1, minWidth: 0, height: "100%", boxSizing: "border-box", border: `0.7mm solid ${NAVY}`, borderRadius: "2mm", overflow: "hidden", display: "flex", flexDirection: "column", fontFamily: "Arial, Helvetica, sans-serif", color: "#111827" }}>
        {/* Header */}
        <div style={{ background: NAVY, color: "#fff", padding: "2.4mm 3mm", display: "flex", gap: "2.4mm", alignItems: "center" }}>
          {brand.logo ? (
            <span style={{ background: "#fff", borderRadius: "1.6mm", padding: "0.8mm", display: "flex" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={brand.logo} alt="" style={{ height: "11mm", width: "auto" }} />
            </span>
          ) : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: "17pt", fontWeight: 900, lineHeight: 1.15 }}>{brand.name}</div>
            <div style={{ fontSize: "8.5pt", opacity: 0.92 }}>{brand.campus}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "8pt", fontWeight: 800, letterSpacing: "0.4mm", textTransform: "uppercase" }}>Fee Challan</div>
            <div style={{ marginTop: "1.2mm", background: "#fff", color: NAVY, borderRadius: "99mm", padding: "1mm 3.4mm", fontSize: "11pt", fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.3mm", whiteSpace: "nowrap" }}>{copy}</div>
          </div>
        </div>
        <div style={{ height: "1.4mm", background: MAROON }} />
        {/* Challan meta */}
        <div style={{ display: "flex", justifyContent: "space-between", gap: "2mm", padding: "2.4mm 3.4mm 0", fontSize: "9.5pt" }}>
          <span>Challan No<br /><b style={{ fontSize: "10pt" }}>{inv.challan_no}</b></span>
          <span style={{ textAlign: "center" }}>Fee month<br /><b style={{ fontSize: "10pt" }}>{monthName}</b></span>
          <span style={{ textAlign: "right" }}>Due date<br /><b style={{ fontSize: "10pt", color: MAROON }}>{shortDate(inv.due_on)}</b></span>
        </div>
        <div style={{ padding: "1.8mm 3.4mm 0", fontSize: "9.5pt" }}>
          Family: <b>{fam?.name}</b>{father ? <> · Father: <b>{father}</b></> : null}
          {fam?.phone ? <> · {maskPhone(fam.phone)}</> : null}
          {issued ? <> · Issued {issued}</> : null}
        </div>
        {/* Fee table */}
        <div style={{ padding: "2mm 3mm 0" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "9.5pt" }}>
            <thead>
              <tr style={{ background: "#eef1f6", color: NAVY }}>
                <th style={{ ...cell, textAlign: "left" }}>Student · Class</th>
                <th style={{ ...num }}>Original fee</th>
                <th style={{ ...num }}>Discount</th>
                <th style={{ ...num }}>Payable</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td style={cell}><b>{r.name}</b> <span style={{ color: "#475569" }}>· {r.cls}</span>
                    {r.note ? <div style={{ fontSize: "7.5pt", color: "#166534" }}>{r.note}</div> : null}</td>
                  <td style={num}>{rupees(r.orig)}</td>
                  <td style={{ ...num, color: r.off ? "#166534" : "#111827", fontWeight: r.off ? 700 : 400 }}>{r.off ? "− " + rupees(r.off) : "—"}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{rupees(r.pay)}</td>
                </tr>
              ))}
              {loose.map((l, i) => (
                <tr key={`loose-${i}`}>
                  <td style={cell}>{l.description}</td>
                  <td style={num}>{Number(l.amount_paisa) > 0 ? rupees(Number(l.amount_paisa)) : "—"}</td>
                  <td style={{ ...num, color: "#166534", fontWeight: 700 }}>{Number(l.amount_paisa) < 0 ? "− " + rupees(-Number(l.amount_paisa)) : "—"}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{rupees(Number(l.amount_paisa))}</td>
                </tr>
              ))}
              <tr>
                <td style={cell}>This month</td>
                <td style={num}>{rupees(original)}</td>
                <td style={{ ...num, color: discount ? "#166534" : "#111827", fontWeight: discount ? 700 : 400 }}>{discount ? "− " + rupees(discount) : "—"}</td>
                <td style={{ ...num, fontWeight: 700 }}>{rupees(thisMonth)}</td>
              </tr>
              {earlier !== 0 && (
                <tr>
                  <td style={cell} colSpan={3}>{earlier > 0 ? "Previous dues" : "Paid in advance"}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{rupees(earlier)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {/* Total */}
        <div style={{ margin: "2.4mm 3mm 0", background: NAVY, color: "#fff", borderRadius: "1.6mm", padding: "2mm 3mm", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "2mm" }}>
          <span style={{ fontSize: "9pt", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.3mm" }}>Total to pay</span>
          <span style={{ fontSize: "15pt", fontWeight: 900, whiteSpace: "nowrap" }}>{rupees(total)}</span>
        </div>
        <div style={{ padding: "1.4mm 3mm 0", fontSize: "8pt", color: "#374151" }}>
          In words: <b>{amountWords(total)}</b>
        </div>
        {/* How to pay */}
        <div style={{ padding: "1.6mm 3mm 0", fontSize: "8pt", lineHeight: 1.45 }}>
          Pay at the school office (Cash)
          {wallets?.jazzcash_number ? <>, JazzCash <b>{wallets.jazzcash_number}</b>{wallets.jazzcash_title ? ` (${wallets.jazzcash_title})` : ""}</> : null}
          {wallets?.easypaisa_number ? <>, Easypaisa <b>{wallets.easypaisa_number}</b>{wallets.easypaisa_title ? ` (${wallets.easypaisa_title})` : ""}</> : null}
          {!wallets?.jazzcash_number && !wallets?.easypaisa_number ? ", JazzCash or Easypaisa" : ""}.
          Write challan no <b>{inv.challan_no}</b> with a wallet payment.
          {wallets?.note ? <div>{wallets.note}</div> : null}
        </div>
        {/* Stamp + signature */}
        <div style={{ marginTop: "auto", padding: "3mm", display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "3mm" }}>
          <span style={{ border: `0.4mm dashed ${MAROON}`, color: MAROON, borderRadius: "1.6mm", padding: "2.4mm 3mm", fontSize: "8pt", fontWeight: 900, letterSpacing: "0.6mm", textTransform: "uppercase" }}>Paid stamp</span>
          <span style={{ borderTop: "0.4mm solid #111827", minWidth: "30mm", textAlign: "center", fontSize: "8pt", paddingTop: "1mm" }}>Received by</span>
        </div>
      </div>
    );
  };

  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: "24px 0" }} className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex items-center justify-between gap-3 px-2" style={{ maxWidth: "210mm" }}>
        <div className="text-sm">
          {ok ? `${invoices.length} challans for ${monthName}. Print on A4 portrait — Parent copy on top, Office copy below, cut on the dashed line.` : "Choose a month from Fees and challans."}
        </div>
        {invoices.length > 0 && <PrintButton />}
      </div>
      {invoices.map((inv) => (
        <div key={inv.id} className="sheet mx-auto bg-white shadow"
          style={{ width: "210mm", height: "296mm", marginBottom: "6mm", padding: "6mm", display: "flex", flexDirection: "column", boxSizing: "border-box", overflow: "hidden" }}>
          {COPIES.map((copy, i) => (
            <div key={copy} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
              {i > 0 && (
                <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: "3mm", margin: "2.2mm 0", color: "#6b7280", fontSize: "8pt", fontWeight: 700, letterSpacing: "0.4mm", textTransform: "uppercase" }}>
                  <span style={{ flex: 1, borderTop: "0.5mm dashed #6b7280" }} />
                  <span>✂ Cut here</span>
                  <span style={{ flex: 1, borderTop: "0.5mm dashed #6b7280" }} />
                </div>
              )}
              {slip(inv, copy)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
