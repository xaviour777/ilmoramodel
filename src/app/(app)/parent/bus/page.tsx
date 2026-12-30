import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { Empty } from "@/components/ilm";
import { mapLink } from "@/lib/transport";
import { AutoRefresh } from "./refresh";
import { LiveBus } from "./live";
import type { BusLive } from "@/lib/transport-live";

type Bus = {
  van: string; plate: string | null; driver: string | null; driver_phone: string | null; attendant: string | null; attendant_phone: string | null;
  route: string | null; stop: string | null; pickup: string | null; drop: string | null; stop_lat: number | null; stop_lng: number | null;
  trip: { leg: string; status: string; started_at: string | null; ended_at: string | null; lat: number | null; lng: number | null; seen_at: string | null } | null;
  events: { kind: string; at: string; leg: string }[];
};
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "");
const WHAT: Record<string, string> = { boarded: "Got on the van", dropped: "Got off the van", absent: "Marked absent on the van" };

// A parent sees only their own child's van: driver, stop, today's pick-up and drop times,
// and where the van is while the trip is on the road.
export default async function ParentBus({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  await requireRole("parent", "student");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: kids } = await supabase.from("students").select("id, full_name").eq("status", "enrolled").order("full_name");
  const child = (kids ?? []).find((k) => k.id === sp.child) ?? (kids ?? [])[0];
  const { data } = child ? await supabase.rpc("my_child_bus", { p_student: child.id }) : { data: null };
  const bus = data as Bus | null;
  const live = bus?.trip?.status === "open" && bus.trip.lat != null && bus.trip.lng != null;
  const { data: liveRaw } = live ? await supabase.rpc("my_child_bus_live", { p_student: child!.id }) : { data: null };
  const liveData = liveRaw as BusLive;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #F97316" }}>
          <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#F97316] text-2xl" aria-hidden="true">🚌</span><span className="text-base font-black uppercase tracking-widest">Parent · School Van</span></div>
          <h1 className="mt-3 text-4xl font-black leading-tight">{child ? `${child.full_name.split(" ")[0]} and the school van` : "School van"}</h1>
          <p className="mt-2 text-base font-semibold text-white/85">Driver, stop, pick-up and drop times, and where the van is while the trip is on the road.</p>
        </div>
        {bus?.trip?.status === "open" && <AutoRefresh seconds={30} />}
      </div>
      {(kids ?? []).length > 1 && <div className="flex flex-wrap gap-2">{(kids ?? []).map((k) => <Link key={k.id} href={`/parent/bus?child=${k.id}`} className={`flex min-h-12 items-center rounded-full px-5 text-base font-black text-white ${k.id === child?.id ? "bg-[#2563EB]" : "bg-[#475569]"}`}>{k.full_name}</Link>)}</div>}
      {!bus ? <Empty>{child ? `${child.full_name} does not use the school van.` : "No child found."}</Empty> : (
        <div className="grid gap-5 xl:grid-cols-[3fr_2fr] xl:items-start">
          <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#2563EB] flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-2xl font-black text-[#14213D]">{bus.van}{bus.plate ? ` · ${bus.plate}` : ""}</h2>
              <span className={`inline-flex min-h-9 items-center rounded-full px-3 text-base font-black text-white ${bus.trip?.status === "open" ? "bg-[#16A34A]" : "bg-[#475569]"}`}>{bus.trip?.status === "open" ? `${bus.trip.leg} trip on the way` : bus.trip ? `${bus.trip.leg} trip finished ${hhmm(bus.trip.ended_at)}` : "No trip yet today"}</span>
            </div>
            {live ? <LiveBus student={child!.id} initial={liveData} /> : bus.trip?.status === "open" ? <p className="text-base font-semibold text-[#475569]">The trip has started. The van&apos;s location shows here once the driver&apos;s phone finds GPS.</p>
              : <p className="text-base font-semibold text-[#475569]">The van&apos;s location shows here only while a trip is on the road. It is never shared at other times.</p>}
          </section>
          <div className="flex flex-col gap-5">
            <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#7C3AED] flex flex-col gap-1.5">
              <h2 className="text-2xl font-black text-[#14213D]">Today</h2>
              {bus.events.length === 0 && <p className="text-base font-semibold text-[#475569]">Nothing yet.</p>}
              {bus.events.map((e, i) => <div key={i} className="flex justify-between font-bold"><span>{WHAT[e.kind] ?? e.kind} <span className="text-base font-semibold text-[#475569]">({e.leg})</span></span><span className="tabular-nums">{hhmm(e.at)}</span></div>)}
            </section>
            <section className="rounded-3xl border-2 border-[#E2E8F0] border-t-8 bg-white p-5 shadow-sm flex flex-col gap-3 border-t-[#0284C7] text-base font-bold">
              <h2 className="text-2xl font-black text-[#14213D]">Details</h2>
              <div>Route: {bus.route ?? "—"}</div>
              <div>Stop: {bus.stop ?? "—"}{bus.pickup ? ` · pick-up ${bus.pickup}` : ""}{bus.drop ? ` · drop ${bus.drop}` : ""}</div>
              {bus.stop_lat != null && bus.stop_lng != null && <a className="flex min-h-12 w-fit items-center rounded-full bg-[#0284C7] px-5 text-base font-black text-white" href={mapLink(bus.stop_lat, bus.stop_lng)} target="_blank" rel="noreferrer">Stop on the map</a>}
              <div className="mt-1 flex flex-wrap gap-2">
                {bus.driver_phone && <a href={`tel:${bus.driver_phone}`} className="btn-ghost min-h-12 px-5 text-base font-black" style={{ minHeight: 40 }}>Call driver{bus.driver ? ` (${bus.driver})` : ""}</a>}
                {bus.attendant_phone && <a href={`tel:${bus.attendant_phone}`} className="btn-ghost min-h-12 px-5 text-base font-black" style={{ minHeight: 40 }}>Call helper{bus.attendant ? ` (${bus.attendant})` : ""}</a>}
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
