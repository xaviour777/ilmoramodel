"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { submitApplication, type ApplyResult } from "./actions";

type Campus = { id: string; name: string; classes: { id: string; name: string }[] };

// Online admission form. Simple fields only; documents (B-form, father's CNIC,
// previous result) are collected by the office at the visit, not uploaded here.
export function ApplyForm({ campuses, color }: { campuses: Campus[]; color: string }) {
  const [state, run, pending] = useActionState<ApplyResult, FormData>(submitApplication, null);
  const [campus, setCampus] = useState(campuses[0]?.id ?? "");
  const classes = campuses.find((c) => c.id === campus)?.classes ?? [];

  if (state?.ok) {
    return (
      <div className="flex flex-col gap-3 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #16A34A" }} role="status">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#16A34A] text-3xl font-black text-white" aria-hidden="true">✓</div>
        <h2 className="text-3xl font-black text-[#14213D]">Application sent</h2>
        <p className="text-base font-semibold text-[#475569]">
          The school office will call you for the entry test.
          {state.ref ? <> Your reference is <b className="text-[#14213D]">{state.ref}</b>.</> : null}
        </p>
        <p className="text-base font-semibold text-[#475569]">Please bring the B-form, father&apos;s CNIC and the previous result card when you visit.</p>
        <Link href="/login" className="btn min-h-14 self-center px-6 text-base font-black" style={{ background: color }}>Go to sign in</Link>
      </div>
    );
  }

  const label = "field text-base font-black text-[#14213D]";
  const input = "input min-h-14 text-base font-semibold";
  return (
    <form action={run} className="flex flex-col gap-4 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm" style={{ borderTop: "8px solid #2563EB" }}>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <h2 className="text-2xl font-black text-[#14213D]">Admission application</h2>
      <label className={label}>Student name<input className={input} name="child" required minLength={2} maxLength={80} autoComplete="name" /></label>
      <label className={label}>Father name<input className={input} name="father" required minLength={2} maxLength={80} /></label>
      <label className={label}>Father WhatsApp number<input className={input} name="phone" required inputMode="tel" placeholder="0300 1234567" autoComplete="tel" /></label>
      <label className={label}>Student phone (optional)<input className={input} name="student_phone" inputMode="tel" placeholder="Optional" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Date of birth<input className={input} name="date_of_birth" type="date" /></label>
        <label className={label}>Gender
          <select className={input} name="gender" defaultValue="">
            <option value="">Choose</option>
            <option value="male">Boy</option>
            <option value="female">Girl</option>
          </select>
        </label>
      </div>
      {campuses.length > 1 && (
        <label className={label}>Campus
          <select className={input} name="campus" value={campus} onChange={(e) => setCampus(e.target.value)}>
            {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      {campuses.length <= 1 && <input type="hidden" name="campus" value={campus} />}
      <label className={label}>Class applying for
        <select className={input} name="class" required defaultValue="">
          <option value="" disabled>Choose</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className={label}>Previous school (optional)<input className={input} name="previous_school" maxLength={120} /></label>
      <label className={label}>Anything else (optional)<input className={input} name="note" maxLength={600} placeholder="Last class passed, questions…" /></label>
      {state?.error && <div className="notice-bad rounded-2xl p-4 text-base font-bold">{state.error}</div>}
      <button className="btn min-h-14 px-6 text-lg font-black" type="submit" disabled={pending} style={{ background: color }}>
        {pending ? "Sending…" : "Send application"}
      </button>
      <p className="text-center text-base font-semibold text-[#475569]">Already a student? <Link href="/login" className="font-black underline">Sign in</Link></p>
    </form>
  );
}
