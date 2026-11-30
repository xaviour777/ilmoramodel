"use client";

import { useEffect, useState } from "react";
import { VanMap } from "@/components/van-map";
import { vansLive, type VanLive } from "@/lib/transport-live";

const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? "just now" : `${m} min ago`; };

// Every van on the road today on one map. Asks for new spots every 10 seconds.
export function VansLiveMap({ initial }: { initial: VanLive[] }) {
  const [vans, setVans] = useState(initial);
  useEffect(() => {
    const t = setInterval(async () => { if (!document.hidden) try { setVans(await vansLive()); } catch { /* keep last */ } }, 10000);
    return () => clearInterval(t);
  }, []);
  if (vans.length === 0) return null;
  const stops = vans.flatMap((v) => v.stops);
  return (
    <section className="card flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="h2">All vans on the road</h2>
        <span className="pill pill-green">Live · {vans.length} {vans.length === 1 ? "van" : "vans"}</span>
      </div>
      <VanMap height={380} stops={stops}
        vans={vans.map((v) => ({ id: v.id, name: v.name, lat: v.lat, lng: v.lng, trail: v.trail, sos: v.sos, note: `${v.name} · ${v.driver ?? "Driver"} · ${v.on_board} on board` }))} />
      <div className="flex flex-wrap gap-2 text-sm font-bold">
        {vans.map((v) => (
          <span key={v.id} className={`pill ${v.sos ? "pill-red" : Date.now() - Date.parse(v.seen_at) > 180000 ? "pill-gray" : "pill-blue"}`}>
            {v.name} · {v.leg} · {v.on_board} on board · {ago(v.seen_at)}
          </span>
        ))}
      </div>
    </section>
  );
}
