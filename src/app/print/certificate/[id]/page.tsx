import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "../../paper-check/[id]/print-button";
import { DesignPicker, pickDesign } from "@/components/letterhead";
import { CertificateSheet, NASKH_LINK, type CertRow } from "@/components/certificate-sheet";
import { isCertKind } from "@/lib/certificates";

// A student certificate. The office prints any; a parent or teacher can open one already issued to their child.
export default async function Certificate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ type?: string; cert?: string; design?: string; lang?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant", "teacher", "parent", "student");
  const { id } = await params;
  const q = await searchParams;
  const office = ["principal", "owner", "accountant"].includes(me.role);
  if (!office && !q.cert) notFound();
  const sb = await createClient();
  const { data: cert } = q.cert ? await sb.from("student_certificates").select("id, kind, serial_no, issued_on, snapshot, title, remark, dues_paisa").eq("id", q.cert).eq("student_id", id).maybeSingle() : { data: null };
  if (q.cert && !cert) notFound();
  const type = cert?.kind ?? q.type ?? "character";
  if (!isCertKind(type) || (type === "achievement" && !cert)) notFound();
  const design = pickDesign(q.design, type === "achievement" ? "royal" : "classic");
  const lang = q.lang === "ur" ? "ur" : "en";
  const h = await headers();
  const site = `https://${h.get("x-school-domain") ?? h.get("host") ?? ""}`;
  const href = (o: { design?: string; lang?: string }) => `/print/certificate/${id}?${new URLSearchParams({ ...(q.cert ? { cert: q.cert } : { type }), design: o.design ?? design, lang: o.lang ?? lang }).toString()}`;
  return (
    <div style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <link rel="stylesheet" href={NASKH_LINK} />
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } @page { size: A4; margin: 0 } }`}</style>
      <div className="no-print mb-4 flex flex-col items-center gap-3">
        <DesignPicker current={design} href={(d) => href({ design: d })} />
        <div className="flex gap-2 text-sm font-bold">
          <Link href={href({ lang: "en" })} className={`pill ${lang === "en" ? "pill-blue" : "pill-gray"}`}>English</Link>
          <Link href={href({ lang: "ur" })} className={`pill ${lang === "ur" ? "pill-blue" : "pill-gray"}`}>اردو</Link>
        </div>
        {!cert && <p className="text-sm">Draft only: issue it from the student&apos;s Certificates tab to give it a serial number and QR check.</p>}
        <PrintButton />
      </div>
      <CertificateSheet studentId={id} cert={cert as CertRow | null} type={type} design={design} lang={lang} site={site} />
    </div>
  );
}
