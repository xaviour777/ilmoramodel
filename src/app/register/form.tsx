"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { requestSignup, type SignupResult } from "./actions";

type Campus = { id: string; name: string; classes: { id: string; name: string }[] };

export function SignupForm({ campuses, color }: { campuses: Campus[]; color: string }) {
  const [state, run, pending] = useActionState<SignupResult, FormData>(requestSignup, null);
  const [kind, setKind] = useState<"parent" | "student">("parent");
  const [campus, setCampus] = useState(campuses[0]?.id ?? "");
  const classes = campuses.find((c) => c.id === campus)?.classes ?? [];

  if (state?.ok) {
    return (
      <div className="flex flex-col gap-3 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm" style={{ borderTop: "8px solid #16A34A" }} role="status">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#16A34A] text-3xl font-black text-white" aria-hidden="true">✓</div>
        <h2 className="text-3xl font-black text-[#14213D]">Request sent</h2>
        <p className="text-base font-semibold text-[#475569]">The principal will check it and link it to your child, usually within one or two working days. Then sign in with your mobile number and the password you chose.</p>
        <Link href="/login" className="btn min-h-14 self-center px-6 text-base font-black" style={{ background: color }}>Go to sign in</Link>
      </div>
    );
  }
  return (
    <form action={run} className="flex flex-col gap-4 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm" style={{ borderTop: "8px solid #7C3AED" }}>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-base font-black text-[#14213D]">I am</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["parent", "student"] as const).map((k) => (
            <label key={k} className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-3 text-base font-black"
              style={kind === k ? { borderColor: color, background: color, color: "#FFFFFF" } : { borderColor: "#CBD5E1", color: "#14213D" }}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              {k === "parent" ? "A parent" : "A student"}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field text-base font-black text-[#14213D]">{kind === "parent" ? "Your name" : "Your full name"}<input className="input min-h-14 text-base font-semibold" name="name" required minLength={2} maxLength={80} autoComplete="name" /></label>
      <label className="field text-base font-black text-[#14213D]">{kind === "parent" ? "Your mobile number" : "Mobile number (yours or a parent's)"}
        <input className="input min-h-14 text-base font-semibold" name="phone" required inputMode="tel" placeholder="0300 1234567" autoComplete="tel" /></label>
      {kind === "parent"
        ? <label className="field text-base font-black text-[#14213D]">Child&apos;s name<input className="input min-h-14 text-base font-semibold" name="child" required minLength={2} maxLength={80} /></label>
        : <p className="-mt-1 text-base font-semibold text-[#475569]">The principal will find you in your class by your name.</p>}
      <label className="field text-base font-black text-[#14213D]">Father&apos;s name<input className="input min-h-14 text-base font-semibold" name="father" maxLength={80} /></label>
      {campuses.length > 1 && (
        <label className="field text-base font-black text-[#14213D]">Campus<select className="input min-h-14 text-base font-semibold" name="campus" value={campus} onChange={(e) => setCampus(e.target.value)}>
          {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      )}
      {campuses.length <= 1 && <input type="hidden" name="campus" value={campus} />}
      <label className="field text-base font-black text-[#14213D]">Class<select className="input min-h-14 text-base font-semibold" name="class" required defaultValue="">
        <option value="" disabled>Choose</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="field text-base font-black text-[#14213D]">Roll number or anything else (optional)<input className="input min-h-14 text-base font-semibold" name="note" maxLength={400} placeholder="Roll no. 12, section B" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field text-base font-black text-[#14213D]">Choose a password<input className="input min-h-14 text-base font-semibold" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" /></label>
        <label className="field text-base font-black text-[#14213D]">Password again<input className="input min-h-14 text-base font-semibold" name="password2" type="password" required minLength={8} maxLength={72} autoComplete="new-password" /></label>
      </div>
      {state?.error && <div className="notice-bad rounded-2xl p-4 text-base font-bold">{state.error}</div>}
      <button className="btn min-h-14 px-6 text-lg font-black" type="submit" disabled={pending} style={{ background: color }}>{pending ? "Sending…" : "Send request"}</button>
      <p className="text-center text-base font-semibold text-[#475569]">Already approved? <Link href="/login" className="font-black underline">Sign in</Link></p>
    </form>
  );
}
