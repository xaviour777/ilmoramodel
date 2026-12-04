"use server";

import { getMe } from "@/lib/me";
import { principalStepsLeft } from "@/components/school-setup";

// Asked once per login by the help video: is the principal's school still not set up?
export async function setupStillOpen(): Promise<boolean> {
  const me = await getMe();
  if (me.role !== "principal") return false;
  return (await principalStepsLeft()) > 0;
}
