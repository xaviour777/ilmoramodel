"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { showHref } from "@/lib/setup-steps";

export type CardStep = { key: string; title: string; who?: string; href: string; optional?: boolean; done: boolean | null; detail?: string };
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string) => { try { localStorage.setItem(k, "1"); } catch { /* private mode */ } };

// "Get started" card on each person's Home. done=true/false comes from the school's data;
// done=null steps tick once the person has opened them with Show me (kept on this device).
export function StartCard({ id, title, steps }: { id: string; title: string; steps: CardStep[] }) {
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setSeen(Object.fromEntries(steps.filter((s) => s.done === null).map((s) => [s.key, !!read(`prinqo-start-${id}-${s.key}`)])));
    setHidden(!!read(`prinqo-start-${id}-hide`));
  }, [id, steps]);
  const isDone = (s: CardStep) => s.done ?? !!seen[s.key];
  const needed = steps.filter((s) => !s.optional);
  const left = needed.filter((s) => !isDone(s)).length;
  if (!left || hidden) return null;
  const next = steps.find((s) => !isDone(s))!;
  const open = (s: CardStep) => { if (s.done === null) write(`prinqo-start-${id}-${s.key}`); };
  return (
    <section className="card flex flex-col gap-3" data-guide="setup-card" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="h2">{title}</h2><p className="muted text-[13px]">{needed.length - left} of {needed.length} done. Press Show me and a hand points to the place to press.</p></div>
        <div className="flex gap-2">
          <Link href={showHref(next.href, next.key)} onClick={() => open(next)} className="btn">Show me the next step</Link>
          <button type="button" className="btn-ghost" onClick={() => { write(`prinqo-start-${id}-hide`); setHidden(true); }}>Hide</button>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#e5e7eb]"><div className="h-full rounded-full bg-[#16a34a]" style={{ width: `${((needed.length - left) / needed.length) * 100}%` }} /></div>
      <ol className="flex flex-col gap-1.5">
        {steps.map((s, i) => {
          const d = isDone(s);
          return (
            <li key={s.key} className="flex min-h-[46px] items-center gap-2.5 rounded-[14px] border-2 border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[14px] font-extrabold" style={d ? { opacity: 0.6 } : undefined}>
              <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-lg border-[2.5px] text-[13px] ${d ? "border-[#16a34a] bg-[#16a34a] text-white" : "border-[#d1d5db]"}`} aria-label={d ? "Done" : "Not done"}>{d ? "✓" : i + 1}</span>
              <span className="min-w-0 flex-1"><span className="block">{s.title}</span>{(s.who || s.detail) && <span className="muted block text-[12px]">{[s.who, s.detail].filter(Boolean).join(" · ")}</span>}</span>
              {!d && <Link href={showHref(s.href, s.key)} onClick={() => open(s)} className="flex-none text-[12px] font-black text-[#0369a1] uppercase">Show me</Link>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
