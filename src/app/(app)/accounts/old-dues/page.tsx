import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { FeesTabs } from "@/components/fees-tabs";
import { allRows } from "@/lib/outbox";
import { rupees } from "@/lib/format";
import { saveOldDues } from "../money-actions";

type Search = { class?: string; saved?: string; error?: string };
type Kid = { id: string; full_name: string; roll_no: string | null; family_id: string; sections: { name: string; class_id: string } };

// Old dues: what each family owed before the school started on Prinqo, typed once, one class at a time.
// They go on the family's account and show on the next challan as "Earlier dues".
export default async function OldDues({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("accountant", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();

  const { data: classes } = await supabase.from("classes").select("id, name").eq("campus_id", me.campus_id).order("sort").order("name");
  const cls = (classes ?? []).find((c) => c.id === sp.class) ?? (classes ?? [])[0];

  const kids = cls
    ? await allRows<Kid>((a, b) => supabase.from("students").select("id, full_name, roll_no, family_id, sections!inner(name, class_id)")
        .eq("status", "enrolled").eq("sections.class_id", cls.id).order("full_name").order("id").range(a, b) as unknown as PromiseLike<{ data: Kid[] | null; error: { message: string } | null }>)
    : [];
  const famIds = [...new Set(kids.map((k) => k.family_id))];
  const [fams, opening, bal] = famIds.length
    ? await Promise.all([
        supabase.from("families").select("id, name, phone").in("id", famIds),
        supabase.from("ledger_entries").select("family_id, amount_paisa").in("family_id", famIds).eq("kind", "opening_balance"),
        supabase.from("family_balances").select("family_id, balance_paisa").in("family_id", famIds),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const famOf = new Map((fams.data ?? []).map((x) => [x.id as string, x as { id: string; name: string; phone: string | null }]));
  const old = new Map<string, number>();
  for (const r of opening.data ?? []) old.set(r.family_id, (old.get(r.family_id) ?? 0) + Number(r.amount_paisa));
  const balOf = new Map((bal.data ?? []).map((r) => [r.family_id as string, Number(r.balance_paisa)]));

  // one row per family, with its children in this class
  const rows = famIds.map((id) => ({
    id, fam: famOf.get(id), kids: kids.filter((k) => k.family_id === id), old: old.get(id) ?? 0, bal: balOf.get(id) ?? 0,
  })).sort((a, b) => (a.kids[0]?.sections.name ?? "").localeCompare(b.kids[0]?.sections.name ?? "") || (a.kids[0]?.full_name ?? "").localeCompare(b.kids[0]?.full_name ?? ""));
  const entered = rows.filter((r) => r.old !== 0);
  const total = entered.reduce((t, r) => t + r.old, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kick text-[13px] font-black uppercase tracking-[0.14em] text-[#2563EB]">Money</div><h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0284C7] pl-3">Old dues</h1>
          <p className="muted text-base">What each family owed before the school started on Prinqo. Type it once, class by class. It shows on the next challan as &ldquo;Earlier dues&rdquo;.</p>
        </div>
        <FeesTabs current="old" salaries={me.role === "accountant"} />
      </div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      {sp.saved && <div className="notice-ok rounded-2xl border-2 border-[#16A34A] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.saved === "0" ? "Nothing changed." : `Saved for ${sp.saved} famil${sp.saved === "1" ? "y" : "ies"}.`}</div>}

      <div className="flex flex-wrap gap-2">
        {(classes ?? []).map((c) => (
          <Link key={c.id} href={`/accounts/old-dues?class=${c.id}`} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${c.id === cls?.id ? "pill-blue" : "pill-gray"}`}>{c.name}</Link>
        ))}
      </div>

      {!cls && <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm"><p className="muted">Add classes first in Classes → Set up classes.</p></section>}
      {cls && (
        <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">{cls.name} · {rows.length} famil{rows.length === 1 ? "y" : "ies"}</h2>
            <span className="muted text-[15px]">{entered.length} with old dues · {rupees(total)}</span>
          </div>
          {rows.length === 0 ? (
            <p className="muted">No children in {cls.name} yet. Class teachers add them in My class → Students.</p>
          ) : (
            <form action={saveOldDues} className="flex flex-col gap-3">
              <input type="hidden" name="class_id" value={cls.id} />
              <p className="muted text-[15px]">Leave a box empty when the family owes nothing. Brothers and sisters share one family account, so a family in two classes shows the same amount in both: change it in one place only.</p>
              <div className="overflow-x-auto">
                <table className="tbl w-full text-[15px]">
                  <thead><tr><th>Child</th><th>Family</th><th className="text-right">Balance now</th><th className="w-40">Old dues (Rs)</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>{r.kids.map((k) => <div key={k.id} className="font-bold">{k.full_name} <span className="muted text-[14px]">{cls.name}-{k.sections.name}{k.roll_no ? ` · #${k.roll_no}` : ""}</span></div>)}</td>
                        <td><Link href={`/accounts?family=${r.id}`} className="hover:underline">{r.fam?.name ?? "Family"}</Link>{r.fam?.phone && <div className="muted text-[14px]">{r.fam.phone}</div>}</td>
                        <td className="text-right tabular-nums">{rupees(r.bal)}</td>
                        <td>
                          <input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D] min-h-10 py-1 text-right tabular-nums" name={`due_${r.id}`} inputMode="numeric" placeholder="0"
                            defaultValue={r.old ? String(Math.round(r.old / 100)) : ""} aria-label={`Old dues for ${r.fam?.name ?? "family"}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="muted text-[14px]">Every change is kept in the family&apos;s fee ledger as &ldquo;Opening balance&rdquo;, with who saved it.</span>
                <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Save old dues</button>
              </div>
            </form>
          )}
        </section>
      )}
    </>
  );
}
