"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createMakerTest, draftMakerTest, readLessonPage } from "./actions";
import type { DraftMcq, DraftWritten, MakerDifficulty, MakerLanguage } from "@/lib/test-maker";

type Subject = { id: string; name: string };
type Note = { ok: boolean; text: string } | null;
type Page = { name: string; image: string; preview: string };

const MAX_SIDE = 1600;
const MAX_PAGES = 4;

// a photo or PDF page as a small JPEG (base64, no prefix) the AI can read
async function toJpeg(source: CanvasImageSource & { width: number; height: number }): Promise<{ image: string; preview: string }> {
  const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  let url = canvas.toDataURL("image/jpeg", 0.72);
  if (url.length > 1_300_000) url = canvas.toDataURL("image/jpeg", 0.5);
  return { image: url.split(",")[1], preview: url };
}

// text from a PDF; pages with little text (scans) come back as pictures instead
async function readPdf(file: File): Promise<{ text: string; pages: Page[] }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = "";
  const pages: Page[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 8); n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const t = content.items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ").trim();
    if (t.length > 80) text += `\n${t}`;
    else if (pages.length < MAX_PAGES) {
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      pages.push({ name: `${file.name} p${n}`, ...(await toJpeg(canvas)) });
    }
  }
  return { text: text.trim(), pages };
}

const LETTERS = ["A", "B", "C", "D"];

