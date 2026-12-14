"use client";

import { useActionState, useState, useTransition } from "react";
import { deleteClassStudent, findFamily, joinFamily, setChildFee, setChildWhatsApp, updateClassStudent, type EditState, type Found } from "@/lib/class-logins";
import { PhotoField } from "@/components/photo-field";

export type KidInfo = {
  full_name: string; father_name: string | null; phone: string | null; gender: string | null; date_of_birth: string | null;
  admitted_on: string | null; b_form: string | null; father_cnic: string | null; mother_name: string | null; religion: string | null; address: string | null;
};

const on = { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" };

// Under each child on My class → Students: ask "WhatsApp at home?" (Yes = WhatsApp, No = SMS),
// write the child's monthly fee, and join a brother or sister's family that is already in the school.
export function ChildTools({ student, section, channel, feePaisa, classFeePaisa, siblings, kid, campusId }: {
  student: string; section: string; channel: string; feePaisa: number | null; classFeePaisa: number; siblings: string[]; kid: KidInfo; campusId: string;
}) {
  const [edit, setEdit] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, start] = useTransition();
  const [ch, setCh] = useState(channel);
  const [fee, setFee] = useState(feePaisa == null ? "" : String(feePaisa / 100));
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [msg, setMsg] = useState("");

  const mark = (v: "whatsapp" | "sms") => start(async () => {
    const prev = ch; setCh(v); setErr("");
    const r = await setChildWhatsApp(student, v);
    if (r.error) { setCh(prev); setErr(r.error); }
  });
  const saveFee = () => start(async () => {
    setErr(""); setSaved(false);
    const r = await setChildFee(student, fee);
    if (r.error) setErr(r.error); else setSaved(true);
  });
  const search = () => start(async () => {
    setErr(""); setMsg("");
    const r = await findFamily(section, q);
    if (r.error) setErr(r.error); else setFound(r.rows ?? []);
  });
  const join = (f: Found) => start(async () => {
    setErr("");
    const r = await joinFamily(student, f.family_id);
    if (r.error) setErr(r.error); else { setMsg(f.campus_name ? r.msg ?? "Linked." : `${r.msg} Now in ${f.family_name}.`); setFound(null); setOpen(false); }
  });

  const remove = () => start(async () => {
    setErr("");
    const r = await deleteClassStudent(student);
    if (r.error) { setErr(r.error); setSure(false); }
  });

  return (
    <div className="mt-2 flex flex-col gap-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost min-h-9 px-3" onClick={() => setEdit(!edit)}>{edit ? "Close edit" : "Edit details / photo"}</button>
        {!sure
          ? <button type="button" className="btn-ghost min-h-9 px-3 text-[#b91c1c]" disabled={busy} onClick={() => setSure(true)}>Delete</button>
          : <>
              <span className="font-bold text-[#b91c1c]">Delete {kid.full_name}? Attendance and marks go too.</span>
              <button type="button" className="btn min-h-9 px-3" style={{ background: "#b91c1c" }} disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Yes, delete"}</button>
              <button type="button" className="btn-ghost min-h-9 px-3" onClick={() => setSure(false)}>No</button>
            </>}
      </div>
      {edit && <EditChild student={student} kid={kid} campusId={campusId} onDone={() => setEdit(false)} />}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">WhatsApp at home?</span>
        <button type="button" className="chip" style={ch === "whatsapp" ? on : undefined} disabled={busy} onClick={() => mark("whatsapp")}>Yes, WhatsApp</button>
        <button type="button" className="chip" style={ch === "sms" ? on : undefined} disabled={busy} onClick={() => mark("sms")}>No, send SMS</button>
        {ch === "auto" && <span className="muted text-xs">Not asked yet</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">Monthly fee Rs</span>
        <input className="input w-28" inputMode="numeric" maxLength={9} value={fee}
          placeholder={classFeePaisa ? String(classFeePaisa / 100) : "e.g. 2500"}
          onChange={(e) => { setFee(e.target.value); setSaved(false); }} aria-label="Monthly fee in rupees" />
        <button type="button" className="btn-ghost min-h-9 px-3" disabled={busy} onClick={saveFee}>Save fee</button>
        {saved && <span className="text-xs font-bold text-[#15803d]">Saved ✓</span>}
        {!fee && <span className="muted text-xs">{classFeePaisa ? "Empty = class fee" : "Class fee not set yet"}</span>}
      </div>
      {siblings.length > 0 && <div className="muted text-xs">Brothers/sisters: {siblings.join(", ")}</div>}
      <div>
        <button type="button" className="text-[13px] font-black text-[#0369a1]" onClick={() => setOpen(!open)}>
          {open ? "Close" : "Brother or sister already in the school? Join their family"}
        </button>
        {open && (
          <div className="mt-2 flex flex-col gap-2">
            <div className="flex gap-2">
              <input className="input flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Father's name, mobile or the other child's name"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }} />
              <button type="button" className="btn-ghost min-h-9 px-3" disabled={busy || q.trim().length < 3} onClick={search}>Search</button>
            </div>
            {found && found.length === 0 && <p className="muted text-xs">No family found. Try the father&apos;s mobile.</p>}
            {found?.some((f) => f.campus_name) && <p className="muted text-xs">A family in another campus is linked, not joined: each campus keeps its own fee account, and the parent login shows all the children.</p>}
            {found?.map((f) => (
              <div key={f.family_id} className="row-box">
                <div className="flex-1">
                  <div className="font-extrabold">{f.family_name}{f.campus_name && <span className="pill pill-orange ml-2 text-xs">{f.campus_name}</span>}</div>
                  <div className="muted text-xs">{f.father ? `Father: ${f.father} · ` : ""}{f.phone_end ? `mobile …${f.phone_end}` : "no mobile"}{f.children ? ` · ${f.children}` : ""}</div>
                </div>
                <button type="button" className="btn min-h-9 px-3 text-sm" disabled={busy} onClick={() => join(f)}>{f.campus_name ? "Link" : "Join"}</button>
              </div>
            ))}
          </div>
        )}
      </div>
      {msg && <div className="notice-ok" style={{ fontSize: 13 }}>{msg}</div>}
      {err && <div className="notice-bad" style={{ fontSize: 13 }}>{err}</div>}
    </div>
  );
}

