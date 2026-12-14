"use client";

import { useActionState, useRef, useState } from "react";
import { addClassStudent, scanBForm, type AddState } from "@/lib/class-logins";
import { PhotoField } from "@/components/photo-field";

// Quick form a class teacher fills on the phone, one child at a time. It clears after each save.
// "Scan B-form" reads the child's B-form with the school's AI and fills the fields to check.
export function ClassAddStudent({ section, campusId }: { section: string; campusId: string }) {
  const [state, run, pending] = useActionState<AddState, FormData>(addClassStudent, { n: 0 });
  return <Form key={state.n} state={state} run={run} pending={pending} section={section} campusId={campusId} />;
}

// today's date in Pakistan, as YYYY-MM-DD
const today = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);

const EXTRA = [["b_form", "B-form number", "35202-1234567-1"], ["father_cnic", "Father's CNIC", "35202-1234567-1"], ["mother_name", "Mother's name", ""], ["religion", "Religion", "Islam"], ["address", "Address", ""]] as const;

function Form({ state, run, pending, section, campusId }: { state: AddState; run: (f: FormData) => void; pending: boolean; section: string; campusId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [scan, setScan] = useState<{ busy?: boolean; msg?: string; err?: string }>({});
  const [more, setMore] = useState(false);

  async function read(f: File) {
    setScan({ busy: true });
    try {
      const b = await createImageBitmap(f);
      const k = Math.min(1, 1600 / Math.max(b.width, b.height));
      const c = document.createElement("canvas");
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      c.getContext("2d")!.drawImage(b, 0, 0, c.width, c.height);
      const r = await scanBForm(c.toDataURL("image/jpeg", 0.8).split(",")[1]);
      if (r.error || !r.data) { setScan({ err: r.error ?? "Could not read the B-form." }); return; }
      const d = r.data, el = form.current!.elements as unknown as Record<string, HTMLInputElement | HTMLSelectElement>;
      const put = (k: string, v: string) => { if (v && el[k]) el[k].value = v; };
      put("name", d.child_name); put("father", d.father_name); put("dob", /^\d{4}-\d{2}-\d{2}$/.test(d.date_of_birth) ? d.date_of_birth : "");
      put("gender", /^f/i.test(d.gender) ? "female" : /^m/i.test(d.gender) ? "male" : "");
      for (const [k] of EXTRA) put(k, (d as Record<string, string>)[k] ?? "");
      setMore(true);
      setScan({ msg: "Filled from the B-form. Check every field, add the father's mobile and a photo, then save." });
    } catch {
      setScan({ err: "Could not read the photo. Try again." });
    }
  }

  return (
    <form ref={form} action={run} className="grid gap-2 sm:grid-cols-2" data-guide="add-student">
      <input type="hidden" name="section" value={section} />
      {state.ok && <div className="notice-ok sm:col-span-2">{state.name} saved{state.code ? <>. Student ID: <b>{state.code}</b></> : ""}. Add the next child.</div>}
      {state.error && <div className="notice-bad sm:col-span-2">{state.error}</div>}
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <input ref={file} type="file" accept="image/*" capture="environment" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void read(f); }} />
        <button type="button" className="btn-ghost" disabled={scan.busy} onClick={() => file.current?.click()}>{scan.busy ? "Reading B-form…" : "Scan B-form"}</button>
        <span className="muted text-[12px]">Take a clear photo of the child&apos;s B-form. The details fill in by themselves.</span>
      </div>
      {scan.msg && <div className="notice-ok sm:col-span-2" style={{ fontSize: 13 }}>{scan.msg}</div>}
      {scan.err && <div className="notice-bad sm:col-span-2" style={{ fontSize: 13 }}>{scan.err}</div>}
      <input name="name" required maxLength={80} className="input" placeholder="Child's name" autoComplete="off" />
      <input name="father" required maxLength={80} className="input" placeholder="Father's name" autoComplete="off" />
      <input name="phone" required inputMode="tel" maxLength={16} className="input" placeholder="Father's mobile, e.g. 0300 1234567" />
      <select name="gender" className="input" defaultValue=""><option value="">Boy or girl</option><option value="male">Boy</option><option value="female">Girl</option></select>
      <label className="field">Date of birth
        <input name="dob" type="date" className="input" />
      </label>
      <label className="field">Admission date (when the child joined the school)
        <input name="admitted_on" type="date" className="input" defaultValue={today()} max={today()} />
      </label>
      <div className="sm:col-span-2">
        <button type="button" className="text-[13px] font-black text-[#0369a1]" onClick={() => setMore(!more)}>{more ? "Hide B-form details" : "B-form details (optional)"}</button>
        <div className="mt-2 grid gap-2 sm:grid-cols-2" hidden={!more}>
          {EXTRA.map(([k, label, ph]) => (
            <label key={k} className="field" style={k === "address" ? { gridColumn: "1 / -1" } : undefined}>{label}
              <input name={k} className="input" maxLength={k === "address" ? 200 : 60} placeholder={ph} autoComplete="off" />
            </label>
          ))}
        </div>
      </div>
      <div className="sm:col-span-2"><PhotoField campusId={campusId} facing="environment" /></div>
      <button className="btn sm:col-span-2" disabled={pending}>{pending ? "Saving…" : "Save child"}</button>
      <p className="muted text-[12px] sm:col-span-2">Brothers and sisters with the same father&apos;s mobile are joined to one family and one parent login. The B-form photo is only read, not kept.</p>
    </form>
  );
}
