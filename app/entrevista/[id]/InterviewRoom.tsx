"use client";

import { useEffect, useRef, useState } from "react";
import DailyIframe, { type DailyCall } from "@daily-co/daily-js";

// The video itself is Daily's ready-made call (camera, microphone, chat,
// screen), dressed in Sevrii's night green.

const THEME = {
  colors: {
    accent: "#16A34A",
    accentText: "#FFFFFF",
    background: "#03120A",
    backgroundAccent: "#0B2417",
    baseText: "#FFFFFF",
    border: "#1C3A2A",
    mainAreaBg: "#020A06",
    mainAreaBgAccent: "#0B2417",
    mainAreaText: "#FFFFFF",
    supportiveText: "#9FB8AA",
  },
};

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 2.5a6 6 0 0 0-6 6c0 4.5 6 11 6 11s6-6.5 6-11a6 6 0 0 0-6-6z" />
      <circle cx="12" cy="8.5" r="2.2" />
    </svg>
  );
}

function Shell({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="ivr">
      <header className="ivr-top">
        <a href="/" aria-label="Sevrii" className="ivr-logo">
          <Logo />
        </a>
        <div className="min-w-0">
          <div className="ivr-title">{title}</div>
          {sub && <div className="ivr-sub">{sub}</div>}
        </div>
      </header>
      {children}
    </main>
  );
}

export default function InterviewRoom({ lang, title, sub, url, token, back, call: isCall = false }: { lang: "es" | "en"; title: string; sub: string; url: string; token: string; back: string; call?: boolean }) {
  const es = lang === "es";
  const box = useRef<HTMLDivElement>(null);
  const call = useRef<DailyCall | null>(null);
  const [left, setLeft] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!box.current || call.current) return;
    try {
      const frame = DailyIframe.createFrame(box.current, {
        showLeaveButton: true,
        showFullscreenButton: true,
        iframeStyle: { width: "100%", height: "100%", border: "0", borderRadius: "22px" },
        theme: THEME,
        lang,
      });
      call.current = frame;
      frame.on("left-meeting", () => setLeft(true));
      frame.on("error", () => setFailed(true));
      frame.join({ url, token }).catch(() => setFailed(true));
    } catch {
      setFailed(true);
    }
    return () => {
      call.current?.destroy().catch(() => {});
      call.current = null;
    };
  }, [url, token, lang]);

  if (left)
    return (
      <Shell title={title} sub={sub}>
        <div className="ivr-msg">
          <h1>{isCall ? (es ? "Terminó la videollamada" : "The video call is over") : es ? "Terminó la entrevista" : "The interview is over"}</h1>
          <p>{es ? "Puedes seguir la conversación en el chat." : "You can keep talking in the chat."}</p>
          <div className="ivr-btns">
            <button type="button" className="ivr-ghost" onClick={() => window.location.reload()}>
              {es ? "Volver a entrar" : "Join again"}
            </button>
            <a className="ivr-cta" href={back}>
              {es ? "Ir al chat" : "Go to the chat"}
            </a>
          </div>
        </div>
      </Shell>
    );

  return (
    <Shell title={title} sub={sub}>
      {failed ? (
        <div className="ivr-msg">
          <h1>{es ? "No se pudo abrir la videollamada" : "Couldn't open the video call"}</h1>
          <p>{es ? "Revisa que el navegador tenga permiso para la cámara y el micrófono, y vuelve a intentarlo." : "Check that your browser may use the camera and microphone, and try again."}</p>
          <div className="ivr-btns">
            <button type="button" className="ivr-cta" onClick={() => window.location.reload()}>
              {es ? "Intentar otra vez" : "Try again"}
            </button>
          </div>
        </div>
      ) : (
        <div className="ivr-frame" ref={box} />
      )}
    </Shell>
  );
}

// Before the room opens, or when it can't open.
export function InterviewWait({
  lang,
  title,
  kind,
  startsAt,
  opensAt,
  back,
  call = false,
}: {
  call?: boolean;
  lang: "es" | "en";
  title: string;
  kind: "early" | "pending" | "closed" | "video-off" | "error" | "noaccess";
  startsAt?: string | null;
  opensAt?: number;
  back: string;
}) {
  const es = lang === "es";
  const [, tick] = useState(0);
  useEffect(() => {
    if (kind !== "early" || !opensAt) return;
    const id = setInterval(() => {
      if (Date.now() >= opensAt) window.location.reload();
      else tick((n) => n + 1);
    }, 15000);
    return () => clearInterval(id);
  }, [kind, opensAt]);
  const when = startsAt
    ? new Date(startsAt).toLocaleString(es ? "es-US" : "en-US", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
    : "";
  const N = call ? (es ? "videollamada" : "video call") : es ? "entrevista" : "interview";
  const text = {
    early: [es ? `La ${N} todavía no empieza` : `The ${N} hasn't started yet`, es ? `Es el ${when} (tu hora). La sala se abre 10 minutos antes: deja esta página abierta y entra sola.` : `It's on ${when} (your time). The room opens 10 minutes before: leave this page open and it'll join by itself.`],
    pending: [es ? `La ${N} aún no está confirmada` : `The ${N} isn't confirmed yet`, es ? "Cuando la otra persona la acepte, podrás entrar desde aquí." : "Once the other person accepts it, you can join from here."],
    closed: [es ? `Esta ${N} ya no está disponible` : `This ${N} isn't available`, es ? "Se canceló, venció o ya terminó. Pueden acordar otra en el chat." : "It was canceled, expired or is over. You can set up another one in the chat."],
    "video-off": [es ? "La videollamada se está activando" : "Video calls are being turned on", es ? "Inténtalo de nuevo en unos minutos." : "Try again in a few minutes."],
    error: [es ? "No se pudo abrir la sala" : "Couldn't open the room", es ? "Inténtalo otra vez en un momento." : "Try again in a moment."],
    noaccess: [es ? `Entra con tu cuenta para ver esta ${N}` : `Sign in to see this ${N}`, es ? "Usa el link que te llegó por correo, o inicia sesión en Sevrii." : "Use the link from your email, or sign in to Sevrii."],
  }[kind];
  return (
    <Shell title={title}>
      <div className="ivr-msg">
        <span className="ivr-ico">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#3ddc84" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="6" width="13" height="12" rx="2.5" />
            <path d="M16 10l5-3v10l-5-3" />
          </svg>
        </span>
        <h1>{text[0]}</h1>
        <p>{text[1]}</p>
        <div className="ivr-btns">
          {kind === "error" || kind === "video-off" ? (
            <button type="button" className="ivr-cta" onClick={() => window.location.reload()}>
              {es ? "Intentar otra vez" : "Try again"}
            </button>
          ) : (
            <a className="ivr-cta" href={back}>
              {kind === "noaccess" ? (es ? "Iniciar sesión" : "Sign in") : es ? "Ir al chat" : "Go to the chat"}
            </a>
          )}
        </div>
      </div>
    </Shell>
  );
}