const EXTRA = [["b_form", "B-form number"], ["father_cnic", "Father's CNIC"], ["mother_name", "Mother's name"], ["religion", "Religion"], ["address", "Address"]] as const;

// Fix what was typed wrong. A new photo replaces the old one; no new photo keeps it.
function EditChild({ student, kid, campusId, onDone }: { student: string; kid: KidInfo; campusId: string; onDone: () => void }) {
  const [state, run, pending] = useActionState<EditState, FormData>(async (p, f) => {
    const r = await updateClassStudent(p, f);
    if (r?.ok) onDone();
    return r;
  }, null);
  return (
    <form action={run} className="grid gap-2 rounded-xl border-2 border-[#e5e7eb] p-3 sm:grid-cols-2">
      <input type="hidden" name="student" value={student} />
      {state?.error && <div className="notice-bad sm:col-span-2" style={{ fontSize: 13 }}>{state.error}</div>}
      <label className="field">Child&apos;s name<input name="name" required maxLength={80} className="input" defaultValue={kid.full_name} /></label>
      <label className="field">Father&apos;s name<input name="father" required maxLength={80} className="input" defaultValue={kid.father_name ?? ""} /></label>
      <label className="field">Father&apos;s mobile<input name="phone" required inputMode="tel" maxLength={16} className="input" defaultValue={kid.phone ?? ""} /></label>
      <label className="field">Boy or girl
        <select name="gender" className="input" defaultValue={kid.gender ?? ""}><option value="">Not set</option><option value="male">Boy</option><option value="female">Girl</option></select>
      </label>
      <label className="field">Date of birth<input name="dob" type="date" className="input" defaultValue={kid.date_of_birth ?? ""} /></label>
      <label className="field">Admission date<input name="admitted_on" type="date" className="input" defaultValue={kid.admitted_on ?? ""} /></label>
      {EXTRA.map(([k, label]) => (
        <label key={k} className="field" style={k === "address" ? { gridColumn: "1 / -1" } : undefined}>{label}
          <input name={k} className="input" maxLength={k === "address" ? 200 : 60} defaultValue={kid[k] ?? ""} autoComplete="off" />
        </label>
      ))}
      <div className="sm:col-span-2"><div className="mb-1 font-bold">New photo (leave empty to keep the old one)</div><PhotoField campusId={campusId} facing="environment" /></div>
      <button className="btn sm:col-span-2" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
    </form>
  );
}
