import Link from "next/link";
import { PageHead, Empty, Row } from "@/components/ilm";
import { requireRole } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { SETTINGS_COLS, readyChannels, type MessagingConfig } from "@/lib/deliver";
import { checkTemplates, saveAbsentAlerts, saveMessaging, sendTest } from "./actions";
import { siteOrigin, serviceReady } from "@/lib/wa/session";
import { hookKey } from "@/lib/wa/channel";
import { SettingsTabs } from "@/components/settings-tabs";

type Search = { s?: string; saved?: string; tested?: string; error?: string; templates?: string };
type Tpl = { name: string; language: string; kind: string; status: string; reason: string | null };
const TPL_LABEL: Record<string, string> = { absent: "Absent alert", update: "School update (fees, holidays, notices)" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireRole("principal", "owner");
  const sp = await searchParams;
  const supabase = await createClient();
  // Open on School & Campus. After a WhatsApp or SMS save, come back to that section.
  const sec = ["school", "roles", "msg", "pay", "rules"].includes(sp.s ?? "") ? sp.s! : (sp.saved || sp.tested || sp.templates || sp.error ? "msg" : "school");
  const [{ data: s }, { data: k }, { data: alerts }, { data: campus }, { data: year }, { data: people }, { data: wallets }, { data: scales }, { data: boards }] = await Promise.all([
    supabase.from("campus_settings").select(`${SETTINGS_COLS}, whatsapp_display_number, whatsapp_verified_name, whatsapp_connected_at, whatsapp_last_error`).eq("campus_id", me.campus_id).maybeSingle(),
    supabase.from("campus_secrets").select("whatsapp_token, sms_api_key, whatsapp_app_secret").eq("campus_id", me.campus_id).maybeSingle(),
    supabase.from("campus_settings").select("absent_alerts").maybeSingle(),
    supabase.from("campuses").select("name, city, schools(name, city)").eq("id", me.campus_id).maybeSingle(),
    supabase.from("academic_sessions").select("name, starts_on, ends_on").eq("is_current", true).maybeSingle(),
    supabase.from("profiles").select("id, full_name, role, user_id").eq("is_active", true).in("role", ["owner", "principal", "accountant", "teacher"]).order("full_name"),
    supabase.from("school_wallets").select("jazzcash_number, jazzcash_title, easypaisa_number, easypaisa_title").maybeSingle(),
    supabase.from("grading_scales").select("id, name, bands"),
    supabase.from("classes").select("board"),
  ]);
  const c = s as (Partial<MessagingConfig> & { whatsapp_display_number?: string | null; whatsapp_verified_name?: string | null; whatsapp_connected_at?: string | null; whatsapp_last_error?: string | null }) | null;
  const { data: tplRows } = c?.whatsapp_waba_id
    ? await supabase.from("wa_templates").select("name, language, kind, status, reason").eq("waba_id", c.whatsapp_waba_id).order("kind").order("language")
    : { data: [] };
  const templates = (tplRows ?? []) as Tpl[];
  const origin = await siteOrigin();
  // only ever show the last 4 characters of a saved token or key
  const tail = (v: string | null | undefined) => (v ? `saved, ends in ${v.slice(-4)}` : "not saved");
  const ready = readyChannels(c ? { ...(c as MessagingConfig), whatsapp_token: k?.whatsapp_token ?? null, sms_api_key: k?.sms_api_key ?? null } : null);

  const school = (campus?.schools as unknown as { name: string; city: string | null } | null);
  const boardList = [...new Set((boards ?? []).map((b) => b.board).filter(Boolean))];
  const ROLE: Record<string, [string, string, string]> = {
    owner: ["Owner", "g", "Everything, and approves money"], principal: ["Principal", "v", "Everything"],
    accountant: ["Accounts", "y", "Fees, expenses, salaries, reports"], teacher: ["Teacher", "b", "Own classes: attendance, marks, diary"],
  };
  const teachers = (people ?? []).filter((p) => p.role === "teacher");
  return (
    <>
      <PageHead kick="Settings" title="Settings" sub="Pick a category on the left. One section at a time, and changes reach teachers and parents straight away." />
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved && <div className="notice-ok">Saved.</div>}
      {sp.tested && <div className="notice-ok">Test message sent. Check the phone.</div>}
      {sp.templates && <div className="notice-ok">Templates checked with Meta: {sp.templates} approved.</div>}
      <section className="flex flex-wrap items-start gap-5">
<SettingsTabs current={sec as "school" | "roles" | "msg" | "pay" | "rules"} />
        <div className="flex min-w-0 flex-[4_1_520px] flex-col gap-5">
          {sec === "school" && (
            <div className="card">
              <h2 className="h2" style={{ fontSize: 24 }}>School &amp; Campus</h2><p className="muted mt-1 text-[15px]">Your school at a glance. The year and terms live in School Year &amp; Terms.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {[["School name", school?.name ?? "—"], ["Campus", campus?.name ?? me.campus_name], ["City", campus?.city || school?.city || "—"],
                  ["Session", year ? `${year.name} (${year.starts_on.slice(0, 7)} to ${year.ends_on.slice(0, 7)})` : "Not set"], ["Board", boardList.join(", ") || "Not set on any class"]].map(([l, v]) => (
                  <div key={l} className="rounded-[14px] border-2 border-[#e5e7eb] p-3"><div className="kick">{l}</div><div className="mt-0.5 font-black">{v}</div></div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2.5"><Link href="/settings/year" className="btn">School year and promotion</Link><Link href="/principal/classes" className="btn-ghost">Boards on classes</Link></div>
              <p className="muted mt-2 text-[13px]">The school and campus names are set when the school is created. Ask Prinqo support to change them.</p>
            </div>
          )}
          {sec === "roles" && (
            <div className="card">
              <div className="flex items-center justify-between gap-2"><h2 className="h2" style={{ fontSize: 24 }}>People &amp; Permissions</h2><Link href="/principal/staff#add" className="btn" style={{ minHeight: 36, fontSize: 12 }}>Add person</Link></div><p className="muted mt-1 text-[15px]">Tap a name to change their role, campus or login. Teachers see only their own classes.</p>
              {(people ?? []).filter((p) => p.role !== "teacher").map((p) => (
                <Row key={p.id}>
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#ede9fe] text-[13px] font-black text-[#6d28d9]">{p.full_name.split(/\s+/).slice(0, 2).map((w: string) => w[0]).join("")}</span>
                  <div className="min-w-0 flex-1"><Link href={`/principal/staff/${p.id}`} className="font-black">{p.full_name}</Link><div className="muted text-[12px]">{ROLE[p.role][0]} · {ROLE[p.role][2]}{p.user_id ? "" : " · no login yet"}</div></div>
                  <span className={`tagx ${ROLE[p.role][1]}`}>{ROLE[p.role][0]}</span>
                </Row>
              ))}
              <Row>
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#e0f2fe] text-[13px] font-black text-[#0369a1]">{teachers.length}</span>
                <div className="min-w-0 flex-1"><Link href="/principal/staff" className="font-black">Teachers</Link><div className="muted text-[12px]">{ROLE.teacher[2]} · {teachers.filter((t) => t.user_id).length} can log in</div></div>
                <span className="tagx b">Teacher</span>
              </Row>
            </div>
          )}
          {sec === "pay" && (
            <div className="card">
              <h2 className="h2" style={{ fontSize: 24 }}>Fees &amp; Payments</h2><p className="muted mt-1 text-[15px]">How parents can pay the school. Wallet numbers are changed in the accounts office.</p>
              <Row><span className="ilm-tile t-o font-black">J</span><div className="min-w-0 flex-1"><div className="font-black">JazzCash</div><div className="muted text-[12px]">{wallets?.jazzcash_number ? `${wallets.jazzcash_number}${wallets.jazzcash_title ? ` · ${wallets.jazzcash_title}` : ""}` : "No number saved"}</div></div>
                <span className={`tagx ${wallets?.jazzcash_number ? "g" : ""}`}>{wallets?.jazzcash_number ? "Connected" : "Not set"}</span></Row>
              <Row><span className="ilm-tile t-g font-black">E</span><div className="min-w-0 flex-1"><div className="font-black">Easypaisa</div><div className="muted text-[12px]">{wallets?.easypaisa_number ? `${wallets.easypaisa_number}${wallets.easypaisa_title ? ` · ${wallets.easypaisa_title}` : ""}` : "No number saved"}</div></div>
                <span className={`tagx ${wallets?.easypaisa_number ? "g" : ""}`}>{wallets?.easypaisa_number ? "Connected" : "Not set"}</span></Row>
              <Row><span className="ilm-tile t-n font-black">Rs</span><div className="min-w-0 flex-1"><div className="font-black">Cash at the fee desk</div><div className="muted text-[12px]">Receipts and day close</div></div><span className="tagx g">On</span></Row>
              <Link href="/accounts/online" className="btn mt-3 inline-flex">Change wallet numbers</Link>
            </div>
          )}
          {sec === "rules" && (
            <div className="card">
              <h2 className="h2" style={{ fontSize: 24 }}>Attendance &amp; Grading</h2><p className="muted mt-1 text-[15px]">The rules the app uses every day, and the grades on report cards.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {[["Attendance goal", "90%"], ["Flag a student after", "3 absences in 3 weeks"], ["Late", "counts as present"]].map(([l, v]) => (
                  <div key={l} className="rounded-[14px] border-2 border-[#e5e7eb] p-3"><div className="kick">{l}</div><div className="mt-0.5 font-black">{v}</div></div>
                ))}
              </div>
              <div className="kick mt-4 mb-1">Grading scales</div>
              {(scales ?? []).map((g) => (
                <Row key={g.id}><span className="w-40 font-black">{g.name}</span>
                  <span className="flex flex-wrap gap-1.5">{((g.bands ?? []) as { grade: string; min: number }[]).map((b) => <span key={b.grade} className="tagx v">{b.grade} {b.min}%+</span>)}</span></Row>
              ))}
              {(scales ?? []).length === 0 && <Empty>No grading scale yet.</Empty>}
              <p className="muted mt-2 text-[13px]">Each exam picks its grading scale when you create it.</p>
            </div>
          )}
          {sec === "msg" && (
            <>
      <div className="grid gap-5 2xl:grid-cols-2 2xl:items-start">
                <section className="card">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="h2" style={{ fontSize: 24 }}>WhatsApp</h2>
                    <span className={`pill ${ready.includes("whatsapp") ? "pill-green" : "pill-gray"}`}>{ready.includes("whatsapp") ? "Connected" : "Not connected"}</span>
                  </div>
                  {c?.whatsapp_display_number && (
                    <p className="text-sm font-extrabold">{c.whatsapp_verified_name ?? "Your number"} · {c.whatsapp_display_number}</p>
                  )}
                  {c?.whatsapp_last_error && <div className="notice-bad text-sm">{c.whatsapp_last_error}</div>}
                  <form action={saveMessaging} className="flex flex-col gap-3">
                    <input type="hidden" name="which" value="whatsapp" />
                    <label className="flex items-center gap-2.5 text-[16px] font-extrabold"><input type="checkbox" name="enabled" defaultChecked={c?.whatsapp_enabled ?? false} className="h-6 w-6" /> Send WhatsApp messages automatically</label>
                    <p className="muted text-[14px]">Fee reminders, absent alerts and notices go to parents on WhatsApp. The connection details are in Advanced below. You set them once.</p>
                    <details className="rounded-[14px] border-2 border-[#CBD5E1] p-3.5">
                      <summary className="cursor-pointer text-[16px] font-black" style={{ color: "#0F766E" }}>Advanced: connection details</summary>
                      <div className="mt-3 flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="field">Phone number ID<input className="input" name="phone_number_id" inputMode="numeric" autoComplete="off" data-1p-ignore data-lpignore="true" pattern="[0-9]{5,25}" defaultValue={c?.whatsapp_phone_number_id ?? ""} placeholder="1234567890123456" /></label>
                      <label className="field">WhatsApp Business Account ID<input className="input" name="waba_id" inputMode="numeric" autoComplete="off" data-1p-ignore data-lpignore="true" pattern="[0-9]{5,25}" defaultValue={c?.whatsapp_waba_id ?? ""} placeholder="1029384756" /></label>
                    </div>
                    <label className="field">Access token ({tail(k?.whatsapp_token)})<input className="input" name="secret" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" placeholder="Paste to save or replace" /></label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="field">App secret ({tail(k?.whatsapp_app_secret)})<input className="input" name="app_secret" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" placeholder="Paste to save or replace" /></label>
                      <label className="field">Two-step PIN (not saved)<input className="input" name="pin" inputMode="numeric" autoComplete="off" data-1p-ignore data-lpignore="true" pattern="[0-9]{6}" maxLength={6} placeholder="Only when connecting" /></label>
                    </div>
                    <div className="grid grid-cols-[1fr_8rem] gap-3">
                      <label className="field">Own template (optional)<input className="input" name="template" defaultValue={c?.whatsapp_template ?? ""} placeholder="Leave empty" /></label>
                      <label className="field">Language
                        <select className="input" name="template_lang" defaultValue={c?.whatsapp_template_lang === "ur" ? "ur" : "en"}><option value="en">English</option><option value="ur">اردو</option></select>
                      </label>
                    </div>
                    {me.is_owner && <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="all_campuses" className="h-5 w-5" /> Use this number for every campus of the school</label>}
                      </div>
                    </details>
                    <button className="btn self-start" type="submit">Save WhatsApp</button>
                  </form>
                  {c?.whatsapp_waba_id && (
                    <div>
                      <div className="kick mb-1">Message templates (Meta approves them for your number)</div>
                      {templates.map((t) => (
                        <Row key={`${t.name}-${t.language}`}>
                          <span className="flex-1 text-sm font-extrabold">{TPL_LABEL[t.kind] ?? t.name} · {t.language === "ur" ? "اردو" : "English"}{t.reason && <span className="muted block text-xs">{t.reason}</span>}</span>
                          <span className={`pill ${t.status === "APPROVED" ? "pill-green" : t.status === "PENDING" ? "pill-gray" : "pill-red"}`}>{t.status === "APPROVED" ? "Approved" : t.status === "PENDING" ? "Waiting for Meta" : t.status.toLowerCase()}</span>
                        </Row>
                      ))}
                      {templates.length === 0 && <Empty>Not sent to Meta yet.</Empty>}
                      <form action={checkTemplates} className="mt-2"><button className="btn-ghost" type="submit">Check templates</button></form>
                    </div>
                  )}
                  <form action={sendTest} className="flex items-end gap-2">
                    <input type="hidden" name="which" value="whatsapp" />
                    <label className="field flex-1">Send a test to<input className="input" name="to" inputMode="tel" placeholder="03001234567" required /></label>
                    <button className="btn-ghost" type="submit">Test</button>
                  </form>
                  <details className="text-sm font-semibold">
                    <summary className="eyebrow cursor-pointer">Advanced: how to connect the school&apos;s own number (one time, about 30 minutes)</summary>
                    <ol className="mt-2 list-decimal space-y-1 pl-5">
                      <li>Get a SIM number that is <b>not</b> on the WhatsApp app (or delete WhatsApp from it first).</li>
                      <li>Open business.facebook.com and create a business for the school (school name, address).</li>
                      <li>In developers.facebook.com make an app (type Business), add <b>WhatsApp</b>, and add the school&apos;s number. Meta sends a code to it.</li>
                      <li>From <b>WhatsApp → API setup</b> copy the <b>Phone number ID</b> and the <b>WhatsApp Business Account ID</b>.</li>
                      <li>In <b>WhatsApp Manager → Phone numbers → Two-step verification</b> set a 6-digit PIN.</li>
                      <li>In <b>Business settings → System users</b> add a system user (Admin), give it the app and the WhatsApp account, and make a permanent <b>access token</b> with whatsapp_business_messaging and whatsapp_business_management.</li>
                      <li>In <b>WhatsApp Manager → Payment settings</b> add a card (Meta bills the school directly).</li>
                      <li>In the app&apos;s <b>WhatsApp → Configuration</b>, set the webhook below and tick <b>messages</b> and <b>message_template_status_update</b>. Copy the <b>App secret</b> from App settings → Basic.</li>
                      <li>Paste everything here and press Save. Prinqo checks the number and sends its message templates to Meta for approval by itself.</li>
                    </ol>
                    <div className="mt-2 rounded-xl p-2 font-mono text-xs break-all" style={{ background: "var(--blue-soft)" }}>Callback URL: {origin}/api/wa/meta<br />Verify token: {serviceReady() ? hookKey() : "(needs the server key)"}</div>
                    <p className="mt-2">Meta charges per message (in Pakistan about Rs 4 for an absent or fee message). Replies to parents who wrote to the school are free up to 1,000 a month.</p>
                  </details>
                </section>

                <section className="card">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="h2" style={{ fontSize: 24 }}>SMS</h2>
                    <span className={`pill ${ready.includes("sms") ? "pill-green" : "pill-gray"}`}>{ready.includes("sms") ? "Connected" : "Not connected"}</span>
                  </div>
<p className="muted text-[15px]">A backup for parents without WhatsApp. The gateway details are in Advanced below.</p>
                  <form action={saveMessaging} className="flex flex-col gap-3">
                    <input type="hidden" name="which" value="sms" />
                    <label className="flex items-center gap-2.5 text-[16px] font-extrabold"><input type="checkbox" name="enabled" defaultChecked={c?.sms_enabled ?? false} className="h-6 w-6" /> Send SMS automatically</label>
                    <details className="rounded-[14px] border-2 border-[#CBD5E1] p-3.5">
                      <summary className="cursor-pointer text-[16px] font-black" style={{ color: "#0F766E" }}>Advanced: gateway details</summary>
                      <div className="mt-3 flex flex-col gap-3">
                      <p className="muted text-[14px]">Works with any SMS company that gives an HTTP link (branded SMS / masking providers in Pakistan do). Copy the link from their API page and put these words where the values go: <code>{"{to}"}</code> (923001234567), <code>{"{to_local}"}</code> (03001234567), <code>{"{message}"}</code>, <code>{"{sender}"}</code>, <code>{"{key}"}</code>.</p>
                    <label className="field">Gateway link
                      <input className="input" name="sms_url" defaultValue={c?.sms_url ?? ""} placeholder="https://sms.example.pk/api/send?key={key}&to={to}&from={sender}&text={message}" />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="field">Method
                        <select className="input" name="method" defaultValue={c?.sms_method ?? "GET"}><option value="GET">GET (all in the link)</option><option value="POST">POST (with a body)</option></select>
                      </label>
                      <label className="field">Sender ID / mask<input className="input" name="sender" defaultValue={c?.sms_sender ?? ""} placeholder="MODELSCHOOL" /></label>
                    </div>
                    <label className="field">POST body (only for POST)
                      <textarea className="input min-h-20 py-3 font-mono text-xs" name="body" defaultValue={c?.sms_body ?? ""} placeholder={'{"to":"{to}","sender":"{sender}","message":"{message}","api_key":"{key}"}'} />
                    </label>
                    <label className="field">API key ({tail(k?.sms_api_key)})<input className="input" name="secret" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" placeholder="Paste to save or replace" /></label>
                      </div>
                    </details>
                    <button className="btn self-start" type="submit">Save SMS</button>
                  </form>
                  <form action={sendTest} className="flex items-end gap-2">
                    <input type="hidden" name="which" value="sms" />
                    <label className="field flex-1">Send a test to<input className="input" name="to" inputMode="tel" placeholder="03001234567" required /></label>
                    <button className="btn-ghost" type="submit">Test</button>
                  </form>
                </section>
              </div>
              <form action={saveAbsentAlerts} className="card">
                <h2 className="h2" style={{ fontSize: 24 }}>Absent alerts</h2><p className="muted mt-1 text-[15px]">The one automatic message most schools switch on first.</p>
                <label className="flex items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" name="absent_alerts" defaultChecked={alerts?.absent_alerts ?? true} className="h-6 w-6" /> Message parents when their child is marked absent</label>
                <p className="muted">When a teacher saves attendance, each absent child&apos;s parents get one message for that day. With WhatsApp or SMS connected above, it goes out as soon as the office opens Today or the fee desk; otherwise it waits in Messages sent for one tap.</p>
                <button className="btn-ghost self-start" type="submit">Save</button>
              </form>
              <div className="flex flex-wrap gap-2.5"><Link href="/accounts/messages" className="btn-ghost">Messages outbox</Link></div>
              <p className="muted">Tokens and keys are never shown again after saving. Only the principal and owner can change them; fee reminders sent by the accounts office use them too.</p>
            </>
          )}
        </div>
      </section>
    </>
  );
}
