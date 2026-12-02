/**
 * "Book a demo" and "Refer a school" from the Prinqo AI website (any site can post here).
 * kind: "demo" (default), "referral" (ref_* = who refers) or "affiliate" (wants to join as an affiliate).
 * JSON: fetch(".../api/demo", { method: "POST", body: JSON.stringify({ school_name, contact_name, phone, ... }) })
 * A plain HTML form also works: it is sent back to the page it came from with ?demo=ok or ?demo=<error>.
 * The request shows up for the platform admin under Trials and setup.
 */
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY } from "@/lib/supabase/env";

const FIELDS = ["kind", "school_name", "contact_name", "phone", "email", "city", "students", "campuses", "message", "preferred_time", "source",
  "ref_name", "ref_phone", "ref_email", "ref_type"] as const;
const MSG: Record<string, string> = {
  school: "Please write your school's name.",
  name: "Please write your name.",
  phone: "Please write a mobile number like 0300 1234567.",
  email: "Please check the email address.",
  busy: "Too many requests. Please try again in an hour or WhatsApp us.",
  ref_name: "Please write your own name.",
  ref_phone: "Please write your own mobile number like 0300 1234567.",
  same_phone: "The school's number and your number are the same. Please write the school contact's number.",
  kind: "Something went wrong. Please try again.",
};
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const isJson = type.includes("application/json");
  let raw: Record<string, unknown> = {};
  try {
    raw = isJson ? await req.json() : Object.fromEntries((await req.formData()).entries());
  } catch {
    return Response.json({ ok: false, error: "Bad request." }, { status: 400, headers: CORS });
  }
  const back = (code: string) => {
    const ref = req.headers.get("referer");
    if (!ref) return null;
    const u = new URL(ref);
    u.searchParams.set("demo", code);
    return Response.redirect(u.toString(), 303);
  };

  // bots fill the hidden "website" field
  if (String(raw.website ?? "") !== "") return (!isJson && back("ok")) || Response.json({ ok: true }, { headers: CORS });

  const p: Record<string, string> = {};
  for (const k of FIELDS) if (raw[k] != null) p[k] = String(raw[k]).slice(0, 1000);
  if (!p.source) p.source = req.headers.get("referer")?.slice(0, 120) ?? "";
  const ip = (req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "").split(",")[0].trim();

  const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("demo_request", { p, p_ip: ip });
  const r = (data ?? {}) as { ok?: boolean; error?: string };
  const ok = !error && !!r.ok;
  const code = ok ? "ok" : r.error ?? "error";
  if (!isJson) return back(code) || Response.json({ ok, error: ok ? undefined : MSG[code] ?? "Something went wrong." }, { headers: CORS });
  return Response.json(ok ? { ok: true } : { ok: false, error: MSG[code] ?? "Something went wrong. Please try again." }, { status: ok ? 200 : 400, headers: CORS });
}
