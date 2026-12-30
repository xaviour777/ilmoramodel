"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

export type ImportResult = {
  line: number;
  name: string;
  status: "created" | "updated" | "unchanged" | "ambiguous" | "error";
  note: string;
  category?: string | null;
  amount_paisa?: number | null;
};
export type ImportState = { results?: ImportResult[]; error?: string } | null;

const NOT_READY =
  "Import is not switched on yet. Run migration 20261230000008_bulk_import.sql in the Supabase SQL editor first, then come back. Nothing was saved.";

function missingRpc(message: string, code?: string): boolean {
  return code === "PGRST202" || code === "42883" ||
    /could not find the function|function .* does not exist|schema cache/i.test(message);
}

// The preview screen sends the checked rows as JSON. The database function
// does the matching (by name, across every campus of the school), so the
// same file can be imported again safely: nothing is duplicated or deleted.
async function runImport(kind: "staff" | "fees", f: FormData): Promise<ImportState> {
  await requireRole("principal", "owner");
  let rows: unknown;
  try {
    rows = JSON.parse(String(f.get("rows") ?? "[]"));
  } catch {
    return { error: "The rows could not be read. Preview the file again, then confirm." };
  }
  if (!Array.isArray(rows) || !rows.length)
    return { error: "There is nothing to import. Preview the file first." };
  if (rows.length > 1000)
    return { error: "Up to 1000 rows at a time. Split the list." };

  const supabase = await createClient();
  const fn = kind === "staff" ? "import_staff_salaries" : "import_student_fees";
  const { data, error } = await supabase.rpc(fn, { p_rows: rows });
  if (error) {
    if (missingRpc(error.message, error.code)) return { error: NOT_READY };
    return { error: error.message };
  }
  const results = ((data as { results?: ImportResult[] } | null)?.results ?? []) as ImportResult[];
  revalidatePath("/principal/import");
  revalidatePath("/principal/staff");
  revalidatePath("/principal/staff/salaries");
  revalidatePath("/accounts");
  revalidatePath("/accounts/child-fees");
  return { results };
}

export async function importStaffSalaries(_prev: ImportState, f: FormData): Promise<ImportState> {
  return runImport("staff", f);
}

export async function importStudentFees(_prev: ImportState, f: FormData): Promise<ImportState> {
  return runImport("fees", f);
}
