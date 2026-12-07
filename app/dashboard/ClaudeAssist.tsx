"use client";

import { useState } from "react";
import { useClaudeStatus } from "./useClaudeStatus";

// "Hazlo con Claude": the same page can be filled by hand or by Claude (with
// Sevrii connected). A prompt to copy, a link to Claude, and a refresh once
// Claude is done.
const T = {
  es: {
    create: {
      title: "¿Para qué escribirlo a mano? Que lo haga Claude",
      text: "Sube tus fotos aquí y pídele a Claude el resto: escribe el título, la descripción, los paquetes con precio y la oferta, y luego diseña las secciones de abajo con el estilo de Sevrii.",
      prompt: "Usa Sevrii y arma mi página: pregúntame lo que necesites de mi negocio y llena el título, la descripción, los paquetes con precio y la oferta. Después diseña las secciones de abajo (cómo trabajo, preguntas frecuentes y el cierre).",
    },
    store: {
      title: "Hazlo con Claude",
      text: "Pídele a Claude que mejore tu página: textos más persuasivos, paquetes, preguntas frecuentes, orden de las secciones…",
      prompt: "Usa Sevrii, revisa mi página y mejórala: textos más persuasivos arriba y las secciones de abajo (cómo trabajo, preguntas frecuentes, sellos de confianza y el cierre). Muéstrame los cambios antes de guardarlos.",
    },
    copy: "Copiar pedido",
    copied: "¡Copiado!",
    open: "Abrir Claude",
    refresh: "Ya lo hizo Claude · Actualizar",
    manual: "O llénalo a mano aquí abajo ↓",
    connect: "¿Aún no conectas Claude?",
  },
  en: {
    create: {
      title: "Why type it by hand? Let Claude do it",
      text: "Upload your photos here and ask Claude for the rest: it writes the title, description, packages with prices and the offer, then designs the sections below in Sevrii's style.",
      prompt: "Use Sevrii and build my page: ask me what you need about my business and fill in the title, description, packages with prices and the offer. Then design the sections below (how I work, FAQ and the closing).",
    },
    store: {
      title: "Do it with Claude",
      text: "Ask Claude to improve your page: more persuasive copy, packages, FAQ, section order…",
      prompt: "Use Sevrii, review my page and improve it: more persuasive copy at the top and the sections below (how I work, FAQ, trust badges and the closing). Show me the changes before saving them.",
    },
    copy: "Copy request",
    copied: "Copied!",
    open: "Open Claude",
    refresh: "Claude is done · Refresh",
    manual: "Or fill it in by hand below ↓",
    connect: "Haven't connected Claude yet?",
  },
};

export default function ClaudeAssist({ lang, variant, onRefresh, onConnect, startOpen = false, onClose }: { lang: "es" | "en"; variant: "create" | "store"; onRefresh?: () => void; onConnect?: () => void; startOpen?: boolean; onClose?: () => void }) {
  const t = T[lang];
  const v = t[variant];
  const { connected: claudeOn } = useClaudeStatus();
  const [open, setOpen] = useState(variant === "create" || startOpen);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(v.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }
  const mark = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
    </svg>
  );

  if (variant === "store" && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-[13.5px] font-medium text-white" style={{ background: "linear-gradient(135deg, rgba(22,163,74,.28), rgba(21,128,61,.12))", boxShadow: "inset 0 0 0 1px rgba(61,220,132,.35)" }}>
        <span style={{ color: "#3ddc84" }}>{mark}</span>
        <span className="grow">{v.title}</span>
        <span className="opacity-60">▾</span>
      </button>
    );
  }

  return (
    <div className="rounded-[22px] p-4 md:p-5 flex flex-col gap-3 text-white" style={{ background: "radial-gradient(ellipse 70% 80% at 85% 0%, rgba(61,220,132,.22), transparent 70%), linear-gradient(160deg, #07261a, #03120c 60%, #000)", boxShadow: "0 0 0 1px rgba(61,220,132,.28), 0 20px 50px -30px rgba(0,0,0,.8)" }}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0" style={{ color: "#3ddc84" }}>{mark}</span>
        <div className="grow min-w-0">
          <div className={`${variant === "create" ? "text-[18px] md:text-[20px]" : "text-[15px]"} font-semibold leading-snug`}>{v.title}</div>
          <p className="text-[13.5px] leading-relaxed mt-1" style={{ color: "rgba(255,255,255,.72)" }}>{v.text}</p>
        </div>
        {variant === "store" && (
          <button type="button" onClick={() => (onClose ? onClose() : setOpen(false))} aria-label={lang === "es" ? "Cerrar" : "Close"} className="shrink-0 opacity-60 hover:opacity-100 text-[14px]">
            {onClose ? "✕" : "▴"}
          </button>
        )}
      </div>
      <div className="rounded-xl px-3.5 py-3 text-[13.5px] leading-relaxed" style={{ background: "rgba(255,255,255,.06)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.1)" }}>
        “{v.prompt}”
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copy} className="h-10 px-4 rounded-full text-[13.5px] font-semibold" style={{ background: "#fff", color: "#04150c" }}>
          {copied ? t.copied : t.copy}
        </button>
        <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="h-10 px-4 rounded-full text-[13.5px] font-medium inline-flex items-center" style={{ boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,.28)" }}>
          {t.open} ↗
        </a>
        {onRefresh && (
          <button type="button" onClick={onRefresh} className="h-10 px-4 rounded-full text-[13.5px] font-medium" style={{ color: "#3ddc84" }}>
            ↻ {t.refresh}
          </button>
        )}
      </div>
      {onConnect && claudeOn === false && (
        <button type="button" onClick={onConnect} className="self-start text-[12.5px] underline underline-offset-4" style={{ color: "rgba(255,255,255,.6)" }}>
          {t.connect}
        </button>
      )}
      {variant === "create" && <div className="text-[12.5px] pt-1" style={{ color: "rgba(255,255,255,.55)" }}>{t.manual}</div>}
    </div>
  );
}
