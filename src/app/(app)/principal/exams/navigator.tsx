import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { Chips, Empty, Row, Stat, Stats } from "@/components/ilm";
import type { TestMakerInfo } from "@/lib/paper-check/data";
import { NextSteps } from "./next-steps";

type T = { id: string; section_id: string; title: string; test_date: string; mcq_key: string[]; mcq_marks_each: number; questions: { maxMarks: number }[]; maker: TestMakerInfo | null };
type S = { test_id: string; student_id: string; total: number | null; mcq_answers: (string | null)[] | null };
type Sec = { id: string; name: string; class_id: string; classes: { name: string; sort: number } };

const LAST = 4;
const TARGETS = [50, 60, 70];
// Class 8, 9 and 10 by name ("Class 9", "9th", "IX", "Grade 10"...)
const levelOf = (name: string) => {
  const n = name.toUpperCase();
  if (/\b(8|8TH|VIII)\b/.test(n)) return "8";
  if (/\b(9|9TH|IX)\b/.test(n)) return "9";
  if (/\b(10|10TH|X)\b/.test(n)) return "10";
  return null;
};
const colour = (v: number, target: number) => (v >= target ? "#16a34a" : v >= target - 10 ? "#f59e0b" : "#ef4444");
const tag = (v: number, target: number) => (v >= target ? ["On target", "g"] : [`Short by ${Math.round(target - v)}`, v >= target - 10 ? "y" : "r"]);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// High-mark navigator (AI test maker module): where Class 8–10 lose marks in weekly tests, and what to do next.
export async function NavigatorTab({ target: t, cls }: { target?: string; cls?: string }) {
  const target = TARGETS.includes(Number(t)) ? Number(t) : 60;
  const level = ["8", "9", "10"].includes(cls ?? "") ? cls! : "all";
  const supabase = await createClient();
  const { data: secRows } = await supabase.from("sections").select("id, name, class_id, classes(name, sort)");
  const all = (secRows ?? []) as unknown as Sec[];
  const upper = all.filter((s) => levelOf(s.classes.name));
  const sections = (upper.length ? upper : all)
    .filter((s) => level === "all" || levelOf(s.classes.name) === level)
    .sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const label = (s: Sec) => `${s.classes.name}-${s.name}`;
  const q = (o: Record<string, string>) => "/principal/exams?" + new URLSearchParams({ tab: "nav", target: String(target), cls: level, ...o });

  const head = (
    <section className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_360px]">
          <h2 className="h2">Get Class 8, 9 and 10 above {target}%</h2>
          <p className="muted text-[14px]">Every weekly test shows where marks are lost. The navigator turns that into the next test, extra practice and who needs help.</p>
        </div>
        <Link href="/teacher/paper-check/maker" className="btn">New test</Link>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Chips label="Target" current={String(target)} items={TARGETS.map((x) => ({ id: String(x), label: `Target ${x}%`, href: q({ target: String(x) }) }))} />
        {upper.length > 0 && <Chips label="Class" current={level} items={[["all", "Class 8–10"], ["8", "Class 8"], ["9", "Class 9"], ["10", "Class 10"]].map(([id, l]) => ({ id, label: l, href: q({ cls: id }) }))} />}
      </div>
    </section>
  );
  if (!sections.length) return <>{head}<Empty>No Class 8, 9 or 10 sections yet.</Empty></>;

  const { data: testRows } = await supabase.from("paper_tests")
    .select("id, section_id, title, test_date, mcq_key, mcq_marks_each, questions, maker")
    .eq("status", "approved").in("section_id", sections.map((s) => s.id))
    .order("test_date", { ascending: false }).limit(400);
  const tests = (testRows ?? []) as unknown as T[];
  // the last 4 published tests of each section
  const recent = new Map<string, T[]>();
  for (const x of tests) {
    const list = recent.get(x.section_id) ?? [];
    if (list.length < LAST) list.push(x);
    recent.set(x.section_id, list);
  }
  const used = [...recent.values()].flat();
  if (!used.length) return <>{head}<Empty>No published weekly tests yet for these classes. Make one with the AI test maker; once the teacher publishes the result it shows here.</Empty></>;

  const sheets = await fetchAll<S>((f, to) => supabase.from("paper_sheets").select("test_id, student_id, total, mcq_answers")
    .in("test_id", used.map((x) => x.id)).eq("status", "reviewed").not("total", "is", null).order("id").range(f, to));
  const maxOf = (x: T) => x.mcq_key.length * Number(x.mcq_marks_each) + (x.questions ?? []).reduce((a, w) => a + Number(w.maxMarks || 0), 0);
  const testById = new Map(used.map((x) => [x.id, x]));
  const pctOf = (s: S) => { const x = testById.get(s.test_id)!; const m = maxOf(x); return m ? (Number(s.total) / m) * 100 : 0; };

  // where each section stands
  const bySection = sections.map((s) => {
    const ids = new Set((recent.get(s.id) ?? []).map((x) => x.id));
    const v = avg(sheets.filter((h) => ids.has(h.test_id)).map(pctOf));
    return { s, v, n: ids.size };
  }).filter((r) => r.v != null) as { s: Sec; v: number; n: number }[];

  // trend: the last 8 published tests across these sections, oldest first
  const trend = tests.filter((x) => testById.has(x.id)).slice(0, 8).reverse().map((x) => {
    const v = avg(sheets.filter((h) => h.test_id === x.id).map(pctOf));
    return { label: x.test_date.slice(5).split("-").reverse().join("/"), v: v ?? 0, title: x.title };
  });

  // weakest topics from MCQs (the test maker saves a topic for each MCQ)
  const topic = new Map<string, { right: number; n: number; secs: Set<string> }>();
  for (const h of sheets) {
    const x = testById.get(h.test_id)!;
    const topics = x.maker?.mcq_topics ?? [];
    x.mcq_key.forEach((k, i) => {
      const name = topics[i]?.trim();
      if (!name) return;
      const r = topic.get(name) ?? { right: 0, n: 0, secs: new Set<string>() };
      r.n++;
      if ((h.mcq_answers ?? [])[i] === k) r.right++;
      r.secs.add(x.section_id);
      topic.set(name, r);
    });
  }
  const weakTopics = [...topic.entries()].filter(([, r]) => r.n >= 5).map(([name, r]) => ({ name, pct: Math.round((r.right / r.n) * 100), secs: [...r.secs] }))
    .sort((a, b) => a.pct - b.pct).slice(0, 5);

  // students below target: average of their section's last 4 tests
  const perStudent = new Map<string, number[]>();
  for (const h of sheets) perStudent.set(h.student_id, [...(perStudent.get(h.student_id) ?? []), pctOf(h)]);
  const { data: studentRows } = await supabase.from("students").select("id, full_name, admission_no, section_id").in("id", [...perStudent.keys()].slice(0, 1000));
  const secLabel = new Map(sections.map((s) => [s.id, label(s)]));
  const studentAvg = (studentRows ?? []).map((st) => {
    const xs = perStudent.get(st.id) ?? [];
    const v = avg(xs) ?? 0;
    const firstHalf = avg(xs.slice(Math.ceil(xs.length / 2))), lastHalf = avg(xs.slice(0, Math.ceil(xs.length / 2)));
    return { ...st, v, tests: xs.length, rising: firstHalf != null && lastHalf != null && xs.length >= 2 ? lastHalf - firstHalf : 0, sec: secLabel.get(st.section_id) ?? "" };
  });
  const below = studentAvg.filter((s) => s.v < target).sort((a, b) => a.v - b.v);
  const all8to10 = avg(bySection.map((r) => r.v)) ?? 0;
  const onTarget = bySection.filter((r) => r.v >= target).length;
  const worst = [...bySection].sort((a, b) => a.v - b.v)[0];

  const summary = [
    `Target: ${target}% average in weekly tests. Classes shown: ${level === "all" ? "Class 8 to 10" : `Class ${level}`}.`,
    `Section averages over their last ${LAST} weekly tests: ${bySection.map((r) => `${label(r.s)} ${Math.round(r.v)}%`).join(", ")}.`,
    trend.length ? `Trend of the last tests (oldest first): ${trend.map((x) => `${Math.round(x.v)}%`).join(", ")}.` : "",
    weakTopics.length ? `Weakest MCQ topics: ${weakTopics.map((w) => `${w.name} ${w.pct}% correct (${w.secs.map((s) => secLabel.get(s)).join(", ")})`).join("; ")}.` : "",
    `${below.length} students are below target; the lowest are ${below.slice(0, 8).map((s) => `${s.sec} ${Math.round(s.v)}%`).join(", ")}.`,
  ].filter(Boolean).join("\n");

  return (
    <>
      {head}
      <Stats>
        <Stat label="Average, last 4 tests" value={`${Math.round(all8to10)}%`} sub={`target ${target}%`} warn={all8to10 < target} />
        <Stat label="Sections on target" value={`${onTarget} of ${bySection.length}`} />
        <Stat label="Students below target" value={below.length} warn={below.length > 0} />
        <Stat label="Tests counted" value={used.length} sub={`last ${LAST} per section`} />
      </Stats>
      <section className="flex flex-wrap items-start gap-4">
        <div className="card flex min-w-0 flex-[1_1_420px] flex-col gap-1">
          <h2 className="h2">Where each class stands</h2>
          <p className="muted text-[13px]">Average of the last {LAST} weekly tests · black mark = target</p>
          {bySection.map((r) => {
            const [t2, tc] = tag(r.v, target);
            return (
              <Row key={r.s.id}>
                <span className="w-[92px] flex-none font-extrabold">{label(r.s)}</span>
                <span className="relative h-3.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-[#eef2f7]">
                  <i className="block h-full rounded-full" style={{ width: `${Math.min(100, r.v)}%`, background: colour(r.v, target) }} />
                  <em className="absolute top-0 bottom-0 w-[3px] bg-[#1f2937]" style={{ left: `${target}%` }} />
                </span>
                <b className="w-[44px] text-right">{Math.round(r.v)}%</b>
                <span className={`tagx ${tc}`}>{t2}</span>
              </Row>
            );
          })}
          {trend.length > 1 && (
            <>
              <h3 className="mt-3 font-black">Trend · weekly tests</h3>
              <div className="flex h-[150px] items-end gap-2">
                {trend.map((x, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1" title={x.title}>
                    <span className="text-[11px] font-black">{Math.round(x.v)}%</span>
                    <span className="w-full rounded-t-lg" style={{ height: `${Math.max(6, x.v)}px`, background: x.v >= target ? "#16a34a" : "#0ea5e9" }} />
                    <span className="muted text-[11px] font-bold">{x.label}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          <div className="card flex flex-col gap-2">
            <h2 className="h2">Next steps · made by AI</h2>
            {weakTopics.length > 0 && (
              <div className="flex flex-col gap-1">
                <div className="kick">Hardest topics</div>
                {weakTopics.map((w) => <Row key={w.name}><span className="flex-1 font-bold">{w.name}</span><span className={`tagx ${w.pct < 50 ? "r" : "y"}`}>{w.pct}% right</span></Row>)}
              </div>
            )}
            <NextSteps summary={summary} />
            {worst && <Link href={`/teacher/paper-check/maker?section=${worst.s.id}`} className="btn-ghost self-start">Make a re-test for {label(worst.s)}</Link>}
          </div>
          <div className="card flex flex-col gap-1">
            <h2 className="h2">Below target · {below.length} students</h2>
            {below.length === 0 && <p className="muted">Everyone is at or above {target}%.</p>}
            {below.slice(0, 30).map((s) => (
              <Row key={s.id}>
                <span className="min-w-0 flex-1"><b>{s.full_name}</b> <span className="muted text-[13px]">· {s.sec}{s.admission_no ? ` · ${s.admission_no}` : ""} · {s.tests} tests</span></span>
                <b>{Math.round(s.v)}%</b>
                {s.rising > 2 && <span className="tagx g">rising +{Math.round(s.rising)}</span>}
              </Row>
            ))}
            {below.length > 30 && <p className="muted text-[13px]">and {below.length - 30} more.</p>}
          </div>
        </div>
      </section>
    </>
  );
}
