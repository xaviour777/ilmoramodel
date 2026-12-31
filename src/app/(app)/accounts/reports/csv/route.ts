import { requireRole } from "@/lib/me";
import { loadFeeReport } from "@/lib/fee-report";

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

export async function GET(req: Request) {
  const me = await requireRole("accountant", "principal", "owner");
  const q = new URL(req.url).searchParams;
  const tab = ["submitted", "pending", "partial"].includes(q.get("tab") ?? "") ? q.get("tab")! : "submitted";
  const period = ["daily", "weekly", "monthly"].includes(q.get("period") ?? "") ? q.get("period")! : "daily";
  const { rows } = await loadFeeReport({
    tab, period, campusId: q.get("campus_id") || me.campus_id,
    classId: q.get("class_id") ?? "", month: q.get("month") ?? "",
  });
  const lines = [
    ["Student", "Family", "Class-Section", "Challan No", "Total Rs", "Received Rs", "Balance Rs", "Date", "Method", "Received by"].map(cell).join(","),
    ...rows.map((r) => [r.student, r.family, r.classSection, r.challanNo, r.total / 100, r.received / 100, r.balance / 100, r.date, r.method, r.receivedBy].map(cell).join(",")),
  ];
  return new Response("﻿" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fee-${tab}-${period}.csv"`,
    },
  });
}
