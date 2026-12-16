"use client";

import HomeHero from "./HomeHero";
import HomeNotices from "./HomeNotices";
import { useClaudeStatus } from "./useClaudeStatus";
import { BRAIN_OFF } from "@/lib/brainOff";
import { useState, useTransition } from "react";
import { useLang } from "@/components/LangProvider";
import { PLAN_TEXT, PROJECTS_TEXT } from "@/lib/planI18n";
import { PLANS_TEXT } from "@/lib/plansI18n";
import { deleteProjectAction, switchProjectAction } from "@/app/actions";
import type { ClientBusiness, ClientProject, DashboardView } from "./types";
import { GREEN } from "@/lib/panel";
import { projectLabel } from "@/lib/site";

const MAX_PROJECTS = 10;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

// The owner's first name as they wrote it on their page ("Carlos Ruiz" → "Carlos"); none → just "Hola".
function firstName(owner: string): string {
  return owner.trim().split(/\s+/)[0] || "";
}

// Photo-less project cards: black and graphite, never a washed-out green.
// Same dark green as Inicio's globe.
const FILLS = [
  "radial-gradient(circle at 30% 20%, #1d5a45 0%, #0c2a20 55%, #05140f 100%)",
  "radial-gradient(circle at 70% 20%, #22634c 0%, #0e3025 55%, #061711 100%)",
  "radial-gradient(circle at 50% 10%, #184c3b 0%, #0a251c 55%, #04100c 100%)",
];

const TEXT = {
  es: {
    hello: (n: string) => (n ? `Hola, ${n}` : "Hola"),
    sub: "Estos son tus proyectos.",
    nextHead: "Esto es lo que sigue.",
    continue: "Continuar",
    next: {
      chats: (n: number) => (n === 1 ? "Tienes 1 chat sin leer" : `Tienes ${n} chats sin leer`),
      chatsSub: "Tus clientes te escribieron desde tu página.",
      plan: "Termina tu estrategia",
      planSub: "El Cerebro te hace unas preguntas y arma tu oferta.",
      store: "Publica tu página",
      storeSub: "Revisa tu página y publícala para recibir clientes.",
      marketing: "Arma tu marketing",
      marketingSub: "El chat de Marketing te propone tu estrategia de anuncios.",
      payments: "Conecta Pagos",
      paymentsSub: "Para cobrar a tus clientes desde tu página.",
      running: "Revisa tu marketing",
      runningSub: "Da el OK a cada campaña antes de lanzarla y mira sus resultados.",
    },
    progress: "Tu avance",
    progressSub: (done: number, total: number) => `${done} de ${total} pasos`,
    // The real order: strategy → page → payments (to charge) → ads.
    steps: ["Estrategia lista", "Página publicada", "Pagos conectados", "Marketing aprobado"],
    early: (prev: string) => `Pendiente: cuenta cuando completes «${prev}»`,
    views: "Visitas",
    contacts: "Contactos",
    unread: "Chats sin leer",
    edit: "Editar",
    done: "Listo",
    open: "Abierto",
    pageLive: "Publicada",
    pageDraft: "Borrador",
  },
  en: {
    hello: (n: string) => (n ? `Hi, ${n}` : "Hi"),
    sub: "Here are your projects.",
    nextHead: "Here's what's next.",
    continue: "Continue",
    next: {
      chats: (n: number) => (n === 1 ? "You have 1 unread chat" : `You have ${n} unread chats`),
      chatsSub: "Customers wrote to you from your page.",
      plan: "Finish your strategy",
      planSub: "The Brain asks a few questions and builds your offer.",
      store: "Publish your page",
      storeSub: "Review your page and publish it to get customers.",
      marketing: "Build your marketing",
      marketingSub: "The Marketing chat proposes your ad strategy.",
      payments: "Connect Payments",
      paymentsSub: "To charge your customers from your page.",
      running: "Check your marketing",
      runningSub: "Give your OK to each campaign before it launches and see its results.",
    },
    progress: "Your progress",
    progressSub: (done: number, total: number) => `${done} of ${total} steps`,
    steps: ["Strategy ready", "Page live", "Payments connected", "Marketing approved"],
    early: (prev: string) => `Pending: it counts once you complete "${prev}"`,
    views: "Visits",
    contacts: "Contacts",
    unread: "Unread chats",
    edit: "Edit",
    done: "Done",
    open: "Open",
    pageLive: "Live",
    pageDraft: "Draft",
  },
};

