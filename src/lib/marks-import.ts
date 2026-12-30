// Marks import: one CSV (or pasted list) for one exam and one class-section.
// The same parser runs in the browser preview and again on the server before
// saving, so what the principal sees in the preview is what gets saved.
// Saving is an upsert on (exam, subject, student): importing the same file
// twice changes nothing the second time.

export type ImportStudent = { id: string; full_name: string; roll_no: string | null };
export type ImportSubject = { id: string; name: string };
export type ImportCell = { subjectId: string; obtained: number | null; absent: boolean };
export type ImportRow = {
  line: number;
  roll: string;
  name: string;
  studentId: string | null;
  studentName: string;
  cells: ImportCell[];
  total: number;
  sheetTotal: number | null;
  errors: string[];
};
export type ImportResult = {
  rows: ImportRow[];
  subjectsUsed: ImportSubject[];
  headerErrors: string[];
  okRows: number;
  errorRows: number;
  marksToSave: number;
};

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

// Small CSV reader: commas or tabs, quoted cells, CRLF. A pasted Excel block
// is tabs; a downloaded template is commas. Both work.
export function parseGrid(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");
  if (!lines.length) return [];
  const delim = lines[0].includes("\t") ? "\t" : ",";
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { cells.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  });
}

const ROLL_HEADERS = ["roll", "rollno", "rollnumber", "classroll"];
const NAME_HEADERS = ["name", "student", "studentname", "child", "childname"];
const TOTAL_HEADERS = ["total", "grandtotal", "obtained", "totalobtained", "sum"];

