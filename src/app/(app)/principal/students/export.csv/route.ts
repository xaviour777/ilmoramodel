import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import {
  enrichAttendance, fetchStudents, loadListContext, parseIds, parseReport,
  sectionLabel, studentsCsv,
} from "@/lib/student-lists";

// CSV of a student list, with the same filters as the page and the print
// list: ?f=fees|absent|low|left|struck_off|passed_out, ?class=, ?section=,
// ?q=, or ?sel=id,id for the ticked students only. ?phone=0 leaves parent
// phone numbers out of the file.
export async function GET(request: Request) {
  await requireRole("principal", "owner");
  const sp = new URL(request.url).searchParams;
  const supabase = await createClient();
  const ctx = await loadListContext(supabase);
  const sel = parseIds(sp.getAll("sel"));
  // The ticked-students export must never fall back to the whole school.
  if ((sp.get("selected_only") === "1" || sp.has("sel")) && !sel.length) {
    return new Response("Tick at least one student first, then export.", { status: 400 });
  }
  const sectionId = sp.get("section") ?? undefined;
  const classId = sp.get("class") ?? undefined;
  const report = parseReport(sp.get("f") ?? undefined);
  const rows = await fetchStudents(supabase, ctx, sel.length
    ? { ids: sel, order: sp.get("order") === "roll" ? "roll" : "name" }
    : {
        q: sp.get("q") ?? undefined, classId, sectionId, report,
        order: sp.get("order") === "roll" || sectionId || classId ? "roll" : "name",
      });
  await enrichAttendance(supabase, rows);

  const section = ctx.sections.find((s) => s.id === sectionId);
  const className = ctx.sections.find((s) => s.classId === classId)?.className;
  const what = sel.length ? "selected" : section ? sectionLabel(section) : className ?? report;
  const slug = what.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "students";
  const csv = studentsCsv(rows, { phone: sp.get("phone") !== "0" });
  return new Response("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="students-${slug}-${todayPK()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
