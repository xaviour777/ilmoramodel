"use client";

import { useActionState } from "react";
import { makeClassLogins, type SlipRow, type SlipState } from "@/lib/class-logins";

// "Make logins" for a whole class, then printable slips and a WhatsApp button for each parent.
// The passwords are shown only here, once; nothing stores them.
export function ClassLogins({ section, label, school, site, missing }: { section: string; label: string; school: string; site: string; missing: number }) {
  const [state, run, pending] = useActionState<SlipState, FormData>(makeClassLogins, null);
  const rows = state?.rows ?? [];
  if (state?.done) {
    if (!rows.length) return <div className="notice-ok">Everyone in {label} already has a login.</div>;
    const kids = Array.from(new Map(rows.map((r) => [r.student_id, r])).values());
    return (
      <section className="card flex flex-col gap-3">
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="h2">{rows.length} new logins for {label}</h2>
            <p className="muted text-[13px]">Shown only now. Print the slips or send each parent on WhatsApp before you leave this page.</p></div>
          <button type="button" className="btn" onClick={() => print()}>Print slips</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
          {kids.map((k) => {
            const st = rows.find((r) => r.student_id === k.student_id && r.kind === "student");
            const pa = rows.find((r) => r.student_id === k.student_id && r.kind === "parent");
            const text = slipText(school, site, k.student_name, st, pa);
            return (
              <div key={k.student_id} className="flex flex-col gap-1.5 rounded-[14px] border-2 border-dashed border-[#cbd5e1] p-3 text-[13px] [break-inside:avoid]">
                <b className="text-[15px]">{k.roll_no ? `${k.roll_no}. ` : ""}{k.student_name} <span className="muted font-bold">· {label}</span></b>
                {st && <div>Student: <b className="font-mono">{st.login}</b> · password <b className="font-mono">{st.password}</b></div>}
                {pa && <div>Parent ({pa.name}): <b className="font-mono">{pa.login}</b> · password <b className="font-mono">{pa.password}</b></div>}
                <div className="muted text-[12px]">Sign in at {site}. Change the password in My profile.</div>
                {pa?.phone && (
                  <a className="no-print btn-ghost self-start" style={{ minHeight: 34, fontSize: 12, padding: "0 10px" }} target="_blank" rel="noreferrer"
                    href={`https://wa.me/92${pa.phone.slice(1)}?text=${encodeURIComponent(text)}`}>Send on WhatsApp</a>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }
  return (
    <form action={run} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="section" value={section} />
      <button className="btn" type="submit" disabled={pending} data-guide="make-logins">
        {pending ? "Making logins…" : missing ? `Make logins for ${label} (${missing} missing)` : `Check ${label} for missing logins`}
      </button>
      {state?.error && <span className="text-[13px] font-extrabold text-[#b91c1c]">{state.error}</span>}
    </form>
  );
}

function slipText(school: string, site: string, child: string, st?: SlipRow, pa?: SlipRow) {
  return [
    `Assalam o Alaikum. ${school} app ke logins (${child}):`,
    pa ? `Parent: ${pa.login}  Password: ${pa.password}` : "",
    st ? `Student: ${st.login}  Password: ${st.password}` : "",
    `Login: ${site}`,
    "Pehli dafa login ke baad My profile mein password badal lein.",
  ].filter(Boolean).join("\n");
}
