import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Verify a result" };

// Opened from the QR on a printed result card. Confirms the card only with the code it carries.
export default async function VerifyPage({ params, searchParams }: { params: Promise<{ roll: string }>; searchParams: Promise<{ c?: string }> }) {
  const { roll } = await params;
  const { c } = await searchParams;
  const supabase = await createClient();
  const { data } = c ? await supabase.rpc("verify_result", { p_roll: decodeURIComponent(roll), p_code: c }) : { data: null };
  const r = data as { student: string; roll: string; exam: string; school: string; percent: number } | null;
  return (
    <main className="ilm flex min-h-screen flex-col justify-center bg-[#14213D] px-4 py-10" style={{ borderTop: "10px solid #C8102E" }}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      {r ? (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #16A34A" }}>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#16A34A] text-3xl font-black text-white">✓</div>
          <h1 className="mt-3 text-4xl font-black text-[#14213D]">Genuine result</h1>
          <p className="mt-1 text-base font-semibold text-[#475569]">This card was issued by {r.school}.</p>
          <div className="mt-3 grid gap-1 text-left">
            {[["Student", r.student], ["Student ID", r.roll], ["Exam", r.exam], ["Percentage", r.percent != null ? `${r.percent}%` : "—"]].map(([l, v]) => <div key={l} className="flex min-h-12 items-center justify-between gap-3 border-t-2 border-[#E2E8F0] py-2 text-base"><span className="text-base font-semibold text-[#475569]">{l}</span><b>{v}</b></div>)}
          </div>
          <p className="mt-3 rounded-2xl bg-[#F97316] p-3 text-base font-bold text-white">If these don&apos;t match the paper card, the card has been changed.</p>
        </div>
      ) : (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #DC2626" }}>
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#DC2626] text-3xl font-black text-white">!</div>
          <h1 className="text-4xl font-black text-[#14213D]">Can&apos;t verify this card</h1>
          <p className="mt-1 text-base font-semibold text-[#475569]">The code on the card doesn&apos;t match any published result. Scan the QR again, or ask the school.</p>
        </div>
      )}
      </div>
    </main>
  );
}
