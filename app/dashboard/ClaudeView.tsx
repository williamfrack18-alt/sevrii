"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/LangProvider";
import { disconnectAiAction } from "@/app/oauth/connectActions";
import { setClaudeConnections, useClaudeStatus } from "./useClaudeStatus";

// "Claude" in the panel: connect Sevrii to Claude (MCP connector) and run the
// business from there. Big green card with the link + steps, a sample chat,
// what to ask, and the apps already connected.
// Cards on the dark starry page: glass, like the rest of the panel.
const CARD = { background: "rgba(255,255,255,.045)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.09)", backdropFilter: "blur(8px)" } as const;
// What Claude can do, each with a line icon (no emoji).
const ASK_ICONS: Record<string, string> = {
  page: "M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M9 20v-6h6v6",
  media: "M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8a4 4 0 0 0 0 8z",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  price: "M20 12l-8 8-9-9V3h8zM7.5 7.5h.01",
  pay: "M3 6h18v12H3zM3 10h18M7 15h3",
  ads: "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12",
};

const T = {
  es: {
    eyebrow: "Claude",
    tag: "Nuevo",
    title: "Maneja tu negocio desde Claude",
    lead: "Conecta Sevrii con Claude y pídele lo que necesites con tus palabras: que responda a tus clientes, que te diga cómo van tus ventas, que cambie un precio o que cree un link de pago.",
    link: "Tu link del conector",
    copy: "Copiar link",
    copied: "¡Copiado!",
    open: "Abrir Claude",
    steps: [
      ["Copia tu link", "Toca “Copiar link”."],
      ["Añádelo en Claude", "En Claude ve a Configuración → Conectores → “Añadir conector personalizado”. Ponle Sevrii y pega el link."],
      ["Conecta y permite", "Toca “Conectar”, entra con tu cuenta de Sevrii y toca “Permitir”. Listo."],
    ],
    you: "Tú",
    q1: "¿Tengo mensajes nuevos en Sevrii?",
    a1: "Sí, Ana te escribió hace 10 min: “¿Tienen cita mañana?”. ¿Le respondo?",
    q2: "Dile que mañana a las 10 tengo libre",
    a2: "Listo, se lo envié a Ana ✓",
    tool: "Usando Sevrii",
    askTitle: "Qué le puedes pedir",
    asks: [
      ["page", "Tu página", "“Arma mi página: título, descripción, paquetes y secciones de abajo”"],
      ["media", "Fotos y videos", "“¿Qué fotos y videos subo para vender más?” · Claude te dice qué tomar y qué grabar"],
      ["chat", "Chats", "“¿Quién me escribió hoy?” · “Respóndele a Carlos que sí hay cupo”"],
      ["stats", "Estadísticas", "“¿Cuántas visitas y ventas tuve este mes?”"],
      ["price", "Precios", "“Sube el corte y barba a $38” · “Añade el paquete Papá e hijo a $45”"],
      ["pay", "Links de pago", "“Hazme un link de pago de $120 por el diseño del logo”"],
      ["ads", "Publicidad", "“Consígueme más clientes con $100 en anuncios” · Sevrii los publica en Facebook e Instagram"],
    ],
    connected: "Apps conectadas",
    none: "Todavía no has conectado Claude. Sigue los 3 pasos de arriba.",
    since: "Conectada desde",
    disconnect: "Desconectar",
    unknown: "App de IA",
    safe: "Claude solo actúa cuando tú se lo pides y no ve tus contraseñas ni tus datos de pago. Puedes desconectarlo cuando quieras.",
    onTag: "Conectado",
    onTitle: "Claude ya está conectado",
    onLead: "Abre Claude y pídele lo que necesites con tus palabras. Él trabaja directo en tu Sevrii: tus chats, tu página, tus precios y tus ventas.",
    onBox: "Sevrii está conectado a Claude",
    onSince: "desde",
    openNew: "Abrir Claude",
    again: "Ver cómo conectarlo de nuevo",
    waiting: "Esperando la conexión… esto se actualiza solo cuando toques “Permitir”.",
  },
  en: {
    eyebrow: "Claude",
    tag: "New",
    title: "Run your business from Claude",
    lead: "Connect Sevrii to Claude and ask for what you need in your own words: answer your customers, check your sales, change a price or create a payment link.",
    link: "Your connector link",
    copy: "Copy link",
    copied: "Copied!",
    open: "Open Claude",
    steps: [
      ["Copy your link", "Tap “Copy link”."],
      ["Add it in Claude", "In Claude go to Settings → Connectors → “Add custom connector”. Name it Sevrii and paste the link."],
      ["Connect and allow", "Tap “Connect”, sign in with your Sevrii account and tap “Allow”. Done."],
    ],
    you: "You",
    q1: "Do I have new messages on Sevrii?",
    a1: "Yes, Ana wrote 10 min ago: “Do you have an opening tomorrow?”. Should I reply?",
    q2: "Tell her I'm free tomorrow at 10",
    a2: "Done, sent to Ana ✓",
    tool: "Using Sevrii",
    askTitle: "What you can ask",
    asks: [
      ["page", "Your page", "“Build my page: title, description, packages and the sections below”"],
      ["media", "Photos and videos", "“Which photos and videos should I upload to sell more?” · Claude tells you what to shoot and record"],
      ["chat", "Chats", "“Who wrote to me today?” · “Tell Carlos there's room”"],
      ["stats", "Stats", "“How many visits and sales did I get this month?”"],
      ["price", "Prices", "“Raise beard and cut to $38” · “Add a Father & son package at $45”"],
      ["pay", "Payment links", "“Make me a $120 payment link for the logo design”"],
      ["ads", "Ads", "“Get me more customers with $100 in ads” · Sevrii runs them on Facebook and Instagram"],
    ],
    connected: "Connected apps",
    none: "You haven't connected Claude yet. Follow the 3 steps above.",
    since: "Connected since",
    disconnect: "Disconnect",
    unknown: "AI app",
    safe: "Claude only acts when you ask it to and never sees your passwords or payment details. You can disconnect it any time.",
    onTag: "Connected",
    onTitle: "Claude is connected",
    onLead: "Open Claude and ask for what you need in your own words. It works right in your Sevrii: your chats, your page, your prices and your sales.",
    onBox: "Sevrii is connected to Claude",
    onSince: "since",
    openNew: "Open Claude",
    again: "See how to connect it again",
    waiting: "Waiting for the connection… this updates by itself once you tap “Allow”.",
  },
};

