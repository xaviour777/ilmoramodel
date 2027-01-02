import { OWNER_GROUPS, OWNER_TABS } from "@/components/owner-nav";
import { PushToggle } from "@/components/push-toggle";
import { UrduSwitch } from "@/components/urdu-switch";
import { getMe, type Role } from "@/lib/me";
import { Nav, type NavItem } from "@/components/nav";
import { signOut } from "@/app/login/actions";
import { Avatar } from "@/components/avatar";
import Link from "next/link";
import { PrincipalSidebar, PrincipalBottomBar } from "@/components/principal-nav";
import { createClient } from "@/lib/supabase/server";
import { todayPK } from "@/lib/format";
import { getSchoolBranding } from "@/lib/branding";
import { PlatformBanner } from "@/components/platform-banner";
import { Guide } from "@/components/guide";
import { Pointer } from "@/components/pointer";
import { Suspense } from "react";
import { moduleOn } from "@/lib/modules";
import { aiStatus } from "@/lib/ai";
import { PRINCIPAL_GROUPS } from "@/components/principal-groups";
import { cookies } from "next/headers";
import { switchMode } from "./mode-actions";
import { CampusSwitch } from "@/components/campus-switch";

const STAFF: Role[] = ["principal", "owner", "accountant", "teacher"];

const NAV: Record<Role, NavItem[]> = {
  principal: [
    { href: "/principal", label: "Today", icon: "home" },
    { href: "/principal/classes", label: "Classes", icon: "classes", also: ["/principal/students"] },
    { href: "/principal/exams", label: "Examination", icon: "star" },
    { href: "/principal/staff", label: "Staff & leave", icon: "people" },
    { href: "/principal/admissions", label: "Admissions", icon: "door" },
    { href: "/feedback", label: "Suggestions", icon: "chat" },
    { href: "/principal/approvals", label: "Ask the owner", icon: "coin" },
    { href: "/principal/notices", label: "Notices", icon: "bell" },
    { href: "/accounts", label: "Fees", icon: "coin", also: ["/accounts/setup"] },
    { href: "/accounts/messages", label: "Messages", icon: "chat", also: ["/whatsapp"] },
    { href: "/settings", label: "Settings", icon: "gear", also: ["/profile", "/principal/ai"] },
  ],
  owner: [],
  driver: [{ href: "/driver", label: "Trip board", icon: "home" }],
  accountant: [
    { href: "/accounts", label: "Fee desk", icon: "coin", also: ["/accounts/setup", "/principal/staff/salaries"] },
    { href: "/accounts/bulk-entry", label: "Bulk fee entry", icon: "coin" },
    { href: "/accounts/attendance", label: "Attendance entry", icon: "check" },
    { href: "/accounts/messages", label: "Messages", icon: "chat", also: ["/whatsapp"] },
    { href: "/principal/admissions", label: "Admissions", icon: "door" },
    { href: "/principal/reports", label: "Reports", icon: "star" },
  ],
  teacher: [
    // first four are the phone's bottom bar; the rest sit under "More"
    { href: "/teacher", label: "Attendance", icon: "check", also: ["/teacher/scan"] , color: "#2563EB" },
    { href: "/teacher/class/students", label: "Students", icon: "people", also: ["/teacher/class"] , color: "#0284C7" },
    { href: "/principal/homework", label: "Homework & Syllabus", icon: "book", also: ["/teacher/homework"] , color: "#16A34A" },
    { href: "/teacher/marks", label: "Marks", icon: "star" , color: "#F97316" },
    { href: "/teacher/coordinator", label: "My classes (coordinator)", icon: "people" , color: "#7C3AED" },
    { href: "/teacher/plans", label: "Lesson plans", icon: "book", also: ["/teacher/diary"] , color: "#7C3AED" },
    { href: "/teacher/paper-check", label: "AI paper checking", icon: "pencil", also: ["/teacher/tutor-report"] , color: "#DB2777" },
    { href: "/teacher/timetable", label: "My timetable", icon: "clock" , color: "#0F766E" },
    { href: "/teacher/leave", label: "Leave & pay", icon: "clock" , color: "#DB2777" },
    { href: "/teacher/requests", label: "Parents' requests", icon: "people" , color: "#0F766E" },
    { href: "/feedback", label: "Suggestions", icon: "chat" , color: "#475569" },
  ],
  parent: [
    { href: "/parent", label: "My Child Today", icon: "home", also: ["/parent/details", "/parent/passport"] },
    { href: "/parent/tutor", label: "Homework tutor", icon: "chat" },
    { href: "/parent/progress", label: "Progress & practice", icon: "star" },
    { href: "/parent/timetable", label: "Timetable & date sheet", icon: "clock" },
    { href: "/parent/exams", label: "Exams & report card", icon: "star" },
    { href: "/parent/board", label: "Board exam prep", icon: "book" },
    { href: "/parent/requests", label: "Leave & meetings", icon: "clock" },
    { href: "/parent/bus", label: "School van", icon: "door" },
    { href: "/feedback", label: "Complaints & ideas", icon: "chat" },
  ],
  student: [
    { href: "/student", label: "My Learning Space", icon: "home", also: ["/student/passport"] },
    { href: "/student/tutor", label: "Homework tutor", icon: "chat" },
    { href: "/student/progress", label: "My progress", icon: "star" },
    { href: "/student/timetable", label: "My timetable", icon: "clock" },
    { href: "/student/exams", label: "My exams", icon: "star" },
    { href: "/student/board", label: "Board exam prep", icon: "book" },
    { href: "/feedback", label: "Suggestions", icon: "chat" },
  ],
};
NAV.owner = NAV.principal;

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner", principal: "Principal", accountant: "Admin",
  teacher: "Teaching Staff", parent: "Parent", student: "Student", driver: "Driver",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (me.role === "principal" || me.role === "owner") return <PrincipalShell me={me}>{children}</PrincipalShell>;
  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-6 p-4 lg:flex-row lg:items-start lg:p-6">
      <aside className={`flex flex-col gap-2 lg:sticky lg:top-6 lg:shrink-0 ${me.role === "teacher" ? "lg:w-72" : "lg:w-56"}`}>
        <div className="flex items-center justify-between lg:block">
          <SchoolMark />
          <div className="flex items-center gap-1 lg:hidden">
            <Link href="/profile" aria-label="My profile" className="p-1"><Avatar name={me.full_name} url={me.avatar_url} size={36} /></Link>
            <form action={signOut}><button className="muted px-3 py-2 underline" type="submit">Sign out</button></form>
          </div>
        </div>
        <Nav bar={me.role === "teacher"} items={await navFor(me.role, me.id)} />
        <div className="flex flex-wrap items-center gap-2 px-3">{(me.role === "parent" || me.role === "student") && <UrduSwitch urduFirst={me.role === "parent"} />}<PushToggle /></div>
        <div className="mt-4 hidden border-t-2 px-3 pt-3 text-[13px] font-bold lg:block" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
          <Link href="/profile" className="flex items-center gap-2.5 hover:underline">
            <Avatar name={me.full_name} url={me.avatar_url} size={40} />
            <span>{me.full_name}<br />{ROLE_LABEL[me.role]} · {me.campus_name}</span>
          </Link>
          <div className="mt-2 flex gap-3"><Link href="/profile" className="underline">My profile</Link><form action={signOut}><button className="underline" type="submit">Sign out</button></form></div>
        </div>
      </aside>
      <main className={`flex min-w-0 flex-1 flex-col gap-5 ${me.role === "teacher" ? "pb-24 lg:pb-0" : ""}`}>{STAFF.includes(me.role) && <PlatformBanner />}{children}</main>
      {me.role !== "driver" && <Guide role={me.role} />}
      <Suspense fallback={null}><Pointer /></Suspense>
    </div>
  );
}

