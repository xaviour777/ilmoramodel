"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Reloads the page's data every few seconds while the van is on the road.
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), seconds * 1000); return () => clearInterval(t); }, [router, seconds]);
  return <span className="inline-flex min-h-12 items-center rounded-full bg-[#16A34A] px-5 text-base font-black text-white">● Live</span>;
}
