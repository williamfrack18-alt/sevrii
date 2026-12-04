"use client";

import { useState } from "react";
import { useLang } from "@/components/LangProvider";
import { disconnectAiAction, type AiConnection } from "@/app/oauth/connectActions";
import { setClaudeConnections } from "@/app/dashboard/useClaudeStatus";

// "Conecta Sevrii con Claude": the connector URL to copy, how to add it, and
// the AI apps already connected (with "Desconectar").
const T = {
  es: {
    title: "Conecta Sevrii con Claude",
    titleOn: "Claude está conectado a Sevrii",
    textOn: "Ya puedes manejar tu negocio desde Claude: pídele que lea y responda tus chats, que te dé tus estadísticas, que cambie tus precios o que cree un link de pago.",
    openNew: "Abrir Claude",
    again: "Ver cómo conectarlo de nuevo",
    text: "Maneja tu negocio desde Claude: pídele que lea y responda tus chats, que te dé tus estadísticas, que cambie tus precios o que cree un link de pago.",
    url: "Link del conector",
    copy: "Copiar",
    copied: "Copiado",
    steps: [
      "Abre Claude (claude.ai o la app) y entra a Configuración → Conectores.",
      "Toca “Añadir conector personalizado”, ponle de nombre Sevrii y pega el link.",
      "Toca “Conectar”, entra con tu cuenta de Sevrii y toca “Permitir”.",
    ],
    open: "Abrir conectores de Claude",
    connected: "Apps conectadas",
    none: "Todavía no has conectado ninguna app.",
    since: "Desde",
    disconnect: "Desconectar",
    unknown: "App de IA",
    also: "También funciona con otras apps que aceptan conectores MCP (ChatGPT, Cursor…).",
  },
  en: {
    title: "Connect Sevrii to Claude",
    titleOn: "Claude is connected to Sevrii",
    textOn: "You can now run your business from Claude: ask it to read and answer your chats, check your stats, change your prices or create a payment link.",
    openNew: "Open Claude",
    again: "See how to connect it again",
    text: "Run your business from Claude: ask it to read and answer your chats, give you your stats, change your prices or create a payment link.",
    url: "Connector link",
    copy: "Copy",
    copied: "Copied",
    steps: [
      "Open Claude (claude.ai or the app) and go to Settings → Connectors.",
      "Tap “Add custom connector”, name it Sevrii and paste the link.",
      "Tap “Connect”, sign in with your Sevrii account and tap “Allow”.",
    ],
    open: "Open Claude connectors",
    connected: "Connected apps",
    none: "You haven't connected any app yet.",
    since: "Since",
    disconnect: "Disconnect",
    unknown: "AI app",
    also: "Also works with other apps that accept MCP connectors (ChatGPT, Cursor…).",
  },
};

export function ClaudeConnect({ url, initial }: { url: string; initial: AiConnection[] }) {
  const lang = useLang() === "en" ? "en" : "es";
  const t = T[lang];
  const [list, setList] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const on = list.length > 0;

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
      const next = await disconnectAiAction(id);
      setList(next);
      setClaudeConnections(next);
    } finally {
      setBusy(null);
    }
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "es" ? "es" : "en-US", { day: "numeric", month: "short", year: "numeric" });

  return (
    <div id="claude" className="card p-5 mb-6 scroll-mt-6">
      <div className="text-[16px] font-[500] mb-1 flex items-center gap-2">
        {on && <span className="h-2 w-2 rounded-full shrink-0" style={{ background: "#16A34A" }} />}
        {on ? t.titleOn : t.title}
      </div>
      <p className="text-[14px] text-muted leading-relaxed mb-4">{on ? t.textOn : t.text}</p>

      {on && !showSteps && (
        <div className="flex flex-wrap items-center gap-2 mb-5">
          <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="btn-ghost inline-flex">
            {t.openNew} ↗
          </a>
          <button type="button" onClick={() => setShowSteps(true)} className="text-[13px] underline underline-offset-4 text-muted hover:text-ink">
            {t.again}
          </button>
        </div>
      )}

      {(!on || showSteps) && (
      <>

      <div className="text-[12.5px] text-muted mb-1.5">{t.url}</div>
      <div className="flex gap-2 mb-5">
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="input flex-1 min-w-0 font-mono text-[13.5px]" aria-label={t.url} />
        <button type="button" onClick={copy} className="btn-ghost shrink-0">
          {copied ? t.copied : t.copy}
        </button>
      </div>

      <ol className="flex flex-col gap-2.5 mb-5">
        {t.steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-[14px] leading-snug">
            <span className="shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-[12px] font-semibold" style={{ background: "rgba(61,220,132,.14)", color: "#3ddc84" }}>
              {i + 1}
            </span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer" className="btn-ghost inline-flex mb-2">
        {t.open} ↗
      </a>
      <p className="text-[12.5px] text-mutedLight mb-5">
        {t.also}{" "}
        <a href={lang === "en" ? "/en/claude" : "/claude"} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          {lang === "en" ? "Full guide" : "Guía completa"}
        </a>
      </p>
      </>
      )}

      <div className="border-t border-border pt-4">
        <div className="text-[13.5px] font-medium mb-2">{t.connected}</div>
        {list.length === 0 ? (
          <p className="text-[13.5px] text-muted">{t.none}</p>
        ) : (
          <ul className="flex flex-col">
            {list.map((c) => (
              <li key={c.clientId} className="flex items-center justify-between gap-3 py-2 border-t border-border first:border-t-0">
                <div className="min-w-0">
                  <div className="text-[14.5px] truncate">{c.name || t.unknown}</div>
                  <div className="text-[12.5px] text-muted">
                    {t.since} {date(c.since)}
                  </div>
                </div>
                <button type="button" disabled={busy === c.clientId} onClick={() => disconnect(c.clientId)} className="text-[13px] underline underline-offset-4 text-muted hover:text-ink disabled:opacity-50 shrink-0">
                  {t.disconnect}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
