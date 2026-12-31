"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function renewBilling(f: FormData) {
  await requireRole("owner");
  const supabase = await createClient();
  const { error } = await supabase.rpc("prinqo_billing_renew", {
    p_method: str(f, "method") || "manual",
    p_reference: str(f, "reference") || null,
    p_note: str(f, "note") || null,
  });
  if (error) {
    const msg = error.message.includes("prinqo_billing_renew") || error.message.includes("schema cache")
      ? "Billing setup is not finished. Run the billing SQL file first, then try again."
      : error.message;
    redirect(`/owner/billing?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/owner/billing");
  redirect("/owner/billing?saved=renewed");
}
