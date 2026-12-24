"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// A search box that shows results while you type (from the first letter), without pressing Search.
// It puts the text in the page's ?q= so the server lists what matches; Enter still works.
export function LiveSearch({ label, placeholder, keep = {} }: { label: string; placeholder: string; keep?: Record<string, string> }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const go = (text: string) => {
    const p = new URLSearchParams(keep);
    if (text.trim()) p.set("q", text.trim());
    router.replace(`${path}?${p.toString()}`, { scroll: false });
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); go(q); }}>
      <label className="field flex-1">{label}
        <input className="input text-lg" value={q} placeholder={placeholder} autoFocus autoComplete="off"
          onChange={(e) => {
            const v = e.target.value; setQ(v);
            if (timer.current) clearTimeout(timer.current);
            if (v.trim().length >= 1 || v.trim() === "") timer.current = setTimeout(() => go(v), 300);
          }} />
      </label>
      <button className="btn" type="submit">Search</button>
    </form>
  );
}
