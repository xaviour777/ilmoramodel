import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { StaffSalaryImport, StudentFeeImport } from "@/components/import-tools";

// Import: staff salaries and student fees from one CSV list each, with a
// preview before anything is saved. Works as a preview and template page
// before migration 20261230000008 runs; importing needs that migration.
export default async function ImportPage() {
  const me = await requireRole("principal", "owner");
  const supabase = await createClient();
  const { error } = await supabase.from("import_audit").select("id").limit(1);
  const ready = !error;
  return (
    <div className="flex flex-col gap-4">
      <div className="v7-head">
        <div className="kick">Administration</div>
        <h1 className="h1">Import</h1>
        <p className="muted text-base">
          Bring the staff salary list and the student fee list in from a file, for the whole
          school. Preview first, check the totals, then confirm. Signed in as {me.full_name}.
        </p>
      </div>
      {!ready && (
        <div className="notice-warn">
          Import is not switched on yet. Run migration 20261230000008_bulk_import.sql in the
          Supabase SQL editor, then reload this page. Until then the templates download and the
          preview works, but nothing can be saved.
        </div>
      )}
      <StaffSalaryImport ready={ready} />
      <StudentFeeImport ready={ready} />
    </div>
  );
}
