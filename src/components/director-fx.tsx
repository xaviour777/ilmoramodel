"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Live clock for the Director Home header (Pakistan time).
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  const label = now.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
  return (
    <span className="inline-flex items-center gap-2 rounded-full border-2 border-[#e5e7eb] bg-white px-3.5 py-1.5 text-[14px] font-extrabold text-[#14213D]">
      <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" /> {label}
    </span>
  );
}

// Animated count-up for a real number already loaded on the server.
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 900);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString()}</>;
}

export type DirectorTask = { title: string; sub: string; pill: string; color: string; href: string };

// Today's tasks (V7): tap the circle to tick a task off, ring shows progress.
// Ticking is only on this screen; the task itself is done on its own page.
export function TaskList({ tasks }: { tasks: DirectorTask[] }) {
  const [done, setDone] = useState<boolean[]>(() => tasks.map(() => false));
  const doneCount = done.filter(Boolean).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const circ = 150.8;
  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="relative h-[58px] w-[58px] flex-none" aria-hidden="true">
          <svg width="58" height="58" viewBox="0 0 58 58" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="29" cy="29" r="24" fill="none" stroke="#e5e7eb" strokeWidth="7" />
            <circle cx="29" cy="29" r="24" fill="none" stroke="#16A34A" strokeWidth="7" strokeLinecap="round"
              strokeDasharray={circ} strokeDashoffset={circ - (circ * pct) / 100}
              style={{ transition: "stroke-dashoffset .6s cubic-bezier(.4,0,.2,1)" }} />
          </svg>
          <b className="absolute inset-0 grid place-items-center text-[14px] font-black">{pct}%</b>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="h2" style={{ margin: 0 }}>Today&apos;s tasks</h2>
          <p className="muted text-[14px] font-bold" style={{ margin: 0 }}>Tap a circle to tick it off. {doneCount} of {tasks.length} done.</p>
        </div>
        <Link href="/owner/approvals" className="flex-none rounded-full bg-[#2563EB] px-3.5 py-1.5 text-[13px] font-black text-white">Open approvals</Link>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {tasks.map((t, i) => (
          <div key={t.title} className="flex min-h-[58px] items-center gap-3 rounded-[16px] border-2 border-[#e5e7eb] bg-white px-3 py-2.5" style={{ borderLeft: `6px solid ${t.color}` }}>
            <button type="button" aria-pressed={done[i]} aria-label={done[i] ? `Untick: ${t.title}` : `Tick off: ${t.title}`}
              onClick={() => setDone(done.map((d, j) => (j === i ? !d : d)))}
              className="flex h-9 w-9 flex-none cursor-pointer items-center justify-center rounded-full border-[3px] text-[16px] font-black text-white"
              style={{ borderColor: done[i] ? "#16A34A" : "#cbd5e1", background: done[i] ? "#16A34A" : "#ffffff" }}>
              {done[i] ? "✓" : ""}
            </button>
            <Link href={t.href} className="min-w-0 flex-1">
              <span className="block text-[15px] font-extrabold" style={{ textDecoration: done[i] ? "line-through" : "none", color: done[i] ? "#6b7280" : "#14213D" }}>{t.title}</span>
              <span className="block text-[13px] font-bold text-[#6b7280]">{t.sub}</span>
            </Link>
            <span className="flex-none rounded-full px-3 py-1 text-[12px] font-black text-white" style={{ background: t.color }}>{t.pill}</span>
          </div>
        ))}
        {tasks.length === 0 && <p className="muted font-bold">Nothing needs you right now. New tasks appear here as records come in.</p>}
      </div>
    </div>
  );
}
