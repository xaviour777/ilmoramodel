"use server";

import { requireRole } from "@/lib/me";
import { moduleOn } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { callAi } from "@/lib/ai";

const SCHEMA = {
  type: "object",
  properties: { steps: { type: "array", items: { type: "string" } } },
  required: ["steps"],
  additionalProperties: false,
};

/** AI next steps for the high-mark navigator, from the numbers on the page (no names are sent). */
export async function navigatorSteps(summary: string): Promise<{ steps: string[] } | { error: string }> {
  await requireRole("principal", "owner");
  if (!(await moduleOn("testmaker"))) return { error: "AI test maker is not switched on for this school." };
  const r = await callAi(await createClient(), {
    feature: "quiz",
    maxTokens: 1500,
    schema: SCHEMA,
    system: [
      "You advise a school principal in Punjab, Pakistan on lifting Class 8 to 10 marks in weekly tests toward the BISE board exam.",
      "Give 4 or 5 concrete next steps for the coming two weeks: re-tests on weak topics (with size and day), daily practice for students below target, what the next weekly test should mix in, and extra tests for the weakest section.",
      "Each step is one short sentence a principal can act on today. Use only the numbers given; do not invent new ones.",
    ].join("\n"),
    messages: [{ role: "user", text: String(summary ?? "").slice(0, 6000) }],
  });
  if (!r.ok) {
    if (r.reason === "off") return { error: r.message ?? "AI is off. Turn it on in Settings → AI." };
    if (r.reason === "budget") return { error: r.message ?? "Today's AI limit is used up. Try tomorrow." };
    return { error: r.message ?? "The AI could not answer just now." };
  }
  try {
    const d = JSON.parse(r.text) as { steps: string[] };
    return { steps: (d.steps ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 6) };
  } catch {
    return { error: "The AI answer could not be read. Try again." };
  }
}
