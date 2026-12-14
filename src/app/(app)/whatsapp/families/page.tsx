import Link from "next/link";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { WaTabs } from "@/components/wa-tabs";
import { Stats, Stat, Chips } from "@/components/ilm";
import { setFamilyChannel } from "./actions";

type Kid = { family_id: string; full_name: string; sections: { name: string; classes: { name: string; sort: number } | null } | null };
type Fam = { id: string; name: string; phone: string | null; reminder_channel: string };
const LABEL: Record<string, string> = { whatsapp: "WhatsApp", sms: "SMS", auto: "Not asked yet" };
const PILL: Record<string, string> = { whatsapp: "pill-green", sms: "pill-orange", auto: "pill-gray" };

// How many families have WhatsApp at home, how many need SMS, and how many the class teachers
// haven't asked yet (they mark it on My class → Students). Only families with a child studying now.
export default async function FamiliesChannel({ searchParams }: { searchParams: Promise<{ show?: string; cls?: string }> }) {
  await requireRole("principal", "owner", "accountant");
  const sp = await searchParams;
  const show = ["whatsapp", "sms", "auto"].includes(sp.show ?? "") ? sp.show! : "all";
  const sb = await createClient();
  const [{ data: kidsRaw }, { data: famsRaw }] = await Promise.all([
    sb.from("students").select("family_id, full_name, sections(name, classes(name, sort))").eq("status", "enrolled").limit(20000),
    sb.from("families").select("id, name, phone, reminder_channel").limit(20000),
  ]);
  const kids = (kidsRaw ?? []) as unknown as Kid[];
  const kidsOf = new Map<string, Kid[]>();
  for (const k of kids) kidsOf.set(k.family_id, [...(kidsOf.get(k.family_id) ?? []), k]);
  const fams = ((famsRaw ?? []) as Fam[]).filter((f) => kidsOf.has(f.id));
  const count = (c: string) => fams.filter((f) => f.reminder_channel === c).length;
  const cls = (k: Kid) => (k.sections ? `${k.sections.classes?.name ?? ""}-${k.sections.name}` : "No class");

  // per class: families of that class's children, so the principal sees which teachers still have to ask
  const byClass = new Map<string, { sort: number; w: Set<string>; s: Set<string>; a: Set<string> }>();
  for (const k of kids) {
    const f = fams.find((x) => x.id === k.family_id); if (!f) continue;
    const key = cls(k);
    const row = byClass.get(key) ?? { sort: k.sections?.classes?.sort ?? 999, w: new Set(), s: new Set(), a: new Set() };
    (f.reminder_channel === "whatsapp" ? row.w : f.reminder_channel === "sms" ? row.s : row.a).add(f.id);
    byClass.set(key, row);
  }
  const classRows = [...byClass.entries()].sort((a, b) => a[1].sort - b[1].sort || a[0].localeCompare(b[0]));
  const list = fams
    .filter((f) => show === "all" || f.reminder_channel === show)
    .filter((f) => !sp.cls || (kidsOf.get(f.id) ?? []).some((k) => cls(k) === sp.cls))
    .sort((a, b) => a.name.localeCompare(b.name));
  const href = (s: string, c = sp.cls) => `/whatsapp/families?show=${s}${c ? `&cls=${encodeURIComponent(c)}` : ""}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><div className="kick">Messages</div><h1 className="h1">WhatsApp or SMS</h1><p className="muted text-base">Which families have WhatsApp at home. Class teachers mark it on My class → Students.</p></div>
        <WaTabs current="families" />
      </div>
      <Stats>
        <Stat label="Families" value={fams.length} sub="with a child studying now" href={href("all", "")} />
        <Stat label="WhatsApp" value={count("whatsapp")} tone="#15803d" sub="get messages on WhatsApp" href={href("whatsapp", "")} />
        <Stat label="SMS" value={count("sms")} tone="#c2410c" sub="no WhatsApp at home" href={href("sms", "")} />
        <Stat label="Not asked yet" value={count("auto")} warn={count("auto") > 0} sub="WhatsApp is tried first" href={href("auto", "")} />
      </Stats>
      <section className="card">
        <h2 className="h2">By class</h2>
        <div className="overflow-x-auto"><table className="tbl min-w-[480px]"><thead><tr><th>Class</th><th>WhatsApp</th><th>SMS</th><th>Not asked</th></tr></thead>
          <tbody>{classRows.map(([k, r]) => (
            <tr key={k}><td><Link className="font-bold text-[#0369a1]" href={href(show, k)}>{k}</Link></td><td>{r.w.size}</td><td>{r.s.size}</td><td>{r.a.size ? <b className="text-[#c2410c]">{r.a.size}</b> : 0}</td></tr>
          ))}</tbody></table></div>
        {classRows.length === 0 && <p className="muted">No children yet.</p>}
      </section>
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2">{list.length} {list.length === 1 ? "family" : "families"}{sp.cls ? ` in ${sp.cls}` : ""}</h2>
          {sp.cls && <Link className="text-sm font-bold text-[#0369a1]" href={href(show, "")}>All classes</Link>}
        </div>
        <Chips current={show} label="Show" items={[
          { id: "all", label: "All", href: href("all") },
          { id: "whatsapp", label: "WhatsApp", href: href("whatsapp") },
          { id: "sms", label: "SMS", href: href("sms") },
          { id: "auto", label: "Not asked yet", href: href("auto") },
        ]} />
        <div className="overflow-x-auto"><table className="tbl min-w-[720px]"><thead><tr><th>Family</th><th>Mobile</th><th>Children</th><th>Now</th><th>Change</th></tr></thead>
          <tbody>{list.slice(0, 500).map((f) => (
            <tr key={f.id}>
              <td className="font-bold">{f.name}</td>
              <td>{f.phone ?? "—"}</td>
              <td>{(kidsOf.get(f.id) ?? []).map((k) => `${k.full_name} (${cls(k)})`).join(", ")}</td>
              <td><span className={`pill ${PILL[f.reminder_channel] ?? "pill-gray"}`}>{LABEL[f.reminder_channel] ?? f.reminder_channel}</span></td>
              <td><form action={setFamilyChannel} className="flex gap-1">
                <input type="hidden" name="family" value={f.id} />
                {(["whatsapp", "sms"] as const).filter((c) => c !== f.reminder_channel).map((c) => (
                  <button key={c} name="channel" value={c} className="btn-ghost min-h-8 px-2 text-xs">{LABEL[c]}</button>
                ))}
              </form></td>
            </tr>
          ))}</tbody></table></div>
        {list.length > 500 && <p className="muted text-sm">Showing the first 500. Pick a class above to see the rest.</p>}
        {list.length === 0 && <p className="muted">No families here.</p>}
      </section>
    </>
  );
}
