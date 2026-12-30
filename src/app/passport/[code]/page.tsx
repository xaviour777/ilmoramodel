import { createClient } from "@/lib/supabase/server";
import { KIND_ICON, KIND_LABEL } from "@/lib/learning";
import { shortDate } from "@/lib/format";

export const metadata = { title: "Model Passport", robots: { index: false, follow: false } };
type Pub = { name: string; school: string; campus: string; class: string | null; items: { kind: string; title: string; body: string | null; on: string; subject: string | null }[] };

// Public view of a Model Passport, only when a guardian turned sharing on, and only the items they ticked.
// The link uses a random code, never the student's database id.
export default async function PublicPassport({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const { data } = /^[0-9a-f]{32}$/.test(code) ? await supabase.rpc("public_passport", { p_code: code }) : { data: null };
  const p = data as Pub | null;
  return (
    <main className="ilm flex min-h-screen flex-col bg-[#EEF2F7] px-4 py-8" style={{ borderTop: "10px solid #C8102E" }}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {!p ? (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #DC2626" }}><div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#DC2626] text-3xl font-black text-white">!</div><h1 className="text-4xl font-black text-[#14213D]">This link is not active</h1><p className="mt-2 text-base font-semibold text-[#475569]">The family may have turned sharing off or made a new link.</p></div>
      ) : (
        <>
          <section className="rounded-3xl bg-[#14213D] p-6 text-white" style={{ borderTop: "8px solid #0F766E" }}>
            <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F766E] text-2xl" aria-hidden="true">🛂</span><span className="text-base font-black uppercase tracking-widest">Model Passport</span></div>
            <div className="mt-3 text-4xl font-black leading-tight">{p.name}</div>
            <div className="mt-1 text-base font-semibold text-white/85">{p.class ? `${p.class} · ` : ""}{p.school || p.campus}</div>
          </section>
          {p.items.length === 0 ? <p className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 text-base font-bold text-[#475569]" style={{ borderTop: "8px solid #F97316" }}>Nothing has been chosen to show yet.</p> : p.items.map((i, n) => (
            <div key={n} className="flex flex-col gap-2 rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm" style={{ borderTop: `8px solid ${["#2563EB", "#7C3AED", "#0284C7", "#16A34A", "#F97316", "#0F766E", "#DB2777", "#475569"][n % 8]}` }}>
              <div className="text-base font-black uppercase tracking-wide text-[#0284C7]">{KIND_ICON[i.kind]} {KIND_LABEL[i.kind]?.[0]} · {shortDate(i.on)}{i.subject ? ` · ${i.subject}` : ""}</div>
              <div className="text-2xl font-black text-[#14213D]">{i.title}</div>
              {i.body && <p className="text-base font-semibold text-[#475569]">{i.body}</p>}
              <span className="inline-flex min-h-9 items-center self-start rounded-full bg-[#16A34A] px-4 text-base font-black text-white">✓ Approved by the school</span>
            </div>
          ))}
          <p className="text-center text-base font-semibold text-[#475569]">Shared by the family with their consent.</p>
        </>
      )}
      </div>
    </main>
  );
}
