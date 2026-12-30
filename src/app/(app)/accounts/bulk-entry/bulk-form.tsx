"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { saveBulkPayments, type BulkRowResult } from "./actions";

export type BulkRow = {
  invoice_id: string;
  family_id: string;
  family_name: string;
  phone: string | null;
  challan_no: string;
  children: string; // "Ali · 5-A (Roll 12), Sara · 3-B"
  search_text: string;
  challan_paisa: number;
  paid_paisa: number;
  outstanding_paisa: number;
  balance_paisa: number; // family total due, all months
};

const MODES = [
  ["cash", "Cash"],
  ["jazzcash", "JazzCash"],
  ["easypaisa", "Easypaisa"],
] as const;
const rs = (paisa: number) => "Rs " + Math.round(paisa / 100).toLocaleString("en-PK");

type RowState = {
  ticked: boolean;
  amount: string;
  mode: string; // "" = use the one method chosen for all rows
  date: string; // "" = use the one date chosen for all rows
  saved?: BulkRowResult;
  error?: string;
};

export function BulkForm({ rows, today }: { rows: BulkRow[]; today: string }) {
  // One session id for this open screen: a row's idempotency key is built
  // from it on the server, so Save twice / retry never posts a row twice.
  const session = useRef<string>("");
  if (!session.current)
    session.current = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const [state, setState] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(rows.map((r) => [r.invoice_id, {
      ticked: false,
      amount: String(Math.round(r.outstanding_paisa / 100)),
      mode: "",
      date: "",
    }])),
  );
  const [allMode, setAllMode] = useState<string>("cash");
  const [allDate, setAllDate] = useState<string>(today);
  const [q, setQ] = useState("");
  const [summary, setSummary] = useState<string>("");
  const [saving, startSaving] = useTransition();

  const set = (id: string, patch: Partial<RowState>) =>
    setState((s) => ({ ...s, [id]: { ...s[id], ...patch, error: patch.error ?? s[id]?.error } }));

  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => r.search_text.includes(t)) : rows;
  }, [rows, q]);

  const rowError = (r: BulkRow, s: RowState) => {
    if (s.saved) return "";
    const amount = Number(s.amount.replace(/[,\s]/g, ""));
    if (!s.amount.trim() || !Number.isFinite(amount) || Math.round(amount) !== amount)
      return "Write a whole number of rupees.";
    if (amount <= 0) return "Amount must be more than zero. Untick the row to skip it.";
    if (amount * 100 > r.outstanding_paisa)
      return `${rs(amount * 100)} is more than the ${rs(r.outstanding_paisa)} outstanding. It will not be reduced by itself — check the register.`;
    const date = s.date || allDate;
    if (!date) return "Choose the date the money was received.";
    if (date > today) return "The date cannot be in the future.";
    return "";
  };

  const ticked = rows.filter((r) => state[r.invoice_id]?.ticked && !state[r.invoice_id]?.saved);
  const tickedTotal = ticked.reduce((t, r) => {
    const n = Number(state[r.invoice_id].amount.replace(/[,\s]/g, ""));
    return t + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
  const badTicked = ticked.filter((r) => rowError(r, state[r.invoice_id]));
  const savedRows = rows.filter((r) => state[r.invoice_id]?.saved);
  const savedTotal = savedRows.reduce((t, r) => t + Number(state[r.invoice_id].saved?.amount_paisa ?? 0), 0);
  const hiddenTicked = ticked.filter((r) => !visible.includes(r)).length;

  const tickVisible = (on: boolean) =>
    setState((s) => {
      const next = { ...s };
      for (const r of visible) if (!next[r.invoice_id]?.saved) next[r.invoice_id] = { ...next[r.invoice_id], ticked: on };
      return next;
    });

  const save = () => {
    if (!ticked.length || badTicked.length || saving) return;
    setSummary("");
    const payload = ticked.map((r) => {
      const s = state[r.invoice_id];
      return {
        invoice_id: r.invoice_id,
        family_id: r.family_id,
        amount_rupees: Number(s.amount.replace(/[,\s]/g, "")),
        mode: s.mode || allMode,
        date: s.date || allDate,
      };
    });
    startSaving(async () => {
      try {
        const results = await saveBulkPayments(session.current, payload);
        let okCount = 0, okTotal = 0, failCount = 0;
        setState((s) => {
          const next = { ...s };
          for (const res of results) {
            if (res.ok) {
              okCount++; okTotal += Number(res.amount_paisa ?? 0);
              next[res.invoice_id] = { ...next[res.invoice_id], saved: res, error: undefined };
            } else {
              failCount++;
              next[res.invoice_id] = { ...next[res.invoice_id], error: res.error ?? "Could not save this row." };
            }
          }
          return next;
        });
        setSummary(
          `${okCount} payment${okCount === 1 ? "" : "s"} saved, total ${rs(okTotal)}.` +
          (failCount ? ` ${failCount} row${failCount === 1 ? "" : "s"} could not be saved — the reason is written on the row. Fix it and press Save again; saved rows will not be taken twice.` : ""),
        );
      } catch {
        setSummary("Save did not finish (connection problem?). Press Save again — rows already saved will not be taken twice.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Paid by (all rows)
            <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" value={allMode} onChange={(e) => setAllMode(e.target.value)}>
              {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="muted text-[15px] font-bold">A row can choose its own method.</span>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Date received (all rows)
            <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" type="date" value={allDate} max={today}
              onChange={(e) => setAllDate(e.target.value)} />
            <span className="muted text-[15px] font-bold">Old register? Write the register date. A row can choose its own date.</span>
          </label>
          <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
            Search in this list
            <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Child, family, roll no, phone or challan no" />
            <span className="muted text-[15px] font-bold">{visible.length} of {rows.length} families showing.</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" onClick={() => tickVisible(true)}>Tick all showing</button>
          <button type="button" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" onClick={() => tickVisible(false)}>Untick all showing</button>
          <span className="text-base font-black">
            {ticked.length} ticked · {rs(tickedTotal * 100)}
            {hiddenTicked > 0 && <span className="muted"> ({hiddenTicked} ticked but hidden by search — they will still save)</span>}
          </span>
        </div>
        <p className="muted text-[15px] font-bold">
          Tick only the families who paid. The amount starts at the full outstanding — write a smaller amount for a part payment.
          There is no discount on this screen; use the fee desk for a discount.
        </p>
      </section>

      {summary && <div className={summary.includes("could not") || summary.includes("did not finish") ? "notice-warn" : "notice-ok"}>{summary}</div>}
      {savedRows.length > 0 && (
        <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">
          Saved on this screen: {savedRows.length} payment{savedRows.length === 1 ? "" : "s"}, total {rs(savedTotal)}.
          Receipt numbers are on the rows below. Reload the page for the next batch — a part-paid family will show what is still outstanding.
        </div>
      )}

      <section className="flex flex-col gap-2.5">
        {visible.map((r) => {
          const s = state[r.invoice_id];
          const err = s.ticked ? rowError(r, s) : "";
          const locked = !!s.saved;
          return (
            <article key={r.invoice_id}
              className="rounded-2xl border-2 bg-white p-3.5"
              style={{
                borderColor: locked ? "#16a34a" : err || s.error ? "#dc2626" : s.ticked ? "var(--blue-ring)" : "var(--line)",
                background: locked ? "#f0fdf4" : "#fff",
              }}>
              <div className="flex flex-wrap items-start gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base font-black">
                  <input type="checkbox" className="h-6 w-6" checked={s.ticked || locked} disabled={locked}
                    onChange={(e) => set(r.invoice_id, { ticked: e.target.checked })} />
                  Paid
                </label>
                <div className="min-w-56 flex-1">
                  <div className="text-lg leading-6 font-black">{r.family_name}</div>
                  <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>{r.children}</div>
                  <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>
                    Challan {r.challan_no}{r.phone ? ` · ${r.phone}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-base font-extrabold tabular-nums">
                  <span>Challan<br />{rs(r.challan_paisa)}</span>
                  <span>Already paid<br />{rs(r.paid_paisa)}</span>
                  <span style={{ color: "#b4232a" }}>Outstanding<br />{rs(r.outstanding_paisa)}</span>
                </div>
              </div>
              {r.balance_paisa !== r.outstanding_paisa && (
                <p className="mt-1.5 text-[15px] font-bold" style={{ color: "var(--muted)" }}>
                  Family total due (all months): {rs(Math.max(0, r.balance_paisa))}. This row takes money against this challan only.
                </p>
              )}
              {locked ? (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-base font-black" style={{ color: "#166534" }}>
                  <span>Saved {rs(Number(s.saved?.amount_paisa ?? 0))} · Receipt {s.saved?.receipt_no ?? ""}{s.saved?.already ? " (already saved — not taken twice)" : ""}</span>
                  {s.saved?.payment_id && (
                    <Link href={`/print/receipt/${s.saved.payment_id}`} target="_blank" className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D] min-h-10 px-3 text-[15px]">Print receipt</Link>
                  )}
                </div>
              ) : (
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                  <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
                    Amount received (Rs)
                    <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-lg font-black tabular-nums" inputMode="numeric"
                      value={s.amount} disabled={!s.ticked}
                      onChange={(e) => set(r.invoice_id, { amount: e.target.value, error: undefined })} />
                  </label>
                  <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
                    Paid by
                    <select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" value={s.mode} disabled={!s.ticked}
                      onChange={(e) => set(r.invoice_id, { mode: e.target.value })}>
                      <option value="">Same for all ({MODES.find(([v]) => v === allMode)?.[1]})</option>
                      {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="field text-[15px] font-extrabold text-[#14213D] text-base">
                    Date received
                    <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] text-base" type="date" value={s.date} max={today} disabled={!s.ticked}
                      onChange={(e) => set(r.invoice_id, { date: e.target.value, error: undefined })} />
                    <span className="muted text-[15px] font-bold">{s.date ? "This row's own date." : `Empty = ${allDate} for all rows.`}</span>
                  </label>
                </div>
              )}
              {err && <p className="mt-2 text-base font-black" style={{ color: "#b4232a" }}>{err}</p>}
              {!locked && s.error && <p className="mt-2 text-base font-black" style={{ color: "#b4232a" }}>Not saved: {s.error}</p>}
            </article>
          );
        })}
        {visible.length === 0 && (
          <p className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm text-base font-bold">No family matches this search. Clear the search to see the whole list.</p>
        )}
      </section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border-2 bg-white p-3.5 shadow-lg" style={{ borderColor: "var(--line)" }}>
        <button type="button" className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold min-h-12 px-6 text-lg" disabled={saving || !ticked.length || badTicked.length > 0} onClick={save}>
          {saving ? "Saving…" : `Save ${ticked.length || ""} payment${ticked.length === 1 ? "" : "s"}${ticked.length ? ` · ${rs(tickedTotal * 100)}` : ""}`}
        </button>
        <span className="text-base font-extrabold">
          {badTicked.length > 0
            ? `${badTicked.length} ticked row${badTicked.length === 1 ? " has" : "s have"} a problem written in red. Fix or untick ${badTicked.length === 1 ? "it" : "them"} first.`
            : ticked.length
              ? "Each saved row gets its own numbered receipt. Pressing Save twice never takes money twice."
              : savedRows.length
                ? "All ticked rows are saved. Reload the page for the next batch."
                : "Tick the families who paid, then press Save."}
        </span>
      </div>
    </div>
  );
}
