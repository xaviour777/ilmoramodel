"use client";

import { useState } from "react";

// Copy the online admission link, or share it on WhatsApp.
export function ShareAdmissionLink({ url, school }: { url: string; school: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Assalamu Alaikum, admissions are open at ${school}. Apply online here: ${url}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className="input min-w-[240px] flex-1 font-bold" readOnly value={url} aria-label="Online admission link"
        onFocus={(e) => e.target.select()} />
      <button type="button" className="btn min-h-[48px]" style={{ background: "#2563EB" }} onClick={copy}>
        {copied ? "Copied ✓" : "Copy link"}
      </button>
      <a className="btn min-h-[48px]" style={{ background: "#16A34A" }}
        href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
        Share on WhatsApp
      </a>
    </div>
  );
}
