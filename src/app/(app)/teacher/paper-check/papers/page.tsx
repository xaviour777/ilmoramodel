import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PaperTabs } from "@/components/paper-tabs";
import { PRESETS, totalMarks, type Pattern } from "@/lib/question-paper";
import { aiQuickPaper, makeQuestionPaper } from "../bank-actions";

type Search = { class?: string; subject?: string; preset?: string; title?: string; error?: string };

// Make a board-style paper from the question bank, and the papers made so far.
export default async function Papers({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("teacher", "principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: classes }, { data: subjects }, { data: papers }] = await Promise.all([
    supabase.from("classes").select("id, name").order("sort"),
    supabase.from("subjects").select("id, name").order("name"),
    supabase.from("question_papers").select("id, title, pattern, created_at, classes(name), subjects(name), profiles(full_name)").order("created_at", { ascending: false }).limit(50),
  ]);
  const cls = (classes ?? []).find((c) => c.id === sp.class) ?? (classes ?? []).find((c) => c.name === "Class 9") ?? (classes ?? [])[0];
  const subject = (subjects ?? []).find((s) => s.id === sp.subject) ?? (subjects ?? [])[0];
  const { data: rows } = cls && subject
    ? await supabase.from("question_bank").select("chapter, kind, source").eq("class_id", cls.id).eq("subject_id", subject.id).limit(5000)
    : { data: [] };
  const bank = (rows ?? []) as { chapter: string; kind: string; source: string }[];
  const chapters = [...new Set(bank.map((q) => q.chapter))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const count = (ch: string, k: string) => bank.filter((q) => q.chapter === ch && q.kind === k).length;
  const preset = PRESETS.find((p) => p.id === sp.preset) ?? PRESETS[0];
  const p = preset.pattern;
  const base = `/teacher/paper-check/papers?class=${cls?.id}&subject=${subject?.id}`;
  type PaperRow = { id: string; title: string; pattern: Pattern; created_at: string; classes: { name: string } | null; subjects: { name: string } | null; profiles: { full_name: string } | null };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1 text-[32px] leading-[1.1] font-black tracking-tight text-[#14213D] border-l-8 border-l-[#14213D] pl-3">Make a paper</h1>
          <p className="muted text-base">Board-style paper from your question bank: Section A MCQs, Section B short questions, Section C long questions.</p>
        </div>
        <PaperTabs current="papers" />
      </div>
      {sp.error && <div className="notice-bad rounded-2xl border-2 border-[#DC2626] bg-white p-4 text-[16px] font-bold text-[#14213D]">{sp.error}</div>}
      <form className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#14213D] shadow-sm flex flex-row flex-wrap items-end gap-2">
        <label className="field text-[15px] font-extrabold text-[#14213D]">Class<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="class" defaultValue={cls?.id}>{(classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field text-[15px] font-extrabold text-[#14213D]">Subject<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="subject" defaultValue={subject?.id}>{(subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <input type="hidden" name="preset" value={preset.id} />
        <button className="btn-ghost inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 text-[15px] font-extrabold text-[#14213D]" type="submit">Show</button>
      </form>
      {cls && subject && (
        <form action={aiQuickPaper} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#2563EB] shadow-sm flex flex-col gap-2" style={{ borderColor: "#c4b5fd", background: "#faf5ff" }}>
          <input type="hidden" name="class_id" value={cls.id} /><input type="hidden" name="subject_id" value={subject.id} />
          <div>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">✨ Whole paper with AI, in about a minute</h2>
            <p className="muted text-[13px]">Write the syllabus, pick the pattern. AI writes {cls.name} {subject.name} questions in board style and makes the paper. You check it and replace any question. The questions also stay in your bank.</p>
          </div>
          <div className="grid items-end gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
            <label className="field text-[15px] font-extrabold text-[#14213D]" style={{ gridColumn: "span 2" }}>Syllabus<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="syllabus" required placeholder="Chapters 1 to 3, or: Kinematics and Dynamics" dir="auto" /></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Pattern<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="preset" defaultValue="monthly">{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Language<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="language"><option value="en">English</option><option value="ur">Urdu</option></select></label>
            <label className="field text-[15px] font-extrabold text-[#14213D]">Title<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="title" defaultValue={sp.title ?? `${subject.name} ${cls.name}`} /></label>
            <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold" type="submit">Make paper with AI</button>
          </div>
          <p className="muted text-[12px]">Uses the school&apos;s AI from Settings → AI (a few rupees a paper). Always read the paper before printing.</p>
        </form>
      )}
      {cls && subject && (
        chapters.length === 0 ? (
          <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#7C3AED] shadow-sm">
            <p className="muted">{cls.name} {subject.name} has no questions in the bank yet. Use AI above, or add questions in the bank.</p>
            <Link className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-start" href={`/teacher/paper-check/bank?class=${cls.id}&subject=${subject.id}`}>Open Question bank</Link>
          </section>
        ) : (
          <form action={makeQuestionPaper} className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#0284C7] shadow-sm">
            <input type="hidden" name="class_id" value={cls.id} /><input type="hidden" name="subject_id" value={subject.id} />
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">1. Chapters</h2>
            <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
              {chapters.map((ch) => (
                <label key={ch} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm cursor-pointer">
                  <input type="checkbox" name="chapter" value={ch} defaultChecked />
                  <span className="flex-1 font-extrabold" dir="auto">{ch}</span>
                  <span className="muted text-[14px]">{count(ch, "mcq")} MCQ · {count(ch, "short")} short · {count(ch, "long")} long</span>
                </label>
              ))}
            </div>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">2. Pattern</h2>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((x) => (
                <Link key={x.id} href={`${base}&preset=${x.id}`} className={`pill inline-flex items-center rounded-full px-3 py-1 text-[13px] font-black ${x.id === preset.id ? "pill-blue" : "pill-gray"}`}>{x.label}</Link>
              ))}
            </div>
            <p className="muted text-[15px]">Board schemes change from time to time. Check the numbers against the latest BISE scheme and change any of them.</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3" key={preset.id}>
              <fieldset className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-col items-stretch">
                <b>Section A: MCQs</b>
                <label className="field text-[15px] font-extrabold text-[#14213D]">How many<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="mcq_count" min={0} max={60} defaultValue={p.mcq.count} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Marks each<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="mcq_marks" min={1} max={5} defaultValue={p.mcq.marks} /></label>
              </fieldset>
              <fieldset className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-col items-stretch">
                <b>Section B: Short questions</b>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Question groups (Q2, Q3...)<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="short_groups" min={0} max={5} defaultValue={p.short.groups} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Questions in each group<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="short_per" min={0} max={15} defaultValue={p.short.perGroup} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Attempt any<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="short_attempt" min={0} max={15} defaultValue={p.short.attempt} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Marks each<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="short_marks" min={1} max={10} defaultValue={p.short.marks} /></label>
              </fieldset>
              <fieldset className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm flex-col items-stretch">
                <b>Section C: Long questions</b>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Questions given<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="long_count" min={0} max={10} defaultValue={p.long.count} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Attempt any<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="long_attempt" min={0} max={10} defaultValue={p.long.attempt} /></label>
                <label className="field text-[15px] font-extrabold text-[#14213D]">Marks each<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="long_marks" min={1} max={20} defaultValue={p.long.marks} /></label>
              </fieldset>
            </div>
            <p className="font-extrabold">This pattern: {totalMarks(p)} marks. The paper shows the total for the numbers you set.</p>
            <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">3. Paper</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <label className="field text-[15px] font-extrabold text-[#14213D]">Title<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="title" defaultValue={`${subject.name} ${cls.name}`} required /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Time (minutes)<input className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" type="number" name="minutes" min={10} max={240} defaultValue={p.minutes} /></label>
              <label className="field text-[15px] font-extrabold text-[#14213D]">Questions from<select className="input min-h-[48px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 text-[16px] font-semibold text-[#14213D]" name="mode"><option value="all">Whole bank</option><option value="exercise">Textbook exercise and past papers only</option></select></label>
            </div>
            <button className="btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-extrabold self-start" type="submit">Make the paper</button>
          </form>
        )
      )}
      <section className="card bg-white rounded-2xl border border-[#E2E8F0] border-t-4 border-t-[#16A34A] shadow-sm">
        <h2 className="h2 text-[22px] leading-tight font-black text-[#14213D]">Papers made</h2>
        {(papers ?? []).length === 0 && <p className="muted">No papers yet.</p>}
        {((papers ?? []) as unknown as PaperRow[]).map((x) => (
          <Link key={x.id} href={`/teacher/paper-check/papers/${x.id}`} className="row-box bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
            <span className="flex-1 font-extrabold" dir="auto">{x.title}</span>
            <span className="muted text-[15px]">{x.classes?.name} · {x.subjects?.name} · {totalMarks(x.pattern)} marks · {x.profiles?.full_name ?? ""} · {x.created_at.slice(0, 10)}</span>
          </Link>
        ))}
      </section>
    </>
  );
}
