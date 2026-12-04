"use client";

import { useState } from "react";
import { useLang, useT } from "@/components/LangProvider";
import LangToggle from "@/components/LangToggle";
import { logoutAction } from "@/app/actions";
import ClaudeView from "@/app/dashboard/ClaudeView";
import { useClaudeStatus } from "@/app/dashboard/useClaudeStatus";
import { ICONS } from "@/app/dashboard/navIcons";
import type { DashboardView } from "@/app/dashboard/types";
import PathPicker from "./PathPicker";

// The first time inside Sevrii (account made, no project yet): the same panel
// as always, with "Conectar Claude" blinking first and Inicio showing the
// choice of what to create. Choosing creates the project and opens the panel.
type Item = { id: DashboardView; es: string; en: string; sub?: boolean; soon?: boolean };
const ITEMS: Item[] = [
  { id: "claude", es: "Conectar Claude", en: "Connect Claude" },
  { id: "projects", es: "Inicio", en: "Home" },
  { id: "store", es: "Store", en: "Store" },
  { id: "chats", es: "Conversaciones", en: "Conversations", sub: true },
  { id: "stats", es: "Estadísticas", en: "Analytics", sub: true },
  { id: "customers", es: "Clientes", en: "Customers", sub: true },
  { id: "payments", es: "Payments", en: "Payments" },
  { id: "marketing", es: "Marketing", en: "Marketing" },
  { id: "affiliates", es: "Afiliados", en: "Affiliates" },
  { id: "capital", es: "Capital", en: "Capital" },
];

function Icon({ id, size = 18 }: { id: DashboardView; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[id]}
    </svg>
  );
}

