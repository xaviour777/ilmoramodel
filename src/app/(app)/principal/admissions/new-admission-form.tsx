"use client";

import { useMemo, useState } from "react";
import { PhotoField } from "@/components/photo-field";
import { newAdmission } from "../actions";

type Sec = { id: string; name: string; class_id: string; className: string };

function feeBandRs(className: string): number {
  const n = className.toLowerCase();
  if (/pre\s*9|matric|class\s*(9|10|11|12)|\b(9th|10th)\b/.test(n)) return 2500;
  const m = n.match(/class\s*(\d+)/);
  if (m) { const k = Number(m[1]); return k >= 9 ? 2500 : k >= 5 ? 2100 : 1800; }
  if (/play|nursery|prep|kg|kindergarten/.test(n)) return 1800;
  return 0;
}

export function NewAdmissionForm({ campusId, sections, nextId }: { campusId: string; sections: Sec[]; nextId: string | null }) {
  const [secId, setSecId] = useState(sections[0]?.id ?? "");
  const [discount, setDiscount] = useState("");
  const sec = sections.find((s) => s.id === secId);
  const band = sec ? feeBandRs(sec.className) : 0;
  const payable = useMemo(() => Math.max(0, band - (Number(discount.replace(/[,\s]/g, "")) || 0)), [band, discount]);
  return (
    <form action={newAdmission} className="mt-3 flex flex-col gap-3">
      <PhotoField campusId={campusId} />
      <div className="grid gap-3 md:grid-cols-2">
        <label className="field">Student name<input className="input" name="child_name" required /></label>
        <label className="field">Father name<input className="input" name="guardian_name" required /></label>
        <label className="field">Student phone<input className="input" name="student_phone" inputMode="tel" placeholder="Optional" /></label>
        <label className="field">Father phone / WhatsApp<input className="input" name="phone" required inputMode="tel" placeholder="03001234567" /></label>
        <label className="field">Date of birth<input className="input" type="date" name="date_of_birth" /></label>
        <label className="field">Class and section
          <select className="input" name="section_id" required value={secId} onChange={(e) => setSecId(e.target.value)}>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.className}-{s.name}</option>)}
          </select>
        </label>
      </div>
      <div className="rounded-[12px] bg-[#ECFDF5] px-4 py-3 text-[15px]">
        <b>Monthly fee: {band ? `Rs. ${band.toLocaleString("en-IN")}` : "set by Admin below"}</b>
        {sec ? <span> · {sec.className}-{sec.name}</span> : null}
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="field">Discount by Admin (Rs.)<input className="input" name="discount_rs" inputMode="numeric" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          <label className="field">Fee override (Rs., only if different)<input className="input" name="monthly_fee" inputMode="numeric" placeholder={band ? String(band) : "Write fee"} /></label>
        </div>
        <div className="mt-1 text-[13px] font-bold">Payable after discount: Rs. {payable.toLocaleString("en-IN")} · Roll number is auto assigned · Registration number {nextId ?? "is auto assigned"}</div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <button className="btn min-h-[52px]" type="submit" name="save_mode" value="save">Save Admission</button>
        <button className="btn min-h-[52px]" style={{ background: "#2563EB" }} type="submit" name="save_mode" value="challan">Save + Print Challan</button>
      </div>
    </form>
  );
}
