"use client";

import Link from "next/link";

// Friendly screen instead of the white application error if anything on
// the staff pages fails. Nothing is deleted by reloading.
export default function StaffError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="card flex flex-col items-start gap-3">
      <h1 className="h1">Staff page could not open</h1>
      <p className="muted text-base">Something went wrong while loading this page. Your staff records are safe. Press Reload to try again, or go back to the staff list.</p>
      {error?.digest ? <p className="muted text-sm">Error code: {error.digest}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="btn" type="button" onClick={() => reset()}>Reload</button>
        <Link href="/principal/staff" className="btn-ghost">Back to staff list</Link>
      </div>
    </section>
  );
}
