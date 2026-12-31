import Link from "next/link";
import { headers } from "next/headers";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { pct } from "@/lib/format";
import { ordinal } from "@/lib/exam-flow";
import { PageHead, Empty } from "@/components/ilm";
import { ExaminationCards, ExamChips, SectionChips, loadExams, loadSheet } from "../examination";
import { sendResults } from "../actions";

type Search = { exam?: string; section?: string; saved?: string; error?: string };

const waNumber = (phone: string | null) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
};

// WhatsApp result: one button per parent with that child result ready to
// send, test one first. Sending to every family at once needs the count on
// screen and an explicit tick — it never happens from a single stray tap.
export default async function WhatsAppResultPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const exams = await loadExams(supabase);
  const exam = exams.find((e) => e.id === sp.exam) ?? exams[0];
  const sheet = exam ? await loadSheet(supabase, exam, sp.section ?? "") : null;
  const section = sheet?.section;
  const published = !!section?.resultPublishedAt;

  const { data: kids } = section
    ? await supabase.from("students").select("id, family_id").eq("section_id", section.id).eq("status", "enrolled")
    : { data: [] as { id: string; family_id: string }[] };
  const familyIds = [...new Set((kids ?? []).map((k) => k.family_id))];
  const { data: families } = familyIds.length
    ? await supabase.from("families").select("id, name, phone, reminder_phone").in("id", familyIds)
    : { data: [] as { id: string; name: string; phone: string | null; reminder_phone: string | null }[] };
  const famOf = new Map((kids ?? []).map((k) => [k.id, k.family_id]));
  const famById = new Map((families ?? []).map((f) => [f.id, f]));
  const withPhone = (sheet?.rows ?? []).filter((r) => {
    const f = famById.get(famOf.get(r.student.id) ?? "");
    return waNumber(f?.reminder_phone || f?.phone || null);
  });
  const noPhone = (sheet?.rows.length ?? 0) - withPhone.length;

  const h = await headers();
  const site = `https://${h.get("x-school-domain") || h.get("host") || ""}`;
  const sent = sp.saved?.startsWith("sent-") ? sp.saved.split("-").slice(1).map(Number) : null;

  return (
    <>
      <PageHead kick="Examination" title="WhatsApp result" sub="Send each parent their own child result. Test one first, then decide about the rest.">
        <Link href="/principal/exams" className="btn-ghost">Exam steps</Link>
        {exam && section && <Link href={`/principal/exams/result-card?exam=${exam.id}&section=${section.id}&all=1`} className="btn-ghost">Print all cards</Link>}
      </PageHead>
      <div className="flex flex-col gap-4">
        <ExaminationCards />
        {sp.error && <div className="notice-bad">{sp.error}</div>}
        {sent && <div className="notice-ok">Result messages queued for {sent[0]} families ({sent[1]} skipped, no working number). {sent[2]} sent now.</div>}
        {!exams.length && <Empty>No exam in this session yet. Make one on the Exam steps page first.</Empty>}
        {exam && <ExamChips exams={exams} current={exam.id} base="/principal/exams/whatsapp" />}
        {exam && <SectionChips exam={exam} current={section?.id} base="/principal/exams/whatsapp" />}
        {exam && section && sheet && (
          <>
            {!published && (
              <div className="notice-bad">
                {section.className}-{section.name} result is not published yet, so no result message can go out for this section.
                Publish this section on Result Cards, then come back here. Other sections do not need to publish.
              </div>
            )}
            <section className="card" style={{ borderTop: "8px solid #16A34A" }}>
              <h2 className="h2">1. Test one first</h2>
              <p className="mt-1 text-[16px] font-bold text-[#334155]">
                Tap WhatsApp next to one child, read the message in WhatsApp, and send only that one.
                When it looks right, send the rest one by one, or use the all-families box below.
                {" "}{section.className}-{section.name}: {sheet.rows.length} students, {withPhone.length} with a parent number
                {noPhone > 0 ? `, ${noPhone} with no number saved` : ""}.
              </p>
              <div className="mt-3 flex flex-col">
                {sheet.rows.map((r) => {
                  const f = famById.get(famOf.get(r.student.id) ?? "");
                  const number = waNumber(f?.reminder_phone || f?.phone || null);
                  const lines = sheet.subjects.map((s, i) => `${s.name}: ${r.cells[i] === "A" ? "Absent" : r.cells[i] === null ? "not entered" : `${r.cells[i]}/${exam.total_marks}`}`);
                  const text = [
                    `Assalam o Alaikum. ${me.campus_name}: ${exam.name} result`,
                    `${r.student.full_name} (${section.className}-${section.name}${r.student.roll_no ? `, roll ${r.student.roll_no}` : ""})`,
                    ...lines,
                    `Total ${r.total}/${r.outOf} (${pct(r.percent, 1)})${r.grade ? ` · Grade ${r.grade}` : ""}${r.position ? ` · ${ordinal(r.position)} in class` : ""}`,
                    r.entered < sheet.subjects.length ? `Incomplete result: ${r.entered} of ${sheet.subjects.length} subject marks entered.` : "",
                    `Report card: ${site}/print/report-card/${r.student.id} (open with the parent login)`,
                  ].filter(Boolean).join("\n");
                  return (
                    <div key={r.student.id} className="flex flex-wrap items-center gap-3 border-t-2 border-[#E2E8F0] py-2">
                      <div className="min-w-[200px] flex-1">
                        <div className="text-[16px] font-black text-[#14213D]">
                          {r.student.roll_no ? `${r.student.roll_no}. ` : ""}{r.student.full_name}
                        </div>
                        <div className="text-[14px] font-bold text-[#475569]">
                          {r.entered ? `${r.total}/${r.outOf} · ${pct(r.percent, 1)}${r.position ? ` · ${ordinal(r.position)} in class` : ""}` : "No marks entered"}
                          {f?.name ? ` · ${f.name}` : ""}
                        </div>
                      </div>
                      {number && published ? (
                        <a className="btn" style={{ background: "#16A34A" }} target="_blank" rel="noreferrer"
                          href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`}>
                          WhatsApp parent
                        </a>
                      ) : (
                        <span className="rounded-[12px] bg-[#FEE2E2] px-3 py-2 text-[14px] font-black text-[#B91C1C]">
                          {published ? "No parent number saved" : "Publish first"}
                        </span>
                      )}
                    </div>
                  );
                })}
                {!sheet.rows.length && <Empty>No students in this section.</Empty>}
              </div>
            </section>

            <section className="card" style={{ borderTop: "8px solid #DC2626" }}>
              <h2 className="h2">2. Send to all families of this section</h2>
              <p className="mt-1 text-[16px] font-bold text-[#334155]">
                This sends {exam.name} results only to families of {section.className}-{section.name}.
                Other sections are not sent. Each family gets only their own children. Do the test message above first.
              </p>
              <form action={sendResults} className="mt-3 flex flex-col gap-3">
                <input type="hidden" name="exam_id" value={exam.id} />
                <input type="hidden" name="section_id" value={section.id} />
                <input type="hidden" name="back_to" value={`/principal/exams/whatsapp?exam=${exam.id}&section=${section.id}`} />
                <label className="flex items-start gap-2.5 text-[16px] font-black text-[#14213D]">
                  <input type="checkbox" required className="mt-1 h-5 w-5" />
                  <span>I tested one message and I approve sending {exam.name} results to all families of {section.className}-{section.name} now.</span>
                </label>
                <button className="btn self-start" type="submit" disabled={!published} style={{ background: "#DC2626" }}>
                  Send to this section families
                </button>
              </form>
            </section>
          </>
        )}
      </div>
    </>
  );
}
