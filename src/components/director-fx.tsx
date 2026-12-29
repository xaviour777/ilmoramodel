"use client";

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
