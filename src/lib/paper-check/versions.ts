/**
 * Version A and B of one test, so children sitting side by side can't copy.
 * Version B has the same MCQs in a different order, each with its options shuffled.
 * The answer key and every saved answer stay in version A order: a B sheet's bubbles
 * are turned back into A answers before scoring. Pure functions, safe on client and server.
 */
import { OPTION_LETTERS } from "./layout";
import type { McqAnswer } from "./omr";
import type { McqQuestion } from "./quiz";

/** order[p] = the A question printed at B position p; opts[p][j] = the A option printed as letter j there. */
export type VersionB = { order: number[]; opts: number[][] };

// small seeded shuffle so the same test always prints the same version B
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function shuffle(n: number, rand: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  // never leave version B the same as A when it can differ
  if (n > 1 && a.every((v, i) => v === i)) a.push(a.shift()!);
  return a;
}

export function makeVersionB(mcqCount: number, optionsPerMcq: number, seed: string): VersionB {
  const rand = rng(seed);
  const order = shuffle(mcqCount, rand);
  return { order, opts: order.map(() => shuffle(optionsPerMcq, rand)) };
}

/** The MCQs as printed on version B. */
export function versionBQuestions(qs: McqQuestion[], b: VersionB): McqQuestion[] {
  return b.order.map((src, p) => ({ q: qs[src]?.q ?? "", options: b.opts[p].map((o) => qs[src]?.options[o] ?? "") }));
}

/** The answer key as printed on version B (letters for B positions). */
export function versionBKey(key: string[], b: VersionB): string[] {
  return b.order.map((src, p) => {
    const a = OPTION_LETTERS.indexOf(key[src] as (typeof OPTION_LETTERS)[number]);
    const j = b.opts[p].indexOf(a);
    return j >= 0 ? OPTION_LETTERS[j] : "?";
  });
}

/** Bubbles read from a version B sheet, turned back into version A order and letters. */
export function versionBToA(answers: McqAnswer[], b: VersionB, mcqCount: number): McqAnswer[] {
  const out: McqAnswer[] = Array.from({ length: mcqCount }, () => null);
  b.order.forEach((src, p) => {
    const a = answers[p];
    if (a == null || a === "*") {
      out[src] = a ?? null;
      return;
    }
    const j = OPTION_LETTERS.indexOf(a as (typeof OPTION_LETTERS)[number]);
    const orig = b.opts[p]?.[j];
    out[src] = orig == null ? null : OPTION_LETTERS[orig];
  });
  return out;
}

export function isVersionB(v: unknown): v is VersionB {
  const b = v as VersionB | null;
  return !!b && Array.isArray(b.order) && Array.isArray(b.opts) && b.order.length === b.opts.length;
}
