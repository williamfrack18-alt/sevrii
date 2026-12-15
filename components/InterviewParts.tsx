"use client";

import { useEffect, useMemo, useState } from "react";
import type { InterviewView } from "@/app/interviewActions";

// The video interview pieces shared by the job profile's chat (the company) and
// the owner's Conversations (the person looking for work): the day-and-time
// picker and the invitation card inside the chat.

const T = {
  es: {
    title: "Entrevista por video",
    pickIntro: (who: string) => `${who} recibe la invitación en su chat y por correo. La entrevista es aquí mismo en Sevrii: nadie instala nada.`,
    proposeIntro: "Elige otro día y hora. Le llega a la empresa por correo para que la confirme.",
    day: "DÍA",
    hour: "HORA",
    today: "Hoy",
    tomorrow: "Mañana",
    send: "Enviar invitación",
    sendNew: "Proponer esta hora",
    now: "Entrar ahora mismo",
    cancel: "Cerrar",
    invite: "Invitación a entrevista",
    byVideo: "por video, en Sevrii",
    rightNow: "Ahora mismo",
    yourTime: "Tu hora · unos 30 minutos",
    accept: "Aceptar",
    other: "Otra hora",
    confirm: "Confirmar",
    cantMake: "No puedo",
    waiting: "Esperando respuesta…",
    cancelIv: "Cancelar entrevista",
    confirmed: "Confirmada",
    opensSoon: "La sala se abre 10 minutos antes.",
    join: "Entrar a la entrevista",
    declined: "No se pudo en esa hora.",
    canceled: "Entrevista cancelada.",
    expired: "Esta invitación ya venció.",
    over: "La entrevista ya terminó.",
    notReady: "La videollamada se está activando. Inténtalo en unos minutos.",
    calendar: "Agregar al calendario",
    pickTime: "Elige una hora",
  },
  en: {
    title: "Video interview",
    pickIntro: (who: string) => `${who} gets the invitation in their chat and by email. The interview happens right here on Sevrii: nobody installs anything.`,
    proposeIntro: "Pick another day and time. The company gets it by email to confirm it.",
    day: "DAY",
    hour: "TIME",
    today: "Today",
    tomorrow: "Tomorrow",
    send: "Send invitation",
    sendNew: "Suggest this time",
    now: "Start right now",
    cancel: "Close",
    invite: "Interview invitation",
    byVideo: "by video, on Sevrii",
    rightNow: "Right now",
    yourTime: "Your time · about 30 minutes",
    accept: "Accept",
    other: "Another time",
    confirm: "Confirm",
    cantMake: "Can't make it",
    waiting: "Waiting for an answer…",
    cancelIv: "Cancel interview",
    confirmed: "Confirmed",
    opensSoon: "The room opens 10 minutes before.",
    join: "Join the interview",
    declined: "That time didn't work.",
    canceled: "Interview canceled.",
    expired: "This invitation expired.",
    over: "The interview is over.",
    notReady: "Video calls are being turned on. Try again in a few minutes.",
    calendar: "Add to calendar",
    pickTime: "Pick a time",
  },
};

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];

export function VideoIcon({ size = 18, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="13" height="12" rx="2.5" />
      <path d="M16 10l5-3v10l-5-3" />
    </svg>
  );
}

// Day and time (in the viewer's own time zone), or right now.
export function InterviewPicker({
  lang,
  who,
  mode,
  busy,
  onPick,
  onClose,
}: {
  lang: "es" | "en";
  who: string;
  mode: "invite" | "propose";
  busy: boolean;
  onPick: (startsAt: string | null) => void;
  onClose: () => void;
}) {
  const t = T[lang];
  const loc = lang === "es" ? "es-US" : "en-US";
  const days = useMemo(() => {
    const out: Date[] = [];
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    for (let i = 0; i < 7; i++) out.push(new Date(d.getTime() + i * 86400000));
    return out;
  }, []);
  const [day, setDay] = useState(1);
  const [hour, setHour] = useState<number | null>(null);
  const slot = (h: number) => {
    const d = new Date(days[day]);
    d.setHours(h, 0, 0, 0);
    return d;
  };
  const past = (h: number) => slot(h).getTime() < Date.now() + 15 * 60 * 1000;
  const dayLabel = (d: Date, i: number) => (i === 0 ? t.today : i === 1 ? t.tomorrow : d.toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(/^\p{L}/u, (c) => c.toUpperCase()));
  const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });

  return (
    <div className="iv-layer" role="dialog" aria-modal="true" aria-label={t.title}>
      <button type="button" className="iv-dim" aria-label={t.cancel} onClick={onClose} />
      <div className="iv-sheet">
        <div className="iv-sheet-head">
          <h3>{t.title}</h3>
          <button type="button" className="iv-x" onClick={onClose} aria-label={t.cancel}>
            ×
          </button>
        </div>
        <p className="iv-intro">{mode === "invite" ? t.pickIntro(who) : t.proposeIntro}</p>
        <div className="iv-lbl">{t.day}</div>
        <div className="iv-chips">
          {days.map((d, i) => (
            <button key={i} type="button" className={`iv-chip ${day === i ? "on" : ""}`} onClick={() => { setDay(i); setHour(null); }}>
              {dayLabel(d, i)}
            </button>
          ))}
        </div>
        <div className="iv-lbl">{t.hour}</div>
        <div className="iv-chips">
          {HOURS.map((h) => (
            <button key={h} type="button" disabled={past(h)} className={`iv-chip ${hour === h ? "on" : ""}`} onClick={() => setHour(h)}>
              {hourLabel(h)}
            </button>
          ))}
        </div>
        <button type="button" className="iv-cta" disabled={busy || hour === null} onClick={() => hour !== null && onPick(slot(hour).toISOString())}>
          {hour === null ? t.pickTime : mode === "invite" ? t.send : t.sendNew}
        </button>
        {mode === "invite" && (
          <button type="button" className="iv-ghost" disabled={busy} onClick={() => onPick(null)}>
            {t.now}
          </button>
        )}
      </div>
    </div>
  );
}

