"use client";

import { useState, useTransition } from "react";
import { navigatorSteps } from "./nav-actions";

// "Ask AI for next steps" on the high-mark navigator. Nothing is saved or sent: the principal reads and decides.
export function NextSteps({ summary }: { summary: string }) {
  const [steps, setSteps] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const ask = () => start(async () => {
    setError("");
    const r = await navigatorSteps(summary);
    if ("error" in r) setError(r.error);
    else setSteps(r.steps);
  });
  return (
    <div className="flex flex-col gap-2">
      {steps && (
        <ol className="ml-5 flex list-decimal flex-col gap-1.5 text-[14px] font-bold">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      {error && <div className="notice-bad">{error}</div>}
      <button type="button" className={steps ? "btn-ghost self-start" : "btn self-start"} onClick={ask} disabled={busy}>
        {busy ? "AI is thinking…" : steps ? "Ask again" : "See what to do next"}
      </button>
    </div>
  );
}
