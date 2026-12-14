"use client";

import { useState, useTransition } from "react";
import { findFamily, joinFamily, setChildFee, setChildWhatsApp, type Found } from "@/lib/class-logins";

const on = { borderColor: "var(--blue-ring)", background: "var(--blue-soft)" };

// Under each child on My class → Students: ask "WhatsApp at home?" (Yes = WhatsApp, No = SMS),
// write the child's monthly fee, and join a brother or sister's family that is already in the school.
export function ChildTools({ student, section, channel, feePaisa, classFeePaisa, siblings }: {
  student: string; section: string; channel: string; feePaisa: number | null; classFeePaisa: number; siblings: string[];
}) {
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
    if (r.error) setErr(r.error); else { setMsg(`${r.msg} Now in ${f.family_name}.`); setFound(null); setOpen(false); }
  });

  return (
    <div className="mt-2 flex flex-col gap-2 text-[13px]">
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
            {found?.map((f) => (
              <div key={f.family_id} className="row-box">
                <div className="flex-1">
                  <div className="font-extrabold">{f.family_name}</div>
                  <div className="muted text-xs">{f.father ? `Father: ${f.father} · ` : ""}{f.phone_end ? `mobile …${f.phone_end}` : "no mobile"}{f.children ? ` · ${f.children}` : ""}</div>
                </div>
                <button type="button" className="btn min-h-9 px-3 text-sm" disabled={busy} onClick={() => join(f)}>Join</button>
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
