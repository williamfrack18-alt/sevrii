"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { PAY_INSIDE } from "@/lib/payInside";

// Payments: the rule (every charge inside Sevrii) and what the owner gains.
export function PayInsideCard({ lang }: { lang: "es" | "en" }) {
  const t = PAY_INSIDE[lang];
  return (
    <div className="glow-card p-5 md:p-8 flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="glow-n">🛡️ {lang === "es" ? "Regla de Sevrii" : "Sevrii's rule"}</div>
        <h2 className="text-[24px] md:text-[30px] leading-[1.15] font-[350] tracking-[-0.02em] text-white">{t.providerTitle}</h2>
        <p className="text-[14.5px] leading-relaxed max-w-[760px]" style={{ color: "rgba(255,255,255,.75)" }}>
          {t.providerRule}
        </p>
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {t.provider.map(([b, d]) => (
          <li key={b} className="glow-box p-4 flex flex-col gap-1">
            <b className="text-[14.5px] text-white">{b}</b>
            <span className="text-[13px] leading-relaxed" style={{ color: "rgba(255,255,255,.66)" }}>
              {d}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Charging in person: a QR the customer scans to pay inside Sevrii.
export function InPersonQR({ lang, items, initial, bare }: { lang: "es" | "en"; items: { key: string; label: string; url: string }[]; initial?: string; bare?: boolean }) {
  const t = PAY_INSIDE[lang];
  const [pick, setPick] = useState(initial && items.some((i) => i.key === initial) ? initial : items[0]?.key ?? "");
  const [src, setSrc] = useState("");
  const item = items.find((i) => i.key === pick) ?? items[0];
  useEffect(() => {
    if (!item) return;
    let alive = true;
    QRCode.toDataURL(item.url, { width: 520, margin: 1, color: { dark: "#0A0A0A", light: "#FFFFFF" } })
      .then((d) => alive && setSrc(d))
      .catch(() => alive && setSrc(""));
    return () => {
      alive = false;
    };
  }, [item?.url]);
  if (!item) return null;
  return (
    <div className={`${bare ? "" : "card p-5 md:p-6 "}grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-6 items-center`}>
      <div className="rounded-2xl bg-white p-3 mx-auto md:mx-0" style={{ boxShadow: "0 0 0 1px rgba(10,10,10,.08)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src ? <img src={src} alt={item.label} width={196} height={196} className="block w-[196px] h-[196px]" /> : <div className="w-[196px] h-[196px] bg-[#F4F4F5] rounded-xl animate-pulse" />}
      </div>
      <div className="min-w-0 flex flex-col gap-3">
        <div className="text-[17px] font-[500]">{t.qrTitle}</div>
        <p className="text-[14px] text-muted leading-relaxed">{t.qrText}</p>
        <div className="flex flex-wrap gap-2">
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              onClick={() => setPick(i.key)}
              className="text-[12.5px] px-3 py-1.5 rounded-full border"
              style={i.key === item.key ? { background: "#14532d", color: "#fff", borderColor: "#14532d" } : { borderColor: "rgba(10,10,10,.14)" }}
            >
              {i.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {src && (
            <a href={src} download={`sevrii-qr-${item.key}.png`} className="dash-chip-btn">
              {lang === "es" ? "Descargar QR" : "Download QR"}
            </a>
          )}
          <a href={item.url} target="_blank" rel="noreferrer" className="dash-chip-btn">
            {lang === "es" ? "Probar link" : "Test link"} ↗
          </a>
        </div>
      </div>
    </div>
  );
}
