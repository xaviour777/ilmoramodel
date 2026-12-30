import { createClient } from "@/lib/supabase/server";
import { CERT_TITLE, fullDate, isCertKind } from "@/lib/certificates";

export const metadata = { title: "Check a certificate" };

// Opened from the QR on a printed certificate: shows what the school issued, so a changed paper stands out.
export default async function VerifyCert({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = /^[0-9a-f-]{36}$/.test(id) ? await supabase.rpc("verify_certificate", { p_id: id }) : { data: null };
  const r = data as { kind: string; title: string | null; serial: string; issued_on: string; student: string; father: string | null; admission_no: string | null; class: string; school: string; campus: string } | null;
  return (
    <main className="ilm flex min-h-screen flex-col justify-center bg-[#14213D] px-4 py-10" style={{ borderTop: "10px solid #C8102E" }}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      {r ? (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #16A34A" }}>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#16A34A] text-3xl font-black text-white">✓</div>
          <h1 className="mt-3 text-4xl font-black text-[#14213D]">Genuine certificate</h1>
          <p className="mt-1 text-base font-semibold text-[#475569]">Issued by {r.school}, {r.campus}.</p>
          <div className="mt-3 grid gap-1 text-left">
            {[["Certificate", isCertKind(r.kind) ? CERT_TITLE[r.kind] : r.kind], ...(r.title ? [["For", r.title]] : []), ["Serial no.", r.serial], ["Issued on", fullDate(r.issued_on)],
              ["Student", r.student], ["Father", r.father ?? "—"], ["Admission no.", r.admission_no ?? "—"], ["Class", r.class || "—"]].map(([l, v]) => (
              <div key={l} className="flex min-h-12 items-center justify-between gap-3 border-t-2 border-[#E2E8F0] py-2 text-base"><span className="text-base font-semibold text-[#475569]">{l}</span><b className="text-right">{v}</b></div>
            ))}
          </div>
          <p className="mt-3 rounded-2xl bg-[#F97316] p-3 text-base font-bold text-white">If these don&apos;t match the paper, the paper has been changed. Ask the school.</p>
        </div>
      ) : (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #DC2626" }}>
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#DC2626] text-3xl font-black text-white">!</div>
          <h1 className="text-4xl font-black text-[#14213D]">Can&apos;t find this certificate</h1>
          <p className="mt-1 text-base font-semibold text-[#475569]">The school has no certificate with this code. Scan the QR again, or ask the school.</p>
        </div>
      )}
      </div>
    </main>
  );
}
