"use client";

// Friendly screen instead of the white client-side exception page.
// Most often this is a stale page after a new deploy; reload fixes it.
export default function YearError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card" style={{ borderTop: "6px solid #DC2626", maxWidth: 640 }}>
      <h1 className="h1">School Year page did not load</h1>
      <p className="muted mt-2 text-base">
        This usually happens right after an update, when the browser still holds the old page.
        Your data is safe. Press reload; if it happens again, press Ctrl+Shift+R.
      </p>
      <button className="btn mt-4" type="button" onClick={() => window.location.reload()}>
        Reload this page
      </button>
      <button className="btn-ghost ml-3 mt-4" type="button" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
