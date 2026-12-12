"use client";

import { useActionState, useState } from "react";
import { bulkAddStaff, type BulkState } from "@/lib/staff-bulk";

// Staff → Add many: paste from Excel or pick a CSV, add everyone, then print login slips.
// Passwords are shown only on this screen, once; nothing stores them.
export function StaffBulk({ school, site }: { school: string; site: string }) {
  const [state, run, pending] = useActionState<BulkState, FormData>(bulkAddStaff, null);
  const [text, setText] = useState("");
  const rows = state?.rows ?? [];
  const added = rows.filter((r) => r.status === "added");
  const problems = rows.filter((r) => r.status !== "added");

  const readFile = (file?: File) => {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => setText(String(fr.result ?? ""));
    fr.readAsText(file);
  };

  if (rows.length) {
    return (
      <div className="flex flex-col gap-4">
        <section className="card flex flex-col gap-3">
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="h2">{added.length} added{problems.length ? ` · ${problems.length} need a look` : ""}</h2>
              <p className="muted text-[13px]">Login passwords are shown only now. Print the slips or send each one on WhatsApp before you leave this page.</p>
            </div>
            <div className="flex gap-2">
              {added.some((r) => r.password) && <button type="button" className="btn" onClick={() => print()}>Print login slips</button>}
              <button type="button" className="btn-ghost" onClick={() => location.reload()}>Add more</button>
            </div>
          </div>
          {problems.length > 0 && (
            <div className="no-print overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Line</th><th>Name</th><th>Mobile</th><th>What to fix</th></tr></thead>
                <tbody>{problems.map((r) => (
                  <tr key={r.line}><td>{r.line}</td><td>{r.name}</td><td>{r.phone}</td>
                    <td className={r.status === "error" ? "font-bold text-[#b91c1c]" : "muted"}>{r.note}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
            {added.map((r) => {
              const msg = [`Assalam o Alaikum ${r.name}. ${school} app ka login:`, `Login: ${r.login}`, `Password: ${r.password}`, `Link: ${site}`, "Pehli dafa login ke baad My profile mein password badal lein."].join("\n");
              const wa = r.phone.replace(/\D/g, "").replace(/^0/, "");
              return (
                <div key={r.line} className="flex flex-col gap-1.5 rounded-[14px] border-2 border-dashed border-[#cbd5e1] p-3 text-[13px] [break-inside:avoid]">
                  <b className="text-[15px]">{r.name} {r.code && <span className="muted font-bold">· {r.code}</span>}</b>
                  {r.note && <div className="muted text-[12px]">{r.note}</div>}
                  {r.password
                    ? <><div>Login <b className="font-mono">{r.login}</b> · password <b className="font-mono">{r.password}</b></div>
                        <div className="muted text-[12px]">Sign in at {site}. Change the password in My profile.</div>
                        <a className="no-print btn-ghost self-start" style={{ minHeight: 34, fontSize: 12, padding: "0 10px" }} target="_blank" rel="noreferrer"
                          href={`https://wa.me/92${wa}?text=${encodeURIComponent(msg)}`}>Send on WhatsApp</a></>
                    : <div className="muted text-[12px]">No login made. Use Create login on the Today tab.</div>}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  return (
    <form action={run} className="card flex flex-col gap-3">
      <div>
        <h2 className="h2">Add many staff at once</h2>
        <p className="muted text-[13px]">One person per line, in this order: <b>Name, Mobile, Role, Class teacher of, Login ID</b>. Copy the columns from Excel and paste here, or pick a CSV file. Role can be teacher or accountant (empty means teacher). Leave the class empty for subject teachers. Login ID is optional (an email such as aneesa@modelschool.edu.pk); empty means the teacher signs in with their mobile number.</p>
      </div>
      <pre className="muted rounded-[10px] bg-[#f4f6f8] p-2 text-[12px]">{"Ayesha Khan, 03001234567, teacher, Class 5-A\nUsman Ali, 03111234567, teacher, Nursery\nBilal Ahmed, 03211234567, accountant,"}</pre>
      <div className="flex flex-wrap items-center gap-3">
        <label className="btn-ghost cursor-pointer">Pick a CSV file
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} />
        </label>
        <a className="text-[13px] font-bold underline" href="/templates/staff-list.csv" download>Download the Excel/CSV template</a>
      </div>
      <textarea name="rows" className="input min-h-[220px] font-mono text-[13px]" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Name, Mobile, Role, Class teacher of, Login ID" aria-label="Staff list" />
      <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" name="logins" defaultChecked /> Make a login for each person (their mobile number)</label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" type="submit" disabled={pending || !text.trim()}>{pending ? "Adding… this can take a minute" : `Add ${text.split(/\r?\n/).filter((l) => l.trim()).length || ""} staff`}</button>
        {state?.error && <span className="text-[13px] font-extrabold text-[#b91c1c]">{state.error}</span>}
      </div>
      <p className="muted text-[12px]">Each person gets a staff ID (like MT-0001) that never changes. Someone already added with the same mobile is skipped, so you can paste the list again safely.</p>
    </form>
  );
}
