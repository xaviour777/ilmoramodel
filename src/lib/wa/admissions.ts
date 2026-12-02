/**
 * The admissions helper: answers people who are not staff (new parents, and existing parents with
 * general questions) from what the principal wrote in "What Prinqo may tell new parents", the
 * class list and the fee structure. It never sees any student's, parent's or staff member's data.
 * A new parent's name, child and class are saved as an enquiry in Admissions.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { callAi } from "@/lib/ai";

export type Facts = {
  school: string; campus: string; city: string | null; info: string | null;
  classes: string[]; fees: { class: string; head: string; rupees: number; monthly: boolean }[];
};
export type Turn = { role: "user" | "assistant"; text: string };

const SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    guardian_name: { type: ["string", "null"] },
    child_name: { type: ["string", "null"] },
    class_name: { type: ["string", "null"] },
    note: { type: ["string", "null"] },
  },
  required: ["reply", "guardian_name", "child_name", "class_name", "note"],
  additionalProperties: false,
};

export function factsText(f: Facts) {
  const fees = new Map<string, string[]>();
  for (const x of f.fees) fees.set(x.class, [...(fees.get(x.class) ?? []), `${x.head} Rs ${x.rupees.toLocaleString("en-PK")}${x.monthly ? "/month" : " (once)"}`]);
  return [
    `School: ${f.school}, ${f.campus}${f.city ? `, ${f.city}` : ""}.`,
    f.info ? `What the principal wants parents to know:\n${f.info}` : "The principal has not written any extra information yet.",
    `Classes: ${f.classes.join(", ") || "not listed"}.`,
    fees.size ? `Fees:\n${[...fees].map(([c, l]) => `${c}: ${l.join(", ")}`).join("\n")}` : "Fees: not listed; the office will tell.",
  ].join("\n\n");
}

// Without AI: the principal's own text, or a short note that the office will call.
export function plainReply(f: Facts, existingParent: boolean) {
  if (existingParent) return `Assalam o alaikum! Aap ke bache ki fee, hazri aur results Prinqo app mein hain. Kisi aur sawal ke liye school office aap se raabta kare ga.\n— ${f.school}`;
  return `Assalam o alaikum! ${f.school} mein dilchaspi ka shukriya.\n\n${f.info ? f.info + "\n\n" : ""}Apna naam, bache ka naam aur kis class mein dakhla chahiye, likh dein. Admissions office aap se jald raabta kare ga.`;
}

/** One reply. `sb` is signed in as the campus principal, only so the AI call uses the school's AI settings and budget. */
export async function admissionsTurn(sb: SupabaseClient, f: Facts, history: Turn[], text: string, existingParent: boolean) {
  const r = await callAi(sb, {
    feature: "admissions", maxTokens: 700, schema: SCHEMA,
    system: `You are the friendly WhatsApp admissions helper of ${f.school} (${f.campus}), a school in Pakistan. `
      + `Reply in the language the person writes in (Urdu script, Roman Urdu or English), in under 90 words, warm and respectful, no emojis except at most one.\n`
      + `Use ONLY the facts below. If something is not in the facts (a date, a discount, a seat, a test syllabus, transport, anything), say the admissions office will confirm and call them. Never make up numbers. `
      + `Never talk about any student, parent or staff member, and never promise admission.\n`
      + (existingParent
        ? `This person is already a parent at the school. For their own child's fees, attendance, homework or results, tell them it is all in the Prinqo app. Answer general questions from the facts.\n`
        : `Politely find out the parent's name, the child's name and the class they want, one question at a time, and fill guardian_name, child_name and class_name when the person has said them (else null). Put anything the office should know in note (short), else null.\n`)
      + `\nFacts:\n${factsText(f)}`,
    messages: [...history.slice(-8), { role: "user", text }],
  });
  if (!r.ok) return { reply: plainReply(f, existingParent), lead: null, ai: false };
  try {
    const j = JSON.parse(r.text) as { reply: string; guardian_name: string | null; child_name: string | null; class_name: string | null; note: string | null };
    return { reply: j.reply || plainReply(f, existingParent), lead: existingParent ? null : j, ai: true };
  } catch {
    return { reply: plainReply(f, existingParent), lead: null, ai: false };
  }
}
