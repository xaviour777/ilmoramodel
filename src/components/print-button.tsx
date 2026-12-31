"use client";
export function PrintButton({ label = "Print List" }: { label?: string }) {
  return <button type="button" onClick={() => window.print()} className="inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#2563EB] px-6 text-[16px] font-black text-white">{label}</button>;
}
