"use client";

import { useState } from "react";

// The big chart: a soft green area over the stars. Moving the mouse (or a
// finger) over it shows that day's number.
export default function AreaChart({ values, from, lang, fmt }: { values: number[]; from: string; lang: "es" | "en"; fmt: (v: number) => string }) {
  const W = 1000;
  const H = 240;
  const pad = { l: 4, r: 4, t: 18, b: 30 };
  const n = values.length;
  const max = Math.max(...values, 0) || 1;
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(1, n - 1);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const [hover, setHover] = useState<number | null>(null);
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  // Smooth line (Catmull-Rom → Bézier)
  let d = pts.length ? `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` : "";
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${Math.min(H - pad.b, c1[1]).toFixed(1)} ${c2[0].toFixed(1)},${Math.min(H - pad.b, c2[1]).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const area = pts.length ? `${d} L${x(n - 1).toFixed(1)},${H - pad.b} L${x(0).toFixed(1)},${H - pad.b} Z` : "";
  const day = (i: number, long = false) => {
    const dt = new Date(`${from}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + i);
    return dt.toLocaleDateString(lang === "es" ? "es-US" : "en-US", long ? { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  };
  const ticks = n <= 7 ? Array.from({ length: n }, (_, i) => i) : [0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round((3 * (n - 1)) / 4), n - 1];
  const pick = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const fx = ((clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((fx - pad.l) / (W - pad.l - pad.r)) * (n - 1)))));
  };
  const hx = hover === null ? 0 : x(hover);
  return (
    <div className="relative select-none">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full h-[200px] md:h-[240px] block touch-pan-y"
        role="img"
        aria-label="chart"
        onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
        onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="st-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3ddc84" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#3ddc84" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,.08)" strokeDasharray="3 6" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area} fill="url(#st-area)" />
        <path d={d} fill="none" stroke="#5BE39A" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={hx} x2={hx} y1={pad.t - 8} y2={H - pad.b} stroke="rgba(255,255,255,.35)" vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* Labels in HTML so they don't stretch with the chart */}
      <div className="absolute left-0 right-0 bottom-0 h-[26px] pointer-events-none">
        {ticks.map((i) => (
          <span key={i} className="absolute text-[11px] -translate-x-1/2 whitespace-nowrap" style={{ left: `${(x(i) / W) * 100}%`, bottom: 4, color: "rgba(255,255,255,.5)" }}>
            {day(i)}
          </span>
        ))}
      </div>
      {hover !== null && (
        <>
          <span className="pointer-events-none absolute h-3 w-3 rounded-full -translate-x-1/2 -translate-y-1/2" style={{ left: `${(hx / W) * 100}%`, top: `${(y(values[hover]) / H) * 100}%`, background: "#5BE39A", boxShadow: "0 0 0 4px rgba(91,227,154,.25), 0 0 0 1.5px #04150c inset" }} />
          <div
            className="pointer-events-none absolute top-0 z-[2] rounded-xl px-3 py-2 text-[12.5px] whitespace-nowrap"
            style={{ left: `${(hx / W) * 100}%`, transform: `translateX(${hover > n * 0.75 ? "-100%" : hover < n * 0.25 ? "0" : "-50%"})`, background: "rgba(4,18,12,.92)", boxShadow: "0 10px 24px -10px rgba(0,0,0,.6), inset 0 0 0 1px rgba(160,240,210,.16)", color: "#fff" }}
          >
            <div style={{ color: "rgba(255,255,255,.6)" }}>{day(hover, true)}</div>
            <div className="text-[15px] font-semibold tabular-nums">{fmt(values[hover])}</div>
          </div>
        </>
      )}
    </div>
  );
}