export default function ClaudeView() {
  const lang = useLang() === "en" ? "en" : "es";
  const t = T[lang];
  const [url, setUrl] = useState("https://www.sevrii.com/mcp");
  const [copied, setCopied] = useState(false);
  const { list, connected } = useClaudeStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    setUrl(`${window.location.origin}/mcp`);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // the link is visible and selectable anyway
    }
  }

  async function disconnect(id: string) {
    setBusy(id);
    try {
      setClaudeConnections(await disconnectAiAction(id));
    } finally {
      setBusy(null);
    }
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "es" ? "es" : "en-US", { day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="min-h-screen px-4 md:px-10 pb-6 md:pb-10 cp-page pt-5 md:pt-10">
      <div className="max-w-[1180px] mx-auto flex flex-col gap-6">
        <div className="glow-card p-5 md:p-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-10 lg:gap-14 items-center">
          <div className="min-w-0">
            <div className="glow-n mb-5">
              {t.eyebrow}
              {connected ? (
                <span className="glow-tag inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#3ddc84", boxShadow: "0 0 8px #3ddc84" }} />
                  {t.onTag}
                </span>
              ) : (
                <span className="glow-tag">{t.tag}</span>
              )}
            </div>
            <h1 className="glow-h mb-4">{connected ? t.onTitle : t.title}</h1>
            <p className="glow-lead">{connected ? t.onLead : t.lead}</p>

            {connected && list && list[0] && (
              <>
                <div className="glow-box p-4 mt-8 flex items-center gap-3.5">
                  <span className="h-10 w-10 rounded-full shrink-0 flex items-center justify-center" style={{ background: "rgba(61,220,132,.16)", color: "#3ddc84" }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  </span>
                  <div className="min-w-0 grow">
                    <div className="text-[15.5px] font-medium text-white">{t.onBox}</div>
                    <div className="text-[12.5px] mt-0.5" style={{ color: "rgba(255,255,255,.6)" }}>
                      {list[0].name || "Claude"} · {t.onSince} {date(list[0].since)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-6">
                  <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="glow-btn">
                    {t.openNew} ↗
                  </a>
                  {!showSteps && (
                    <button type="button" onClick={() => setShowSteps(true)} className="glow-ghost">
                      {t.again}
                    </button>
                  )}
                </div>
              </>
            )}

            {(!connected || showSteps) && (
            <>
            <div className="glow-box p-3 mt-8 flex items-center gap-3">
              <div className="min-w-0 grow pl-2">
                <div className="text-[11.5px] uppercase tracking-[0.06em]" style={{ color: "rgba(255,255,255,.55)" }}>
                  {t.link}
                </div>
                <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={t.link} className="w-full bg-transparent outline-none font-mono text-[15px] text-white truncate mt-0.5" />
              </div>
              <button type="button" onClick={copy} className="glow-btn shrink-0 !h-11 !px-5 !text-[14.5px]">
                {copied ? t.copied : t.copy}
              </button>
            </div>

            <ol className="glow-points mt-6">
              {t.steps.map(([b, s], i) => (
                <li key={b} className="flex gap-4">
                  <span className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center text-[13px] font-semibold mt-0.5" style={{ background: "rgba(61,220,132,.16)", color: "#3ddc84" }}>
                    {i + 1}
                  </span>
                  <div>
                    <b>{b}</b>
                    <span>{s}</span>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3 mt-7">
              <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer" className="glow-ghost">
                {t.open} ↗
              </a>
              <a href={lang === "en" ? "/en/claude" : "/claude"} target="_blank" rel="noopener noreferrer" className="text-[14px] underline underline-offset-4" style={{ color: "rgba(255,255,255,.7)" }}>
                {lang === "en" ? "Full guide" : "Guía completa"}
              </a>
            </div>
            {connected === false && (
              <div className="mt-5 flex items-center gap-2.5 text-[13px]" style={{ color: "rgba(255,255,255,.62)" }} role="status" aria-live="polite">
                <span className="h-2 w-2 rounded-full shrink-0 animate-pulse" style={{ background: "#3ddc84" }} />
                {t.waiting}
              </div>
            )}
            </>
            )}
          </div>

          {/* A sample conversation in Claude using Sevrii */}
          <div className="soon-stage min-h-[440px] lg:min-h-[560px] p-5 md:p-8" aria-hidden="true">
            <div className="w-full max-w-[400px] rounded-[22px] bg-white text-[#0A0A0A] p-4 md:p-5 flex flex-col gap-3" style={{ boxShadow: "0 30px 60px -20px rgba(0,0,0,.5)" }}>
              <div className="flex items-center gap-2 pb-3 border-b border-black/[0.07]">
                <span className="h-7 w-7 rounded-full flex items-center justify-center text-white text-[14px]" style={{ background: "#15803D" }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></svg>
                </span>
                <b className="text-[14px]">Claude</b>
                <span className="ml-auto text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ background: "#ECFDF3", color: "#15803D" }}>
                  ● Sevrii
                </span>
              </div>
              <div className="self-end max-w-[85%] rounded-[16px] rounded-br-[4px] px-3.5 py-2.5 text-[13.5px]" style={{ background: "#F1F0EC" }}>
                {t.q1}
              </div>
              <div className="text-[11.5px] text-[#71717A] flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#16A34A" }} />
                {t.tool}
              </div>
              <div className="max-w-[90%] text-[13.5px] leading-relaxed">{t.a1}</div>
              <div className="self-end max-w-[85%] rounded-[16px] rounded-br-[4px] px-3.5 py-2.5 text-[13.5px]" style={{ background: "#F1F0EC" }}>
                {t.q2}
              </div>
              <div className="max-w-[90%] text-[13.5px] leading-relaxed font-medium" style={{ color: "#15803D" }}>
                {t.a2}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="text-[22px] md:text-[26px] font-semibold text-white tracking-tight">{t.askTitle}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {t.asks.map(([icon, title, ex]) => (
              <div key={title} className="rounded-[24px] p-5 flex flex-col gap-2.5" style={CARD}>
                <span className="h-10 w-10 rounded-full flex items-center justify-center" style={{ background: "rgba(61,220,132,.14)", color: "#3ddc84", boxShadow: "inset 0 0 0 1px rgba(61,220,132,.3)" }}>
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ASK_ICONS[icon] ?? ASK_ICONS.chat} /></svg>
                </span>
                <b className="text-[15.5px] text-white">{title}</b>
                <span className="text-[13.5px] leading-relaxed" style={{ color: "rgba(255,255,255,.66)" }}>{ex}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[24px] p-5 md:p-6" style={CARD}>
          <h2 className="text-[17px] font-semibold text-white mb-3">{t.connected}</h2>
          {list === null ? (
            <div className="h-5 w-40 rounded bg-white/[0.08] animate-pulse" />
          ) : list.length === 0 ? (
            <p className="text-[14px]" style={{ color: "rgba(255,255,255,.66)" }}>{t.none}</p>
          ) : (
            <ul className="flex flex-col">
              {list.map((c) => (
                <li key={c.clientId} className="flex items-center justify-between gap-3 py-3 border-t border-white/[0.08] first:border-t-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-full shrink-0 flex items-center justify-center text-white" style={{ background: "#15803D" }}>
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium text-white truncate">{c.name || t.unknown}</div>
                      <div className="text-[12.5px]" style={{ color: "rgba(255,255,255,.55)" }}>
                        {t.since} {date(c.since)}
                      </div>
                    </div>
                  </div>
                  <button type="button" disabled={busy === c.clientId} onClick={() => disconnect(c.clientId)} className="h-9 px-4 rounded-full text-[13px] font-medium shrink-0 disabled:opacity-50" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,.25)", color: "#fff" }}>
                    {t.disconnect}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12.5px] mt-4 leading-relaxed" style={{ color: "rgba(255,255,255,.55)" }}>{t.safe}</p>
        </div>
      </div>
    </div>
  );
}