// Pages a module or setting has switched off are left out of the menu.
async function navFor(role: Role, meId?: string) {
  let items = NAV[role];
  // "My classes" only for a teacher the principal made coordinator of some classes
  if (role === "teacher") {
    const { count } = await (await createClient()).from("class_coordinators").select("class_id", { count: "exact", head: true }).eq("profile_id", meId ?? "");
    if (!count) items = items.filter((i) => i.href !== "/teacher/coordinator");
  }
  if (!(await moduleOn("board"))) items = items.filter((i) => !i.href.endsWith("/board"));
  // AI paper checking only once the school has turned AI on (Settings → AI)
  if (role === "teacher" && !(await aiStatus(await createClient()))?.ready) items = items.filter((i) => i.href !== "/teacher/paper-check");
  return items;
}

async function PrincipalShell({ me, children }: { me: Awaited<ReturnType<typeof getMe>>; children: React.ReactNode }) {
  const supabase = await createClient();
  const today = todayPK();
  const [year, campus, sections, sectionToday, leave, admissions, owing] = await Promise.all([
    supabase.from("academic_sessions").select("name").eq("is_current", true).maybeSingle(),
    supabase.from("campuses").select("name, schools(name)").eq("id", me.campus_id).maybeSingle(),
    supabase.from("sections").select("id", { count: "exact", head: true }),
    supabase.from("attendance_by_section_day").select("section_id, marked").eq("date", today),
    supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("admissions").select("id", { count: "exact", head: true }).in("status", ["inquiry", "test", "offered"]),
    supabase.from("family_balances").select("family_id", { count: "exact", head: true }).gt("balance_paisa", 0),
  ]);
  const markedSections = (sectionToday.data ?? []).filter((s) => s.marked > 0).length;
  // only count unmarked sections once the school day has started (someone has marked)
  const unmarked = markedSections > 0 ? Math.max(0, (sections.count ?? 0) - markedSections) : 0;
  const badges: Record<string, number> = { att: unmarked, staff: leave.count ?? 0, adm: admissions.count ?? 0, fees: owing.count ?? 0 };
  // owner who is also the principal: header button switches between Principal and Director mode
  const director = me.combined && (await cookies()).get("prinqo_mode")?.value === "director";
  const owner = me.role === "owner" || director;
  if (owner) badges["o-approvals"] = (await supabase.from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending")).count ?? 0;
  // director menu ids for the same real counts (badges were dead on id mismatch)
  badges["o-admissions"] = badges.adm; badges["o-revenue"] = badges.fees; badges["o-fee"] = badges.fees; badges["o-attendance"] = badges.att; badges["o-people"] = badges.staff;
  // "Ask the owner" only where the owner is someone other than the principal
  const { data: hasOwner, error: ownerErr } = owner ? { data: true, error: null } : await supabase.rpc("school_has_owner");
  const groups = director ? OWNER_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== "o-campus") }))
    : owner ? OWNER_GROUPS : hasOwner || ownerErr ? PRINCIPAL_GROUPS
    : PRINCIPAL_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== "ask") }));
  const campusList = me.combined ? ((await supabase.from("campuses").select("id, name").eq("school_id", me.school_id ?? "").order("name")).data ?? []) : [];
  const brand = await getSchoolBranding();
  const schoolName = brand?.name || (campus.data?.schools as unknown as { name: string } | null)?.name || me.campus_name || "Prinqo AI";
  const initials = me.full_name.replace(/^(dr|mr|mrs|ms|miss)\.?\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  return (
    <div className="ilm min-h-screen">
      <div className="hidden lg:block">
        <PrincipalSidebar groups={groups} badges={badges} school={schoolName} logo={brand?.logo_url} campus={me.campus_name} year={year.data?.name} name={me.full_name} role={director ? "Director" : me.combined ? "Principal and director" : ROLE_LABEL[me.role]} initials={initials} variant={owner ? "director" : "principal"} />
      </div>
      {/* phone header */}
      <header className="sticky top-0 z-30 flex items-center gap-2.5 border-b-2 border-[#e5e7eb] bg-white px-4 pt-4 pb-2.5 lg:hidden">
        {brand?.logo_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={brand.logo_url} alt="" className="h-10 w-10 flex-none rounded-xl object-contain" />
          : <div className="flex h-10 w-10 flex-none items-center justify-center rounded-xl text-xl font-black text-white" style={{ background: "var(--brand, #16a34a)", boxShadow: "0 3px 0 var(--brand-lip, #15803d)" }}>{schoolName[0].toUpperCase()}</div>}
        <div className="min-w-0 flex-1"><div className="truncate text-[17px] font-black">{schoolName}</div>
          <div className="truncate text-[12px] font-bold text-[#6b7280]">{me.campus_name}{year.data?.name ? ` · ${year.data.name}` : ""}</div></div>
        {me.combined && <CampusSwitch campuses={campusList} current={me.campus_id} />}
        {me.combined && (
            <form action={switchMode}><input type="hidden" name="to" value={director ? "principal" : "director"} />
              <button type="submit" className="cursor-pointer rounded-full border-2 border-[#0369a1] px-2.5 py-1 text-[12px] font-extrabold text-[#0369a1] hover:bg-[#e0f2fe]">{director ? "Principal" : "Director"}</button></form>
          )}
        <Link href="/profile" aria-label="My profile"><Avatar name={me.full_name} url={me.avatar_url} size={36} /></Link>
        <form action={signOut}><button type="submit" className="text-[12px] font-extrabold text-[#0369a1] underline">Sign out</button></form>
      </header>
      <div className="lg:pl-[302px]">
        <div className="hidden justify-end gap-3 px-7 pt-4 text-[13px] font-extrabold lg:flex">
          {me.combined && <CampusSwitch campuses={campusList} current={me.campus_id} />}
          {me.combined && (
            <form action={switchMode}><input type="hidden" name="to" value={director ? "principal" : "director"} />
              <button type="submit" className="cursor-pointer rounded-full border-2 border-[#0369a1] px-3 py-1 text-[12px] font-extrabold text-[#0369a1] hover:bg-[#e0f2fe]">{director ? "Switch to Principal mode" : "Switch to Director mode"}</button></form>
          )}
          <PushToggle />
          <Link href="/profile" className="text-[#0369a1] hover:underline">My profile</Link>
          <form action={signOut}><button type="submit" className="cursor-pointer text-[#0369a1] hover:underline">Sign out</button></form>
        </div>
        <main className="mx-auto flex w-full max-w-[1220px] min-w-0 flex-col gap-5 px-4 pt-4 pb-28 lg:px-7 lg:pt-2 lg:pb-12"><PlatformBanner />{children}</main>
      </div>
      <PrincipalBottomBar badges={badges} groups={groups} tabs={owner ? OWNER_TABS : undefined} />
      <Guide role={me.role} />
      <Suspense fallback={null}><Pointer /></Suspense>
    </div>
  );
}

// School name (and logo, when the school has one) at the top of the teacher, parent and student menu.
async function SchoolMark() {
  const brand = await getSchoolBranding();
  return (
    <div className="flex items-center gap-2.5 px-3 pb-2 lg:pb-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {brand?.logo_url && <img src={brand.logo_url} alt="" className="h-11 w-11 flex-none rounded-xl object-contain" />}
      <div className={`${brand?.logo_url ? "text-xl leading-tight" : "text-3xl"} font-black tracking-tight`} style={{ color: "var(--green)" }}>{brand?.name ?? "Prinqo AI"}</div>
    </div>
  );
}
