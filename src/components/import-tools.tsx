"use client";

import { useActionState, useMemo, useState } from "react";
import {
  importStaffSalaries, importStudentFees,
  type ImportResult, type ImportState,
} from "@/app/(app)/principal/import/actions";

// Import screen: preview first, confirm second. Nothing is saved from the
// preview. CSV or pasted Excel rows only: an Excel file must be saved as
// CSV first (File, Save As, CSV), or its rows copied and pasted here.

const rs = (n: number) => "Rs " + Math.round(n).toLocaleString("en-PK");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// Split one CSV or TSV line, honouring quoted cells such as "Khan, Ahmed".
function splitLine(raw: string): string[] {
  if (raw.includes("\t")) return raw.split("\t").map((c) => c.trim());
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === "\"" && raw[i + 1] === "\"") { cur += "\""; i++; }
      else if (ch === "\"") quoted = false;
      else cur += ch;
    } else if (ch === "\"") quoted = true;
    else if (ch === ",") { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

type Table = { head: string[] | null; rows: { line: number; cells: string[] }[] };

function parseTable(text: string, headerWords: string[]): Table {
  const lines = text.split(/\r?\n/).map((raw, i) => ({ raw: raw.trim(), line: i + 1 })).filter((r) => r.raw);
  if (!lines.length) return { head: null, rows: [] };
  const first = splitLine(lines[0].raw).map((c) => norm(c).replace(/ /g, "_"));
  const isHead = first.some((c) => headerWords.includes(c));
  return {
    head: isHead ? first : null,
    rows: (isHead ? lines.slice(1) : lines).map((r) => ({ line: r.line, cells: splitLine(r.raw) })),
  };
}

function cell(head: string[] | null, cells: string[], names: string[], fallback: number): string {
  if (head) {
    for (const n of names) {
      const i = head.indexOf(n);
      if (i >= 0) return (cells[i] ?? "").trim();
    }
    return "";
  }
  return (cells[fallback] ?? "").trim();
}

function amount(raw: string): number | null {
  const clean = raw.replace(/rs\.?/gi, "").replace(/[, ]/g, "").trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
}

function useFileText() {
  const [text, setText] = useState("");
  const readFile = (file?: File) => {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => setText(String(fr.result ?? ""));
    fr.readAsText(file);
  };
  return { text, setText, readFile };
}

function Results({ results, onAgain }: { results: ImportResult[]; onAgain: () => void }) {
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const tag = (s: string) =>
    s === "created" || s === "updated" ? "tagx g" : s === "unchanged" ? "tagx" : "tagx y";
  return (
    <div className="flex flex-col gap-3">
      <div className="notice-ok">
        Done: {count("created")} created, {count("updated")} updated, {count("unchanged")} unchanged
        {count("ambiguous") ? `, ${count("ambiguous")} ambiguous (skipped)` : ""}
        {count("error") ? `, ${count("error")} with errors (skipped)` : ""}.
        Importing the same file again is safe: it changes nothing twice.
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Line</th><th>Name</th><th>Result</th><th>Amount</th><th>Note</th></tr></thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={`${r.line}-${i}`}>
                <td>{r.line}</td>
                <td>{r.name}</td>
                <td><span className={tag(r.status)}>{r.status}</span></td>
                <td>{r.amount_paisa != null ? rs(r.amount_paisa / 100) : "-"}</td>
                <td className="muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn-ghost self-start" onClick={onAgain}>Import another file</button>
    </div>
  );
}

type StaffRow = {
  line: number; name: string; role: string; category: string;
  salary: number | null; phone: string; warn: string; error: string;
};

function parseStaff(text: string): StaffRow[] {
  const t = parseTable(text, ["name", "monthly_salary", "salary", "category"]);
  const seen = new Set<string>();
  return t.rows.map(({ line, cells }) => {
    const name = cell(t.head, cells, ["name", "staff_name", "full_name"], 0);
    const role = cell(t.head, cells, ["role", "designation"], 1).toLowerCase();
    const salary = amount(cell(t.head, cells, ["monthly_salary", "salary", "pay"], 2));
    const catRaw = norm(cell(t.head, cells, ["category", "staff_category", "type"], 3));
    const phone = cell(t.head, cells, ["phone", "mobile", "family_phone"], 4);
    const confidence = norm(cell(t.head, cells, ["confidence", "certain", "sure"], 5));
    const category = ["non teaching", "nonteaching", "nt"].includes(catRaw) ? "non_teaching" : "teaching";
    let error = "";
    if (!name) error = "Name is empty.";
    else if (salary === null || Number.isNaN(salary) || salary < 0 || salary > 2000000)
      error = "Monthly salary is not right. Write whole rupees, like 45000.";
    else if (role && !["teacher", "accountant", "driver", "principal", "owner"].includes(role))
      error = "Role must be teacher, accountant or driver, or left empty.";
    else if (seen.has(norm(name))) error = "Same name appears above in this file. Only the first row will be used.";
    if (name) seen.add(norm(name));
    const warn = /low|uncertain|unsure|not sure|check/.test(confidence)
      ? "Marked uncertain in the file. Check the name and salary before confirming."
      : "";
    return { line, name, role, category, salary, phone, warn, error };
  });
}

export function StaffSalaryImport({ ready }: { ready: boolean }) {
  const [state, run, pending] = useActionState<ImportState, FormData>(importStaffSalaries, null);
  const { text, setText, readFile } = useFileText();
  const [preview, setPreview] = useState<StaffRow[] | null>(null);
  const [cats, setCats] = useState<Record<number, string>>({});

  const rows = useMemo(
    () => (preview ?? []).map((r) => ({ ...r, category: cats[r.line] ?? r.category })),
    [preview, cats],
  );
  const good = rows.filter((r) => !r.error);
  const teaching = good.filter((r) => r.category === "teaching");
  const nonTeaching = good.filter((r) => r.category === "non_teaching");
  const sum = (list: StaffRow[]) => list.reduce((a, r) => a + (r.salary ?? 0), 0);

  if (state?.results?.length)
    return (
      <section className="card">
        <h2 className="h2">Staff salary import</h2>
        <Results results={state.results} onAgain={() => location.reload()} />
      </section>
    );

  return (
    <section className="card">
      <div>
        <h2 className="h2">Staff salary import</h2>
        <p className="muted">
          One list for the whole school, not split by campus. Columns: <b>name, role (optional),
          monthly_salary, category (optional), phone (optional)</b>. Everyone starts as Teaching
          Staff; mark the few Non-Teaching Staff in the preview before confirming. A name that
          already exists gets the new salary; a new name is added as staff. Nothing is deleted,
          and importing the same file again changes nothing.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a className="btn-ghost" href="/templates/staff-salary.csv" download>Download template (CSV)</a>
        <label className="btn-ghost" style={{ cursor: "pointer" }}>
          Choose CSV file
          <input type="file" accept=".csv,.txt,.tsv" className="hidden"
            onChange={(e) => { readFile(e.target.files?.[0]); setPreview(null); setCats({}); }} />
        </label>
        <span className="muted">Excel file? Save it as CSV first (File, Save As, CSV), or copy its rows and paste below.</span>
      </div>
      <label className="field">
        Paste rows here
        <textarea className="input" rows={6} value={text}
          placeholder={"name,role,monthly_salary,category\nAyesha Khan,teacher,45000,teaching"}
          onChange={(e) => { setText(e.target.value); setPreview(null); setCats({}); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={!text.trim()}
          onClick={() => { setPreview(parseStaff(text)); setCats({}); }}>
          Preview
        </button>
      </div>
      {state?.error && <div className="notice-bad">{state.error}</div>}
      {preview !== null && (
        preview.length === 0 ? (
          <div className="notice-warn">No rows found. Check the file has one person per line.</div>
        ) : (
          <form action={run} className="flex flex-col gap-3">
            <input type="hidden" name="rows" value={JSON.stringify(good.map((r) => ({
              line: r.line, name: r.name, role: r.role, category: r.category,
              monthly_salary: r.salary, phone: r.phone,
            })))} />
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl p-4" style={{ background: "#EFF6FF" }}>
                <div className="muted">Teaching Staff</div>
                <div className="text-2xl font-black" style={{ color: "#2563EB" }}>{rs(sum(teaching))}</div>
                <div className="muted">{teaching.length} people</div>
              </div>
              <div className="rounded-2xl p-4" style={{ background: "#FFF7ED" }}>
                <div className="muted">Non-Teaching Staff</div>
                <div className="text-2xl font-black" style={{ color: "#F97316" }}>{rs(sum(nonTeaching))}</div>
                <div className="muted">{nonTeaching.length} people</div>
              </div>
              <div className="rounded-2xl p-4" style={{ background: "#F0FDF4" }}>
                <div className="muted">Grand total</div>
                <div className="text-2xl font-black" style={{ color: "#16A34A" }}>{rs(sum(good))}</div>
                <div className="muted">{good.length} people{rows.length > good.length ? `, ${rows.length - good.length} rows with errors will be skipped` : ""}</div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Line</th><th>Name</th><th>Role</th><th>Monthly salary</th><th>Category</th><th>Check</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td>{r.name || "-"}</td>
                      <td>{r.role || "teacher"}</td>
                      <td>{r.salary != null && !Number.isNaN(r.salary) ? rs(r.salary) : "-"}</td>
                      <td>
                        <select className="input" value={r.category} disabled={!!r.error}
                          aria-label={`Category for ${r.name}`}
                          onChange={(e) => setCats((c) => ({ ...c, [r.line]: e.target.value }))}>
                          <option value="teaching">Teaching Staff</option>
                          <option value="non_teaching">Non-Teaching Staff</option>
                        </select>
                      </td>
                      <td className={r.error ? "font-bold text-[#b91c1c]" : "muted"}>
                        {r.error || r.warn || "Ready. Existing name is updated, new name is added."}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              Two staff members with the same name cannot be told apart by name alone: that row is
              skipped as ambiguous and reported after import. Add the mobile number in the phone
              column to settle it.
            </p>
            <button type="submit" className="btn self-start" disabled={pending || !good.length || !ready}>
              {pending ? "Importing..." : `Confirm import (${good.length} people, ${rs(sum(good))})`}
            </button>
            {!ready && <div className="notice-warn">Import is not switched on yet. The migration must run in Supabase first (see the notice at the top). The preview and template still work.</div>}
          </form>
        )
      )}
    </section>
  );
}

type FeeRow = {
  line: number; name: string; phone: string; cls: string; section: string;
  fee: number | null; discount: number | null; custom: string; reason: string;
  warn: string; error: string;
};

function parseFees(text: string): FeeRow[] {
  const t = parseTable(text, ["student_name", "name", "monthly_fee", "fee"]);
  const seen = new Set<string>();
  return t.rows.map(({ line, cells }) => {
    const name = cell(t.head, cells, ["student_name", "name", "full_name"], 0);
    const phone = cell(t.head, cells, ["family_phone", "phone", "mobile"], 1);
    const cls = cell(t.head, cells, ["class", "class_name"], 2);
    const section = cell(t.head, cells, ["section"], 3);
    const fee = amount(cell(t.head, cells, ["monthly_fee", "fee"], 4));
    const discount = amount(cell(t.head, cells, ["discount_percent", "discount"], 5));
    const custom = cell(t.head, cells, ["custom_fee", "custom"], 6).toLowerCase();
    const reason = cell(t.head, cells, ["reason", "note", "notes"], 7);
    const confidence = norm(cell(t.head, cells, ["confidence", "certain", "sure"], 8));
    const key = [norm(name), norm(cls), norm(section), phone.replace(/\D/g, "")].join("|");
    let error = "";
    if (!name) error = "Student name is empty.";
    else if (fee !== null && (Number.isNaN(fee) || fee < 0 || fee > 100000))
      error = "Monthly fee is not right. Write whole rupees, like 2100.";
    else if (discount !== null && (Number.isNaN(discount) || discount < 0 || discount > 100))
      error = "Discount percent must be between 0 and 100.";
    else if (fee === null && discount === null && !custom)
      error = "Nothing to set: give a monthly fee, a discount percent, or custom_fee yes/no.";
    else if (custom && !["yes", "no", "true", "false", "y", "n", "1", "0"].includes(custom))
      error = "custom_fee must be yes or no, or left empty.";
    else if (seen.has(key)) error = "Same student appears above in this file. Only the first row will be used.";
    if (name) seen.add(key);
    const warn = /low|uncertain|unsure|not sure|check/.test(confidence)
      ? "Marked uncertain in the file. Check the name and fee before confirming."
      : "";
    return { line, name, phone, cls, section, fee, discount, custom, reason, warn, error };
  });
}

export function StudentFeeImport({ ready }: { ready: boolean }) {
  const [state, run, pending] = useActionState<ImportState, FormData>(importStudentFees, null);
  const { text, setText, readFile } = useFileText();
  const [preview, setPreview] = useState<FeeRow[] | null>(null);
  const rows = preview ?? [];
  const good = rows.filter((r) => !r.error);
  const total = good.reduce((a, r) => a + (r.fee ?? 0), 0);

  if (state?.results?.length)
    return (
      <section className="card">
        <h2 className="h2">Student fee import</h2>
        <Results results={state.results} onAgain={() => location.reload()} />
      </section>
    );

  return (
    <section className="card">
      <div>
        <h2 className="h2">Student fee import</h2>
        <p className="muted">
          Columns: <b>student_name, family_phone, class, section, monthly_fee, discount_percent,
          custom_fee, reason</b>. Only the student name and one value are required; class, section
          and family mobile help when two students share a name. Students are matched, never
          created: a name that is not found is reported as an error and skipped.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a className="btn-ghost" href="/templates/student-fee.csv" download>Download template (CSV)</a>
        <label className="btn-ghost" style={{ cursor: "pointer" }}>
          Choose CSV file
          <input type="file" accept=".csv,.txt,.tsv" className="hidden"
            onChange={(e) => { readFile(e.target.files?.[0]); setPreview(null); }} />
        </label>
        <span className="muted">Excel file? Save it as CSV first (File, Save As, CSV), or copy its rows and paste below.</span>
      </div>
      <label className="field">
        Paste rows here
        <textarea className="input" rows={6} value={text}
          placeholder={"student_name,family_phone,class,section,monthly_fee,discount_percent,custom_fee,reason\nAli Ahmed,03001234567,Class 5,A,2100,,,"}
          onChange={(e) => { setText(e.target.value); setPreview(null); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={!text.trim()} onClick={() => setPreview(parseFees(text))}>
          Preview
        </button>
      </div>
      {state?.error && <div className="notice-bad">{state.error}</div>}
      {preview !== null && (
        preview.length === 0 ? (
          <div className="notice-warn">No rows found. Check the file has one student per line.</div>
        ) : (
          <form action={run} className="flex flex-col gap-3">
            <input type="hidden" name="rows" value={JSON.stringify(good.map((r) => ({
              line: r.line, student_name: r.name, family_phone: r.phone, class: r.cls,
              section: r.section, monthly_fee: r.fee, discount_percent: r.discount,
              custom_fee: r.custom, reason: r.reason,
            })))} />
            <div className="rounded-2xl p-4" style={{ background: "#F5F3FF" }}>
              <div className="muted">Monthly fees in this file</div>
              <div className="text-2xl font-black" style={{ color: "#7C3AED" }}>{rs(total)}</div>
              <div className="muted">
                {good.length} students{rows.length > good.length ? `, ${rows.length - good.length} rows with errors will be skipped` : ""}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Line</th><th>Student</th><th>Class</th><th>Monthly fee</th><th>Discount</th><th>Custom fee</th><th>Check</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td>{r.name || "-"}</td>
                      <td>{[r.cls, r.section].filter(Boolean).join("-") || "-"}</td>
                      <td>{r.fee != null && !Number.isNaN(r.fee) ? rs(r.fee) : "-"}</td>
                      <td>{r.discount != null && !Number.isNaN(r.discount) ? `${r.discount}%` : "-"}</td>
                      <td>{r.custom || "-"}</td>
                      <td className={r.error ? "font-bold text-[#b91c1c]" : "muted"}>
                        {r.error || r.warn || "Ready. The student is matched by name; no student is created."}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="submit" className="btn self-start" disabled={pending || !good.length || !ready}>
              {pending ? "Importing..." : `Confirm import (${good.length} students, ${rs(total)})`}
            </button>
            {!ready && <div className="notice-warn">Import is not switched on yet. The migration must run in Supabase first (see the notice at the top). The preview and template still work.</div>}
          </form>
        )
      )}
    </section>
  );
}