export default function FirstPanel({ email, initial }: { email: string; initial: "existing" | "new" | "job" | "agent" | null }) {
  const lang = useLang() === "en" ? "en" : "es";
  const es = lang === "es";
  const t = useT();
  const [view, setView] = useState<"projects" | "claude">("projects");
  const [hint, setHint] = useState(false);
  const { connected: claudeOn } = useClaudeStatus();

  function open(id: DashboardView) {
    if (id === "claude" || id === "projects") {
      setView(id);
      setHint(false);
      return;
    }
    // Everything else needs a project first.
    setView("projects");
    setHint(true);
    document.querySelector(".dash-main")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  const avatar = (
    <span className="w-8 h-8 rounded-full text-white flex items-center justify-center text-[11px] font-medium shrink-0" style={{ background: "linear-gradient(135deg, #16A34A 0%, #052E16 100%)" }}>
      {(email[0] || "?").toUpperCase()}
    </span>
  );

  return (
    <div className="dash-root theme-panel dash-dark flex flex-col md:flex-row" style={{ ["--rail-w" as string]: "224px" }}>
      {/* Phones: logo on top, the main places at the bottom */}
      <header className="dash-topbar md:hidden sticky top-0 z-30">
        <span className="min-w-0 flex-1 h-11 flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/sevrii-logo.png" alt="" className="h-7 w-7 object-contain" />
          <span className="text-[17px] font-medium text-pfg">Sevrii</span>
        </span>
        <form action={logoutAction}>
          <button type="submit" className="text-[12.5px] text-pmuted px-2">
            {t.dashboard.logout}
          </button>
        </form>
      </header>
      <nav className="dash-tabbar md:hidden" aria-label="Sevrii">
        {(["claude", "projects", "store", "chats", "payments"] as DashboardView[]).map((id) => {
          const it = ITEMS.find((x) => x.id === id)!;
          const on = view === id;
          return (
            <button key={id} type="button" onClick={() => open(id)} aria-current={on ? "page" : undefined} className={`dash-tab ${on ? "on" : ""}`} style={id !== "claude" && id !== "projects" ? { opacity: 0.45 } : undefined}>
              <span className="relative">
                <Icon id={id} size={24} />
                {id === "claude" && !claudeOn && <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full animate-pulse" style={{ background: "#3ddc84", boxShadow: "0 0 0 2px #000" }} />}
              </span>
              <span className="dash-tab-label">{id === "claude" ? "Claude" : id === "chats" ? "Chats" : es ? it.es : it.en}</span>
            </button>
          );
        })}
      </nav>

      {/* Desktop side menu, the same as the panel */}
      <aside className="hidden md:flex w-[224px] min-w-[224px] p-4 overflow-y-auto overflow-x-hidden shrink-0 sticky top-0 z-30 h-screen flex-col justify-between bg-pcard dash-rail" style={{ boxShadow: "1px 0 0 rgba(10,10,10,.06)" }}>
        <div className="min-w-0">
          <div className="flex items-center pl-2 mb-6 pt-1">
            <span className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/assets/sevrii-logo.png" alt="" className="h-7 w-7 object-contain" />
              <span className="text-[19px] font-medium tracking-[-0.02em] text-pfg">Sevrii</span>
            </span>
          </div>
          <nav className="flex flex-col" aria-label="Sevrii">
            {ITEMS.map((it, i) => {
              const locked = it.id !== "claude" && it.id !== "projects";
              const on = view === it.id;
              return (
                <div key={it.id}>
                  {(i === 1 || i === 2) && <div className={i === 1 ? "h-2" : "h-3"} />}
                  <button
                    type="button"
                    onClick={() => open(it.id)}
                    aria-current={on ? "page" : undefined}
                    title={locked ? (es ? "Primero elige qué vas a crear en Inicio" : "First choose what you'll create in Home") : undefined}
                    className={`dash-nav w-full ${it.sub ? "dash-sub mt-1" : ""} ${on ? "on" : ""} ${it.id === "claude" && !claudeOn ? "dash-nav-cta dash-blink" : ""}`}
                    style={locked ? { opacity: 0.45 } : undefined}
                  >
                    <Icon id={it.id} />
                    <span className="grow text-left whitespace-nowrap truncate">{it.id === "claude" && claudeOn ? "Claude" : es ? it.es : it.en}</span>
                    {it.soon && <span className="dash-soon">{t.dashboard.soon}</span>}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>
        <div className="flex flex-col gap-2.5 pt-4">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              {avatar}
              <div className="text-[12.5px] text-pfg2 truncate min-w-0">{email}</div>
            </div>
            <LangToggle />
          </div>
          <div className="flex items-center gap-4 px-1">
            <a href="/account" className="text-[12.5px] text-pmuted hover:text-pfg whitespace-nowrap">
              {es ? "Mi cuenta" : "My account"}
            </a>
            <form action={logoutAction}>
              <button type="submit" className="text-[12.5px] text-pmuted hover:text-pfg whitespace-nowrap">
                {t.dashboard.logout}
              </button>
            </form>
          </div>
        </div>
      </aside>

      <main className="dash-main grow min-w-0">
        {view === "claude" ? (
          <ClaudeView />
        ) : (
          <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen px-4 md:px-10 pt-6 md:pt-14 pb-12 md:pb-20">
            <div className="max-w-[1080px] mx-auto flex flex-col items-center gap-8">
              <div className="flex flex-col items-center gap-3 text-center max-w-[720px]">
                <span className="text-[13px] font-medium" style={{ color: "#15803D" }}>
                  {es ? "Bienvenido a Sevrii" : "Welcome to Sevrii"}
                </span>
                <h1 className="text-[32px] md:text-[44px] leading-[1.08] font-light tracking-[-0.03em] text-pfg">{t.start.title}</h1>
                <p className="text-[15.5px] leading-relaxed text-psub">{t.start.subtitle}</p>
              </div>
              {hint && (
                <div className="rounded-2xl px-4 py-3 text-[14px] font-medium" style={{ background: "#DCFCE7", color: "#15803D" }}>
                  {es ? "Primero elige qué vas a crear. Luego se abre todo tu panel." : "First choose what you'll create. Then your whole panel opens."}
                </div>
              )}
              <PathPicker initial={initial} />
              <a href="/panel-afiliado" className="text-[13.5px] text-psub hover:text-pfg underline underline-offset-4">
                {t.start.affiliateLink}
              </a>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
