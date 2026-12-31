import { redirect } from "next/navigation";

// Test Schedule was removed on Shahid order. Old links land on Date Sheet.
export default function TestSchedulePage() {
  redirect("/principal/exams/date-sheet");
}
