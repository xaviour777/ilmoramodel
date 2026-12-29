import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { shortDate, time } from "@/lib/format";
import { moduleOn } from "@/lib/modules";
import { band, KIND_ICON, practiceToday, say, trendSentence, type Kid } from "@/lib/learning";
import { kidToday, milestones } from "@/lib/kid-today";
import { HomeworkSubmit } from "./homework-submit";
import { Celebrate } from "./celebrate";
import { SuggestionList } from "./suggestion-list";

const TONE: Record<string, string> = { green: "var(--green)", blue: "var(--blue)", orange: "var(--orange)", red: "var(--red)" };

// My Learning Space: the student's own day, progress and journey. No rankings, no streaks.
export async function LearningSpace({ kid, ur }: { kid: Kid; ur: boolean }) {
  const t = say(ur);
  const supabase = await createClient();
  const passport = await moduleOn("passport");
  const d = await kidToday(supabase, kid);
  const tips = await practiceToday(supabase, kid, d.subjects, ur, "/student/progress#practice");
  const ach = d.items.filter((i) => i.status === "approved" && ["achievement", "certificate", "milestone", "skill"].includes(i.kind)).slice(0, 4);
  const projects = d.items.filter((i) => i.kind === "project" || i.kind === "creative").slice(0, 3);
  const goals = d.goals.filter((g) => g.status === "active").slice(0, 3);
  const done = d.hw.filter((h) => h.handedIn).length;

  // Prinqo AI V2 top layer: Aaj ke 3 kaam + Meri parhai, derived only from data above.
  const hwLeft = d.hw.length - done;
  const nextTest = d.upcoming[0];
  const subjectBars = d.subjects.slice().sort((a, b) => b.latest - a.latest);
  const weakest = subjectBars.at(-1);
  const kaam: { title: string; detail: string; accent: string; href?: string; action?: string }[] = [
    {
      title: d.hw.length === 0
        ? t("Aaj homework nahi hai", "آج ہوم ورک نہیں ہے")
        : hwLeft > 0
          ? t(`${hwLeft} homework baqi hai`, `${hwLeft} ہوم ورک باقی ہے`)
          : t("Sab homework jama kar diya, shabash!", "سب ہوم ورک جمع کر دیا، شاباش!"),
      detail: d.hw.length
        ? t(`${done}/${d.hw.length} jama ho gaya`, `${done}/${d.hw.length} جمع ہو گیا`)
        : t("Aaj aaram se parho", "آج آرام سے پڑھو"),
      accent: hwLeft > 0 ? "#e8a13a" : "#178a4c",
    },
    {
      title: d.todayMark === "present"
        ? t("Aaj tum present ho", "آج تم حاضر ہو")
        : d.todayMark === "late"
          ? t("Aaj tum late aaye", "آج تم دیر سے آئے")
          : d.todayMark === "absent"
            ? t("Aaj tum absent ho", "آج تم غیر حاضر ہو")
            : d.todayMark
              ? t("Aaj tum chhutti par ho", "آج تم چھٹی پر ہو")
              : t("Aaj ki hazri abhi nahi lagi", "آج کی حاضری ابھی نہیں لگی"),
      detail: d.periods.length
        ? t(`Aaj ${d.periods.length} periods hain, pehla ${d.periods[0].subject}`, `آج ${d.periods.length} پیریڈ ہیں، پہلا ${d.periods[0].subject}`)
        : t("Aaj koi class nahi hai", "آج کوئی کلاس نہیں ہے"),
      accent: "#8F0709",
    },
    nextTest
      ? {
          title: t(`${nextTest.subject} ka test aa raha hai`, `${nextTest.subject} کا ٹیسٹ آ رہا ہے`),
          detail: nextTest.on_date === d.today
            ? t("Test aaj hai, best of luck!", "ٹیسٹ آج ہے، بیسٹ آف لک!")
            : t(`Test ${shortDate(nextTest.on_date)} ko hai`, `ٹیسٹ ${shortDate(nextTest.on_date)} کو ہے`),
          accent: "#2AADE3",
        }
      : {
          title: t("5 minute ki practice kar lo", "5 منٹ کی مشق کر لو"),
          detail: weakest
            ? t(`${weakest.name} mein sab se zyada behtari ki gunjaish hai`, `${weakest.name} میں سب سے زیادہ بہتری کی گنجائش ہے`)
            : t("Roz thori practice, roz behtar", "روز تھوڑی مشق، روز بہتر"),
          accent: "#2AADE3",
          href: "/student/progress#practice",
          action: t("Shuru karein", "شروع کریں"),
        },
  ];

  return (
    <div className="flex flex-col gap-5" dir={ur ? "rtl" : "ltr"} lang={ur ? "ur" : "en"}>
      <Celebrate items={milestones(d, ur)} ur={ur} />

      {/* Prinqo AI V2: Aaj ke 3 kaam */}
      <section className="card">
        <h2 className="h2">{t("Aaj ke 3 kaam", "آج کے 3 کام")}</h2>
        <div className="flex flex-col gap-2">
          {kaam.map((k, i) => (
            <div key={k.title} className="flex min-h-[56px] items-center gap-3 rounded-[18px] border-2 border-[#e5e7eb] bg-white px-3 py-2" style={{ borderInlineStart: `5px solid ${k.accent}` }}>
              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[#191260] text-[14px] font-black text-white">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-black">{k.title}</span>
                <span className="muted block text-[12.5px] font-bold">{k.detail}</span>
              </span>
              {k.href && k.action && <Link href={k.href} className="flex-none rounded-full bg-[#191260] px-3 py-1.5 text-[12px] font-black text-white">{k.action}</Link>}
            </div>
          ))}
        </div>
      </section>

      {/* Prinqo AI V2: Meri parhai (real published-result subjects only) */}
      {subjectBars.length > 0 && (
        <section className="card">
          <h2 className="h2">{t("Meri parhai", "میری پڑھائی")}</h2>
          {subjectBars.map((s) => {
            const b = band(s.latest, ur);
            return (
              <div key={s.id} className="mt-2.5">
                <div className="flex items-center justify-between text-[13px] font-black">
                  <span>{s.name}</span>
                  <span style={{ color: TONE[b.tone] }}>{Math.round(s.latest * 100)}% · {b.word}</span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-[#eef1f7]">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(4, s.latest * 100)}%`, background: TONE[b.tone] }} />
                </div>
              </div>
            );
          })}
          <p className="muted mt-2 text-xs">{t("Sirf tumhare apne results. Har bachcha apni raftaar se aagay barhta hai.", "صرف تمہارے اپنے نتائج۔ ہر بچہ اپنی رفتار سے آگے بڑھتا ہے۔")}</p>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <div className="flex items-center justify-between gap-2"><h2 className="h2">{t("Today's timetable", "آج کا ٹائم ٹیبل")}</h2>
            {d.todayMark && <span className={`pill ${d.todayMark === "absent" ? "pill-red" : d.todayMark === "late" ? "pill-orange" : "pill-green"}`}>{d.todayMark === "present" ? t("Present", "حاضر") : d.todayMark === "late" ? t("Late", "دیر") : d.todayMark === "absent" ? t("Absent", "غیر حاضر") : t("Leave", "چھٹی")}</span>}</div>
          {!d.timetablePublished ? <p className="muted">{t("The school hasn't published the timetable yet.", "اسکول نے ابھی ٹائم ٹیبل جاری نہیں کیا۔")}</p>
            : d.periods.length === 0 ? <p className="muted">{t("No classes today. Enjoy your day!", "آج کوئی کلاس نہیں۔")}</p>
            : d.periods.map((c) => (
              <div key={c.sort} className="flex items-center gap-3 rounded-xl p-2 text-sm font-bold" style={{ background: "var(--page)" }}>
                <span className="w-12 tabular-nums" dir="ltr">{time(c.starts_at)}</span><span className="flex-1">{c.subject}</span><span className="muted text-xs">{c.teacher ?? ""}</span>
              </div>
            ))}
        </section>

        <section className="card">
          <div className="flex items-center justify-between gap-2"><h2 className="h2">{t("Homework checklist", "ہوم ورک کی فہرست")}</h2>
            {d.hw.length > 0 && <span className="pill pill-blue">{done}/{d.hw.length} {t("handed in", "جمع")}</span>}</div>
          {d.hw.length === 0 && <p className="muted">{t("No homework due. Nice and clear!", "کوئی ہوم ورک باقی نہیں۔")}</p>}
          {d.hw.map((h) => (
            <div key={h.id} className="row-box">
              <span className="grid h-6 w-6 flex-none place-items-center rounded-md border-2 text-sm font-black" aria-hidden
                style={h.handedIn ? { background: "var(--green)", borderColor: "var(--green)", color: "#fff" } : { borderColor: "var(--line)" }}>{h.handedIn ? "✓" : ""}</span>
              <div className="flex-1"><div className="font-extrabold" style={h.handedIn ? { textDecoration: "line-through", opacity: 0.7 } : undefined}>{h.title}</div>
                <div className="muted text-xs">{h.subject} · {h.due_on === d.today ? t("due today", "آج جمع") : `${t("due", "جمع")} ${shortDate(h.due_on)}`}{h.checked ? ` · ${t("checked", "چیک ہو گیا")}${h.marks != null ? `: ${h.marks}` : ""}` : ""}{h.remark ? ` · "${h.remark}"` : ""}</div></div>
              {!h.checked && <HomeworkSubmit homeworkId={h.id} studentId={kid.id} done={h.handedIn} />}
            </div>
          ))}
        </section>
      </div>

      <section className="card" style={{ borderColor: "#c4b5fd" }}>
        <h2 className="h2">{t("What should I practise today?", "آج میں کیا مشق کروں؟")}</h2>
        <SuggestionList tips={tips} ur={ur} empty={t("Nothing extra today. Keep handing in homework on time.", "آج کچھ اضافی نہیں۔ ہوم ورک وقت پر جمع کرتے رہیں۔")} />
        <Link href="/student/progress#practice" className="btn self-start">{t("Start a practice test", "مشقی ٹیسٹ شروع کریں")}</Link>
      </section>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section className="card">
          <h2 className="h2">{t("Upcoming tests", "آنے والے ٹیسٹ")}</h2>
          {d.upcoming.length === 0 ? <p className="muted">{t("No tests in the next few weeks.", "اگلے چند ہفتوں میں کوئی ٹیسٹ نہیں۔")}</p> : d.upcoming.slice(0, 6).map((u, i) => (
            <div key={i} className="flex items-center justify-between gap-2 rounded-xl p-2 text-sm font-bold" style={{ background: "var(--page)" }}>
              <span>{u.subject} · {u.title}</span><span className={`pill ${u.on_date === d.today ? "pill-orange" : "pill-blue"}`}>{u.on_date === d.today ? t("Today", "آج") : shortDate(u.on_date)}</span>
            </div>
          ))}
        </section>

        <section className="card">
          <h2 className="h2">{t("My progress", "میری ترقی")}</h2>
          {d.subjects.length === 0 ? <p className="muted">{t("Your progress shows here after your first published result.", "پہلا نتیجہ آنے کے بعد آپ کی ترقی یہاں نظر آئے گی۔")}</p> : (
            <>
              {d.subjects.slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
                const b = band(s.latest, ur); const tr = trendSentence(s, ur);
                return (
                  <div key={s.id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-sm font-black"><span>{s.name}</span><span style={{ color: TONE[b.tone] }}>{b.word}</span></div>
                    <div className="track"><i style={{ width: `${Math.max(4, s.latest * 100)}%`, background: TONE[b.tone] }} /></div>
                    <div className="muted text-xs">{tr.dir === "up" ? "▲ " : tr.dir === "down" ? "▼ " : ""}{tr.text}</div>
                  </div>
                );
              })}
              <p className="muted text-xs">{t("Only your own results. Every child grows at their own pace.", "صرف آپ کے اپنے نتائج۔ ہر بچہ اپنی رفتار سے آگے بڑھتا ہے۔")}</p>
            </>
          )}
          <Link href="/student/progress" className="btn-ghost self-start">{t("More about my progress", "مزید تفصیل")}</Link>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-3 xl:items-start">
        <section className="card">
          <h2 className="h2">{t("My achievements", "میری کامیابیاں")}</h2>
          {ach.length === 0 ? <p className="muted">{t("Achievements your teachers approve appear here.", "اساتذہ کی منظور شدہ کامیابیاں یہاں نظر آئیں گی۔")}</p>
            : ach.map((i) => <div key={i.id} className="flex gap-2 text-sm font-bold"><span aria-hidden>{KIND_ICON[i.kind]}</span><span className="flex-1">{i.title}<span className="muted text-xs"> · {shortDate(i.happened_on)}</span></span></div>)}
        </section>
        {passport && <>
        <section className="card">
          <h2 className="h2">{t("My projects", "میرے پروجیکٹ")}</h2>
          {projects.length === 0 ? <p className="muted">{t("Add a project you are proud of to your passport.", "کوئی پروجیکٹ جس پر آپ کو فخر ہے پاسپورٹ میں شامل کریں۔")}</p>
            : projects.map((i) => <div key={i.id} className="flex flex-wrap items-center gap-2 text-sm font-bold"><span aria-hidden>{KIND_ICON[i.kind]}</span><span className="flex-1">{i.title}</span>{i.status === "pending" && <span className="pill pill-orange">{t("Waiting", "انتظار")}</span>}</div>)}
        </section>
        <section className="card">
          <h2 className="h2">{t("Learning goals", "سیکھنے کے اہداف")}</h2>
          {goals.length === 0 ? <p className="muted">{t("Set a small goal in your passport.", "پاسپورٹ میں ایک چھوٹا ہدف رکھیں۔")}</p>
            : goals.map((g) => <div key={g.id} className="text-sm font-bold">🎯 {g.goal}{g.target_on ? <span className="muted text-xs"> · {shortDate(g.target_on)}</span> : null}</div>)}
        </section>
        </>}
      </div>
      {passport && <Link href="/student/passport" className="btn self-start">{t("Open my Model Passport", "میرا ماڈل پاسپورٹ کھولیں")}</Link>}
    </div>
  );
}
