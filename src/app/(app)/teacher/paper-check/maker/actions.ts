"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { moduleOn } from "@/lib/modules";
import { aiStatus } from "@/lib/ai";
import { MAX_MCQ, MAX_WRITTEN } from "@/lib/paper-check/layout";
import { parseRubricLine, validateQuestions, type WrittenQuestion } from "@/lib/paper-check/rubric";
import { makeVersionB } from "@/lib/paper-check/versions";
import type { TestMakerInfo } from "@/lib/paper-check/data";
import { draftTest, readLesson, type DraftAsk, type DraftMcq, type DraftWritten, type Lesson, type MakerDifficulty, type MakerLanguage, type TestDraft } from "@/lib/test-maker";

const staff = () => requireRole("teacher", "principal", "owner");
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const int = (v: unknown, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number(v) || 0)));
const OFF = { error: "AI test maker is not switched on for this school. Ask Prinqo to switch it on." };

/** Reads one lesson page photo (base64 JPEG) or the typed lesson text. */
export async function readLessonPage(a: { subject: string; className: string; chapter: string; image?: string | null; text?: string }): Promise<Lesson | { error: string }> {
  await staff();
  if (!(await moduleOn("testmaker"))) return OFF;
  const supabase = await createClient();
  const image = typeof a.image === "string" && a.image.length < 1_400_000 ? a.image : null;
  const text = clip(a.text, 8000);
  if (!image && text.length < 40) return { error: "Add a photo of the lesson, or paste at least a few lines of it." };
  if (image) {
    const s = await aiStatus(supabase);
    if (s && s.ready && !s.vision) return { error: "The AI model chosen in Settings → AI can't read photos. Pick one that can, or paste the lesson text." };
  }
  try {
    return await readLesson(supabase, { subject: clip(a.subject, 80), className: clip(a.className, 40), chapter: clip(a.chapter, 120), image, text });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The AI could not read the lesson just now." };
  }
}

export async function draftMakerTest(a: DraftAsk): Promise<TestDraft | { error: string }> {
  await staff();
  if (!(await moduleOn("testmaker"))) return OFF;
  const ask: DraftAsk = {
    subject: clip(a.subject, 80), className: clip(a.className, 40), chapter: clip(a.chapter, 120),
    topics: (a.topics ?? []).map((t) => clip(t, 80)).filter(Boolean).slice(0, 12),
    notes: clip(a.notes, 6000),
    mcq: int(a.mcq, 0, MAX_MCQ), short: int(a.short, 0, MAX_WRITTEN), long: int(a.long, 0, MAX_WRITTEN),
    shortMarks: int(a.shortMarks, 1, 5) || 2, longMarks: int(a.longMarks, 2, 15) || 5,
    language: (["en", "ur", "both"] as MakerLanguage[]).includes(a.language) ? a.language : "en",
    difficulty: (["board", "easy", "hard"] as MakerDifficulty[]).includes(a.difficulty) ? a.difficulty : "board",
  };
  if (ask.short + ask.long > MAX_WRITTEN) return { error: `At most ${MAX_WRITTEN} short and long questions fit on one answer sheet.` };
  if (!ask.mcq && !ask.short && !ask.long) return { error: "Ask for at least one question." };
  if (!ask.topics.length && ask.notes.length < 40 && ask.chapter.length < 3) return { error: "Read the lesson first, or write the chapter." };
  try {
    return await draftTest(await createClient(), ask);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The AI could not make the test just now." };
  }
}

export type MakeTest = {
  sectionId: string;
  subjectId: string;
  title: string;
  testDate: string;
  minutes: number;
  chapter: string;
  topics: string[];
  language: MakerLanguage;
  difficulty: MakerDifficulty;
  versions: boolean;
  saveToBank: boolean;
  mcqs: DraftMcq[];
  written: DraftWritten[];
};

