"use client";

import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";

// A live map (OpenStreetMap, no key needed). Vans move smoothly to their new spot when the data
// changes; the line behind a van is where it has been on this trip.
export type MapVan = { id: string; name: string; lat: number; lng: number; trail?: [number, number][]; sos?: boolean; note?: string };
export type MapStop = { name: string; lat: number; lng: number; mine?: boolean };

const vanIcon = (L: typeof Leaflet, v: MapVan) => L.divIcon({
  className: "",
  iconSize: [0, 0],
  html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;gap:2px">
    <div style="background:${v.sos ? "#dc2626" : "#1d4ed8"};color:#fff;font:800 12px/1 system-ui;padding:5px 8px;border-radius:10px;white-space:nowrap;box-shadow:0 2px 6px #0004">🚐 ${esc(v.name)}${v.sos ? " · SOS" : ""}</div>
    <div style="width:14px;height:14px;border-radius:50%;background:${v.sos ? "#dc2626" : "#1d4ed8"};border:3px solid #fff;box-shadow:0 0 0 6px ${v.sos ? "#dc262633" : "#1d4ed833"}"></div></div>`,
});
const stopIcon = (L: typeof Leaflet, s: MapStop) => L.divIcon({
  className: "",
  iconSize: [0, 0],
  html: s.mine
    ? `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center"><div style="background:#16a34a;color:#fff;font:800 12px/1 system-ui;padding:5px 8px;border-radius:10px;white-space:nowrap">🏠 ${esc(s.name)}</div><div style="width:3px;height:8px;background:#16a34a"></div></div>`
    : `<div title="${esc(s.name)}" style="transform:translate(-50%,-50%);width:10px;height:10px;border-radius:50%;background:#fff;border:3px solid #64748b"></div>`,
});
function esc(s: string) { return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); }

export function VanMap({ vans, stops = [], height = 320 }: { vans: MapVan[]; stops?: MapStop[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const st = useRef<{ L?: typeof Leaflet; map?: Leaflet.Map; vans: Map<string, { m: Leaflet.Marker; line: Leaflet.Polyline }>; stops?: Leaflet.LayerGroup; fitted: boolean }>({ vans: new Map(), fitted: false });

  useEffect(() => {
    let dead = false;
    import("leaflet").then((mod) => {
      const L = (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as unknown as typeof Leaflet);
      if (dead || !box.current || st.current.map) return;
      const map = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([31.52, 74.35], 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      st.current.L = L; st.current.map = map; st.current.stops = L.layerGroup().addTo(map);
      draw();
    });
    return () => { dead = true; st.current.map?.remove(); st.current = { vans: new Map(), fitted: false }; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { draw(); });

  function draw() {
    const { L, map } = st.current;
    if (!L || !map) return;
    st.current.stops!.clearLayers();
    for (const s of stops) L.marker([s.lat, s.lng], { icon: stopIcon(L, s), interactive: false, zIndexOffset: s.mine ? 500 : 0 }).addTo(st.current.stops!);
    const seen = new Set<string>();
    for (const v of vans) {
      seen.add(v.id);
      const trail = (v.trail ?? []).concat([[v.lat, v.lng]]) as [number, number][];
      const cur = st.current.vans.get(v.id);
      if (cur) {
        slide(cur.m, v.lat, v.lng);
        cur.m.setIcon(vanIcon(L, v));
        cur.line.setLatLngs(trail);
      } else {
        const line = L.polyline(trail, { color: v.sos ? "#dc2626" : "#1d4ed8", weight: 4, opacity: 0.45 }).addTo(map);
        const m = L.marker([v.lat, v.lng], { icon: vanIcon(L, v), zIndexOffset: 1000 }).addTo(map);
        if (v.note) m.bindPopup(v.note);
        st.current.vans.set(v.id, { m, line });
      }
    }
    for (const [id, x] of st.current.vans) if (!seen.has(id)) { x.m.remove(); x.line.remove(); st.current.vans.delete(id); }
    // fit once to everything that matters; after that the person can pan and zoom freely
    if (!st.current.fitted) {
      const pts: [number, number][] = [...vans.map((v) => [v.lat, v.lng] as [number, number]), ...stops.filter((s) => s.mine || vans.length === 0).map((s) => [s.lat, s.lng] as [number, number])];
      if (pts.length === 1) { map.setView(pts[0], 15); st.current.fitted = true; }
      else if (pts.length > 1) { map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 }); st.current.fitted = true; }
    }
  }

  return <div ref={box} style={{ height }} className="relative z-0 w-full overflow-hidden rounded-xl border-2 border-[#e5e7eb]" />;
}

// moves a marker to its new spot over about a second, so the van glides instead of jumping
function slide(m: Leaflet.Marker, lat: number, lng: number) {
  const a = m.getLatLng();
  if (Math.abs(a.lat - lat) < 1e-7 && Math.abs(a.lng - lng) < 1e-7) return;
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / 1000);
    m.setLatLng([a.lat + (lat - a.lat) * k, a.lng + (lng - a.lng) * k]);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
