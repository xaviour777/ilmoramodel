"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { gateScan } from "../actions";

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }) : "");

// The office phone at the gate scans each staff card: first scan = in (late is worked out from the rules), next scan = out.
export function GateScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(true);
  const [log, setLog] = useState<{ t: string; tone: "ok" | "warn" | "bad" }[]>([]);
  const seen = useRef(new Map<string, number>());

  async function handle(code: string) {
    const last = seen.current.get(code) ?? 0;
    if (Date.now() - last < 8000) return;
    seen.current.set(code, Date.now());
    const r = await gateScan(code);
    const line = !r.ok ? { t: r.error ?? "Could not read this card.", tone: "bad" as const }
      : r.kind === "in" ? { t: `${r.name} · in ${time(r.at)}${r.late ? ` · ${r.late} min late` : " · on time"}`, tone: r.late ? "warn" as const : "ok" as const }
      : r.kind === "out" ? { t: `${r.name} · out ${time(r.at)}`, tone: "ok" as const }
      : { t: `${r.name} · already scanned (${time(r.at)})`, tone: "warn" as const };
    setLog((l) => [line, ...l].slice(0, 60));
    if (r.ok && "vibrate" in navigator) navigator.vibrate(r.kind === "already" ? [40, 60, 40] : 90);
    if (r.ok && r.kind !== "already") router.refresh();
  }

  useEffect(() => {
    if (!on) return;
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!BD) { setSupported(false); setOn(false); return; }
    const det = new BD({ formats: ["qr_code"] });
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        while (!stop) {
          try { for (const c of await det.detect(video.current)) await handle(c.rawValue); } catch {}
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch { setLog((l) => [{ t: "Camera not allowed.", tone: "bad" as const }, ...l]); setOn(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  return (
    <div className="flex flex-col gap-3">
      {supported ? (
        <>
          <video ref={video} playsInline muted className="aspect-square w-full max-w-sm rounded-2xl bg-black object-cover" style={{ display: on ? "block" : "none" }} />
          <button type="button" className="btn self-start" onClick={() => setOn(!on)}>{on ? "Stop camera" : "Start scanning"}</button>
        </>
      ) : <p className="notice-bad">This phone&apos;s browser can&apos;t read QR codes. Use Chrome on Android, or type the staff ID below.</p>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const v = (f.elements.namedItem("code") as HTMLInputElement).value.trim(); if (v) { seen.current.delete(v); handle(v); f.reset(); } }}>
        <input className="input flex-1" name="code" placeholder="Staff ID, e.g. MT-0022" autoComplete="off" />
        <button className="btn-ghost" type="submit">In / out</button>
      </form>
      <div className="flex flex-col gap-1">{log.map((x, i) => <div key={i} className={x.tone === "bad" ? "notice-bad" : x.tone === "warn" ? "notice-warn" : "notice-ok"}>{x.t}</div>)}</div>
    </div>
  );
}
