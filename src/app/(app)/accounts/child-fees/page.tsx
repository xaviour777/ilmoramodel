import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { allRows } from "@/lib/outbox";
import { rupees } from "@/lib/format";
import { saveChildFees } from "../money-actions";

type Search = { class?: string; saved?: string; error?: string };
type Kid = { id: string; full_name: string; father_name: string | null; roll_no: string | null; monthly_fee_paisa: number | null; section_id: string; sections: { name: string; class_id: string } };

// Each child's monthly fee, typed for a whole class on one screen (the school has no fixed class fee).
// Teachers can still set it child by child in My class → Students; both write the same field.
export default async function ChildFees({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();

  const [{ data: classes }, all] = await Promise.all([
    supabase.from("classes").select("id, name").eq("campus_id", me.campus_id).order("sort").order("name"),
    allRows<{ monthly_fee_paisa: number | null; sections: { class_id: string } }>((a, b) =>
      supabase.from("students").select("monthly_fee_paisa, sections!inner(class_id)").eq("status", "enrolled").eq("campus_id", me.campus_id)
        .order("id").range(a, b) as unknown as PromiseLike<{ data: { monthly_fee_paisa: number | null; sections: { class_id: string } }[] | null; error: { message: string } | null }>),
  ]);
  // per class: children, and how many have a fee
  const count = new Map<string, { n: number; set: number }>();
  for (const s of all) {
    const c = count.get(s.sections.class_id) ?? { n: 0, set: 0 };
    c.n++; if (s.monthly_fee_paisa != null && Number(s.monthly_fee_paisa) > 0) c.set++;
    count.set(s.sections.class_id, c);
  }
  const missing = all.filter((s) => !(Number(s.monthly_fee_paisa) > 0)).length;
  const withKids = (classes ?? []).filter((c) => count.get(c.id)?.n);
  const firstMissing = withKids.find((c) => { const x = count.get(c.id)!; return x.set < x.n; });
  const cls = (classes ?? []).find((c) => c.id === sp.class) ?? firstMissing ?? withKids[0];

  const kids = cls
    ? await allRows<Kid>((a, b) => supabase.from("students").select("id, full_name, father_name, roll_no, monthly_fee_paisa, section_id, sections!inner(name, class_id)")
        .eq("status", "enrolled").eq("sections.class_id", cls.id).order("section_id").order("full_name").order("id").range(a, b) as unknown as PromiseLike<{ data: Kid[] | null; error: { message: string } | null }>)
    : [];
  kids.sort((a, b) => a.sections.name.localeCompare(b.sections.name) || a.full_name.localeCompare(b.full_name));
  const total = kids.reduce((t, k) => t + (Number(k.monthly_fee_paisa) || 0), 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick">Money</div><h1 className="h1">Each child&apos;s fee</h1>
          <p className="muted text-base">Type every child&apos;s monthly fee, one class at a time. Challans and the Collect fee desk use it.</p>
        </div>
        <FeesTabs current="childfees" salaries={me.role === "accountant"} />
      </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">{sp.saved === "0" ? "Nothing changed." : `Saved for ${sp.saved} child${sp.saved === "1" ? "" : "ren"}.`}</div>}
      <p className="font-extrabold">{missing === 0 ? "Every child has a fee." : `${missing} of ${all.length} children have no fee yet.`}</p>

      <div className="flex flex-wrap gap-2">
        {withKids.map((c) => {
          const x = count.get(c.id)!;
          return (
            <Link key={c.id} href={`/accounts/child-fees?class=${c.id}`} className={`pill ${c.id === cls?.id ? "pill-blue" : x.set < x.n ? "pill-orange" : "pill-green"}`}>
              {c.name} · {x.set}/{x.n}
            </Link>
          );
        })}
      </div>

      {!cls && <section className="card"><p className="muted">No children yet. Class teachers add them in My class → Students.</p></section>}
      {cls && (
        <section className="card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h2">{cls.name} · {kids.length} child{kids.length === 1 ? "" : "ren"}</h2>
            <span className="muted text-sm">Total a month {rupees(total)}</span>
          </div>
          <form action={saveChildFees} className="flex flex-col gap-3">
            <input type="hidden" name="class_id" value={cls.id} />
            <label className="field max-w-sm">Same fee for every empty box (Rs)
              <input className="input" name="fill_all" inputMode="numeric" placeholder="e.g. 2500" />
            </label>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Child</th><th>Section</th><th className="w-40">Monthly fee (Rs)</th></tr></thead>
                <tbody>
                  {kids.map((k) => {
                    const fee = k.monthly_fee_paisa == null ? "" : String(Math.round(Number(k.monthly_fee_paisa) / 100));
                    return (
                      <tr key={k.id}>
                        <td>
                          <div className="font-bold">{k.full_name}</div>
                          <div className="muted text-xs">{k.father_name ? `s/o ${k.father_name}` : ""}{k.roll_no ? ` · #${k.roll_no}` : ""}</div>
                        </td>
                        <td>{k.sections.name}</td>
                        <td>
                          <input type="hidden" name={`was_${k.id}`} value={k.monthly_fee_paisa == null ? "" : String(Number(k.monthly_fee_paisa))} />
                          <input className="input min-h-10 py-1 text-right tabular-nums" name={`fee_${k.id}`} inputMode="numeric" placeholder="0"
                            defaultValue={fee} aria-label={`Monthly fee for ${k.full_name}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="muted text-xs">Write 0 for a child who pays nothing. Then make the month&apos;s challans in Fees and challans.</span>
              <button className="btn" type="submit">Save fees</button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
