import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { OwnerHead } from "@/components/owner-ui";
import { renewBilling } from "./actions";

type Payment = {
  id: string; amount_paisa: number; students_count: number; rate_paisa: number;
  period_start: string; period_end: string; method: string;
  reference: string | null; note: string | null; created_at: string;
};
type Billing = {
  school_name: string; status: string; plan: string; rate_paisa: number;
  students: number; monthly_paisa: number;
  billing_started_on: string | null; paid_until: string | null;
  payments: Payment[];
};

const rs = (paisa: number) => `Rs. ${Math.round(paisa / 100).toLocaleString("en-PK")}`;
const day = (d: string | null) => d
  ? new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
  : "Not set";

export default async function BillingAdmin({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("prinqo_billing_status");
  const b = (data ?? null) as Billing | null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  const daysLeft = b?.paid_until
    ? Math.round((Date.parse(b.paid_until) - Date.parse(today)) / 86400000) : null;

  return (
    <>
      <OwnerHead group="Administration" title="Billing Admin"
        sub="Prinqo Paid plan. Rs. 10 per enrolled student, per month." />
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Renewed for 1 month. Payment recorded below.</div>}

      {!b ? (
        <section className="card" style={{ borderTop: "6px solid #DC2626" }}>
          <h2 className="h2">Billing setup is not finished</h2>
          <p className="muted text-sm">
            The Paid plan is Rs. 10 per enrolled student per month. Run the billing SQL file
            (20261231000001_prinqo_billing.sql) in Supabase once. It turns the trial into the
            Paid plan, starts billing and renews the school for 1 month. Then open this page again.
          </p>
          {error && <p className="muted text-xs">{error.message}</p>}
        </section>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Plan", b.plan === "paid" ? "Paid" : b.plan, b.status === "active" ? "Active" : b.status, "#16A34A"],
              ["Rate per kid", rs(b.rate_paisa), "per month", "#2563EB"],
              ["Enrolled students", String(b.students), "all campuses, real count", "#7C3AED"],
              ["Monthly amount", rs(b.monthly_paisa), `${b.students} kids x ${rs(b.rate_paisa)}`, "#F97316"],
              ["Billing started", day(b.billing_started_on), "", "#0284C7"],
              ["Paid until", day(b.paid_until), daysLeft === null ? "" : daysLeft >= 0 ? `${daysLeft} days left` : `${-daysLeft} days overdue`, daysLeft !== null && daysLeft < 0 ? "#DC2626" : "#0F766E"],
            ].map(([l, v, n, c]) => (
              <section key={l} className="card" style={{ borderTop: `6px solid ${c}` }}>
                <p className="muted text-sm font-bold">{l}</p>
                <p className="text-3xl font-black">{v}</p>
                {n ? <p className="muted text-sm">{n}</p> : null}
              </section>
            ))}
          </div>

          <form action={renewBilling} className="card" style={{ borderTop: "6px solid #16A34A" }}>
            <h2 className="h2">Renew 1 month</h2>
            <p className="muted text-sm">
              One tap adds 1 month from the paid-until date and records the manual payment
              at the real student count. Amount now: {rs(b.monthly_paisa)}.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="field">Payment method
                <select className="input" name="method" defaultValue="manual">
                  <option value="manual">Manual</option>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank transfer</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="easypaisa">Easypaisa</option>
                </select>
              </label>
              <label className="field">Reference (optional)<input className="input" name="reference" /></label>
              <label className="field">Note (optional)<input className="input" name="note" /></label>
            </div>
            <button className="btn self-start" type="submit">Renew 1 month</button>
          </form>

          <section className="card">
            <h2 className="h2">Payment record</h2>
            {b.payments.length === 0 ? <p className="muted text-sm">No payment recorded yet.</p> : (
              <div className="overflow-x-auto">
                <table className="tbl min-w-[720px]">
                  <thead><tr><th>Period</th><th>Students</th><th>Rate</th><th>Amount</th><th>Method</th><th>Reference</th></tr></thead>
                  <tbody>
                    {b.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{day(p.period_start)} to {day(p.period_end)}</td>
                        <td>{p.students_count}</td>
                        <td>{rs(p.rate_paisa)}</td>
                        <td>{rs(p.amount_paisa)}</td>
                        <td>{p.method}</td>
                        <td>{p.reference ?? p.note ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
