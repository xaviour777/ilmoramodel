/**
 * AI test maker: reads a lesson (photo, PDF page or typed text) and drafts a Punjab board
 * (BISE) style test from it. Every call goes through the `ai` edge function as the signed-in
 * teacher, so the school's AI switch, daily budget and per-person limit all apply.
 * The teacher reads and edits everything before a test is made.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { callAi } from "@/lib/ai";

export type Lesson = { topics: string[]; notes: string; chapter: string; boardTip: string };
export type MakerLanguage = "en" | "ur" | "both";
export type MakerDifficulty = "board" | "easy" | "hard";

export type DraftMcq = { q: string; options: string[]; answer: string; topic: string };
export type DraftWritten = { kind: "short" | "long"; prompt: string; marks: number; rubric: string; answer: string; topic: string };
export type TestDraft = { mcqs: DraftMcq[]; written: DraftWritten[] };

export type DraftAsk = {
  subject: string;
  className: string;
  chapter: string;
  topics: string[];
  notes: string;
  mcq: number;
  short: number;
  long: number;
  shortMarks: number;
  longMarks: number;
  language: MakerLanguage;
  difficulty: MakerDifficulty;
};

const LESSON_SCHEMA = {
  type: "object",
  properties: {
    chapter: { type: "string" },
    topics: { type: "array", items: { type: "string" } },
    notes: { type: "string" },
    board_tip: { type: "string" },
  },
  required: ["chapter", "topics", "notes", "board_tip"],
  additionalProperties: false,
};

const TEST_SCHEMA = {
  type: "object",
  properties: {
    mcqs: {
      type: "array",
      items: {
        type: "object",
        properties: { q: { type: "string" }, options: { type: "array", items: { type: "string" } }, answer: { type: "string" }, topic: { type: "string" } },
        required: ["q", "options", "answer", "topic"],
        additionalProperties: false,
      },
    },
    written: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["short", "long"] },
          prompt: { type: "string" },
          marks: { type: "number" },
          rubric: { type: "string" },
          answer: { type: "string" },
          topic: { type: "string" },
        },
        required: ["kind", "prompt", "marks", "rubric", "answer", "topic"],
        additionalProperties: false,
      },
    },
  },
  required: ["mcqs", "written"],
  additionalProperties: false,
};

function fail(r: { reason: string; message?: string }): never {
  if (r.reason === "off") throw new Error(r.message ?? "AI is off. The principal can turn it on in Settings → AI.");
  if (r.reason === "budget") throw new Error(r.message ?? "Today's AI limit is used up. Try tomorrow, or ask the principal to raise it.");
  if (r.reason === "refused") throw new Error("The AI could not read this. Try a clearer photo or type the text.");
  throw new Error(r.message ?? "The AI could not do this just now. Try again.");
}

/** One lesson page (a photo as base64 JPEG) or typed text → the chapter's topics and short notes. */
export async function readLesson(supabase: SupabaseClient, a: { subject: string; className: string; chapter: string; image?: string | null; text?: string }): Promise<Lesson> {
  const r = await callAi(supabase, {
    feature: "quiz",
    maxTokens: 3000,
    schema: LESSON_SCHEMA,
    system: [
      `You help a teacher in Punjab, Pakistan make a class test. Class: ${a.className}. Subject: ${a.subject}.`,
      "Read the textbook page or lesson text the teacher gives you.",
      "chapter = the chapter number and name if you can see it, else the teacher's chapter.",
      "topics = 3 to 8 short topic names a test could ask about, in the order they appear (for example \"Principle of moments\", \"Worked numericals\").",
      "notes = the facts, definitions, formulas and worked examples on the page, as short lines, at most 2500 characters. Copy numbers and formulas exactly.",
      "board_tip = one short sentence on how the Punjab board (BISE) usually asks about this content. Do not invent statistics.",
      "If the page is in Urdu, write topics and notes in Urdu.",
    ].join("\n"),
    image: a.image ?? null,
    messages: [{ role: "user", text: a.image ? `Chapter (from the teacher): ${a.chapter || "not given"}. Read this page.` : `Chapter (from the teacher): ${a.chapter || "not given"}.\n\nLesson text:\n${(a.text ?? "").slice(0, 7000)}` }],
  });
  if (!r.ok) fail(r);
  const d = JSON.parse(r.text) as { chapter: string; topics: string[]; notes: string; board_tip: string };
  return {
    chapter: String(d.chapter ?? "").slice(0, 120),
    topics: (d.topics ?? []).map((t) => String(t).trim()).filter(Boolean).slice(0, 10),
    notes: String(d.notes ?? "").slice(0, 3000),
    boardTip: String(d.board_tip ?? "").slice(0, 300),
  };
}