/** Makes the test: one answer sheet per child (A for odd places on the roll, B for even), and saves to the bank if asked. */
export async function createMakerTest(p: MakeTest): Promise<{ id: string; bankSaved: number } | { error: string }> {
  const me = await staff();
  if (!(await moduleOn("testmaker"))) return OFF;
  const supabase = await createClient();
  const letters = ["A", "B", "C", "D"];
  const mcqs = (p.mcqs ?? []).slice(0, MAX_MCQ).map((m) => ({
    q: clip(m.q, 600), options: (m.options ?? []).slice(0, 4).map((o) => clip(o, 200)), answer: clip(m.answer, 1).toUpperCase(), topic: clip(m.topic, 80),
  }));
  const badMcq = mcqs.findIndex((m) => !m.q || m.options.length !== 4 || m.options.some((o) => !o) || !letters.includes(m.answer));
  if (badMcq >= 0) return { error: `MCQ ${badMcq + 1} needs its question, 4 options and the right answer.` };
  const written = (p.written ?? []).slice(0, MAX_WRITTEN + 1);
  if (written.length > MAX_WRITTEN) return { error: `At most ${MAX_WRITTEN} short and long questions fit on one answer sheet.` };
  const questions: WrittenQuestion[] = written.map((w, i) => {
    const marks = Math.max(0.5, Math.min(20, Number(w.marks) || 1));
    const rubric = parseRubricLine(clip(w.rubric, 500));
    const sum = rubric.reduce((a, r) => a + r.marks, 0);
    return {
      no: i + 1, type: w.kind === "long" || marks > 4 ? "LONG" : "SHORT", prompt: clip(w.prompt, 800), maxMarks: marks,
      topic: clip(w.topic, 80) || undefined, modelAnswer: clip(w.answer, 1500) || undefined,
      // AI marking points that don't add up fall back to one point, so the test can still be made
      rubric: rubric.length && Math.abs(sum - marks) < 0.01 ? rubric : [{ point: clip(w.answer, 200) || "Correct answer", marks }],
    };
  });
  if (questions.some((q) => !q.prompt)) return { error: "A written question is empty. Write it or remove it." };
  const errors = validateQuestions(questions);
  if (errors.length) return { error: errors.join(" ") };
  if (!mcqs.length && !questions.length) return { error: "The test has no questions." };

  const { data: section } = await supabase.from("sections").select("id, class_id").eq("id", p.sectionId).maybeSingle();
  if (!section) return { error: "Choose the class first." };
  const maker: TestMakerInfo = {
    chapter: clip(p.chapter, 120), topics: (p.topics ?? []).map((t) => clip(t, 80)).slice(0, 12),
    language: p.language, difficulty: p.difficulty, mcq_topics: mcqs.map((m) => m.topic),
    versions: !!p.versions && mcqs.length > 1,
    b: p.versions && mcqs.length > 1 ? makeVersionB(mcqs.length, 4, `${p.sectionId}-${Date.now()}`) : null,
  };
  const { data: test, error } = await supabase.from("paper_tests").insert({
    campus_id: me.campus_id, section_id: section.id, subject_id: p.subjectId,
    title: clip(p.title, 120) || `${clip(p.chapter, 80) || "Weekly"} test`,
    test_date: /^\d{4}-\d{2}-\d{2}$/.test(p.testDate) ? p.testDate : undefined,
    mcq_key: mcqs.map((m) => m.answer), mcq_marks_each: 1, options_per_mcq: 4,
    questions, mcq_questions: mcqs.map((m) => ({ q: m.q, options: m.options })),
    // a weekly test from the maker goes to parents as soon as the teacher has confirmed every paper
    auto_publish: true, created_by: me.id, maker: { ...maker, minutes: int(p.minutes, 5, 240) || 30 },
  }).select("id").single();
  if (error || !test) return { error: error?.message ?? "Could not make the test." };

  const { data: students } = await supabase.from("students").select("id, roll_no").eq("section_id", section.id).eq("status", "enrolled");
  const sorted = (students ?? []).sort((a, b) => String(a.roll_no ?? "").localeCompare(String(b.roll_no ?? ""), undefined, { numeric: true }));
  if (sorted.length) {
    const { error: e2 } = await supabase.from("paper_sheets").insert(sorted.map((s, i) => ({
      campus_id: me.campus_id, test_id: test.id, student_id: s.id, version: maker.versions && i % 2 === 1 ? "B" : "A",
    })));
    if (e2) return { error: e2.message };
  }

  let bankSaved = 0;
  if (p.saveToBank) {
    const chapter = clip(p.chapter, 120) || clip(p.title, 120) || "Weekly test";
    const ur = (t: string) => (/[؀-ۿ]/.test(t) ? "ur" : "en");
    const rows = [
      ...mcqs.map((m) => ({ kind: "mcq", question: m.q, options: m.options, answer: m.answer })),
      ...written.map((w) => ({ kind: w.kind === "long" ? "long" : "short", question: clip(w.prompt, 800), options: [] as string[], answer: clip(w.answer, 1500) || null })),
    ].map((r) => ({ ...r, campus_id: me.campus_id, class_id: section.class_id, subject_id: p.subjectId, chapter, source: "ai", language: ur(r.question) }));
    const { error: e3 } = await supabase.from("question_bank").insert(rows);
    if (!e3) bankSaved = rows.length;
  }
  revalidatePath("/teacher/paper-check");
  return { id: test.id, bankSaved };
}
