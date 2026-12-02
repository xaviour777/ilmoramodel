import type { SupabaseClient } from "@supabase/supabase-js";
import { pushTo } from "@/lib/push";
import { noticeText } from "@/lib/messages";
import { familiesForAudience, queueForFamilies } from "@/lib/outbox";
import { deliverQueued } from "@/lib/deliver";

export type NoticeInput = {
  title: string; body: string; audience: string; classId: string | null; sectionId: string | null; toPhones: boolean; kind: "notice" | "holiday";
};

// Saves the notice for the app and, when asked, puts a WhatsApp or SMS for each family in the outbox.
// Used by the Notices screen and by the WhatsApp assistant (which passes the person's own client).
export async function publishNotice(supabase: SupabaseClient, me: { id: string; campus_id: string; campus_name: string }, n: NoticeInput) {
  const { data: notice, error } = await supabase.from("notices").insert({
    campus_id: me.campus_id, title: n.title, body: n.body, audience: n.audience,
    class_id: n.classId, section_id: n.sectionId, created_by: me.id,
  }).select("id").single();
  if (error) return { error: error.message, saved: "", queued: 0, sent: 0 };
  if (n.audience !== "staff") {
    const { data: secs } = n.sectionId ? { data: [{ id: n.sectionId }] } : n.classId ? await supabase.from("sections").select("id").eq("class_id", n.classId) : await supabase.from("sections").select("id");
    await pushTo({ sections: (secs ?? []).map((x) => x.id) }, { title: n.title, body: n.body, url: "/" }, supabase);
  }
  if (!n.toPhones) return { error: null, saved: "notice", queued: 0, sent: 0 };
  const families = await familiesForAudience(supabase, n.audience, n.classId, n.sectionId);
  const q = await queueForFamilies(supabase, {
    campusId: me.campus_id, families, kind: n.kind, noticeId: notice.id,
    text: () => noticeText({ title: n.title, body: n.body, campus: me.campus_name }),
  });
  if (q.error) return { error: q.error, saved: "", queued: 0, sent: 0 };
  const d = await deliverQueued(supabase);
  return { error: null, saved: `phones-${q.queued}-${q.skipped}-${d.sent}-${d.failed}`, queued: q.queued, sent: d.sent };
}
