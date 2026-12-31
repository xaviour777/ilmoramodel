import { signIn, signOut } from "./actions";
import { getBranding, DEFAULT_COLOR, shade } from "@/lib/branding";

const demo = [
  ["Owner (3 campuses)", "owner@demo.ilmora.pk"],
  ["Principal · Johar Town", "principal@demo.ilmora.pk"],
  ["Principal · Model Town", "principal.mt@demo.ilmora.pk"],
  ["Teacher", "teacher@demo.ilmora.pk"],
  ["Accountant", "accounts@demo.ilmora.pk"],
  ["Parent", "parent@demo.ilmora.pk"],
  ["Student", "student@demo.ilmora.pk"],
];

// Demo logins are shown only when SHOW_DEMO_LOGINS=1 is set (e.g. on a test deploy), never on a school's own address.
const showDemo = process.env.SHOW_DEMO_LOGINS === "1";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const brand = await getBranding();
  const color = brand?.primary_color ?? DEFAULT_COLOR;
  return (
    <main className="flex min-h-screen flex-col justify-center bg-[#14213D] px-4 py-10" style={{ borderTop: "10px solid #C8102E" }}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <div className="flex flex-col items-center text-center">
        {brand?.logo_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={brand.logo_url} alt={brand.name} className="mb-3 h-20 w-20 rounded-3xl bg-white object-contain p-1" />
          : <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-3xl text-4xl font-black text-white" style={{ background: brand ? color : "#C8102E", boxShadow: `0 5px 0 ${shade(brand ? color : "#C8102E")}` }}>{(brand?.name ?? "Prinqo AI")[0]}</div>}
        <div className="text-5xl font-black tracking-tight text-white">{brand?.name ?? "Prinqo AI"}</div>
        <p className="mt-2 text-lg font-black text-white">Your seat is saved.</p>
        <p className="mt-1 text-base font-semibold text-white/80">{brand ? "Sign in to continue" : "Sign in to your school"}</p>
      </div>
      <form action={signIn} className="flex flex-col gap-4 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm" style={{ borderTop: "8px solid #C8102E" }}>
        {error && (
          <div className="notice-bad rounded-2xl p-4 text-base font-bold">
            {error === "no-profile" ? "This login isn't linked to anyone at a school yet."
              : error === "trial-ended" ? `Your school's free trial has ended. Your data is safe; contact Prinqo${brand?.support_email ? ` or ${brand.support_email}` : ""} to continue.`
              : error === "billing-ended" ? `Your school's Paid plan month has ended. Your data is safe; contact Prinqo${brand?.support_email ? ` or ${brand.support_email}` : ""} to renew.`
              : error === "school-suspended" ? "Your school's account is paused. Your data is safe; contact Prinqo to turn it back on."
              : error === "wrong-school" ? `This login belongs to another school. Use your own school's address${brand ? `, not ${brand.name}'s` : ""}.` : error}
          </div>
        )}
        <label className="field text-base font-black text-[#14213D]">Email, mobile number or student ID
          <input className="input min-h-14 text-base font-semibold" name="email" type="text" inputMode="email" required autoComplete="username" placeholder="you@school.pk or 03xx xxxxxxx" />
        </label>
        <label className="field text-base font-black text-[#14213D]">Password
          <input className="input min-h-14 text-base font-semibold" name="password" type="password" required autoComplete="current-password" />
        </label>
        <button className="btn min-h-14 px-6 text-lg font-black" type="submit" style={{ background: brand ? color : "#C8102E", boxShadow: `0 4px 0 ${shade(brand ? color : "#C8102E")}` }}>Sign in</button>
        {brand && <p className="text-center text-base font-semibold text-[#475569]">New parent or student? <a href="/register" className="font-black underline" style={{ color }}>Ask for a login</a></p>}
        {["wrong-school", "trial-ended", "billing-ended", "school-suspended"].includes(error ?? "") && <button formAction={signOut} formNoValidate className="min-h-12 text-base font-black text-[#475569] underline" type="submit">Sign out of the other school</button>}
      </form>
      {brand ? (
        brand.support_email && <p className="text-center text-base font-semibold text-white/85">Trouble signing in? Write to <a className="font-black text-white underline" href={`mailto:${brand.support_email}`}>{brand.support_email}</a></p>
      ) : showDemo && (
        <div className="flex flex-col gap-3 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm" style={{ borderTop: "8px solid #2563EB" }}>
          <div className="text-base font-black uppercase tracking-widest text-[#0284C7]">Demo logins · tap one to sign in</div>
          <p className="text-base font-semibold text-[#475569]">Password for all: <code className="rounded-lg bg-[#14213D] px-2 py-1 font-black text-white">Ilmora@2026</code> (capital I, small lmora)</p>
          <ul className="flex flex-col gap-2 text-base font-bold">
            {demo.map(([role, email]) => (
              <li key={email}>
                <form action={signIn}>
                  <input type="hidden" name="email" value={email} /><input type="hidden" name="password" value="Ilmora@2026" />
                  <button type="submit" className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-3 text-left text-base font-black text-[#14213D]"><span>{role}</span><span className="font-semibold text-[#475569]">{email}</span></button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
    </main>
  );
}
