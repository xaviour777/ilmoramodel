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
    <main className="ilm mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4 py-10">
      {r ? (
        <div className="card text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#dcfce7] text-[28px] font-black text-[#15803d]">✓</div>
          <h1 className="h1 mt-2" style={{ fontSize: 26 }}>Genuine certificate</h1>
          <p className="muted mt-1">Issued by {r.school}, {r.campus}.</p>
          <div className="mt-3 grid gap-1 text-left">
            {[["Certificate", isCertKind(r.kind) ? CERT_TITLE[r.kind] : r.kind], ...(r.title ? [["For", r.title]] : []), ["Serial no.", r.serial], ["Issued on", fullDate(r.issued_on)],
              ["Student", r.student], ["Father", r.father ?? "—"], ["Admission no.", r.admission_no ?? "—"], ["Class", r.class || "—"]].map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3 border-t-2 border-[#f1f5f9] py-2"><span className="muted">{l}</span><b className="text-right">{v}</b></div>
            ))}
          </div>
          <p className="muted mt-2 text-[12px]">If these don&apos;t match the paper, the paper has been changed. Ask the school.</p>
        </div>
      ) : (
        <div className="card text-center">
          <h1 className="h1" style={{ fontSize: 26 }}>Can&apos;t find this certificate</h1>
          <p className="muted mt-1">The school has no certificate with this code. Scan the QR again, or ask the school.</p>
        </div>
      )}
    </main>
  );
}
