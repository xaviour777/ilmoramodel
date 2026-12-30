"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { VanMap } from "@/components/van-map";
import { busLive, type BusLive } from "@/lib/transport-live";

const hhmm = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "");
const km = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

// The child's van on a live map, with how far it is from the child's stop. Asks for the new
// spot every 10 seconds while the trip is on the road.
export function LiveBus({ student, initial }: { student: string; initial: BusLive }) {
  const router = useRouter();
  const [bus, setBus] = useState(initial);
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        const b = await busLive(student);
        setBus(b);
        if (!b?.live) router.refresh();
      } catch { /* offline: keep the last spot */ }
    }, 10000);
    return () => clearInterval(t);
  }, [student, router]);

  if (!bus?.live || bus.lat == null || bus.lng == null) return null;
  const stale = bus.seen_at ? Date.now() - new Date(bus.seen_at).getTime() > 3 * 60 * 1000 : false;
  const stop = bus.stop_lat != null && bus.stop_lng != null ? [{ name: bus.stop ?? "Your stop", lat: bus.stop_lat, lng: bus.stop_lng, mine: true }] : [];
  return (
    <>
      {bus.dist_m != null && (
        <div className={`rounded-2xl p-4 text-lg font-black text-white ${bus.dist_m < 150 ? "bg-[#16A34A]" : "bg-[#2563EB]"}`}>
          {bus.dist_m < 150 ? "The van is at your stop now." : `About ${bus.eta_min} min away · ${km(bus.dist_m)} from ${bus.stop ?? "your stop"}`}
        </div>
      )}
      <VanMap vans={[{ id: "van", name: "Van", lat: bus.lat, lng: bus.lng, trail: bus.trail }]} stops={stop} height={300} />
      <p className="text-base font-semibold text-[#475569]">
        {stale ? `No new location since ${hhmm(bus.seen_at)}. The driver's phone may have lost signal.` : `Updated ${hhmm(bus.seen_at)}. The van moves on the map by itself.`}
        {" "}<a className="font-black text-[#2563EB] underline" href={`https://www.google.com/maps?q=${bus.lat},${bus.lng}`} target="_blank" rel="noreferrer">Open in Google Maps</a>
      </p>
    </>
  );
}
