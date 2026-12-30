import { getMe } from "@/lib/me";
import { createClient } from "@/lib/supabase/server";
import { AvatarUpload } from "@/components/avatar-upload";
import { SettingsTabs } from "@/components/settings-tabs";
import Link from "next/link";
import { rupees } from "@/lib/format";
import { PAY_MODE } from "@/lib/payroll";
import { changePassword, saveMyRecord, saveProfile } from "./actions";

const ROLE: Record<string, string> = { owner: "Owner", principal: "Principal", accountant: "Accountant", teacher: "Teacher", parent: "Parent", student: "Student" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const me = await getMe();
  const sp = await searchParams;
  const supabase = await createClient();
  const staff = ["principal", "teacher", "accountant", "owner"].includes(me.role);
  const [{ data: p }, { data: { user } }, { data: d }, { data: slips }] = await Promise.all([
    supabase.from("profiles").select("full_name, phone, avatar_url").eq("id", me.id).single(),
    supabase.auth.getUser(),
    staff ? supabase.from("staff_details").select("*").eq("profile_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
    staff ? supabase.from("salary_payments").select("id, month, net_paisa, status").eq("profile_id", me.id).order("month", { ascending: false }).limit(6) : Promise.resolve({ data: null }),
  ]);
  return (
    <>
      <div className="flex flex-wrap items-start gap-5">
        {(me.role === "principal" || me.role === "owner") && <SettingsTabs current="profile" />}
        <div className="flex min-w-0 flex-[4_1_520px] flex-col gap-5">
        <div>
          <div className="kick">My Profile</div><h1 className="h1">My profile</h1>
          <p className="muted text-base">{ROLE[me.role]} · {me.campus_name}. Your photo, password and school record, all in one place.</p>
        </div>
      {sp.error && <div className="notice-bad">{sp.error}</div>}
      {sp.saved === "details" && <div className="notice-ok">Saved.</div>}
      {sp.saved === "record" && <div className="notice-ok">Your record is saved. The principal sees it on your staff page.</div>}
      {sp.saved === "password" && <div className="notice-ok">Password changed. Use the new one next time you sign in.</div>}
      <div className="grid gap-5 2xl:grid-cols-2 2xl:items-start">
        <section className="card">
          <h2 className="h2" style={{ fontSize: 24 }}>Photo and details</h2><p className="muted mt-1 text-[15px]">This name and photo show to teachers, students and parents.</p>
          <AvatarUpload name={p?.full_name ?? me.full_name} url={p?.avatar_url ?? null} />
          <form action={saveProfile} className="flex flex-col gap-3">
            <label className="field">Full name<input className="input" name="full_name" required defaultValue={p?.full_name ?? ""} /></label>
            <label className="field">Mobile number<input className="input" name="phone" inputMode="tel" defaultValue={p?.phone ?? ""} placeholder="03001234567" /></label>
            <label className="field">Email (used to sign in)<input className="input" value={user?.email ?? ""} readOnly disabled /></label>
            <button className="btn self-start" type="submit">Save</button>
          </form>
        </section>
        <form action={changePassword} className="card" data-guide="password">
          <h2 className="h2" style={{ fontSize: 24 }}>Change password</h2><p className="muted mt-1 text-[15px]">At least 8 characters. You stay signed in here.</p>
          <label className="field">New password<input className="input" name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
          <label className="field">New password again<input className="input" name="confirm" type="password" autoComplete="new-password" minLength={8} required /></label>
          <button className="btn self-start" type="submit">Change password</button>
        </form>
        {staff && me.role !== "owner" && (
          <form action={saveMyRecord} className="card flex flex-col gap-3" data-guide="my-record">
            <h2 className="h2" style={{ fontSize: 24 }}>My school record</h2>
            <p className="muted text-sm">Fill this once. The principal sees it on your staff page.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">CNIC<input className="input" name="cnic" inputMode="numeric" defaultValue={d?.cnic ?? ""} placeholder="35202-1234567-1" /></label>
              <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" defaultValue={d?.date_of_birth ?? ""} /></label>
              <label className="field">Gender<select className="input" name="gender" defaultValue={d?.gender ?? ""}><option value="">Not set</option><option value="male">Male</option><option value="female">Female</option></select></label>
              <label className="field">Marital status<select className="input" name="marital_status" defaultValue={d?.marital_status ?? ""}><option value="">Not set</option><option value="single">Single</option><option value="married">Married</option><option value="widowed">Widowed</option></select></label>
              <label className="field">Father / husband name<input className="input" name="father_or_husband" defaultValue={d?.father_or_husband ?? ""} /></label>
              <label className="field">Emergency contact<input className="input" name="emergency_phone" inputMode="tel" defaultValue={d?.emergency_phone ?? ""} placeholder="03001234567" /></label>
              <label className="field">Joining date<input className="input" type="date" name="joining_date" defaultValue={d?.joining_date ?? ""} /></label>
              <label className="field">Highest qualification<input className="input" name="qualification" defaultValue={d?.qualification ?? ""} placeholder="M.Sc Mathematics, B.Ed" /></label>
            </div>
            <label className="field">Address<input className="input" name="address" defaultValue={d?.address ?? ""} /></label>
            <label className="field">University / board and year<input className="input" name="education" defaultValue={d?.education ?? ""} placeholder="University of the Punjab, 2016" /></label>
            <label className="field">Last school (if any)<input className="input" name="experience" defaultValue={d?.experience ?? ""} placeholder="City School, Science teacher, 2016-2020" /></label>
            <h3 className="text-[18px] font-black" style={{ color: "#16A34A" }}>Salary account</h3><p className="muted text-[14px]">Where your salary is paid. Only the office and principal see this.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">Paid by<select className="input" name="pay_mode" defaultValue={d?.pay_mode ?? "bank"}>{Object.entries(PAY_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field">Bank<input className="input" name="bank_name" defaultValue={d?.bank_name ?? ""} placeholder="Meezan Bank" /></label>
              <label className="field">Account title<input className="input" name="account_title" defaultValue={d?.account_title ?? ""} /></label>
              <label className="field">Account no / IBAN<input className="input" name="account_no" defaultValue={d?.account_no ?? ""} /></label>
              <label className="field">JazzCash / Easypaisa no<input className="input" name="wallet_no" inputMode="tel" defaultValue={d?.wallet_no ?? ""} /></label>
            </div>
            {d && <p className="muted text-sm">{d.designation ? `${d.designation} · ` : ""}Salary {rupees(Number(d.basic_salary_paisa) + Number(d.allowance_paisa))}. The office sets your salary and designation.</p>}
            <button className="btn self-start" type="submit">Save my record</button>
          </form>
        )}
        {staff && (slips ?? []).length > 0 && (
          <section className="card">
            <h2 className="h2" style={{ fontSize: 24 }}>My payslips</h2>
            {(slips ?? []).map((s) => (
              <div key={s.id} className="flex justify-between gap-2 text-sm font-bold">
                <span>{new Date(s.month + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</span>
                <span className="flex gap-2">{rupees(Number(s.net_paisa))} · {s.status === "paid" ? "paid" : "due"} · <Link href={`/print/payslip/${s.id}`} target="_blank" className="underline">payslip</Link></span>
              </div>
            ))}
          </section>
        )}
      </div>
      </div>
    </div>
    </>
  );
}