const LANG: Record<MakerLanguage, string> = {
  en: "Write every question, option and answer in simple English.",
  ur: "Write every question, option and answer in Urdu script.",
  both: "Write every question and option in English, then \" / \" and the same text in Urdu script. Answers and rubric in English.",
};
const LEVEL: Record<MakerDifficulty, string> = {
  board: "Mix like a real board paper: mostly direct questions, some application, one or two harder ones.",
  easy: "Keep it easy: direct recall and simple understanding.",
  hard: "Make it hard: application, numericals and reasoning, still inside the syllabus.",
};

/** The whole test draft: MCQs plus short and long questions with marking points. */
export async function draftTest(supabase: SupabaseClient, a: DraftAsk): Promise<TestDraft> {
  const r = await callAi(supabase, {
    feature: "quiz",
    maxTokens: 8000,
    schema: TEST_SCHEMA,
    system: [
      `You write weekly class tests for ${a.className}, ${a.subject}, in Punjab, Pakistan: Punjab Curriculum and Textbook Board syllabus, Punjab board (BISE) paper pattern.`,
      LANG[a.language],
      LEVEL[a.difficulty],
      "MCQs: exactly 4 options each, one correct answer given as a letter A, B, C or D. Spread the correct letters. No \"all of the above\" or \"none of these\".",
      `Short questions: board short-question style, ${a.shortMarks} marks each. Long questions: board long-question style (definition or explanation plus a numerical where the subject has them), ${a.longMarks} marks each.`,
      "rubric = the marking points with marks, like \"Definition 1, Example 1\"; their marks must add up exactly to the question's marks.",
      "answer = a short model answer (for a numerical: the working and the final answer with units).",
      "topic = which of the given topics the question tests, in a few words.",
      "Ask only about the lesson content given. Every question different. No trick questions.",
    ].join("\n"),
    messages: [{
      role: "user",
      text: [
        `Chapter: ${a.chapter || "not given"}`,
        `Topics to cover: ${a.topics.join("; ") || "the whole lesson"}`,
        a.notes ? `Lesson content:\n${a.notes.slice(0, 5500)}` : "",
        `Make ${a.mcq} MCQs, ${a.short} short questions and ${a.long} long questions.`,
      ].filter(Boolean).join("\n\n"),
    }],
  });
  if (!r.ok) fail(r);
  const d = JSON.parse(r.text) as TestDraft;
  const letters = ["A", "B", "C", "D"];
  const mcqs = (d.mcqs ?? []).slice(0, a.mcq)
    .map((m) => ({ q: String(m.q).trim(), options: (m.options ?? []).slice(0, 4).map((o) => String(o).trim()), answer: String(m.answer).trim().toUpperCase().slice(0, 1), topic: String(m.topic ?? "").slice(0, 80) }))
    .filter((m) => m.q && m.options.length === 4 && letters.includes(m.answer));
  const pick = (kind: "short" | "long", n: number, marks: number) => (d.written ?? []).filter((w) => w.kind === kind).slice(0, n)
    .map((w) => ({ kind, prompt: String(w.prompt).trim(), marks, rubric: String(w.rubric ?? "").trim(), answer: String(w.answer ?? "").trim(), topic: String(w.topic ?? "").slice(0, 80) }))
    .filter((w) => w.prompt);
  return { mcqs, written: [...pick("short", a.short, a.shortMarks), ...pick("long", a.long, a.longMarks)] };
}
