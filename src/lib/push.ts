import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// Phone alerts. Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in the server env;
// without them nothing is sent and nothing fails.
export const pushReady = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

// `client` is given by callers outside a page request (the WhatsApp assistant acts as a person).
export async function pushTo(to: { profiles?: string[]; students?: string[]; sections?: string[] }, msg: { title: string; body: string; url?: string }, client?: SupabaseClient) {
  if (!pushReady()) return 0;
  try {
    const sb = client ?? await createClient();
    const { data } = await sb.rpc("push_targets", { p_profiles: to.profiles ?? [], p_students: to.students ?? [], p_sections: to.sections ?? [] });
    if (!data?.length) return 0;
    webpush.setVapidDetails("mailto:support@ilmora.pk", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
    const payload = JSON.stringify({ title: msg.title, body: msg.body.slice(0, 300), url: msg.url ?? "/" });
    const res = await Promise.allSettled((data as { endpoint: string; p256dh: string; auth: string }[]).map((d) =>
      webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 86400 }).catch(async (e: { statusCode?: number }) => {
        if (e.statusCode === 404 || e.statusCode === 410) await sb.rpc("push_forget", { p_endpoint: d.endpoint });
        throw e;
      })));
    return res.filter((r) => r.status === "fulfilled").length;
  } catch { return 0; }
}

type Target = { endpoint: string; p256dh: string; auth: string };

// Sends to devices a database function chose (for drivers, who may not look up anyone themselves).
export async function pushVia(rpc: "sos_push_targets" | "custody_push_targets", args: Record<string, string>, msg: { title: string; body: string; url?: string }) {
  if (!pushReady()) return 0;
  try {
    const sb = await createClient();
    const { data } = await sb.rpc(rpc, args);
    if (!data?.length) return 0;
    webpush.setVapidDetails("mailto:support@ilmora.pk", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
    const payload = JSON.stringify({ title: msg.title, body: msg.body.slice(0, 300), url: msg.url ?? "/" });
    const res = await Promise.allSettled((data as Target[]).map((d) => webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 3600, urgency: "high" })));
    return res.filter((r) => r.status === "fulfilled").length;
  } catch { return 0; }
}

// For scheduled jobs that run with the service key (no signed-in person): sends to every
// device these people turned alerts on for.
export async function pushProfilesAsService(sb: SupabaseClient, profiles: string[], msg: { title: string; body: string; url?: string }) {
  if (!pushReady() || !profiles.length) return 0;
  const { data } = await sb.from("push_subscriptions").select("endpoint, p256dh, auth").in("profile_id", profiles);
  if (!data?.length) return 0;
  webpush.setVapidDetails("mailto:support@ilmora.pk", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const payload = JSON.stringify({ title: msg.title, body: msg.body.slice(0, 300), url: msg.url ?? "/" });
  const res = await Promise.allSettled((data as Target[]).map((d) =>
    webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 3 * 3600 }).catch(async (e: { statusCode?: number }) => {
      if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subscriptions").delete().eq("endpoint", d.endpoint);
      throw e;
    })));
  return res.filter((r) => r.status === "fulfilled").length;
}
