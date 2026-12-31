"use client";

import { useEffect } from "react";

export function PrintButton({ label = "Print", className = "btn" }: { label?: string; className?: string }) {
  return <button className={className} type="button" onClick={() => window.print()}>{label}</button>;
}

// Opens the print dialog once when the page is opened from a Print link,
// so one student card prints without hunting for another button.
export function AutoPrint() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, []);
  return null;
}
