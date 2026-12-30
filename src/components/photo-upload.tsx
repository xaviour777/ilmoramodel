"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { savePhoto } from "@/app/(app)/principal/students/actions";
import { Avatar } from "./avatar";

// One simple photo button for a student or staff member. The picture is centre-cropped
// to a square and shrunk to 600 px in the browser, then saved in the existing photos
// bucket under the campus folder. Camera and file choice are separate buttons so a
// phone does not force the camera when the photo is already in the gallery.
export function PhotoUpload({ kind, id, campusId, name, url, compact = false }: { kind: "student" | "staff"; id: string; campusId: string; name: string; url: string | null; compact?: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  async function pick(chosen: File) {
    setBusy(true); setError(null); setDone(false);
    try {
      const bmp = await createImageBitmap(chosen);
      const side = Math.min(bmp.width, bmp.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 600;
      canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 600, 600);
      const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Could not read the picture."))), "image/jpeg", 0.85));
      setPreview(URL.createObjectURL(blob));
      const supabase = createClient();
      const path = `${campusId}/${kind}-${id}-${Date.now()}.jpg`;
      const up = await supabase.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
      if (up.error) throw new Error(up.error.message);
      const res = await savePhoto(kind, id, supabase.storage.from("photos").getPublicUrl(path).data.publicUrl);
      if (res.error) throw new Error(res.error);
      setDone(true);
      router.refresh();
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true); setError(null); setDone(false);
    const res = await savePhoto(kind, id, null);
    if (res.error) setError(res.error); else { setPreview(null); setDone(true); router.refresh(); }
    setBusy(false);
  }

  const shown = preview ?? url;
  return (
    <div className="flex flex-wrap items-center gap-4">
      {shown
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={shown} alt={`Photo of ${name}`} width={compact ? 56 : 96} height={compact ? 56 : 96} className="rounded-2xl object-cover" style={{ width: compact ? 56 : 96, height: compact ? 56 : 96 }} />
        : <Avatar name={name} url={null} size={compact ? 56 : 96} />}
      <div className="flex flex-col gap-2">
        <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn min-h-11 px-4 text-[15px] font-black" disabled={busy} onClick={() => camera.current?.click()}>{busy ? "Uploading..." : url ? "Take new photo" : "Take photo"}</button>
          <button type="button" className="btn-ghost min-h-11 px-4 text-[15px] font-black" disabled={busy} onClick={() => file.current?.click()}>Choose photo</button>
          {url && <button type="button" className="muted min-h-11 px-2 text-sm font-bold underline" disabled={busy} onClick={remove}>Remove</button>}
        </div>
        {!compact && <span className="muted text-sm">Face in the middle, plain background. This photo shows on the student list, result card and admit card.</span>}
        {done && <span className="text-sm font-extrabold" style={{ color: "#15803d" }}>Photo saved.</span>}
        {error && <span className="text-sm font-extrabold" style={{ color: "var(--red-ink)" }}>{error}</span>}
      </div>
    </div>
  );
}
