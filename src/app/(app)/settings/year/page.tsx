import { SettingsTabs } from "@/components/settings-tabs";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { shortDate } from "@/lib/format";
import { DEFAULT_BANDS } from "@/lib/report-card";
import { addSession, addTerm, deleteTerm, promoteStudents, saveGradingScale, setCurrentSession, setup2027AllCampuses } from "./actions";

type Search = { saved?: string; error?: string; term_name?: string; term_starts?: string; term_ends?: string; sess_name?: string; sess_starts?: string; sess_ends?: string };
type Band = { grade: string; min: number };

export default async function SchoolYearPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: sessions }, { data: terms }, { data: scales }, { data: sections }, { data: counts }] = await Promise.all([
    supabase.from("academic_sessions").select("id, name, starts_on, ends_on, is_current").eq("campus_id", me.campus_id).order("starts_on", { ascending: false }),
    supabase.from("terms").select("id, session_id, name, starts_on, ends_on, sort").eq("campus_id", me.campus_id).order("sort"),
    supabase.from("grading_scales").select("id, name, bands").order("name"),
    supabase.from("sections").select("id, name, classes(name, sort)"),
    supabase.from("students").select("section_id").eq("status", "enrolled").limit(20000),
  ]);
  const current = (sessions ?? []).find((s) => s.is_current) ?? null;
  const currentTerms = (terms ?? []).filter((t) => t.session_id === current?.id);
  type Sec = { id: string; name: string; classes: { name: string; sort: number } };
  const secs = ((sections ?? []) as unknown as Sec[]).sort((a, b) => a.classes.sort - b.classes.sort || a.name.localeCompare(b.name));
  const size = new Map<string, number>();
  for (const s of counts ?? []) if (s.section_id) size.set(s.section_id, (size.get(s.section_id) ?? 0) + 1);
  const sorts = [...new Set(secs.map((s) => s.classes.sort))];
  // default move: same section letter in the next class up; the top class passes out
  const nextFor = (s: Sec) => {
    const up = sorts[sorts.indexOf(s.classes.sort) + 1];
    if (up === undefined) return "out";
    const inUp = secs.filter((x) => x.classes.sort === up);
    return (inUp.find((x) => x.name === s.name) ?? inUp[0])?.id ?? "";
  };
  const sortedTerms = [...currentTerms].sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  let suggestedStart = current?.starts_on ?? "";
  if (current) {
    let cursor = current.starts_on;
    for (const t of sortedTerms) {
      if (t.starts_on > cursor) break;
      const next = new Date(`${t.ends_on}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      cursor = next.toISOString().slice(0, 10);
    }
    suggestedStart = cursor <= current.ends_on ? cursor : current.starts_on;
  }
  const bandText = (b: Band[]) => b.map((x) => `${x.grade} ${x.min}`).join(", ");
  const promoted = sp.saved?.startsWith("promoted-") ? sp.saved.slice(9) : null;
  const setupDone = sp.saved?.startsWith("setup2027-") ? sp.saved.slice(10) : null;
  // School session runs January to December. Default the form to the next
  // January year after the current session starts (2026-27 Apr-Mar -> 2027).
  const nextYear = current ? Number(current.starts_on.slice(0, 4)) + 1 : new Date().getFullYear() + 1;

  return (
    <>
      <div className="flex flex-wrap items-start gap-5">
        <SettingsTabs current="year" />
        <div className="flex min-w-0 flex-[4_1_520px] flex-col gap-5">
        <div>
          <div className="kick">Settings</div><h1 className="h1">School Year &amp; Terms</h1>
          <p className="muted text-base">Start here. Set the session first, then its terms. Exams, report cards and promotion all use this page. Sessions are per campus: this page shows {me.campus_name}. Setting up one campus does not change the others.</p>
        </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {promoted ? <div className="notice-ok">{promoted} students moved up.</div> : setupDone ? <div className="notice-ok">2027 is set up and current on {setupDone} campuses, with First, Second and Final terms. Old sessions stay as history.</div> : sp.saved && <div className="notice-ok">Saved.</div>}

      {me.is_owner && !(current?.name === "2027" && sortedTerms.length >= 3) && (
        <form action={setup2027AllCampuses} className="card" style={{ borderTop: "6px solid #16A34A" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>Set up 2027 for every campus</h2>
          <p className="muted mt-1 text-[15px]">One click makes session 2027 (1 Jan to 31 Dec 2027) with First term (Jan-Apr), Second term (May-Sep) and Final term (Oct-Dec) on Kids, Boys, Girls and Kanganpur, and makes 2027 current everywhere. The 2026 and 2026-27 sessions stay as history; nothing is deleted.</p>
          <button className="btn mt-3 self-start" type="submit">Set up 2027 for every campus</button>
        </form>
      )}
      <div className="grid gap-5 2xl:grid-cols-2 2xl:items-start">
        <section className="card" id="session" style={{ borderTop: "6px solid #F97316" }}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="h2" style={{ fontSize: 24 }}>1. Session (school year)</h2>
            {current && <span className="pill pill-green">{current.name} is current</span>}
          </div>
          {(sessions ?? []).map((s) => (
            <form key={s.id} action={setCurrentSession} className="row-box flex-wrap">
              <input type="hidden" name="session_id" value={s.id} />
              <div className="min-w-32 flex-1"><div className="font-extrabold">{s.name}</div><div className="muted text-xs">{shortDate(s.starts_on)} to {shortDate(s.ends_on)}</div></div>
              {s.is_current ? <span className="pill pill-green">Current</span> : <button className="btn-ghost min-h-10 px-3 text-sm" type="submit">Make current</button>}
            </form>
          ))}
          <form action={addSession} className="flex flex-col gap-3" data-guide="year">
            <div className="grid grid-cols-3 gap-3">
              <label className="field">Name<input className="input" name="name" required placeholder={String(nextYear)} defaultValue={sp.sess_name ?? String(nextYear)} /></label>
              <label className="field">Starts<input className="input" type="date" name="starts_on" required defaultValue={sp.sess_starts || `${nextYear}-01-01`} /></label>
              <label className="field">Ends<input className="input" type="date" name="ends_on" required defaultValue={sp.sess_ends || `${nextYear}-12-31`} /></label>
            </div>
            <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="current" className="h-5 w-5" /> Make it the current year</label>
            <button className="btn-ghost self-start" type="submit">Add a session</button>
          </form>
          <p className="muted">Report cards and the Exams page use the current session.</p>
        </section>

        <section className="card" id="terms" style={{ borderTop: "6px solid #2563EB" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>2. Terms{current ? ` in ${current.name}` : ""}</h2><p className="muted mt-1 text-[15px]">Exams are made inside a term, so add the terms before exam season.</p>
          {!current && <p className="muted">Make a session current first.</p>}
          {currentTerms.length === 0 && current && <p className="muted">No terms yet. Exams are made inside a term.</p>}
          {sortedTerms.map((t) => (
            <form key={t.id} action={deleteTerm} className="row-box">
              <input type="hidden" name="term_id" value={t.id} />
              <div className="flex-1"><div className="font-extrabold">{t.name}</div><div className="muted text-xs">{shortDate(t.starts_on)} to {shortDate(t.ends_on)}</div></div>
              <button className="btn-ghost min-h-10 px-3 text-sm" type="submit">Remove</button>
            </form>
          ))}
          {current && (
            <form action={addTerm} className="flex flex-col gap-3">
              <input type="hidden" name="session_id" value={current.id} />
              <div className="grid grid-cols-3 gap-3">
                <label className="field">Name<input className="input" name="name" required placeholder="Second term" defaultValue={sp.term_name ?? ""} /></label>
                <label className="field">Starts<input className="input" type="date" name="starts_on" required defaultValue={sp.term_starts || suggestedStart} /></label>
                <label className="field">Ends<input className="input" type="date" name="ends_on" required defaultValue={sp.term_ends ?? ""} /></label>
              </div>
              <button className="btn-ghost self-start" type="submit">Add a term</button>
            </form>
          )}
        </section>

        <section className="card" id="grading" style={{ borderTop: "6px solid #0284C7" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>3. Grades on report cards</h2>
          <p className="muted">Each grade with the lowest percent that earns it. Anything below the last one is F.</p>
          {(scales ?? []).map((g) => (
            <form key={g.id} action={saveGradingScale} className="flex flex-col gap-2">
              <input type="hidden" name="scale_id" value={g.id} />
              <div className="grid grid-cols-[10rem_1fr] gap-3">
                <label className="field">Name<input className="input" name="name" defaultValue={g.name} /></label>
                <label className="field">Grades<input className="input" name="bands" defaultValue={bandText(g.bands as Band[])} /></label>
              </div>
              <button className="btn-ghost self-start" type="submit">Save</button>
            </form>
          ))}
          {(scales ?? []).length === 0 && (
            <form action={saveGradingScale} className="flex flex-col gap-2">
              <div className="grid grid-cols-[10rem_1fr] gap-3">
                <label className="field">Name<input className="input" name="name" defaultValue="Grades" /></label>
                <label className="field">Grades<input className="input" name="bands" defaultValue={bandText(DEFAULT_BANDS)} /></label>
              </div>
              <button className="btn-ghost self-start" type="submit">Save</button>
            </form>
          )}
        </section>

        <form action={promoteStudents} className="card" id="promotion" style={{ borderTop: "6px solid #DB2777" }}>
          <h2 className="h2" style={{ fontSize: 24 }}>4. Move classes up (promotion)</h2>
          <p className="muted">Once final results are published, pick where each class goes. Students who pass out of the top class are marked as left; their fee record stays.</p>
          <div className="flex flex-col gap-2">
            {secs.filter((s) => size.get(s.id)).map((s) => (
              <label key={s.id} className="row-box">
                <span className="min-w-24 flex-1 font-extrabold">{s.classes.name}-{s.name} <span className="muted text-xs">· {size.get(s.id)}</span></span>
                <select className="input min-h-10 w-44 py-1 text-sm" name={`to:${s.id}`} defaultValue={nextFor(s)} aria-label={`Move ${s.classes.name}-${s.name} to`}>
                  <option value="">Stay</option>
                  {secs.map((x) => <option key={x.id} value={x.id}>{x.classes.name}-{x.name}</option>)}
                  <option value="out">Passed out</option>
                </select>
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="sure" className="h-5 w-5" required /> Final results are done; move everyone now</label>
          <button className="btn self-start" type="submit">Move classes up</button>
          <p className="muted">Kept back students: change their class on their Students page afterwards. Make next year&apos;s session current after this.</p>
        </form>
      </div>
      </div>
    </div>
    </>
  );
}