// Header row: Roll, Name, one column per subject, optional Total.
// Students match by roll number first, then by exact name (case and spacing
// ignored). A name that matches two children is an error, never a guess.
export function matchImport(
  text: string,
  students: ImportStudent[],
  subjects: ImportSubject[],
  totalMarks: number,
): ImportResult {
  const grid = parseGrid(text);
  const empty: ImportResult = { rows: [], subjectsUsed: [], headerErrors: [], okRows: 0, errorRows: 0, marksToSave: 0 };
  if (!grid.length) return { ...empty, headerErrors: ["Nothing to import yet. Paste the list or choose the CSV file."] };
  const head = grid[0].map(norm);
  const rollCol = head.findIndex((h) => ROLL_HEADERS.includes(h));
  const nameCol = head.findIndex((h) => NAME_HEADERS.includes(h));
  const totalCol = head.findIndex((h) => TOTAL_HEADERS.includes(h));
  const subjectCols = subjects
    .map((s) => ({ subject: s, col: head.findIndex((h) => h === norm(s.name)) }))
    .filter((x) => x.col >= 0);
  const headerErrors: string[] = [];
  if (rollCol < 0 && nameCol < 0) headerErrors.push("The first row must have a Roll or Name column, so each line can be matched to a child in this class.");
  if (!subjectCols.length) headerErrors.push(`No subject column found. Use these subject names in the first row: ${subjects.map((s) => s.name).join(", ") || "none set for this section yet"}.`);
  const known = new Set([rollCol, nameCol, totalCol, ...subjectCols.map((x) => x.col)]);
  const unknownCols = grid[0].filter((h, i) => h.trim() && !known.has(i));
  if (unknownCols.length) headerErrors.push(`These columns are not subjects of this class and will be ignored: ${unknownCols.join(", ")}.`);
  if (rollCol < 0 || nameCol < 0 || !subjectCols.length) {
    // still preview the lines so the principal can see what was pasted
    if (rollCol < 0 && nameCol < 0) return { ...empty, headerErrors };
    if (!subjectCols.length) return { ...empty, headerErrors };
  }

  const byRoll = new Map<string, ImportStudent[]>();
  const byName = new Map<string, ImportStudent[]>();
  for (const s of students) {
    if (s.roll_no) byRoll.set(norm(s.roll_no), [...(byRoll.get(norm(s.roll_no)) ?? []), s]);
    byName.set(norm(s.full_name), [...(byName.get(norm(s.full_name)) ?? []), s]);
  }
  const seen = new Map<string, number>();
  const rows: ImportRow[] = grid.slice(1).map((cells, i) => {
    const errors: string[] = [];
    const roll = rollCol >= 0 ? (cells[rollCol] ?? "") : "";
    const name = nameCol >= 0 ? (cells[nameCol] ?? "") : "";
    let student: ImportStudent | null = null;
    const rollHits = roll ? byRoll.get(norm(roll)) ?? [] : [];
    const nameHits = name ? byName.get(norm(name)) ?? [] : [];
    if (rollHits.length === 1) student = rollHits[0];
    else if (rollHits.length > 1) errors.push(`Roll ${roll} belongs to ${rollHits.length} children in this class. Fix the roll numbers first.`);
    else if (nameHits.length === 1) student = nameHits[0];
    else if (nameHits.length > 1) errors.push(`The name ${name} matches ${nameHits.length} children in this class. Add the roll number to pick the right child.`);
    else errors.push(`Not in this class: ${[roll && `roll ${roll}`, name].filter(Boolean).join(" ") || "blank line"}. Check the spelling, or add the child to the class first.`);
    if (student && roll && name && norm(student.full_name) !== norm(name)) {
      errors.push(`Roll ${roll} is ${student.full_name} in this class, but the list says ${name}. Check this line.`);
    }
    if (student) {
      const first = seen.get(student.id);
      if (first) errors.push(`Duplicate line: ${student.full_name} is already on line ${first}. Only one line per child is saved.`);
      else seen.set(student.id, i + 2);
    }
    const out: ImportCell[] = [];
    let total = 0;
    for (const { subject, col } of subjectCols) {
      const raw = (cells[col] ?? "").trim();
      if (!raw) continue;
      if (raw.toUpperCase() === "A" || norm(raw) === "absent") {
        out.push({ subjectId: subject.id, obtained: null, absent: true });
        continue;
      }
      const v = Number(raw);
      if (Number.isNaN(v)) { errors.push(`${subject.name}: "${raw}" is not a number. Use a number, or A for absent.`); continue; }
      if (v < 0 || v > totalMarks) { errors.push(`${subject.name}: ${v} is outside 0 to ${totalMarks}.`); continue; }
      out.push({ subjectId: subject.id, obtained: v, absent: false });
      total += v;
    }
    if (student && !out.length && !errors.length) errors.push("No marks on this line. It will be skipped.");
    let sheetTotal: number | null = null;
    if (totalCol >= 0 && (cells[totalCol] ?? "").trim()) {
      const t = Number(cells[totalCol]);
      if (Number.isNaN(t)) errors.push(`Total "${cells[totalCol]}" is not a number.`);
      else {
        sheetTotal = t;
        if (out.length === subjectCols.length && t !== total) {
          errors.push(`Total does not tally: the list says ${t}, the subject marks add up to ${total}.`);
        }
      }
    }
    return {
      line: i + 2, roll, name,
      studentId: student?.id ?? null, studentName: student?.full_name ?? "",
      cells: out, total, sheetTotal, errors,
    };
  });
  const okRows = rows.filter((r) => r.studentId && !r.errors.length && r.cells.length).length;
  return {
    rows,
    subjectsUsed: subjectCols.map((x) => x.subject),
    headerErrors,
    okRows,
    errorRows: rows.length - okRows,
    marksToSave: rows.filter((r) => r.studentId && !r.errors.length).reduce((t, r) => t + r.cells.length, 0),
  };
}

// The template the principal downloads: this class, roll and name filled in,
// one empty column per subject, Total last for the handwritten tally.
export function importTemplate(students: ImportStudent[], subjects: ImportSubject[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ["Roll", "Name", ...subjects.map((s) => s.name), "Total"].map(esc).join(",");
  const lines = students.map((s) => [s.roll_no ?? "", s.full_name, ...subjects.map(() => ""), ""].map(esc).join(","));
  return [head, ...lines].join("\n") + "\n";
}
