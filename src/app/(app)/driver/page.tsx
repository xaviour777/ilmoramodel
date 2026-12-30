import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { DriverBoard, type Board } from "./board";

// The driver's phone: today's trip board. Works without internet once opened (marks wait on
// the phone and go when the signal is back), shares location only while a trip is open.
export default async function DriverPage() {
  const me = await requireRole("driver", "principal", "owner");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("driver_board", { p_date: todayPK() });
  return (
    <>
      <div className="rounded-3xl bg-[#14213D] p-5 text-white sm:p-6" style={{ borderTop: "8px solid #F97316" }}>
        <div className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ background: "#F97316" }} aria-hidden="true">🚌</span><span className="text-base font-black uppercase tracking-widest">Driver · Trip Board</span></div>
        <h1 className="mt-3 text-4xl font-black leading-tight">Assalam-o-Alaikum, {me.full_name.split(" ")[0]}</h1>
        <p className="mt-2 text-base font-semibold text-white/85">Start the trip, tick each child when they get on and off, and keep this screen open so parents can see the van.</p>
      </div>
      {error ? <div className="notice-bad">{error.message}</div> : <DriverBoard initial={data as Board} driverId={me.id} />}
    </>
  );
}
