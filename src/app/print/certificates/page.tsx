import { headers } from "next/headers";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "../paper-check/[id]/print-button";
import { DesignPicker, pickDesign } from "@/components/letterhead";
import { CertificateSheet, NASKH_LINK, type CertRow } from "@/components/certificate-sheet";
import { isCertKind } from "@/lib/certificates";

// Many issued certificates at once (e.g. all position holders of a class), one A4 page each.
export default async function Certificates({ searchParams }: { searchParams: Promise<{ ids?: string; design?: string; lang?: string }> }) {
  await requireRole("principal", "owner", "accountant");
  const q = await searchParams;
  const ids = (q.ids ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
  const sb = await createClient();
  const { data } = ids.length ? await sb.from("student_certificates").select("id, student_id, kind, serial_no, issued_on, snapshot, title, remark, dues_paisa").in("id", ids) : { data: [] };
  const rows = (data ?? []).sort((a, b) => a.serial_no.localeCompare(b.serial_no));
  const design = pickDesign(q.design, rows[0]?.kind === "achievement" ? "royal" : "classic");
  const lang = q.lang === "ur" ? "ur" : "en";
  const h = await headers();
  const site = `https://${h.get("x-school-domain") ?? h.get("host") ?? ""}`;
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <link rel="stylesheet" href={NASKH_LINK} />
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } @page { size: A4; margin: 0 } }`}</style>
      <div className="no-print mb-4 flex flex-col items-center gap-3">
        <DesignPicker current={design} href={(d) => `/print/certificates?${new URLSearchParams({ ids: ids.join(","), design: d, lang })}`} />
        <span className="text-sm">{rows.length} certificates</span>
        <PrintButton />
      </div>
      <div className="flex flex-col gap-6">
        {rows.filter((r) => isCertKind(r.kind)).map((r) => (
          <CertificateSheet key={r.id} studentId={r.student_id} cert={r as CertRow} type={r.kind as never} design={design} lang={lang} site={site} />
        ))}
      </div>
    </div>
  );
}
