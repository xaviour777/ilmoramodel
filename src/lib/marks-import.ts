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
  warnings: string[];
};
export type ImportResult = {
  rows: ImportRow[];
  subjectsUsed: ImportSubject[];
  headerErrors: string[];
  okRows: number;
  errorRows: number;
  marksToSave: number;
  missingStudents: ImportStudent[];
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
const TOTAL_HEADERS = ["total", "grandtotal", "obtained", "totalobtained", "sum", "totalhandwritten", "handwrittentotal"];
// Extra columns on award-list CSVs (percent, position, notes) are ignored,
// never treated as subjects and never shown as a problem.
const IGNORE_HEADERS = ["sr", "serial", "sno", "percent", "percentage", "percenthandwritten", "percentrecomputed", "position", "positionhandwritten", "positionrecomputed", "grade", "confidence", "notes", "note", "remarks", "totalrecomputed", "fathername", "father", "class", "section", "status"];
// Award lists write short subject names: math for Mathematics, eng, wau.
const SUBJECT_ALIASES: Record<string, string[]> = {
  mathematics: ["math", "maths"],
  english: ["eng"],
  quran: ["qurannazra", "nazra"],
  wau: ["worldaroundus"],
  computer: ["comp", "computerscience"],
  science: ["sci"],
  islamiyat: ["islamiat", "islamicstudies"],
  urdu: [],
};
const subjectHeaderMatch = (header: string, subjectName: string) =>
  header === norm(subjectName) || (SUBJECT_ALIASES[norm(subjectName)] ?? []).includes(header);
// Roll number is the match. The name only blocks the line when it looks like a
// different child: award lists carry full names, the class list often has the
// first name only, and spellings vary a little (Binyamin / Biyamin).
const firstToken = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean)[0] ?? "";
function closeWord(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2) return false;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return a[0] === b[0] && d[b.length] <= 1;
}
const sameChildName = (listName: string, className: string) =>
  norm(listName).startsWith(norm(className)) || norm(className).startsWith(norm(listName)) ||
  closeWord(firstToken(listName), firstToken(className));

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
  const empty: ImportResult = { rows: [], subjectsUsed: [], headerErrors: [], okRows: 0, errorRows: 0, marksToSave: 0, missingStudents: students };
  if (!grid.length) return { ...empty, headerErrors: ["Nothing to import yet. Paste the list or choose the CSV file."] };
  const head = grid[0].map(norm);
  const rollCol = head.findIndex((h) => ROLL_HEADERS.includes(h));
  const nameCol = head.findIndex((h) => NAME_HEADERS.includes(h));
  const totalCol = head.findIndex((h) => TOTAL_HEADERS.includes(h));
  const subjectCols = subjects
    .map((s) => ({ subject: s, col: head.findIndex((h) => subjectHeaderMatch(h, s.name)) }))
    .filter((x) => x.col >= 0);
  const headerErrors: string[] = [];
  if (rollCol < 0 && nameCol < 0) headerErrors.push("The first row must have a Roll or Name column, so each line can be matched to a child in this class.");
  if (!subjectCols.length) headerErrors.push(`No subject column found. Use these subject names in the first row: ${subjects.map((s) => s.name).join(", ") || "none set for this section yet"}.`);
  const known = new Set([rollCol, nameCol, totalCol, ...subjectCols.map((x) => x.col)]);
  const unknownCols = grid[0].filter((h, i) => h.trim() && !known.has(i) && !IGNORE_HEADERS.includes(norm(h)));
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
    const warnings: string[] = [];
    const rollHits = roll ? byRoll.get(norm(roll)) ?? [] : [];
    const nameHits = name ? byName.get(norm(name)) ?? [] : [];
    // Handwritten roll numbers can differ from the system roll numbers.
    // When the name clearly belongs to another child in this class, the
    // name wins and the preview shows a warning to check, not a red error.
    const nameCandidates = name ? students.filter((x) => sameChildName(name, x.full_name)) : [];
    if (rollHits.length === 1 && (!name || sameChildName(name, rollHits[0].full_name))) student = rollHits[0];
    else if (nameCandidates.length === 1) {
      student = nameCandidates[0];
      if (roll && norm(student.roll_no ?? "") !== norm(roll)) warnings.push(`List roll ${roll}, class roll ${student.roll_no ?? "none"}. Matched by name, check this line.`);
    } else if (nameCandidates.length > 1) {
      const rollNum = Number(roll);
      const sorted = [...nameCandidates].sort((a, b) => Math.abs(Number(a.roll_no) - rollNum) - Math.abs(Number(b.roll_no) - rollNum));
      if (roll && Number.isFinite(rollNum) && Math.abs(Number(sorted[0].roll_no) - rollNum) < Math.abs(Number(sorted[1].roll_no) - rollNum)) {
        student = sorted[0];
        warnings.push(`List roll ${roll}, class roll ${student.roll_no ?? "none"}. Matched by name, check this line.`);
      } else errors.push(`The name ${name} matches ${nameCandidates.length} children in this class. Add the class roll number to pick the right child.`);
    }
    else if (rollHits.length > 1) errors.push(`Roll ${roll} belongs to ${rollHits.length} children in this class. Fix the roll numbers first.`);
    else if (rollHits.length === 1) errors.push(`Roll ${roll} is ${rollHits[0].full_name} in this class, but the list says ${name}. Check this line.`);
    else if (nameHits.length === 1) student = nameHits[0];
    else errors.push(`Not in this class: ${[roll && `roll ${roll}`, name].filter(Boolean).join(" ") || "blank line"}. Check the spelling, or add the child to the class first.`);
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
    if (totalCol >= 0 && (cells[totalCol] ?? "").trim() && norm(cells[totalCol]) !== "a" && norm(cells[totalCol]) !== "absent") {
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
      cells: out, total, sheetTotal, errors, warnings,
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
    missingStudents: students.filter((s) => !seen.has(s.id)),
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
