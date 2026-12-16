"use client";

import { useEffect, useState } from "react";
import { ownerReviewsAction, replyReviewAction, reportReviewAction, type OwnerReview } from "@/app/reviewActions";
import { cachedView, loadView, putView } from "./viewCache";

// Store → Reseñas: the verified reviews customers left (only people who paid
// inside Sevrii). The owner sees the summary, answers each one in public or
// reports a fake one.

const T = {
  es: {
    title: "Reseñas",
    sub: "Lo que dicen tus clientes. Solo pueden reseñarte quienes te pagaron dentro de Sevrii, por eso cada una es una compra verificada.",
    avg: "Promedio",
    total: "Reseñas",
    pending: "Sin responder",
    all: "Todas",
    toAnswer: "Sin responder",
    emptyTitle: "Todavía no tienes reseñas",
    emptyText: "Las dejan los clientes que te pagan por Sevrii. Sevrii se las pide por ti: al pagar, y con un recordatorio por correo a los 3 y a los 10 días.",
    seePage: "Ver cómo se ven en mi página",
    tip: "Responder cada reseña (también las buenas) da confianza: los clientes nuevos ven que estás pendiente.",
    reply: "Responder",
    edit: "Editar respuesta",
    replyPh: "Gracias por tu reseña, fue un gusto atenderte…",
    save: "Publicar respuesta",
    saving: "Guardando…",
    report: "Reportar",
    reportPh: "¿Por qué es falsa u ofensiva?",
    reportSend: "Enviar reporte",
    reported: "Reportada: Sevrii la está revisando.",
    hidden: "Oculta por Sevrii",
    failed: "No se pudo. Inténtalo de nuevo.",
    cancel: "Cancelar",
    yourReply: "Tu respuesta (pública)",
    verified: "Compra verificada",
    noText: "Dejó solo las estrellas.",
  },
  en: {
    title: "Reviews",
    sub: "What your customers say. Only people who paid you inside Sevrii can review you, so each one is a verified purchase.",
    avg: "Average",
    total: "Reviews",
    pending: "Not answered",
    all: "All",
    toAnswer: "Not answered",
    emptyTitle: "No reviews yet",
    emptyText: "Customers who pay you through Sevrii leave them. Sevrii asks for them for you: when they pay, and with an email reminder after 3 and 10 days.",
    seePage: "See how they look on my page",
    tip: "Answering every review (the good ones too) builds trust: new customers see you're paying attention.",
    reply: "Reply",
    edit: "Edit reply",
    replyPh: "Thanks for your review, it was a pleasure…",
    save: "Post reply",
    saving: "Saving…",
    report: "Report",
    reportPh: "Why is it fake or offensive?",
    reportSend: "Send report",
    reported: "Reported: Sevrii is reviewing it.",
    hidden: "Hidden by Sevrii",
    failed: "That didn't work. Try again.",
    cancel: "Cancel",
    yourReply: "Your reply (public)",
    verified: "Verified purchase",
    noText: "Left only the stars.",
  },
};

type State = { list: OwnerReview[]; avg: number | null; count: number; stars?: number[] };

