"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/me";
import { mobilePK } from "@/lib/messages";
import { todayPK } from "@/lib/format";
const str=(f:FormData,k:string)=>String(f.get(k)??"").trim();
const path=(f:FormData)=>`/accounts/attendance?date=${str(f,"date")||todayPK()}&section=${str(f,"section_id")}`;
const back=(f:FormData,e?:string,ok?:string):never=>{const p=path(f); if(e)redirect(`${p}&error=${encodeURIComponent(e)}`); revalidatePath("/accounts/attendance"); revalidatePath("/principal/attendance"); redirect(`${p}${ok?`&saved=${ok}`:""}`);};
export async function submitAttendance(f:FormData){
 const me=await requireRole("accountant","owner"); const supabase=await createClient();
 const sectionId=str(f,"section_id"),date=str(f,"date");
 if(!sectionId||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>todayPK())back(f,"Choose section and today or past date.");
 const ids=f.getAll("student_id").map(String).filter(Boolean);
 const rows=ids.map(id=>({campus_id:me.campus_id,section_id:sectionId,student_id:id,date,status:["absent","leave","late"].includes(str(f,"status_"+id))?str(f,"status_"+id):"present",marked_by:me.id,marked_at:new Date().toISOString()}));
 const {error}=rows.length?await supabase.from("attendance").upsert(rows,{onConflict:"student_id,date"}):{error:null};
 back(f,error?.message,"submitted");
}
export async function addMissingStudent(f:FormData){
 const me=await requireRole("accountant","owner"); const supabase=await createClient();
 const name=str(f,"full_name"),phone=str(f,"phone");
 if(!name)back(f,"Write student name.");
 if(phone&&!mobilePK(phone))back(f,"Write parent WhatsApp like 03001234567.");
 let famId="";
 if(phone){let {data:fam}=await supabase.from("families").select("id").eq("phone",phone).maybeSingle();
  if(!fam){const r=await supabase.from("families").insert({campus_id:me.campus_id,name:`${str(f,"guardian_name")||name} family`,phone}).select("id").single(); if(r.error)back(f,r.error.message); fam=r.data;}
  famId=fam!.id;
 }else{const r=await supabase.from("families").insert({campus_id:me.campus_id,name:`${str(f,"guardian_name")||name} family`}).select("id").single(); if(r.error)back(f,r.error.message); famId=r.data!.id;}
 const {error}=await supabase.from("students").insert({campus_id:me.campus_id,family_id:famId,section_id:str(f,"section_id"),full_name:name,father_name:str(f,"guardian_name")||null});
 back(f,error?.message,"student-added");
}
export async function addParentWhatsApp(f:FormData){
 await requireRole("accountant","owner"); const supabase=await createClient();
 const phone=str(f,"phone"); if(!mobilePK(phone))back(f,"Write parent WhatsApp like 03001234567.");
 const {error}=await supabase.from("families").update({phone,reminder_phone:phone}).eq("id",str(f,"family_id"));
 back(f,error?.message,"whatsapp-added");
}
