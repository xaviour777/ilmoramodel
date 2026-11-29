"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { SETUP_STEPS } from "@/lib/setup-steps";

type Box = { top: number; left: number; width: number; height: number };

// The "guided mouse": on a page opened with ?show=<step>, a hand moves to the place to
// press, with a short tip. It waits for the element to appear and follows it on scroll.
export function Pointer() {
  const show = useSearchParams().get("show");
  const path = usePathname();
  const step = SETUP_STEPS.find((s) => s.key === show);
  const [box, setBox] = useState<Box | null>(null);
  const [closed, setClosed] = useState<string | null>(null);

  useEffect(() => {
    setBox(null);
    if (!step || closed === show + path) return;
    let el: Element | null = null, tries = 0, scrolled = false;
    const place = () => {
      el = el?.isConnected ? el : document.querySelector(step.sel);
      if (!el) { if (++tries > 40) clearInterval(t); return; }
      if (!scrolled) { el.scrollIntoView({ behavior: "smooth", block: "center" }); scrolled = true; }
      const r = el.getBoundingClientRect();
      setBox((b) => (b && b.top === r.top && b.left === r.left && b.width === r.width ? b : { top: r.top, left: r.left, width: r.width, height: r.height }));
    };
    const t = setInterval(place, 150);
    place();
    return () => clearInterval(t);
  }, [step, show, path, closed]);

  if (!step || !box || closed === show + path) return null;
  const below = box.top < 260;
  const tipTop = below ? box.top + box.height + 46 : box.top - 118;
  return (
    <div className="pointer-events-none fixed inset-0 z-50" aria-live="polite">
      <div className="absolute rounded-[14px] ring-4 ring-[#f59e0b] transition-all duration-300" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12, boxShadow: "0 0 0 9999px rgba(15,23,42,.25)" }} />
      <div className="prinqo-hand absolute text-[34px] transition-all duration-500" style={{ top: below ? box.top + Math.min(box.height, 60) - 4 : box.top - 40, left: box.left + Math.min(box.width / 2, 120) }} aria-hidden="true">{below ? "👆" : "👇"}</div>
      <div className="pointer-events-auto absolute flex w-[min(320px,calc(100vw-32px))] flex-col gap-2 rounded-2xl bg-white p-3 shadow-[0_10px_30px_rgba(0,0,0,.25)] ring-2 ring-[#f59e0b]"
        style={{ top: Math.max(12, tipTop), left: Math.max(16, Math.min(box.left, innerWidth - 336)) }} role="dialog" aria-label={step.title}>
        <b className="text-[15px]">{step.title}</b>
        <span className="text-[13px]">{step.tip}</span>
        <button type="button" className="btn-ghost self-end" style={{ minHeight: 32, fontSize: 12, padding: "0 10px" }} onClick={() => setClosed(show + path)}>Got it</button>
      </div>
      <style>{`.prinqo-hand{animation:prinqo-tap 1.1s ease-in-out infinite}@keyframes prinqo-tap{0%,100%{transform:translateY(0)}50%{transform:translateY(${below ? "-" : ""}10px)}}@media (prefers-reduced-motion:reduce){.prinqo-hand{animation:none}}`}</style>
    </div>
  );
}