export default function ReviewsView({ businessId, lang, slug }: { businessId: string; lang: "es" | "en"; slug: string }) {
  const t = T[lang];
  const key = `reviews:${businessId}`;
  const [state, setState] = useState<State | null>(() => cachedView<State>(key));
  const [filter, setFilter] = useState<"all" | "todo">("all");

  useEffect(() => {
    let alive = true;
    loadView(key, ownerReviewsAction)
      .then((s) => {
        if (alive && s) {
          setState(s);
          putView(key, s);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key]);

  const update = (id: string, patch: Partial<OwnerReview>) =>
    setState((s) => {
      const next = s ? { ...s, list: s.list.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : s;
      if (next) putView(key, next);
      return next;
    });

  const list = state?.list ?? [];
  const todo = list.filter((r) => !r.reply && !r.hidden);
  const shown = filter === "todo" ? todo : list;
  const stars = state?.stars ?? [5, 4, 3, 2, 1].map((n) => list.filter((r) => r.rating === n).length);
  const avg = state?.avg ?? null;

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      <div className="max-w-[1120px] mx-auto px-4 md:px-10 pt-5 md:pt-14 pb-12 md:pb-20 flex flex-col gap-6 md:gap-8">
        <header className="calls-hero">
          <div className="calls-hero-top">
            <span className="calls-hero-ico rvw-hero-ico" aria-hidden="true">★</span>
            <div className="min-w-0">
              <h1>{t.title}</h1>
              <p>{t.sub}</p>
            </div>
          </div>
          <div className="rvw-top">
            <div className="calls-kpis">
              <div>
                <span>{t.avg}</span>
                <b>{avg !== null ? avg.toFixed(1) : "—"} <em className="rvw-kpi-star">★</em></b>
              </div>
              <div>
                <span>{t.total}</span>
                <b>{state?.count ?? 0}</b>
              </div>
              <div className={todo.length ? "hot" : ""}>
                <span>{t.pending}</span>
                <b>{todo.length}</b>
              </div>
            </div>
            {list.length > 0 && (
              <ul className="rvw-bars">
                {[5, 4, 3, 2, 1].map((n, i) => (
                  <li key={n}>
                    <span>{n} ★</span>
                    <span className="rvw-bar">
                      <span style={{ width: `${state?.count ? Math.round((stars[i] / state.count) * 100) : 0}%` }} />
                    </span>
                    <span className="rvw-n">{stars[i]}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </header>

        {state && list.length === 0 && (
          <section className="calls-empty">
            <h2>{t.emptyTitle}</h2>
            <p>{t.emptyText}</p>
            <a href={`/site/${slug}#resenas`} target="_blank" rel="noopener" className="calls-cta">
              {t.seePage}
            </a>
          </section>
        )}

        {list.length > 0 && (
          <>
            <div className="rvw-bar-row">
              <div className="rvw-filter" role="tablist">
                <button type="button" className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
                  {t.all} <em>{list.length}</em>
                </button>
                <button type="button" className={filter === "todo" ? "on" : ""} onClick={() => setFilter("todo")}>
                  {t.toAnswer} <em>{todo.length}</em>
                </button>
              </div>
              <a href={`/site/${slug}#resenas`} target="_blank" rel="noopener" className="rvw-see">
                {t.seePage} ↗
              </a>
            </div>
            <p className="rvw-tip">💡 {t.tip}</p>
            <div className="rvw-grid">
              {shown.map((r) => (
                <ReviewCard key={r.id} r={r} t={t} lang={lang} onChange={(p) => update(r.id, p)} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ReviewCard({ r, t, lang, onChange }: { r: OwnerReview; t: (typeof T)["es"]; lang: "es" | "en"; onChange: (p: Partial<OwnerReview>) => void }) {
  const [reply, setReply] = useState(r.reply);
  const [mode, setMode] = useState<"" | "reply" | "report">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const date = r.createdAt ? new Date(r.createdAt).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric" }) : "";

  async function saveReply() {
    setBusy(true);
    setMsg("");
    try {
      if (await replyReviewAction(r.id, reply)) {
        onChange({ reply: reply.trim() });
        setMode("");
      } else setMsg(t.failed);
    } catch {
      setMsg(t.failed);
    }
    setBusy(false);
  }
  async function sendReport() {
    setBusy(true);
    setMsg("");
    try {
      if (await reportReviewAction(r.id, reason)) {
        onChange({ reported: true });
        setMode("");
      } else setMsg(t.failed);
    } catch {
      setMsg(t.failed);
    }
    setBusy(false);
  }

  return (
    <article className={`rvw-card${r.hidden ? " off" : ""}`}>
      <div className="rvw-head">
        <span className="rvw-av" aria-hidden="true">{(r.name || "?").trim().charAt(0).toUpperCase()}</span>
        <span className="rvw-who">
          <b>{r.name}</b>
          <small>✓ {t.verified} · {date}</small>
        </span>
        <span className="rvw-stars" aria-label={`${r.rating}/5`}>
          {"★★★★★".slice(0, r.rating)}
          <span className="off">{"★★★★★".slice(r.rating)}</span>
        </span>
      </div>
      <p className={`rvw-text${r.text ? "" : " muted"}`}>{r.text || t.noText}</p>
      {r.hidden && <p className="rvw-flag bad">{t.hidden}</p>}
      {r.reported && !r.hidden && <p className="rvw-flag">{t.reported}</p>}
      {r.reply && mode !== "reply" && (
        <div className="rvw-reply">
          <small>{t.yourReply}</small>
          <p>{r.reply}</p>
        </div>
      )}
      {mode === "reply" ? (
        <div className="rvw-form">
          <textarea rows={3} maxLength={600} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t.replyPh} autoFocus />
          <div className="rvw-actions">
            <button type="button" className="rvw-btn" disabled={busy || !reply.trim()} onClick={saveReply}>
              {busy ? t.saving : t.save}
            </button>
            <button type="button" className="rvw-link" onClick={() => setMode("")}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : mode === "report" ? (
        <div className="rvw-form">
          <input maxLength={400} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reportPh} autoFocus />
          <div className="rvw-actions">
            <button type="button" className="rvw-btn bad" disabled={busy} onClick={sendReport}>
              {t.reportSend}
            </button>
            <button type="button" className="rvw-link" onClick={() => setMode("")}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="rvw-actions">
          <button type="button" className={r.reply ? "rvw-btn ghost" : "rvw-btn"} onClick={() => setMode("reply")}>
            {r.reply ? t.edit : t.reply}
          </button>
          {!r.reported && (
            <button type="button" className="rvw-link" onClick={() => setMode("report")}>
              {t.report}
            </button>
          )}
        </div>
      )}
      {msg && <p className="rvw-flag bad">{msg}</p>}
    </article>
  );
}
