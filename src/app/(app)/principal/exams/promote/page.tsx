import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PageHead, Empty } from "@/components/ilm";
import { PrintButton } from "@/app/print/paper-check/[id]/print-button";
import { ExaminationCards, PRINT_AREA_CSS } from "../examination";
import { undoMoves } from "../../classes/actions";

type Search = { section?: string; saved?: string; error?: string };

const KIND: Record<string, string> = {
  promote: "Promoted", conditional: "Promoted (conditional)", detain: "Repeat class",
  pass_out: "Passed out", leave: "Leaving", move: "Moved",
};

// Promotion report: what was decided, child by child, with undo for 7 days.
// The decision screen itself is Classes, Promote — it already suggests
// promote / conditional / repeat from the published final result, keeps the
// old class and result in history, and carries each child fee forward
// because the fee stays on the student record when the section changes.
export default async function PromotionReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: sections } = await supabase.from("sections")
    .select("id, name, classes(name, sort)").order("name");
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const secs = ((sections ?? []) as unknown as Sec[])
    .sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const secLabel = new Map(secs.map((s) => [s.id, `${s.classes.name}-${s.name}`]));
  const { data: counts } = await supabase.from("students").select("section_id").eq("status", "enrolled");
  const sizeOf = new Map<string, number>();
  for (const c of counts ?? []) if (c.section_id) sizeOf.set(c.section_id, (sizeOf.get(c.section_id) ?? 0) + 1);
  const live = secs.filter((s) => (sizeOf.get(s.id) ?? 0) > 0);
  const sec = secs.find((s) => s.id === sp.section) ?? live[0];

  type Move = {
    id: string; batch_id: string; kind: string; created_at: string; undone_at: string | null;
    from_section_id: string | null; to_section_id: string | null; from_roll: string | null; to_roll: string | null;
    students: { full_name: string; monthly_fee_paisa: number | null } | null;
  };
  const { data: moves } = sec ? await supabase.from("student_moves")
    .select("id, batch_id, kind, created_at, undone_at, from_section_id, to_section_id, from_roll, to_roll, students(full_name, monthly_fee_paisa)")
    .eq("from_section_id", sec.id)
    .in("kind", ["promote", "conditional", "detain", "pass_out", "leave"])
    .order("created_at", { ascending: false }).limit(400) : { data: [] as Move[] };
  const batches = [...((moves ?? []) as unknown as Move[]).reduce(
    (m, r) => m.set(r.batch_id, [...(m.get(r.batch_id) ?? []), r]), new Map<string, Move[]>(),
  ).values()].slice(0, 5);
  const week = Date.now() - 7 * 864e5;
  const cell = { border: "1px solid #94A3B8", padding: "6px 8px", textAlign: "left" as const };

  return (
    <>
      <style>{PRINT_AREA_CSS}</style>
      <PageHead kick="Examination" title="Promotion" sub="Move a whole class up after the final result, then keep the report.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        <span className="no-print"><PrintButton /></span>
      </PageHead>
      <div className="flex flex-col gap-4">
        <ExaminationCards />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {sp.saved?.startsWith("undone-") && <div className="notice-ok">Promotion undone for {sp.saved.slice(7)} students. They are back in their old class and roll number.</div>}
        <section className="card no-print" style={{ borderTop: "8px solid #DB2777" }}>
          <h2 className="h2">Promote a class</h2>
          <p className="mt-1 text-[16px] font-bold text-[#334155]">
            Publish the final result first. Then open the class: every child is listed with
            Promote, Conditional, Repeat class, Passed out or Leaving, suggested from the result.
            Change any choice, pick the next class-section, and confirm. Nothing is deleted:
            the old class, marks and result cards stay in each child history, the monthly fee
            stays on the child and carries to the new class, and the whole batch can be undone for 7 days.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {live.map((s) => (
              <Link key={s.id} href={`/principal/classes?tab=promote&section=${s.id}`}
                className="inline-flex min-h-[50px] items-center rounded-[13px] border-2 border-[#DB2777] bg-white px-4 text-[16px] font-black text-[#14213D]">
                Promote {s.classes.name.replace("Class ", "")}-{s.name} ({sizeOf.get(s.id)})
              </Link>
            ))}
            {!live.length && <Empty>No students in any section yet.</Empty>}
          </div>
        </section>

        <form className="no-print flex flex-wrap items-end gap-2.5">
          <label className="field">Promotion report for
            <select className="input" name="section" defaultValue={sec?.id}>
              {secs.map((s) => <option key={s.id} value={s.id}>{s.classes.name}-{s.name}</option>)}
            </select>
          </label>
          <button className="btn-ghost" type="submit">Open report</button>
        </form>

        <div id="print-area" className="flex flex-col gap-4">
          {sec && batches.length === 0 && (
            <Empty>No promotion from {secLabel.get(sec.id)} yet. Promote the class above and the report shows here.</Empty>
          )}
          {batches.map((batch) => {
            const first = batch[0];
            const undone = batch.every((m) => m.undone_at);
            const count = (k: string) => batch.filter((m) => m.kind === k).length;
            return (
              <section key={first.batch_id} className="card bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="h2">
                    {sec ? secLabel.get(sec.id) : ""} · {new Date(first.created_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                    {undone ? " · UNDONE" : ""}
                  </h2>
                  {!undone && Date.parse(first.created_at) > week && sec && (
                    <form action={undoMoves} className="no-print">
                      <input type="hidden" name="batch_id" value={first.batch_id} />
                      <input type="hidden" name="back" value={`/principal/exams/promote?section=${sec.id}`} />
                      <button className="btn-ghost" type="submit">Undo this promotion</button>
                    </form>
                  )}
                </div>
                <p className="mt-1 text-[15px] font-black text-[#334155]">
                  {batch.length} students · {count("promote")} promoted · {count("conditional")} conditional ·
                  {" "}{count("detain")} repeat class · {count("pass_out")} passed out · {count("leave")} leaving
                </p>
                <table className="mt-2 w-full" style={{ borderCollapse: "collapse", fontSize: 15 }}>
                  <thead>
                    <tr style={{ background: "#14213D", color: "#fff" }}>
                      <th style={cell}>Student</th><th style={cell}>Decision</th>
                      <th style={cell}>From</th><th style={cell}>To</th><th style={cell}>Monthly fee carried</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batch.map((m) => (
                      <tr key={m.id}>
                        <td style={{ ...cell, fontWeight: 800 }}>{m.students?.full_name ?? "Student"}</td>
                        <td style={{ ...cell, fontWeight: 800 }}>{KIND[m.kind] ?? m.kind}{m.undone_at ? " (undone)" : ""}</td>
                        <td style={cell}>{m.from_section_id ? secLabel.get(m.from_section_id) ?? "" : ""}{m.from_roll ? ` · roll ${m.from_roll}` : ""}</td>
                        <td style={cell}>{m.to_section_id ? secLabel.get(m.to_section_id) ?? "" : ""}{m.to_roll ? ` · roll ${m.to_roll}` : ""}</td>
                        <td style={cell}>{m.students?.monthly_fee_paisa ? `Rs ${Math.round(m.students.monthly_fee_paisa / 100).toLocaleString("en-IN")}` : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
