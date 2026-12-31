import QRCode from "qrcode";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { StudentCard, type StudentCardData } from "@/components/student-card";
import { PrintButton } from "../paper-check/[id]/print-button";

// ID cards for a whole class or section on A4 sheets, 8 cards to a page.
// /print/id-cards?section=<section id>  or  ?class=<class id>
// No filter prints every studying student in the campus. Office only:
// a bulk sheet carries every child's emergency number.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id, full_name, father_name, admission_no, photo_url, blood_group, roll_no, sections(name, classes(name, sort)), families(phone), campuses(name, city, schools(name, logo_url, primary_color))";

type Row = {
  id: string; full_name: string; father_name: string | null; admission_no: string | null;
  photo_url: string | null; blood_group: string | null; roll_no: string | null;
  sections: { name: string; classes: { name: string; sort: number } } | null;
  families: { phone: string | null } | null;
  campuses: { name: string; city: string | null; schools: { name: string; logo_url: string | null; primary_color: string | null } } | null;
};
type Sec = { id: string; name: string; class_id: string; classes: { id: string; name: string; sort: number } };

export default async function IdCards({ searchParams }: { searchParams: Promise<{ section?: string; class?: string }> }) {
  const me = await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const supabase = await createClient();
  const bad = (sp.section && !UUID.test(sp.section)) || (sp.class && !UUID.test(sp.class));

  const { data: secData } = await supabase.from("sections")
    .select("id, name, class_id, classes(id, name, sort)").eq("campus_id", me.campus_id);
  const secs = ((secData ?? []) as unknown as Sec[])
    .sort((a, b) => a.classes.sort - b.classes.sort || a.classes.name.localeCompare(b.classes.name) || a.name.localeCompare(b.name));
  const classes = [...new Map(secs.map((s) => [s.classes.id, s.classes])).values()];
  const chosenSec = secs.find((s) => s.id === sp.section);
  const chosenClass = classes.find((c) => c.id === sp.class);
  const title = chosenSec ? `${chosenSec.classes.name}-${chosenSec.name}`
    : chosenClass ? chosenClass.name : me.campus_name;

  let rows: Row[] = [];
  if (!bad) {
    const classSectionIds = sp.class ? secs.filter((s) => s.class_id === sp.class).map((s) => s.id) : null;
    if (!classSectionIds || classSectionIds.length) {
      rows = await fetchAll<Row>((from, to) => {
        let q = supabase.from("students").select(COLS)
          .eq("campus_id", me.campus_id).eq("status", "enrolled")
          .order("full_name").order("id").range(from, to);
        if (sp.section) q = q.eq("section_id", sp.section);
        if (classSectionIds) q = q.in("section_id", classSectionIds);
        return q as never;
      });
    }
    // Class order, then section, then roll number, then name.
    rows.sort((a, b) =>
      (a.sections?.classes.sort ?? 999) - (b.sections?.classes.sort ?? 999) ||
      (a.sections?.classes.name ?? "").localeCompare(b.sections?.classes.name ?? "") ||
      (a.sections?.name ?? "").localeCompare(b.sections?.name ?? "") ||
      (a.roll_no ?? "").localeCompare(b.roll_no ?? "", undefined, { numeric: true }) ||
      a.full_name.localeCompare(b.full_name));
  }

  const cards: (StudentCardData & { id: string })[] = await Promise.all(rows.map(async (st) => ({
    id: st.id,
    fullName: st.full_name,
    fatherName: st.father_name,
    admissionNo: st.admission_no,
    photoUrl: st.photo_url,
    bloodGroup: st.blood_group,
    classLabel: st.sections ? `${st.sections.classes.name}-${st.sections.name}` : "",
    emergencyPhone: st.families?.phone ?? null,
    schoolName: st.campuses?.schools.name ?? null,
    campusName: st.campuses?.name ?? null,
    campusCity: st.campuses?.city ?? null,
    logoUrl: st.campuses?.schools.logo_url ?? null,
    color: st.campuses?.schools.primary_color ?? "#16a34a",
    qr: await QRCode.toDataURL(`${st.admission_no}|${st.full_name}`, { margin: 0, width: 120 }),
  })));

  return (
    <div className="id-page" style={{ background: "#e5e5e5", minHeight: "100vh", padding: 24 }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .id-page { background: #fff !important; padding: 0 !important; }
          @page { size: A4 portrait; margin: 10mm; }
        }
        .id-grid { display: grid; grid-template-columns: repeat(2, 86mm); gap: 4mm; justify-content: center; }
        @media screen and (max-width: 190mm) { .id-grid { grid-template-columns: 86mm; } }
      `}</style>
      <div className="no-print" style={{ maxWidth: "176mm", margin: "0 auto 16px", fontFamily: "sans-serif" }}>
        <h1 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px" }}>ID cards · {title}</h1>
        <p style={{ margin: "0 0 12px", color: "#444" }}>
          {bad ? "That link is not right. Choose a class or section below."
            : `${cards.length} card${cards.length === 1 ? "" : "s"} for studying students. Print on A4, then cut along the card edges.`}
        </p>
        <form method="get" action="/print/id-cards" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <select name="class" defaultValue={sp.class ?? ""} aria-label="Class" style={{ minHeight: 48, padding: "0 10px", borderRadius: 10, border: "1px solid #bbb", background: "#fff" }}>
            <option value="">All classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select name="section" defaultValue={sp.section ?? ""} aria-label="Section" style={{ minHeight: 48, padding: "0 10px", borderRadius: 10, border: "1px solid #bbb", background: "#fff" }}>
            <option value="">All sections</option>
            {secs.map((s) => <option key={s.id} value={s.id}>{s.classes.name}-{s.name}</option>)}
          </select>
          <button type="submit" style={{ minHeight: 48, padding: "0 18px", borderRadius: 10, border: "1px solid #bbb", background: "#fff", fontWeight: 800 }}>Show</button>
          <PrintButton label="Print cards" />
        </form>
      </div>
      {cards.length === 0 && !bad && (
        <p className="no-print" style={{ textAlign: "center", fontFamily: "sans-serif", color: "#444" }}>
          No studying students here yet, so there are no cards to print.
        </p>
      )}
      <div className="id-sheet id-grid">
        {cards.map((card) => <StudentCard key={card.id} card={card} />)}
      </div>
    </div>
  );
}
