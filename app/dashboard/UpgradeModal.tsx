"use client";

import { useEffect } from "react";
import { STARTER_PRICES } from "@/lib/plans";

// The free plan builds the page; publishing it, charging, ads and affiliates
// (and publishing a Sevrii Work profile) are part of the paid plan. This is the
// one alert every one of those buttons shows on the free plan.

export type PaidFeature = "publish" | "work" | "payments" | "marketing" | "affiliates";

const q = STARTER_PRICES.quarter;

const T = {
  es: {
    title: "Esto es del plan Starter",
    why: {
      publish: "Para publicar tu página y que tus clientes la vean necesitas el plan Starter.",
      work: "Para publicar tu perfil de Sevrii Work y que las empresas te encuentren necesitas el plan Starter.",
      payments: "Para cobrar a tus clientes con links de pago necesitas el plan Starter.",
      marketing: "Para anunciar tu servicio en Facebook e Instagram con Sevrii necesitas el plan Starter.",
      affiliates: "Para que otras personas vendan tu servicio por una comisión necesitas el plan Starter.",
    } as Record<PaidFeature, string>,
    free: "Con el plan gratis ya puedes armar tu página, verla en Vista previa, hacer tu estrategia y trabajar con Claude.",
    includes: "Starter incluye",
    list: ["Tu página publicada en sevrii.com", "Cobros con links de pago (5% por pago, todo incluido)", "Anuncios en Facebook e Instagram con Sevrii", "Afiliados que venden tu servicio"],
    price: `Desde $${q.total} cada ${q.months} meses (equivale a $${q.perMonth}/mes)`,
    cta: "Ver planes",
    later: "Ahora no",
  },
  en: {
    title: "This is part of the Starter plan",
    why: {
      publish: "To publish your page so your customers can see it, you need the Starter plan.",
      work: "To publish your Sevrii Work profile so companies can find you, you need the Starter plan.",
      payments: "To charge your customers with payment links, you need the Starter plan.",
      marketing: "To advertise your service on Facebook and Instagram with Sevrii, you need the Starter plan.",
      affiliates: "To let other people sell your service for a commission, you need the Starter plan.",
    } as Record<PaidFeature, string>,
    free: "On the free plan you can already build your page, see it in Preview, make your strategy and work with Claude.",
    includes: "Starter includes",
    list: ["Your page published on sevrii.com", "Payment links (5% per payment, all included)", "Facebook and Instagram ads with Sevrii", "Affiliates who sell your service"],
    price: `From $${q.total} every ${q.months} months (that's $${q.perMonth}/month)`,
    cta: "See plans",
    later: "Not now",
  },
};

export default function UpgradeModal({ feature, lang, onPlans, onClose }: { feature: PaidFeature; lang: "es" | "en"; onPlans: () => void; onClose: () => void }) {
  const t = T[lang];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[120] flex items-end md:items-center justify-center p-4" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
        className="glow-card w-full max-w-[480px] p-6 md:p-8 flex flex-col gap-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="glow-n">⭐ Starter</div>
        <h2 id="upgrade-title" className="text-[24px] md:text-[28px] leading-[1.15] font-[400] tracking-[-0.02em]">
          {t.title}
        </h2>
        <p className="text-[15px] leading-relaxed" style={{ color: "rgba(255,255,255,.85)" }}>
          {t.why[feature]}
        </p>
        <p className="text-[13.5px] leading-relaxed" style={{ color: "rgba(255,255,255,.62)" }}>
          {t.free}
        </p>
        <div className="glow-box p-4 flex flex-col gap-2">
          <b className="text-[13.5px]">{t.includes}</b>
          <ul className="flex flex-col gap-1.5 text-[13.5px]" style={{ color: "rgba(255,255,255,.8)" }}>
            {t.list.map((x) => (
              <li key={x} className="flex gap-2">
                <span style={{ color: "#3ddc84" }}>✓</span>
                <span>{x}</span>
              </li>
            ))}
          </ul>
          <span className="text-[13px] mt-1" style={{ color: "#86CFA5" }}>
            {t.price}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="button" onClick={onPlans} className="glow-btn" autoFocus>
            {t.cta} →
          </button>
          <button type="button" onClick={onClose} className="text-[14px] underline underline-offset-4" style={{ color: "rgba(255,255,255,.7)" }}>
            {t.later}
          </button>
        </div>
      </div>
    </div>
  );
}