export function MakerWizard(props: { sectionId: string; className: string; subjects: Subject[]; today: string; aiNote: string | null; isAdmin: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<"capture" | "make">("capture");
  const [subjectId, setSubjectId] = useState(props.subjects[0]?.id ?? "");
  const [chapter, setChapter] = useState("");
  const [pages, setPages] = useState<Page[]>([]);
  const [text, setText] = useState("");
  const [topics, setTopics] = useState<{ t: string; on: boolean }[]>([]);
  const [notes, setNotes] = useState("");
  const [tip, setTip] = useState("");
  const [cfg, setCfg] = useState({ mcq: 10, short: 5, long: 1, shortMarks: 2, longMarks: 5, minutes: 30, difficulty: "board" as MakerDifficulty, language: "en" as MakerLanguage, versions: true, bank: true });
  const [mcqs, setMcqs] = useState<DraftMcq[]>([]);
  const [written, setWritten] = useState<DraftWritten[]>([]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(props.today);
  const [note, setNote] = useState<Note>(null);
  const [busy, start] = useTransition();
  const [working, setWorking] = useState("");
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const pdf = useRef<HTMLInputElement>(null);
  const subject = props.subjects.find((s) => s.id === subjectId)?.name ?? "";

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setNote(null);
    for (const f of Array.from(files)) {
      if (pages.length >= MAX_PAGES) break;
      try {
        const bmp = await createImageBitmap(f);
        const j = await toJpeg(bmp);
        setPages((p) => (p.length >= MAX_PAGES ? p : [...p, { name: f.name, ...j }]));
      } catch {
        setNote({ ok: false, text: `Could not open ${f.name}. Use a JPG or PNG photo.` });
      }
    }
  };

  const addPdf = async (file: File | undefined) => {
    if (!file) return;
    setNote(null);
    setWorking("Opening the PDF…");
    try {
      const r = await readPdf(file);
      if (r.text) setText((t) => `${t}\n${r.text}`.trim().slice(0, 8000));
      if (r.pages.length) setPages((p) => [...p, ...r.pages].slice(0, MAX_PAGES));
      if (!r.text && !r.pages.length) setNote({ ok: false, text: "This PDF has no pages we could read." });
    } catch {
      setNote({ ok: false, text: "Could not open this PDF. Take photos of the pages instead." });
    }
    setWorking("");
  };

  const read = () => start(async () => {
    setNote(null);
    const found: string[] = [];
    const parts: string[] = [];
    let ch = chapter;
    let boardTip = "";
    const jobs: { image?: string; text?: string; label: string }[] = [
      ...pages.map((p, i) => ({ image: p.image, label: `page ${i + 1} of ${pages.length + (text.trim() ? 1 : 0)}` })),
      ...(text.trim() ? [{ text, label: "the typed text" }] : []),
    ];
    if (!jobs.length) return setNote({ ok: false, text: "Add a photo of the lesson, a PDF, or paste the text." });
    for (const j of jobs) {
      setWorking(`AI is reading ${j.label}…`);
      const r = await readLessonPage({ subject, className: props.className, chapter: ch, image: j.image ?? null, text: j.text });
      if ("error" in r) {
        setWorking("");
        return setNote({ ok: false, text: r.error });
      }
      for (const t of r.topics) if (!found.some((x) => x.toLowerCase() === t.toLowerCase())) found.push(t);
      if (r.notes) parts.push(r.notes);
      if (!ch && r.chapter) ch = r.chapter;
      if (!boardTip && r.boardTip) boardTip = r.boardTip;
    }
    setWorking("");
    setChapter(ch);
    setTopics(found.map((t) => ({ t, on: true })));
    setNotes(parts.join("\n").slice(0, 6000));
    setTip(boardTip);
    if (!title) setTitle(`Weekly test · ${subject}${ch ? ` · ${ch}` : ""}`.slice(0, 100));
  });

  const make = () => start(async () => {
    setNote(null);
    setWorking("AI is making the questions…");
    const r = await draftMakerTest({
      subject, className: props.className, chapter, topics: topics.filter((t) => t.on).map((t) => t.t), notes,
      mcq: cfg.mcq, short: cfg.short, long: cfg.long, shortMarks: cfg.shortMarks, longMarks: cfg.longMarks, language: cfg.language, difficulty: cfg.difficulty,
    });
    setWorking("");
    if ("error" in r) return setNote({ ok: false, text: r.error });
    setMcqs(r.mcqs);
    setWritten(r.written);
    setStep("make");
    const short = r.mcqs.length < cfg.mcq || r.written.length < cfg.short + cfg.long;
    setNote({ ok: true, text: `AI made ${r.mcqs.length} MCQs and ${r.written.length} written questions${short ? " (fewer than asked: add or ask again)" : ""}. Read every question and answer before you print.` });
  });

  const create = () => start(async () => {
    setNote(null);
    setWorking("Making the papers…");
    const r = await createMakerTest({
      sectionId: props.sectionId, subjectId, title, testDate: date, minutes: cfg.minutes, chapter, topics: topics.filter((t) => t.on).map((t) => t.t),
      language: cfg.language, difficulty: cfg.difficulty, versions: cfg.versions, saveToBank: cfg.bank, mcqs, written,
    });
    setWorking("");
    if ("error" in r) return setNote({ ok: false, text: r.error });
    router.push(`/teacher/paper-check/maker?test=${r.id}&bank=${r.bankSaved}`);
  });

  const total = mcqs.length + written.reduce((a, w) => a + (Number(w.marks) || 0), 0);
  const setM = (i: number, patch: Partial<DraftMcq>) => setMcqs((ms) => ms.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  const setW = (i: number, patch: Partial<DraftWritten>) => setWritten((ws) => ws.map((w, k) => (k === i ? { ...w, ...patch } : w)));
  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number(v) || 0)));
  const chip = (on: boolean) => on
    ? { borderColor: "var(--blue-ring)", background: "var(--blue-soft)", color: "var(--blue-ink)" }
    : { borderColor: "var(--line)", background: "#fff", color: "var(--muted, #6b7280)" };

  return (
    <>
      {props.aiNote && <div className="notice-warn">{props.aiNote}</div>}
      {note && <div className={note.ok ? "notice-ok" : "notice-bad"}>{note.text}</div>}
      {working && <div className="notice-warn">{working}</div>}

      {step === "capture" && (
        <section className="card flex flex-col gap-3">
          <h2 className="h2">1 · Photo or scan of the lesson</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field">Subject
              <select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                {props.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="field">Chapter<input className="input" value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="Ch 4 · Turning effect of forces" /></label>
          </div>
          <div className="flex flex-wrap gap-3">
            {pages.map((p, i) => (
              <div key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.preview} alt={p.name} className="h-[140px] w-[110px] rounded-[10px] border-2 object-cover" style={{ borderColor: "var(--line)" }} />
                <button type="button" className="absolute right-1 top-1 rounded-full bg-white px-2 text-xs font-black" onClick={() => setPages((ps) => ps.filter((_, k) => k !== i))} aria-label="Remove page">×</button>
                <span className="absolute bottom-1 left-1 rounded-md bg-white px-1.5 text-[11px] font-black">Page {i + 1}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => camera.current?.click()} disabled={pages.length >= MAX_PAGES}>Take photo</button>
            <button type="button" className="btn-ghost" onClick={() => gallery.current?.click()} disabled={pages.length >= MAX_PAGES}>Choose photos</button>
            <button type="button" className="btn-ghost" onClick={() => pdf.current?.click()}>Upload PDF</button>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
          <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
          <input ref={pdf} type="file" accept="application/pdf" hidden onChange={(e) => { addPdf(e.target.files?.[0]); e.target.value = ""; }} />
          <label className="field">Or type or paste the lesson
            <textarea className="input min-h-[90px]" value={text} onChange={(e) => setText(e.target.value.slice(0, 8000))} placeholder="Paste the lesson, or the board notes" />
          </label>
          <p className="muted text-[13px]">Up to {MAX_PAGES} pages. Each page is one AI call and counts toward today&apos;s AI limit.</p>
          <button type="button" className="btn self-start" onClick={read} disabled={busy}>{busy ? "Reading…" : "Read the lesson"}</button>

          {topics.length > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl border-2 p-3" style={{ borderColor: "var(--blue-ring)", background: "var(--blue-soft)" }}>
              <div className="font-black">AI read the pages · tap a topic to leave it out</div>
              <div className="flex flex-wrap gap-2">
                {topics.map((t, i) => (
                  <button key={i} type="button" className="inline-flex min-h-9 items-center rounded-full border-2 px-3 text-sm font-extrabold" style={chip(t.on)}
                    onClick={() => setTopics((ts) => ts.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))}>{t.on ? "✓ " : ""}{t.t}</button>
                ))}
              </div>
              {tip && <p className="muted text-[13px]">{tip}</p>}
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="field">MCQs<input className="input" type="number" min={0} max={40} value={cfg.mcq} onChange={(e) => setCfg({ ...cfg, mcq: num(e.target.value, 0, 40) })} /></label>
                <label className="field">Short<input className="input" type="number" min={0} max={6} value={cfg.short} onChange={(e) => setCfg({ ...cfg, short: num(e.target.value, 0, 6) })} /></label>
                <label className="field">Long<input className="input" type="number" min={0} max={6} value={cfg.long} onChange={(e) => setCfg({ ...cfg, long: num(e.target.value, 0, 6) })} /></label>
                <label className="field">Time (min)<input className="input" type="number" min={5} max={240} value={cfg.minutes} onChange={(e) => setCfg({ ...cfg, minutes: num(e.target.value, 5, 240) })} /></label>
                <label className="field">Short marks<input className="input" type="number" min={1} max={5} value={cfg.shortMarks} onChange={(e) => setCfg({ ...cfg, shortMarks: num(e.target.value, 1, 5) })} /></label>
                <label className="field">Long marks<input className="input" type="number" min={2} max={15} value={cfg.longMarks} onChange={(e) => setCfg({ ...cfg, longMarks: num(e.target.value, 2, 15) })} /></label>
                <label className="field">Difficulty
                  <select className="input" value={cfg.difficulty} onChange={(e) => setCfg({ ...cfg, difficulty: e.target.value as MakerDifficulty })}>
                    <option value="board">Board level (mixed)</option><option value="easy">Easy</option><option value="hard">Hard</option>
                  </select>
                </label>
                <label className="field">Language
                  <select className="input" value={cfg.language} onChange={(e) => setCfg({ ...cfg, language: e.target.value as MakerLanguage })}>
                    <option value="en">English</option><option value="ur">Urdu</option><option value="both">Both</option>
                  </select>
                </label>
              </div>
              {cfg.short + cfg.long > 6 && <div className="notice-bad">At most 6 short and long questions fit on one answer sheet.</div>}
              <button type="button" className="btn self-start" onClick={make} disabled={busy || cfg.short + cfg.long > 6}>{busy ? "Working…" : "Make the test"}</button>
            </div>
          )}
        </section>
      )}

      {step === "make" && (
        <section className="flex flex-wrap items-start gap-4">
          <div className="card flex min-w-0 flex-[1_1_520px] flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h2">2 · Questions AI made</h2>
              <span className="muted text-sm font-bold">Edit any question, or remove it</span>
            </div>
            {mcqs.map((m, i) => (
              <div key={`m${i}`} className="flex flex-col gap-2 rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                <div className="flex items-center justify-between gap-2"><b>Q{i + 1} · MCQ · 1 mark</b>
                  <button type="button" className="btn-ghost" onClick={() => setMcqs((ms) => ms.filter((_, k) => k !== i))}>Remove</button></div>
                <textarea className="input" value={m.q} onChange={(e) => setM(i, { q: e.target.value })} />
                <div className="grid gap-2 sm:grid-cols-2">
                  {m.options.map((o, k) => (
                    <label key={k} className="flex items-center gap-2 text-sm font-extrabold">
                      <input type="radio" name={`ans${i}`} checked={m.answer === LETTERS[k]} onChange={() => setM(i, { answer: LETTERS[k] })} aria-label={`Answer ${LETTERS[k]}`} />
                      {LETTERS[k]}<input className="input flex-1" value={o} onChange={(e) => setM(i, { options: m.options.map((x, j) => (j === k ? e.target.value : x)) })} />
                    </label>
                  ))}
                </div>
                {m.topic && <span className="muted text-[12px]">Topic: {m.topic} · the ticked circle is the right answer</span>}
              </div>
            ))}
            {written.map((w, i) => (
              <div key={`w${i}`} className="flex flex-col gap-2 rounded-2xl border-2 p-3" style={{ borderColor: "var(--line)" }}>
                <div className="flex items-center justify-between gap-2"><b>Q{mcqs.length + i + 1} · {w.kind === "long" ? "Long" : "Short"}</b>
                  <button type="button" className="btn-ghost" onClick={() => setWritten((ws) => ws.filter((_, k) => k !== i))}>Remove</button></div>
                <textarea className="input" value={w.prompt} onChange={(e) => setW(i, { prompt: e.target.value })} />
                <div className="grid gap-2 sm:grid-cols-[90px_1fr]">
                  <label className="field">Marks<input className="input" type="number" min={1} max={20} value={w.marks} onChange={(e) => setW(i, { marks: num(e.target.value, 1, 20) })} /></label>
                  <label className="field">Marking points<input className="input" value={w.rubric} onChange={(e) => setW(i, { rubric: e.target.value })} placeholder="Definition 1, Example 1" /></label>
                </div>
                <label className="field">Model answer (helps the AI suggest marks)<textarea className="input" value={w.answer} onChange={(e) => setW(i, { answer: e.target.value })} /></label>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost" onClick={() => setMcqs((ms) => [...ms, { q: "", options: ["", "", "", ""], answer: "A", topic: "" }])} disabled={mcqs.length >= 40}>Add MCQ</button>
              <button type="button" className="btn-ghost" onClick={() => setWritten((ws) => [...ws, { kind: "short", prompt: "", marks: cfg.shortMarks, rubric: "", answer: "", topic: "" }])} disabled={written.length >= 6}>Add written question</button>
              <button type="button" className="btn-ghost" onClick={make} disabled={busy}>Ask AI again</button>
              <button type="button" className="btn-ghost" onClick={() => setStep("capture")}>Back to the lesson</button>
            </div>
          </div>

          <div className="card flex flex-[1_1_280px] flex-col gap-3">
            <h2 className="h2">Test settings</h2>
            <label className="field">Test name<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly test · Physics · Ch 4" /></label>
            <label className="field">Date<input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <div className="muted text-sm font-bold">{mcqs.length} MCQs · {written.length} written · Total {total} marks · {cfg.minutes} min</div>
            <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" className="h-5 w-5" checked={cfg.versions} onChange={(e) => setCfg({ ...cfg, versions: e.target.checked })} /> 2 versions (A and B) so neighbours can&apos;t copy</label>
            <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" className="h-5 w-5" checked={cfg.bank} onChange={(e) => setCfg({ ...cfg, bank: e.target.checked })} /> Save to the question bank</label>
            <p className="muted text-[13px]">Every child gets their own A4 paper with name, roll number and QR. MCQs are marked from the circles; you confirm the AI marks for written answers, then parents see the result.</p>
            <button type="button" className="btn" onClick={create} disabled={busy || (!mcqs.length && !written.length)}>{busy ? "Working…" : "Make printable papers"}</button>
          </div>
        </section>
      )}
    </>
  );
}
