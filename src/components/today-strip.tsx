import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { rupees, todayPK } from "@/lib/format";
import type { Me } from "@/lib/me";
import { mySections } from "@/lib/teacher";

// Today screen strip: the first thing every role sees after login.
// Max 5 things: 4 number cards, today's 3 tasks, 3 big buttons.
// Every number is real and scoped by row security to the signed-in person.

type Card = { label: string; value: string; sub: string; color: string };
type Btn = { label: string; href: string; color: string };

function Shell({ kick, title, cards, tasks, buttons }: { kick: string; title: string; cards: Card[]; tasks: string[]; buttons: Btn[] }) {
  const date = new Date(todayPK() + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div>
        <div className="text-[13px] font-black tracking-[0.12em] text-[#2563EB] uppercase">Today · {date}</div>
        <h2 className="h1 mt-0.5" style={{ fontSize: 28 }}>{title}</h2>
        <div className="muted text-[14px] font-bold">{kick}</div>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.slice(0, 4).map((c) => (
          <div key={c.label} className="rounded-[16px] border-2 border-[#e5e7eb] bg-white px-4 py-3" style={{ borderTop: `6px solid ${c.color}` }}>
            <div className="text-[12px] font-black tracking-[0.06em] text-[#64748B] uppercase">{c.label}</div>
            <div className="text-[26px] leading-tight font-black tabular-nums text-[#14213D]">{c.value}</div>
            <div className="text-[13px] font-bold text-[#64748B]">{c.sub}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <h3 className="h2">Today&apos;s 3 tasks</h3>
        <ol className="mt-1 flex flex-col gap-1 text-[16px] font-extrabold text-[#14213D]">
          {tasks.slice(0, 3).map((t, i) => (
            <li key={t} className="flex items-center gap-2.5 py-1">
              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#14213D] text-[14px] font-black text-white">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {buttons.slice(0, 3).map((b) => (
            <Link key={b.label} href={b.href} className="flex min-h-[52px] items-center justify-center rounded-[13px] px-4 text-center text-[16px] font-black text-white" style={{ background: b.color }}>
              {b.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

const dayRange = (today: string) => [`${today}T00:00:00+05:00`, `${today}T23:59:59+05:00`] as const;

async function staffNumbers() {
  const supabase = await createClient();
  const today = todayPK();
  const [from, to] = dayRange(today);
  const [sections, att, pays, owing, adm, leave] = await Promise.all([
    supabase.from("sections").select("id", { count: "exact", head: true }),
    supabase.from("attendance_by_section_day").select("section_id, present, marked").eq("date", today),
    supabase.from("payments").select("amount_paisa").gte("received_at", from).lte("received_at", to),
    supabase.from("family_balances").select("balance_paisa").gt("balance_paisa", 0).limit(20000),
    supabase.from("admissions").select("id", { count: "exact", head: true }).gte("created_at", from).lte("created_at", to),
    supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const rows = att.data ?? [];
  const marked = rows.reduce((t, r) => t + Number(r.marked), 0);
  const present = rows.reduce((t, r) => t + Number(r.present), 0);
  return {
    sectionsTotal: sections.count ?? 0,
    sectionsSubmitted: rows.filter((r) => Number(r.marked) > 0).length,
    present,
    absent: Math.max(0, marked - present),
    marked,
    feeToday: (pays.data ?? []).reduce((t, p) => t + Number(p.amount_paisa), 0),
    pendingFamilies: (owing.data ?? []).length,
    pendingAmount: (owing.data ?? []).reduce((t, r) => t + Number(r.balance_paisa), 0),
    admissionsToday: adm.count ?? 0,
    leavePending: leave.count ?? 0,
  };
}

export async function TodayStrip({ me }: { me: Me }) {
  const today = todayPK();

  if (me.role === "principal" || me.role === "accountant" || me.role === "owner") {
    const n = await staffNumbers();
    const supabase = await createClient();
    const campuses = me.role === "owner"
      ? (await supabase.from("campuses").select("id", { count: "exact", head: true })).count ?? 0
      : 1;
    const attValue = n.marked ? `${n.sectionsSubmitted} / ${n.sectionsTotal}` : "Not yet";
    const attSub = n.marked ? `sections submitted · ${n.present.toLocaleString("en-IN")} present · ${n.absent.toLocaleString("en-IN")} absent` : "no section submitted yet today";
    if (me.role === "principal") {
      return (
        <Shell
          kick={`${me.campus_name} · report and approvals only, no marking`}
          title="Principal Today"
          cards={[
            { label: "Attendance", value: attValue, sub: attSub, color: "#16A34A" },
            { label: "Fee today", value: rupees(n.feeToday), sub: `${n.pendingFamilies} families still pending`, color: "#F59E0B" },
            { label: "New admissions", value: String(n.admissionsToday), sub: "today", color: "#2563EB" },
            { label: "Approvals", value: String(n.leavePending), sub: "leave requests waiting", color: "#DC2626" },
          ]}
          tasks={[
            n.marked ? "Attendance report check karo" : "Attendance abhi submit nahi hui, Admin se confirm karo",
            `Fee pending list dekho (${n.pendingFamilies} families, ${rupees(n.pendingAmount)})`,
            n.leavePending ? `${n.leavePending} leave approvals do` : "Approvals clear hain",
          ]}
          buttons={[
            { label: "Attendance Report", href: "/principal/attendance", color: "#16A34A" },
            { label: "Fee Pending", href: "/accounts/reports", color: "#F59E0B" },
            { label: "Approvals", href: "/principal/approvals", color: "#DB2777" },
          ]}
        />
      );
    }
    if (me.role === "accountant") {
      return (
        <Shell
          kick={`${me.campus_name} · coordinator attendance and fee desk`}
          title="Admin Today"
          cards={[
            { label: "Attendance", value: attValue, sub: attSub, color: "#16A34A" },
            { label: "Fee today", value: rupees(n.feeToday), sub: "collected today", color: "#F59E0B" },
            { label: "Fee pending", value: String(n.pendingFamilies), sub: `${rupees(n.pendingAmount)} still due`, color: "#DC2626" },
            { label: "New admissions", value: String(n.admissionsToday), sub: "today", color: "#2563EB" },
          ]}
          tasks={[
            "Attendance sheets match karke submit karo",
            "Fee submit karo, pending list check karo",
            "Naye admissions aur documents complete karo",
          ]}
          buttons={[
            { label: "Submit Attendance", href: "/accounts/attendance", color: "#16A34A" },
            { label: "Submit Fee", href: "/accounts", color: "#F59E0B" },
            { label: "New Admission", href: "/principal/admissions", color: "#2563EB" },
          ]}
        />
      );
    }
    return (
      <Shell
        kick={`${campuses} campuses · all campuses today`}
        title="Director Today"
        cards={[
          { label: "Attendance", value: attValue, sub: attSub, color: "#16A34A" },
          { label: "Fee today", value: rupees(n.feeToday), sub: "all campuses", color: "#F59E0B" },
          { label: "New admissions", value: String(n.admissionsToday), sub: "today, all campuses", color: "#2563EB" },
          { label: "Fee pending", value: String(n.pendingFamilies), sub: `${rupees(n.pendingAmount)} still due`, color: "#DC2626" },
        ]}
        tasks={[
          n.marked ? "Saare campuses ki attendance report dekho" : "Attendance abhi submit nahi hui",
          `Fee pending follow-up (${n.pendingFamilies} families)`,
          n.leavePending ? `${n.leavePending} leave approvals pending` : "Approvals clear hain",
        ]}
        buttons={[
          { label: "Attendance Report", href: "/principal/attendance", color: "#16A34A" },
          { label: "Fee Report", href: "/owner/revenue", color: "#F59E0B" },
          { label: "Approvals", href: "/owner/approvals", color: "#DB2777" },
        ]}
      />
    );
  }

  if (me.role === "teacher") {
    const supabase = await createClient();
    const sections = await mySections(me.id);
    const ids = sections.map((s) => s.id);
    const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
    const [hw, att, slots] = await Promise.all([
      ids.length
        ? supabase.from("homework").select("id", { count: "exact", head: true }).in("section_id", ids).gte("due_on", today).lte("due_on", tomorrow)
        : Promise.resolve({ count: 0 }),
      ids.length
        ? supabase.from("attendance_by_section_day").select("section_id, present, marked").eq("date", today).in("section_id", ids)
        : Promise.resolve({ data: [] as { section_id: string; present: number; marked: number }[] }),
      supabase.from("timetable_slots").select("id", { count: "exact", head: true }).eq("teacher_id", me.id),
    ]);
    const submitted = (att.data ?? []).filter((r) => Number(r.marked) > 0).length;
    return (
      <Shell
        kick={sections.length ? `My classes: ${sections.slice(0, 3).map((s) => s.label).join(", ")}${sections.length > 3 ? ` +${sections.length - 3}` : ""}` : "No class assigned yet"}
        title="Teacher Today"
        cards={[
          { label: "My sections", value: String(sections.length), sub: `${submitted} attendance submitted today`, color: "#7C3AED" },
          { label: "Homework due", value: String(hw.count ?? 0), sub: "today and tomorrow", color: "#DB2777" },
          { label: "My periods", value: String(slots.count ?? 0), sub: "in the weekly timetable", color: "#0891B2" },
          { label: "Campus", value: me.campus_name || "—", sub: "signed-in campus", color: "#2563EB" },
        ]}
        tasks={["Aaj ka homework do", "Marks pending hain to complete karo", "Apna timetable dekho"]}
        buttons={[
          { label: "Give Homework", href: "/teacher/homework", color: "#DB2777" },
          { label: "Enter Marks", href: "/teacher/marks", color: "#7C3AED" },
          { label: "My Timetable", href: "/teacher/timetable", color: "#0891B2" },
        ]}
      />
    );
  }

  // Parent and student: homework, attendance, fee due, latest notice.
  const supabase = await createClient();
  const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
  const kidsQuery = me.role === "student"
    ? supabase.from("students").select("id, full_name, section_id").eq("profile_id", me.id)
    : supabase.from("students").select("id, full_name, section_id").eq("status", "enrolled").order("full_name");
  const [{ data: kids }, { data: balances }, { data: notice }] = await Promise.all([
    kidsQuery,
    supabase.from("family_balances").select("balance_paisa"),
    supabase.from("notices").select("title").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const list = kids ?? [];
  const sectionIds = [...new Set(list.map((k) => k.section_id).filter(Boolean))] as string[];
  const kidIds = list.map((k) => k.id);
  const [hw, att] = await Promise.all([
    sectionIds.length
      ? supabase.from("homework").select("id", { count: "exact", head: true }).in("section_id", sectionIds).gte("due_on", today).lte("due_on", tomorrow)
      : Promise.resolve({ count: 0 }),
    kidIds.length
      ? supabase.from("attendance").select("student_id, status").eq("date", today).in("student_id", kidIds)
      : Promise.resolve({ data: [] as { student_id: string; status: string }[] }),
  ]);
  const due = (balances ?? []).reduce((t, b) => t + Number(b.balance_paisa), 0);
  const attText = (att.data ?? []).length
    ? (att.data ?? []).map((a) => a.status).join(", ")
    : "Not marked yet";
  const isParent = me.role === "parent";
  return (
    <Shell
      kick={list.length ? list.map((k) => k.full_name).join(", ") : "No student linked yet"}
      title={isParent ? "My Child Today" : "My Today"}
      cards={[
        { label: "Homework", value: String(hw.count ?? 0), sub: "due today and tomorrow", color: "#DB2777" },
        { label: "Attendance today", value: attText, sub: "from the class register", color: "#16A34A" },
        { label: "Fee due", value: rupees(Math.max(0, due)), sub: due > 0 ? "please pay at the office" : "nothing due", color: "#F59E0B" },
        { label: "Latest notice", value: notice?.title ?? "No notice", sub: "from the school", color: "#2563EB" },
      ]}
      tasks={[
        (hw.count ?? 0) > 0 ? "Aaj ka homework complete karo" : "Aaj homework nahi hai",
        due > 0 ? `Fee due hai: ${rupees(due)}` : "Fee clear hai",
        notice?.title ? `Notice parho: ${notice.title}` : "Koi naya notice nahi",
      ]}
      buttons={isParent
        ? [
            { label: "Homework & Timetable", href: "/parent/timetable", color: "#DB2777" },
            { label: "Fee", href: "/parent/fees", color: "#F59E0B" },
            { label: "Progress", href: "/parent/progress", color: "#2563EB" },
          ]
        : [
            { label: "My Timetable", href: "/student/timetable", color: "#0891B2" },
            { label: "My Exams", href: "/student/exams", color: "#7C3AED" },
            { label: "My Progress", href: "/student/progress", color: "#2563EB" },
          ]}
    />
  );
}
