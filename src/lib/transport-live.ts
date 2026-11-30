"use server";

import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pushVia } from "@/lib/push";

export type BusLive = {
  live: boolean; leg?: string; lat?: number; lng?: number; seen_at?: string; trail?: [number, number][];
  stop: string | null; stop_lat: number | null; stop_lng: number | null; dist_m?: number | null; eta_min?: number | null;
} | null;

export type VanLive = {
  id: string; name: string; plate: string | null; leg: string; lat: number; lng: number; seen_at: string; driver: string | null; phone: string | null;
  on_board: number; sos: boolean; trail: [number, number][]; stops: { name: string; lat: number; lng: number }[];
};

// parent's map: where their child's van is now, and how far from the child's stop
export async function busLive(student: string): Promise<BusLive> {
  await requireRole("parent", "student");
  const sb = await createClient();
  const { data } = await sb.rpc("my_child_bus_live", { p_student: student });
  return (data as BusLive) ?? null;
}

// principal's map: every van on the road today
export async function vansLive(): Promise<VanLive[]> {
  await requireRole("principal", "owner");
  const sb = await createClient();
  const { data } = await sb.rpc("transport_live");
  return (data as VanLive[]) ?? [];
}

// after a location ping: tell the families whose stop is now close (once per child per trip)
export async function alertNear(van: string, vanName: string, date: string, leg: string) {
  await requireRole("driver", "principal", "owner");
  const sb = await createClient();
  const { data } = await sb.rpc("trip_near", { p_van: van, p_date: date, p_leg: leg });
  let sent = 0;
  for (const k of (data ?? []) as { student_id: string; name: string; minutes: number }[]) {
    const first = k.name.split(" ")[0];
    sent += await pushVia("custody_push_targets", { p_van: van, p_student: k.student_id }, leg === "morning"
      ? { title: `The van is close: about ${k.minutes} min`, body: `${vanName} is coming to ${first}'s stop. Please be ready.`, url: "/parent/bus" }
      : { title: `${first} is almost home: about ${k.minutes} min`, body: `${vanName} is near ${first}'s stop.`, url: "/parent/bus" });
  }
  return sent;
}