// Inicio: the greeting and every project first (as photo cards), then what's
// next in the open one: its next step, how far it is and its numbers. The tools
// live in the side menu.
export default function ProjectsView({
  projects,
  activeId,
  onNavigate,
  projectLimit = MAX_PROJECTS,
  business,
  unreadChats = 0,
  unpaidPackages = 0,
  userEmail = "",
}: {
  unpaidPackages?: number;
  projectLimit?: number;
  projects: ClientProject[];
  activeId: string;
  onNavigate: (view: DashboardView) => void;
  business: ClientBusiness;
  unreadChats?: number;
  userEmail?: string;
}) {
  const lang = useLang();
  const pt = PROJECTS_TEXT[lang];
  const tx = TEXT[lang];
  const lk = PLANS_TEXT[lang].lock;
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const atLimit = projects.length >= Math.min(MAX_PROJECTS, projectLimit);

  const active = projects.find((p) => p.id === activeId);
  const name = firstName(business.site.ownerName || active?.ownerName || projects.find((p) => p.ownerName)?.ownerName || "");
  void userEmail;
  const approved = Boolean(business.marketing.approvedAt);
  // While the Brain is off, there is no strategy step: the page comes first.
  // A Sevrii Work profile doesn't charge: no Payments step.
  const isWork = business.site.kind === "job";
  const flags = (BRAIN_OFF ? [business.published, business.payReady, approved] : [business.plan.ready, business.published, business.payReady, approved]).filter((_, i, all) => !(isWork && i === all.length - 2));
  const stepNames = (BRAIN_OFF ? tx.steps.slice(1) : tx.steps).filter((_, i, all) => !(isWork && i === all.length - 2));
  // A step only counts once every step before it is done; one done ahead of
  // time shows as such instead of skipping the line.
  const steps = flags.map((f, i) => f && flags.slice(0, i).every(Boolean));
  const early = flags.map((f, i) => f && !steps[i]);
  const done = steps.filter(Boolean).length;

  // The one thing to do next in the open project.
  const next: { title: string; sub: string; view: DashboardView } =
    unreadChats > 0
      ? { title: tx.next.chats(unreadChats), sub: tx.next.chatsSub, view: "chats" }
      : !business.plan.ready && !BRAIN_OFF
        ? { title: tx.next.plan, sub: tx.next.planSub, view: "plan" }
        : !business.published
          ? { title: tx.next.store, sub: tx.next.storeSub, view: "store" }
          : !business.payReady && !isWork
            ? { title: tx.next.payments, sub: tx.next.paymentsSub, view: "payments" }
            : unpaidPackages > 0 && !isWork
            ? lang === "es"
              ? { title: "Crea los pagos de tu página", sub: `Tus cobros están activos, pero ${unpaidPackages === 1 ? "tu paquete no tiene" : `${unpaidPackages} paquetes no tienen`} botón Pagar. Crea un link de pago para cada uno: es un solo toque.`, view: "payments" }
              : { title: "Create your page's payments", sub: `Payments are on, but ${unpaidPackages === 1 ? "your package has" : `${unpaidPackages} packages have`} no Pay button. Create a payment link for each one: it's one tap.`, view: "payments" }
            : !approved
            ? { title: tx.next.marketing, sub: tx.next.marketingSub, view: "marketing" }
            : { title: tx.next.running, sub: tx.next.runningSub, view: "marketing" };

  const shown = projects;
  const cover = business.site.coverUrl || active?.coverUrl || "";
  const contacts = business.callClicks + business.textClicks + business.whatsappClicks;
  const { connected: claudeOn } = useClaudeStatus();

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      <div className="max-w-[1120px] mx-auto px-4 md:px-10 pt-5 md:pt-14 pb-12 md:pb-20 flex flex-col gap-5 md:gap-6">
        {/* Payments on but packages without a payment link: no Pay button on the page yet. */}
        {unpaidPackages > 0 && !isWork && (
          <section className="pay-alert" role="alert">
            <span className="pay-alert-ic" aria-hidden="true">!</span>
            <div className="min-w-0 grow flex flex-col md:flex-row md:items-center gap-3 md:gap-6">
              <div className="min-w-0 grow">
                <div className="pay-alert-k">{lang === "es" ? "Importante · Falta un paso" : "Important · One step left"}</div>
                <h2 className="pay-alert-h">{lang === "es" ? "Crea los pagos de tu página" : "Create your page's payments"}</h2>
                <p className="pay-alert-p !mt-1">
                  {lang === "es"
                    ? `Tus cobros están activos, pero ${unpaidPackages === 1 ? "tu paquete no tiene" : `${unpaidPackages} paquetes no tienen`} botón Pagar: tus clientes todavía no te pueden pagar.`
                    : `Payments are on, but ${unpaidPackages === 1 ? "your package has" : `${unpaidPackages} packages have`} no Pay button: customers can't pay you yet.`}
                </p>
              </div>
              <button type="button" onClick={() => onNavigate("payments")} className="pay-alert-btn !mt-0 shrink-0 self-start md:self-center">
                {lang === "es" ? "Crear los pagos" : "Create the payments"} <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>
        )}

        {/* The page's numbers, the greeting and the visitors' map */}
        <HomeHero businessId={business.id} name={name} lang={lang} />

        {/* The latest notifications (all of them: the bell at the top of the menu) */}
        <HomeNotices lang={lang === "en" ? "en" : "es"} onOpen={() => onNavigate("notices")} />

        {/* New: run Sevrii from Claude (MCP connector) */}
        <button
          type="button"
          onClick={() => onNavigate("claude")}
          className="glow-card text-left p-5 md:p-7 flex flex-col md:flex-row md:items-center gap-4 md:gap-8 transition hover:-translate-y-0.5"
        >
          <span className="shrink-0 h-12 w-12 md:h-14 md:w-14 rounded-2xl flex items-center justify-center text-white text-[24px]" style={{ background: "#15803D" }} aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></svg>
          </span>
          <span className="min-w-0 grow flex flex-col gap-1.5">
            <span className="glow-n !text-[13.5px]">
              Claude{" "}
              {claudeOn ? (
                <span className="glow-tag inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#3ddc84", boxShadow: "0 0 8px #3ddc84" }} />
                  {lang === "es" ? "Conectado" : "Connected"}
                </span>
              ) : (
                <span className="glow-tag">{lang === "es" ? "Nuevo" : "New"}</span>
              )}
            </span>
            <span className="text-[22px] md:text-[28px] leading-[1.1] font-[350] tracking-[-0.02em] text-white">
              {claudeOn ? (lang === "es" ? "Claude ya está conectado" : "Claude is connected") : lang === "es" ? "Maneja tu negocio desde Claude" : "Run your business from Claude"}
            </span>
            <span className="text-[14.5px] leading-relaxed" style={{ color: "rgba(255,255,255,.7)" }}>
              {lang === "es" ? "Pídele que responda tus chats, que te dé tus ventas, que cambie un precio o que cree un link de pago." : "Ask it to answer your chats, check your sales, change a price or create a payment link."}
            </span>
          </span>
          <span className="glow-btn shrink-0 self-start md:self-center">{claudeOn ? (lang === "es" ? "Ver qué pedirle" : "What to ask") : lang === "es" ? "Conectar Claude" : "Connect Claude"} →</span>
        </button>

        <div className="home-green flex flex-col gap-5 md:gap-6">

        {/* Below: what's next in the open project */}
        <div className="dash-on-dark pt-6 md:pt-10">
          <h2 className="text-[28px] md:text-[34px] leading-[1.1] font-medium tracking-[-0.025em] text-pfg break-words">{business.name}</h2>
          <p className="text-[28px] md:text-[34px] leading-[1.1] font-medium tracking-[-0.025em] text-pfaint">{tx.nextHead}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-5 md:gap-6">
          {/* Pick up where you left off */}
          <section className="p-card p-5 md:p-7 flex flex-col gap-5">
            <div className="flex items-start gap-4">
              <div className="min-w-0 grow flex flex-col gap-1.5">
                <span className="p-eyebrow">{business.name}</span>
                <span className="text-[24px] md:text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-pfg">{next.title}</span>
                <span className="text-[15.5px] md:text-[16.5px] text-pmuted leading-snug">{next.sub}</span>
              </div>
              <Thumb src={cover} label={business.name} size={96} />
            </div>
            <button type="button" onClick={() => onNavigate(next.view)} className="p-btn full">
              {tx.continue}
            </button>
          </section>

          {/* Progress ring + checklist */}
          <section className="p-card p-5 md:p-7 flex items-center gap-5 md:gap-6">
            <Ring value={done / steps.length} label={`${done}/${steps.length}`} />
            <div className="min-w-0 flex flex-col gap-2">
              <span className="text-[20px] font-medium tracking-[-0.01em] text-pfg">{tx.progress}</span>
              <span className="text-[14px] text-pmuted -mt-1.5">{tx.progressSub(done, steps.length)}</span>
              <ul className="flex flex-col gap-1.5 mt-1">
                {stepNames.map((s, i) => (
                  <li key={s} className="flex items-center gap-2.5 text-[14.5px]" style={{ color: steps[i] ? "#fff" : "rgba(255,255,255,.5)" }}>
                    <span className="h-5 w-5 rounded-full flex items-center justify-center shrink-0" style={steps[i] ? { background: "#3ddc84" } : { boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,.3)" }}>
                      {steps[i] && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#04150c" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </span>
                    <span className="min-w-0">
                      {s}
                      {early[i] && <span className="block text-[12px] text-pmuted leading-snug">{tx.early(stepNames[flags.findIndex((f) => !f)] ?? "")}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        {/* Numbers */}
        <section className="grid grid-cols-3 gap-3 md:gap-5">
          <Stat label={tx.views} value={business.pageViews} />
          <Stat label={tx.contacts} value={contacts} />
          <Stat label={tx.unread} value={unreadChats} accent={unreadChats > 0} onClick={() => onNavigate("chats")} />
        </section>

        </div>

        <p className="sr-only">
          {PLAN_TEXT[lang].nav.projects}: {projects.length}
        </p>
      </div>
    </div>
  );
}

function Thumb({ src, label, size }: { src: string; label: string; size: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="rounded-[20px] object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-[20px] shrink-0 flex items-center justify-center text-white text-[26px] font-medium" style={{ width: size, height: size, background: "radial-gradient(circle at 30% 20%, #2a7a5c 0%, #123d2f 60%, #08201a 100%)" }}>
      {initials(label)}
    </span>
  );
}

function Ring({ value, label }: { value: number; label: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0 h-[112px] w-[112px] md:h-[124px] md:w-[124px]">
      <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="56" cy="56" r={r} fill="none" strokeWidth="10" className="p-ring-track" />
        <circle cx="56" cy="56" r={r} fill="none" strokeWidth="10" strokeLinecap="round" className="p-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.02, Math.min(1, value)))} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[24px] font-medium tracking-[-0.02em] text-pfg">{label}</span>
    </span>
  );
}

function Stat({ label, value, accent = false, onClick }: { label: string; value: number; accent?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className="text-[13px] md:text-[14px] text-pmuted">{label}</span>
      <span className="text-[30px] md:text-[40px] leading-none font-medium tracking-[-0.03em] tabular-nums" style={{ color: accent ? "#3ddc84" : "#fff" }}>
        {value.toLocaleString("en-US")}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="p-card p-4 md:p-6 flex flex-col gap-3 text-left">
      {body}
    </button>
  ) : (
    <div className="p-card p-4 md:p-6 flex flex-col gap-3">{body}</div>
  );
}

function Tag({ children, green = false }: { children: React.ReactNode; green?: boolean }) {
  return (
    <span className="h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center" style={green ? { background: GREEN, color: "#fff" } : { background: "rgba(255,255,255,.14)", color: "#fff", backdropFilter: "blur(8px)" }}>
      {children}
    </span>
  );
}