type Act = "accept" | "propose" | "cancel";

// The invitation inside the chat. `run` loads (or changes) it from the server
// for this viewer's side.
export function InterviewCard({
  lang,
  side,
  who,
  run,
  calendar,
}: {
  lang: "es" | "en";
  side: "employer" | "candidate";
  who: string;
  run: (act?: Act, startsAt?: string | null) => Promise<InterviewView | null>;
  calendar?: () => Promise<string>;
}) {
  const t = T[lang];
  const loc = lang === "es" ? "es-US" : "en-US";
  const [iv, setIv] = useState<InterviewView | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => run().then((v) => alive && v && setIv(v)).catch(() => {});
    load();
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 20000);
    const clock = setInterval(() => tick((n) => n + 1), 30000);
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(clock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(a: Act, startsAt?: string | null) {
    setBusy(true);
    try {
      const v = await run(a, startsAt);
      if (v) setIv(v);
      setPicking(false);
    } finally {
      setBusy(false);
    }
  }

  async function addToCalendar() {
    const url = calendar ? await calendar().catch(() => "") : "";
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  if (!iv) return <div className="iv-card iv-loading" aria-busy="true" />;
  const live = iv.status === "proposed" || iv.status === "accepted";
  const whenText = iv.startsAt
    ? new Date(iv.startsAt).toLocaleString(loc, { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).replace(/^\w/, (c) => c.toUpperCase())
    : t.rightNow;
  const open = iv.status === "accepted" && Date.now() >= iv.opensAt;

  return (
    <div className={`iv-card ${live ? "" : "iv-off"}`}>
      <div className="iv-card-head">
        <span className="iv-ico">
          <VideoIcon size={18} color="#3ddc84" />
        </span>
        <span>
          <b>{t.invite}</b>
          <small>{t.byVideo}</small>
        </span>
      </div>
      <div className="iv-card-body">
        <div className="iv-when">{whenText}</div>
        <div className="iv-sub">{iv.status === "accepted" ? `✓ ${t.confirmed} · ${iv.startsAt ? t.yourTime : ""}`.replace(/ · $/, "") : t.yourTime}</div>

        {iv.status === "proposed" && !iv.mine && (
          <div className="iv-btns">
            <button type="button" className="iv-ok" disabled={busy} onClick={() => act("accept")}>
              {side === "candidate" ? t.accept : t.confirm}
            </button>
            {side === "candidate" ? (
              <button type="button" className="iv-no" disabled={busy} onClick={() => setPicking(true)}>
                {t.other}
              </button>
            ) : (
              <button type="button" className="iv-no" disabled={busy} onClick={() => act("cancel")}>
                {t.cantMake}
              </button>
            )}
          </div>
        )}
        {iv.status === "proposed" && iv.mine && (
          <div className="iv-wait">
            <span>{t.waiting}</span>
            <button type="button" className="iv-link" disabled={busy} onClick={() => act("cancel")}>
              {t.cancelIv}
            </button>
          </div>
        )}
        {iv.status === "accepted" && (
          <>
            {open && iv.joinUrl ? (
              iv.videoReady ? (
                <a className="iv-join" href={iv.joinUrl} target="_blank" rel="noopener">
                  <VideoIcon size={17} color="#fff" />
                  {t.join}
                </a>
              ) : (
                <p className="iv-note">{t.notReady}</p>
              )
            ) : (
              <p className="iv-note">{t.opensSoon}</p>
            )}
            <div className="iv-wait">
              {calendar && iv.startsAt && !open ? (
                <button type="button" className="iv-link" onClick={addToCalendar}>
                  {t.calendar}
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="iv-link" disabled={busy} onClick={() => act("cancel")}>
                {t.cancelIv}
              </button>
            </div>
          </>
        )}
        {!live && <p className="iv-note">{t[iv.status as "declined" | "canceled" | "expired" | "over"]}</p>}
      </div>
      {picking && <InterviewPicker lang={lang} who={who} mode="propose" busy={busy} onPick={(s) => act("propose", s)} onClose={() => setPicking(false)} />}
    </div>
  );
}
