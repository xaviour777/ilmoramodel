"use client";

import { useActionState } from "react";
import { addClassStudent, type AddState } from "@/lib/class-logins";
import { PhotoField } from "@/components/photo-field";

// Quick form a class teacher fills on the phone, one child at a time. It clears after each save.
export function ClassAddStudent({ section, campusId }: { section: string; campusId: string }) {
  const [state, run, pending] = useActionState<AddState, FormData>(addClassStudent, { n: 0 });
  return (
    <form key={state.n} action={run} className="grid gap-2 sm:grid-cols-2" data-guide="add-student">
      <input type="hidden" name="section" value={section} />
      {state.ok && <div className="notice-ok sm:col-span-2">{state.name} saved. Add the next child.</div>}
      {state.error && <div className="notice-bad sm:col-span-2">{state.error}</div>}
      <input name="name" required maxLength={80} className="input" placeholder="Child's name" autoComplete="off" />
      <input name="father" required maxLength={80} className="input" placeholder="Father's name" autoComplete="off" />
      <input name="phone" required inputMode="tel" maxLength={16} className="input" placeholder="Father's mobile, e.g. 0300 1234567" />
      <div className="flex gap-2">
        <select name="gender" className="input flex-1" defaultValue=""><option value="">Boy or girl</option><option value="male">Boy</option><option value="female">Girl</option></select>
        <input name="dob" type="date" className="input flex-1" aria-label="Date of birth (optional)" />
      </div>
      <div className="sm:col-span-2"><PhotoField campusId={campusId} /></div>
      <button className="btn sm:col-span-2" disabled={pending}>{pending ? "Saving…" : "Save child"}</button>
      <p className="muted text-[12px] sm:col-span-2">Brothers and sisters with the same father&apos;s mobile are joined to one family and one parent login.</p>
    </form>
  );
}
