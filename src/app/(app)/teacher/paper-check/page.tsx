import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { listTests, testLabel } from "@/lib/paper-check/data";
import { shortDate } from "@/lib/format";
import { getLearningAi } from "@/lib/ai";
import { PaperTabs } from "@/components/paper-tabs";

const STATUS: Record<string, [string, string]> = {
  checking: ["Checking", "pill-blue"],
  submitted: ["Waiting for principal", "pill-orange"],
  approved: ["Results out", "pill-green"],
};

export default async function PaperCheckPage() {
  await requireRole("teacher", "principal", "owner");
  const supabase = await createClient();
  const tests = await listTests();
  const { data: sheets } = tests.length
    ? await supabase.from("paper_sheets").select("test_id, status").in("test_id", tests.map((t) => t.id))
    : { data: [] };
  const count = (id: string, pred: (s: string) => boolean) => (sheets ?? []).filter((s) => s.test_id === id && pred(s.status)).length;
  const demo = (await getLearningAi(supabase)).name === "demo";

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#0284C7] pl-3">Paper checking</h1>
          <p className="muted text-base">Print answer sheets, scan them with your phone, and check the whole class in minutes. MCQs are marked automatically. AI only suggests marks for written answers: you decide.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2"><PaperTabs current="tests" /><Link href="/teacher/paper-check/new" className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold">New test</Link></div>
      </div>
      {demo && <div className="notice-warn rounded-2xl border-2 border-[#F97316] bg-white p-4 text-[16px] font-bold text-[#14213D]">Demo AI is on. MCQs are read from the photo, but you mark the written answers yourself until the real AI key is added.</div>}
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm">
        {tests.length === 0 && <p className="muted">No tests yet. Create one, print the sheets, and scan them after the test.</p>}
        {tests.map((t) => {
          const total = count(t.id, () => true);
          const done = count(t.id, (s) => s === "reviewed" || s === "absent");
          const scanned = count(t.id, (s) => s !== "pending");
          const [label, cls] = STATUS[t.status];
          return (
            <Link key={t.id} href={`/teacher/paper-check/${t.id}`} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate font-extrabold">{t.title}</div>
                <div className="muted text-[14px]">{testLabel(t)} · {shortDate(t.test_date)} · scanned {scanned}/{total} · checked {done}/{total}</div>
              </div>
              <span className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${cls}`}>{label}</span>
            </Link>
          );
        })}
      </section>
    </>
  );
}
