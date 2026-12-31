import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { todayPK, shortDate } from "@/lib/format";
import { mobilePK } from "@/lib/messages";
import { submitAttendance, addMissingStudent, addParentWhatsApp } from "./actions";
export const dynamic="force-dynamic";
export default async function AdminAttendance({searchParams}:{searchParams:Promise<{date?:string;section?:string;saved?:string;error?:string}>}){
 await requireRole("accountant","owner"); const sp=await searchParams; const supabase=await createClient();
 const date=/^\d{4}-\d{2}-\d{2}$/.test(sp.date??"")?sp.date!:todayPK();
 const [{data:classes},{data:sections},{data:att},{data:students}]=await Promise.all([
  supabase.from("classes").select("id,name,sort").order("sort").order("name"),
  supabase.from("sections").select("id,name,class_id"),
  supabase.from("attendance").select("student_id,section_id,status").eq("date",date),
  supabase.from("students").select("id,full_name,father_name,roll_no,admission_no,section_id,family_id").eq("status","enrolled").order("roll_no").order("full_name"),
 ]);
 const cls=classes??[], secs=(sections??[]).sort((a,b)=>a.name.localeCompare(b.name)), kids=students??[], marks=att??[];
 const chosen=secs.find(s=>s.id===sp.section)??secs[0];
 const className=(id:string)=>cls.find(c=>c.id===id)?.name??"";
 const secKids=chosen?kids.filter(k=>k.section_id===chosen.id):[];
 const markOf=new Map(marks.map(m=>[m.student_id,m.status]));
 const famIds=[...new Set(secKids.map(k=>k.family_id))];
 const {data:fams}=famIds.length?await supabase.from("families").select("id,phone,reminder_phone").in("id",famIds):{data:[]};
 const phoneOf=new Map((fams??[]).map(f=>[f.id,mobilePK(f.reminder_phone??f.phone)]));
 return <div className="flex flex-col gap-4">
  <div><div className="text-[13px] font-black text-[#16A34A]">ADMIN · ATTENDANCE ENTRY</div><h1 className="h1">Enter attendance</h1><p className="text-[16px] font-black">Attendance date: {new Date(date+"T00:00:00Z").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</p><p className="muted">Coordinator sheets match karo, class/section attendance submit karo. Principal ko report khud dikhegi.</p></div>
  {sp.error&&<div className="notice-err">{sp.error}</div>}{sp.saved&&<div className="notice-ok">Saved. Principal report updated.</div>}
  <form method="get" className="card flex flex-wrap items-end gap-2"><label className="field">Date<input type="date" name="date" defaultValue={date} className="input font-bold"/></label><button className="btn">Show</button></form>
  <div className="flex flex-wrap gap-2"><a className="btn" style={{background:"#2563EB"}} target="_blank" rel="noreferrer" href={`/print/attendance-sheet?section=${chosen?.id??""}&month=${date.slice(5,7)}&year=${date.slice(0,4)}`}>Print this section</a><a className="btn" style={{background:"#7C3AED"}} target="_blank" rel="noreferrer" href={`/print/attendance-sheet?class=${chosen?.class_id??""}&month=${date.slice(5,7)}&year=${date.slice(0,4)}`}>Print this class</a><a className="btn" style={{background:"#DB2777"}} target="_blank" rel="noreferrer" href={`/print/attendance-sheet?all=1&month=${date.slice(5,7)}&year=${date.slice(0,4)}`}>Print all classes</a></div>
  <section className="card"><h2 className="h2">Sections · {shortDate(date)}</h2><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
   {secs.map(s=>{const sk=kids.filter(k=>k.section_id===s.id);const sm=marks.filter(m=>m.section_id===s.id);const present=sm.filter(m=>m.status==="present"||m.status==="late").length;const absent=sm.filter(m=>m.status==="absent").length;const submitted=sk.length>0&&sm.length>=sk.length;
    return <Link key={s.id} href={`/accounts/attendance?date=${date}&section=${s.id}`} className="rounded-2xl border-2 p-3" style={{borderColor:chosen?.id===s.id?"#16A34A":"#E5E7EB"}}><b>{className(s.class_id)}-{s.name}</b><div className="text-[13px]">Strength {sk.length} · Present {present} · Absent {absent}</div><b style={{color:submitted?"#16A34A":"#DC2626"}}>{submitted?"Submitted":"Not submitted"}</b></Link>;})}
  </div></section>
  {chosen&&<><section className="card"><h2 className="h2">{className(chosen.class_id)}-{chosen.name} · {shortDate(date)}</h2>
   <form action={submitAttendance}><input type="hidden" name="section_id" value={chosen.id}/><input type="hidden" name="date" value={date}/>
   {secKids.map(k=><div key={k.id} className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] py-2"><span className="w-10 font-bold">{k.roll_no??"—"}</span><span className="w-24 text-[13px]">{k.admission_no??"—"}</span><b className="min-w-[140px] flex-1">{k.full_name}</b><span className="text-[13px]">{k.father_name??""}</span><input type="hidden" name="student_id" value={k.id}/><select name={`status_${k.id}`} defaultValue={markOf.get(k.id)??"present"} className="input w-auto font-bold"><option value="present">P · Present</option><option value="absent">A · Absent</option><option value="leave">L · Leave</option><option value="late">Late</option></select></div>)}
   {secKids.length>0&&<button className="btn mt-3" style={{background:"#16A34A"}}>Submit attendance</button>}</form></section>
   <section className="card"><h2 className="h2">Missing student / WhatsApp</h2>
    <form action={addMissingStudent} className="mt-3 grid gap-2 sm:grid-cols-4"><input type="hidden" name="section_id" value={chosen.id}/><input type="hidden" name="date" value={date}/><input name="full_name" placeholder="New student name" className="input"/><input name="guardian_name" placeholder="Father name" className="input"/><input name="phone" placeholder="Parent WhatsApp" className="input"/><button className="btn">Add student</button></form>
    {secKids.filter(k=>!phoneOf.get(k.family_id)).map(k=><form key={k.id} action={addParentWhatsApp} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="section_id" value={chosen.id}/><input type="hidden" name="date" value={date}/><input type="hidden" name="family_id" value={k.family_id}/><b className="min-w-[160px]">{k.full_name}</b><span className="text-[13px] text-[#DC2626]">No WhatsApp</span><input name="phone" placeholder="03001234567" className="input w-auto"/><button className="btn-ghost">Add WhatsApp</button></form>)}
   </section></>}
 </div>;
}
