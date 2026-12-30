import Link from "next/link";
import { requireRole } from "@/lib/me";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { checkableSections, loadSheets, loadTest, maxMarksOf, testLabel } from "@/lib/paper-check/data";
import { aiStatus } from "@/lib/ai";
import { todayPK } from "@/lib/format";
import { PaperTabs } from "@/components/paper-tabs";
import { MakerWizard } from "./wizard";

type Search = { section?: string; test?: string; bank?: string };

const STEPS = ["Lesson photo", "AI makes test", "Print with QR", "Scan and mark", "High-mark navigator"];

// AI test maker (premium module): lesson photo → BISE-style test → one QR paper per child → phone scan marking.
export default async function TestMakerPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("teacher", "principal", "owner");
  await requireModule("testmaker", "/teacher/paper-check");
  const sp = await searchParams;
  const isAdmin = me.role === "principal" || me.role === "owner";

  const Steps = ({ at }: { at: number }) => (
    <div className="flex flex-wrap gap-2">
      {STEPS.map((s, i) => {
        const href = i === 4 ? (isAdmin ? "/principal/exams?tab=nav" : null) : null;
        const box = (
          <span className="inline-flex min-h-10 items-center gap-2 rounded-2xl border-2 bg-white px-3 text-sm font-extrabold"
            style={i === at ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)", color: "var(--blue-ink)" } : { borderColor: "var(--line)", color: i < at ? "inherit" : "#6b7280" }}>
            <b className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white" style={{ background: i < at ? "#16a34a" : i === at ? "#0ea5e9" : "#cbd5e1" }}>{i < at ? "✓" : i + 1}</b>{s}
          </span>
        );
        return href ? <Link key={s} href={href}>{box}</Link> : <span key={s}>{box}</span>;
      })}
    </div>
  );

  const Head = () => (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="kick">Academics · AI</div>
        <h1 className="h1">AI test maker</h1>
        <p className="muted text-base">Photo of the lesson → AI makes the test → print with a QR for each child → scan papers → marks appear at once.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2"><PaperTabs current="maker" />{isAdmin && <Link href="/principal/exams?tab=nav" className="btn-ghost">High-mark navigator</Link>}</div>
    </div>
  );

  // step 3: the test is made, print and scan from here
  if (sp.test) {
    const test = await loadTest(sp.test);
    if (test) {
      const sheets = await loadSheets(test.id);
      const b = sheets.filter((s) => s.version === "B").length;
      const twoVersions = !!test.maker?.versions && b > 0;
      return (
        <>
          <Head />
          <Steps at={2} />
          {Number(sp.bank) > 0 && <div className="notice-ok">Saved {sp.bank} questions to the question bank.</div>}
          <section className="card flex flex-col gap-3">
            <h2 className="h2">3 · Print · {test.title}</h2>
            <p className="muted">{testLabel(test)} · Total {maxMarksOf(test)} marks{test.maker?.minutes ? ` · ${test.maker.minutes} min` : ""} · {sheets.length} papers, one per child with name, roll number and QR{twoVersions ? ` · version A for ${sheets.length - b}, version B for ${b} (every second child on the roll)` : ""}.</p>
            {sheets.length === 0 && <div className="notice-warn">This class has no enrolled students yet, so there are no papers to print.</div>}
            <div className="flex flex-wrap gap-2">
              <Link href={`/print/paper-check/${test.id}`} target="_blank" className="btn">Print {sheets.length} answer sheets</Link>
              <Link href={`/print/paper-check/${test.id}/questions`} target="_blank" className="btn-ghost">Question paper{twoVersions ? " A" : ""}</Link>
              {twoVersions && <Link href={`/print/paper-check/${test.id}/questions?v=B`} target="_blank" className="btn-ghost">Question paper B</Link>}
              <Link href={`/print/paper-check/${test.id}/questions?key=1`} target="_blank" className="btn-ghost">Answer key{twoVersions ? " A" : ""}</Link>
              {twoVersions && <Link href={`/print/paper-check/${test.id}/questions?v=B&key=1`} target="_blank" className="btn-ghost">Answer key B</Link>}
            </div>
            <p className="muted text-[13px]">Print at 100% on A4. Children fill the circles with a dark pen and write answers inside the boxes. Keep the QR clean and don&apos;t fold the sheet.</p>
          </section>
          <section className="card flex flex-col gap-3">
            <h2 className="h2">4 · Scan and mark</h2>
            <p className="muted">After the test, scan each paper with your phone. The QR tells us whose paper and which version it is. MCQs are marked from the circles at once; short and long answers get an AI mark that you confirm with one tap. Parents see the result as soon as you publish it.</p>
            <div className="flex flex-wrap gap-2">
              <Link href={`/teacher/paper-check/${test.id}/scan`} className="btn">Papers collected · start scanning</Link>
              <Link href={`/teacher/paper-check/${test.id}`} className="btn-ghost">Open the test</Link>
              <Link href="/teacher/paper-check/maker" className="btn-ghost">Make another test</Link>
            </div>
          </section>
        </>
      );
    }
  }

  const supabase = await createClient();
  const sections = await checkableSections(me);
  const section = sections.find((s) => s.id === sp.section) ?? sections[0];
  const { data: subjectRows } = section
    ? await supabase.from("section_subjects").select("subject_id, teacher_id, subjects(name)").eq("section_id", section.id)
    : { data: [] };
  const subjects = ((subjectRows ?? []) as unknown as { subject_id: string; teacher_id: string | null; subjects: { name: string } }[])
    .sort((a, b) => Number(b.teacher_id === me.id) - Number(a.teacher_id === me.id) || a.subjects.name.localeCompare(b.subjects.name))
    .map((s) => ({ id: s.subject_id, name: s.subjects.name }));
  const ai = await aiStatus(supabase);
  const aiNote = !ai?.ready ? "AI is off for this school. The principal can add a key in Settings → AI; until then the test maker can't read lessons or make questions."
    : !ai.vision ? "The AI model in Settings → AI can't read photos. Paste or upload the lesson as text, or pick a model that reads photos." : null;
  const pill = (on: boolean) => on
    ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)", color: "var(--blue-ink)" }
    : { borderColor: "var(--line)", background: "#fff" };

  return (
    <>
      <Head />
      <Steps at={0} />
      <section className="card">
        <div className="flex flex-wrap gap-2">{sections.map((s) => (
          <Link key={s.id} href={`/teacher/paper-check/maker?section=${s.id}`} className="inline-flex min-h-10 items-center rounded-full border-2 px-3.5 text-sm font-extrabold" style={pill(s.id === section?.id)}>{s.label}</Link>
        ))}</div>
        {!section && <p className="muted">You don&apos;t have a class yet. Ask the principal to assign you one.</p>}
        {section && subjects.length === 0 && <p className="muted">{section.label} has no subjects yet. Ask the principal to add subjects on the Classes page.</p>}
      </section>
      {section && subjects.length > 0 && (
        <MakerWizard key={section.id} sectionId={section.id} className={section.label} subjects={subjects} today={todayPK()} aiNote={aiNote} isAdmin={isAdmin} />
      )}
    </>
  );
}
