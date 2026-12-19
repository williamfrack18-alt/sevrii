"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { addAdVideoAction, orderMarketingAction, removeAdVideoAction, simpleMarketingAction, stopDailyMarketingAction, type SimpleCampaign, type SimpleMarketing } from "@/app/adVideoActions";
import { cachedView, loadView, putView } from "./viewCache";
import type { ClientBusiness } from "./types";

// Marketing: the owner only puts in the money. Sevrii decides the strategy and
// where to advertise (Google, YouTube, Instagram or Facebook), makes the ad,
// runs it and shows here what it brought: how many saw it, visited, wrote and
// paid. Videos are optional: they're used when the channel takes video.

const DAY_OPTIONS = [1, 3, 5, 7, 10, 14, 21, 30, 45, 60];
const DAILY_MIN = 10;
const DAILY_MAX = 1000;
const MAX_DAYS = 60;

// What each ad dollar brings, from published US averages (all industries):
//   Google search  WordStream/LocaliQ 2026: $5.42 a click, 6.64% click, $66.69 a contact.
//   Facebook       LocaliQ 2026: traffic ads $0.60 a click at 1.93%; lead ads $27.39 a contact.
//   Instagram      WebFX 2025: feed $7.68 per 1,000 views, $3.35 a click; contacts as Facebook (Meta).
//   YouTube        StoreGrowers/WebFX 2026: $9.29 per 1,000 views, ~$3.56 a click, ~$60 a contact.
// Sevrii picks the channel, so the estimate is the average of the four.
// Shown as a range (±30%) around it, never a promise.
const CHANNEL_RATES = [
  { id: "google", name: "Google", views: 1 / 5.42 / 0.0664, visits: 1 / 5.42, contacts: 1 / 66.69 },
  { id: "facebook", name: "Facebook", views: 1 / 0.6 / 0.0193, visits: 1 / 0.6, contacts: 1 / 27.39 },
  { id: "instagram", name: "Instagram", views: 1000 / 7.68, visits: 1 / 3.35, contacts: 1 / 27.39 },
  { id: "youtube", name: "YouTube", views: 1000 / 9.29, visits: 1 / 3.56, contacts: 1 / 60 },
];
const avgRate = (k: "views" | "visits" | "contacts") => CHANNEL_RATES.reduce((n, c) => n + c[k], 0) / CHANNEL_RATES.length;
const PER_DOLLAR = { views: avgRate("views"), visits: avgRate("visits"), contacts: avgRate("contacts") };

function estimate(totalUsd: number, feePct: number, creditUsd: number) {
  const ads = totalUsd * (1 - feePct / 100) + creditUsd;
  const visits = ads * PER_DOLLAR.visits;
  const views = ads * PER_DOLLAR.views;
  const chats = ads * PER_DOLLAR.contacts;
  const lo = (x: number) => Math.max(0, Math.round(x * 0.7));
  const hi = (x: number) => Math.max(1, Math.round(x * 1.3));
  const round = (x: number) => (x >= 1000 ? Math.round(x / 100) * 100 : Math.round(x / 10) * 10);
  return {
    lowVisits: Math.max(1, lo(visits)),
    highVisits: Math.max(2, hi(visits)),
    lowChats: lo(chats),
    highChats: hi(chats),
    lowPeople: round(lo(views)),
    highPeople: round(hi(views)),
  };
}

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-US");

export type MarketingSection = "invest" | "videos" | "invoices";

export default function MarketingSimple({
  business,
  lang,
  section = "invest",
  onSection,
  onPlans,
  onPublish,
}: {
  business: ClientBusiness;
  lang: string;
  section?: MarketingSection;
  onSection: (s: MarketingSection) => void;
  onPlans: () => void;
  onPublish: () => void;
}) {
  const es = lang !== "en";
  const key = `mk-simple:${business.id}`;
  const [data, setData] = useState<SimpleMarketing | null>(() => cachedView<SimpleMarketing>(key));
  const [amountText, setAmountText] = useState("20");
  // null = "Indefinida": runs until the owner stops it (only charged every day).
  const [days, setDays] = useState<number | null>(7);
  const [mode, setMode] = useState<"upfront" | "daily">("upfront");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [videoError, setVideoError] = useState("");
  const [paidNow, setPaidNow] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      loadView(key, simpleMarketingAction)
        .then((d) => {
          if (alive && d) {
            setData(d);
            putView(key, d);
          }
        })
        .catch(() => {});
    load();
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.get("anuncio") === "pagado") {
        setPaidNow(true);
        u.searchParams.delete("anuncio");
        window.history.replaceState(null, "", u.pathname + u.search);
      }
    } catch {}
    const id = setInterval(() => document.visibilityState === "visible" && load(), 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [key]);

  const fee = data?.feePct ?? 10;
  const min = data?.minUsd ?? 20;
  const credit = data?.creditCents ?? 0;
  const perDay = Number(amountText) || 0;
  const nDays = days;
  const noEnd = nDays === null;
  const dailyOk = perDay >= DAILY_MIN && perDay <= DAILY_MAX;
  const daysOk = noEnd || (nDays !== null && nDays >= 1 && nDays <= MAX_DAYS);
  const total = !noEnd && nDays ? perDay * nDays : 0;
  const valid = dailyOk && daysOk && (mode === "daily" || (total >= min && total <= 10000));
  const shownDaily = dailyOk ? perDay : DAILY_MIN;
  // The estimate: one day, and the whole campaign (a week when it has no end).
  const span = !noEnd && nDays && daysOk ? nDays : 7;
  const estDay = estimate(shownDaily, fee, 0);
  const est = estimate(shownDaily * span, fee, credit / 100);
  const what = (business.category || "").trim().toLowerCase();

  async function pay() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await orderMarketingAction({ mode, dailyUsd: perDay, days: noEnd ? null : nDays });
      if (r.ok) {
        window.location.href = r.url;
        return;
      }
      setError(
        r.error === "plan"
          ? es ? "La publicidad con Sevrii viene con el plan Starter." : "Advertising with Sevrii comes with the Starter plan."
          : r.error === "unpublished"
            ? es ? "Primero publica tu página: ahí llega la gente de tus anuncios." : "Publish your page first: that's where people from your ads land."
            : r.error === "amount"
              ? es ? `Por día va de $${DAILY_MIN} a $${num(DAILY_MAX)}, y el total pagado de una vez desde $${min}.` : `A day goes from $${DAILY_MIN} to $${num(DAILY_MAX)}, and a one-time total from $${min}.`
              : r.error === "days"
                ? es ? `Elige de 1 a ${MAX_DAYS} días.` : `Pick 1 to ${MAX_DAYS} days.`
              : r.error === "rate"
                ? es ? "Ya hiciste varios pedidos hoy. Inténtalo mañana." : "You've made several orders today. Try tomorrow."
                : es ? "No se pudo abrir el pago. Inténtalo de nuevo." : "Couldn't open the payment. Try again."
      );
    } catch {
      setError(es ? "No se pudo abrir el pago. Inténtalo de nuevo." : "Couldn't open the payment. Try again.");
    }
    setBusy(false);
  }

  async function sendVideo(f: File | undefined) {
    if (!f) return;
    setVideoError("");
    setUploading(true);
    try {
      const ext = (f.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
      const blob = await upload(`stores/${business.id}/video-${Date.now()}.${ext}`, f, { access: "public", handleUploadUrl: "/api/upload", multipart: f.size > 30 * 1024 * 1024 });
      const list = await addAdVideoAction(blob.url);
      if (list && data) {
        const next = { ...data, videos: list };
        setData(next);
        putView(key, next);
      } else if (!list) setVideoError(es ? "No se pudo guardar el video." : "Couldn't save the video.");
    } catch {
      setVideoError(es ? "No se pudo subir. Usa un video MP4 o MOV de menos de 200 MB." : "Couldn't upload. Use an MP4 or MOV video under 200 MB.");
    }
    setUploading(false);
  }

  async function removeVideo(id: string) {
    const list = await removeAdVideoAction(id).catch(() => null);
    if (list && data) {
      const next = { ...data, videos: list };
      setData(next);
      putView(key, next);
    }
  }

  const campaigns = (data?.campaigns ?? []).filter((c) => c.status !== "awaiting_payment" || c.checkoutUrl);
  const ran = campaigns.filter((c) => c.paidAt && c.status !== "refunded" && c.status !== "rejected");
  const sum = (f: (c: SimpleCampaign) => number) => ran.reduce((a, c) => a + f(c), 0);
  const invested = sum((c) => c.paidCents);
  const reached = sum((c) => (c.stats ? c.stats.reach || c.stats.impressions : 0));
  const visits = sum((c) => c.results.views);
  const wrote = sum((c) => c.results.chats + c.results.contacts);
  const sales = sum((c) => c.results.sales);
  const salesCents = sum((c) => c.results.salesCents);
  const blocked = data ? (!data.paid ? "plan" : !data.published ? "unpublished" : !data.orderable ? "off" : "") : "";
  const videos = data?.videos ?? [];

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      <div className="max-w-[1120px] mx-auto px-4 md:px-10 pt-5 md:pt-14 pb-12 md:pb-20 flex flex-col gap-6 md:gap-8">
        {section === "invest" && (
        <>
        <header className="calls-hero mk-hero">
          <div className="calls-hero-top">
            <span className="calls-hero-ico" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3ddc84" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>
            </span>
            <div className="min-w-0">
              <h1>{es ? "Consigue más clientes" : "Get more customers"}</h1>
              <p>
                {es
                  ? `Tú decides cuánto invertir. Sevrii arma la estrategia${what ? ` para tu servicio de ${what}` : ""}, elige dónde anunciarte y te trae clientes a tu página.`
                  : `You decide how much to invest. Sevrii builds the strategy${what ? ` for your ${what} service` : ""}, picks where to advertise and brings customers to your page.`}
              </p>
            </div>
          </div>
          <div className="mk-channels">
            <span className="mk-channels-label">{es ? "Sevrii elige el mejor canal para ti:" : "Sevrii picks the best channel for you:"}</span>
            {["Google", "YouTube", "Instagram", "Facebook"].map((c) => (
              <span key={c} className="mk-ch">{c}</span>
            ))}
          </div>
        </header>

        {paidNow && (
          <div className="mk-paid">
            <b>✓ {es ? "¡Listo, recibimos tu inversión!" : "Done, we got your investment!"}</b> {es ? "Sevrii ya está armando tu campaña. Te avisamos cuando esté activa." : "Sevrii is already building your campaign. We'll let you know when it's live."}
          </div>
        )}

        <section className="mk-card">
          <div className="mk-col">
            <div className="mk-form-head">
              <h2>{es ? "¿Cuánto quieres invertir?" : "How much do you want to invest?"}</h2>
              <p>{es ? "Tú pones el presupuesto. Sevrii hace el anuncio y lo maneja por ti." : "You set the budget. Sevrii makes the ad and runs it for you."}</p>
            </div>

            <div className="mk-field">
              <span className="mk-label"><i>1</i>{es ? "Presupuesto diario" : "Daily budget"}</span>
              <label className={`mk-money ${amountText && !dailyOk ? "bad" : ""}`}>
                <span className="mk-money-sign">$</span>
                <input
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))}
                  placeholder="20"
                  aria-label={es ? "Dólares al día" : "Dollars a day"}
                />
                <span className="mk-money-unit">{es ? "/ día" : "/ day"}</span>
              </label>
              <small className={`mk-hint ${amountText && !dailyOk ? "bad" : ""}`}>{es ? `Mínimo $${DAILY_MIN} al día.` : `At least $${DAILY_MIN} a day.`}</small>
            </div>

            <div className="mk-field">
              <span className="mk-label"><i>2</i>{es ? "Duración de la campaña" : "Campaign length"}</span>
              <label className="mk-select">
                <svg className="mk-select-ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3.5" y="5" width="17" height="15" rx="3" />
                  <path d="M3.5 10h17M8 3v4M16 3v4" />
                </svg>
                <select
                  value={days === null ? "none" : String(days)}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "none") {
                      setDays(null);
                      setMode("daily");
                    } else setDays(Number(v));
                  }}
                >
                  {DAY_OPTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d} {d === 1 ? (es ? "día" : "day") : es ? "días" : "days"}
                    </option>
                  ))}
                  <option value="none">{es ? "Indefinida" : "No end"}</option>
                </select>
                <svg className="mk-select-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </label>
            </div>

            <div className="mk-field">
              <span className="mk-label"><i>3</i>{es ? "Forma de pago" : "How you pay"}</span>
              <div className="mk-paytiles" role="radiogroup">
                <button type="button" role="radio" aria-checked={mode === "upfront"} disabled={noEnd} className={mode === "upfront" ? "on" : ""} onClick={() => setMode("upfront")}>
                  <span className="mk-paytile-top">
                    <span className="mk-paytile-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                    </span>
                    <span className="mk-radio" aria-hidden="true" />
                  </span>
                  <b>{es ? "Todo hoy" : "All today"}</b>
                  <strong>{noEnd ? "—" : `$${num(shownDaily * (days || 1))}`}</strong>
                  <small>{noEnd ? (es ? "Elige cuántos días dura" : "Pick how many days") : es ? "Un solo pago" : "One payment"}</small>
                </button>
                <button type="button" role="radio" aria-checked={mode === "daily"} className={mode === "daily" ? "on" : ""} onClick={() => setMode("daily")}>
                  <span className="mk-paytile-top">
                    <span className="mk-paytile-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></svg>
                    </span>
                    <span className="mk-radio" aria-hidden="true" />
                  </span>
                  <b>{es ? "Cada día" : "Every day"}</b>
                  <strong>
                    ${num(shownDaily)}
                    <em>{es ? "/día" : "/day"}</em>
                  </strong>
                  <small>{es ? "La detienes cuando quieras" : "Stop it anytime"}</small>
                </button>
              </div>
            </div>

            <div className="mk-summary">
              <div>
                <span>{es ? "Hoy pagas" : "You pay today"}</span>
                <small>
                  {mode === "upfront" && !noEnd
                    ? es ? `$${num(shownDaily)} × ${days} ${days === 1 ? "día" : "días"} · gestión incluida` : `$${num(shownDaily)} × ${days} ${days === 1 ? "day" : "days"} · management included`
                    : noEnd
                      ? es ? `Luego $${num(shownDaily)} cada día, hasta que la detengas` : `Then $${num(shownDaily)} a day, until you stop it`
                      : days && days > 1
                        ? es ? `Luego $${num(shownDaily)} cada día, ${days - 1} ${days - 1 === 1 ? "día" : "días"} más` : `Then $${num(shownDaily)} a day, ${days - 1} more ${days - 1 === 1 ? "day" : "days"}`
                        : es ? "Gestión incluida" : "Management included"}
                </small>
              </div>
              <b>${num(mode === "upfront" && !noEnd ? shownDaily * (days || 1) : shownDaily)}</b>
            </div>
            {credit > 0 && (
              <p className="mk-credit">
                ✓ {es ? `Tienes ${usd(credit)} a favor de campañas anteriores: se suman a esta sin costo.` : `You have ${usd(credit)} left from earlier campaigns: it's added to this one at no cost.`}
              </p>
            )}
          </div>

          <div className="mk-col mk-est">
            <span className="mk-est-kicker">
              {es
                ? `Con $${num(shownDaily)} al día, ${noEnd ? "cada semana" : `en ${span} ${span === 1 ? "día" : "días"}`} podrían escribirte`
                : `With $${num(shownDaily)} a day, ${noEnd ? "each week" : `in ${span} ${span === 1 ? "day" : "days"}`} people who could write to you`}
            </span>
            <div className="mk-big">
              {est.lowChats === 0 ? `${es ? "hasta" : "up to"} ${num(est.highChats)}` : `${num(est.lowChats)}–${num(est.highChats)}`}
              <small>{est.highChats === 1 ? (es ? "persona interesada" : "interested person") : es ? "personas interesadas" : "interested people"}</small>
            </div>
            <div className="mk-est-row">
              <div>
                <b>{num(estDay.lowVisits)}–{num(estDay.highVisits)}</b>
                <small>{es ? "visitas al día a tu página" : "visits a day to your page"}</small>
              </div>
              <div>
                <b>{num(estDay.lowPeople)}–{num(estDay.highPeople)}</b>
                <small>{es ? "veces al día se muestra tu anuncio" : "times a day your ad is shown"}</small>
              </div>
              <div>
                <b>{noEnd ? "∞" : `${num(est.lowVisits)}–${num(est.highVisits)}`}</b>
                <small>{noEnd ? (es ? "días, hasta que la detengas" : "days, until you stop it") : es ? `visitas en ${span} ${span === 1 ? "día" : "días"}` : `visits in ${span} ${span === 1 ? "day" : "days"}`}</small>
              </div>
            </div>
            <p className="mk-note">{es ? "Aproximado: promedio real de Google, Facebook, Instagram y YouTube en EE. UU. (2025–2026). Tus resultados pueden ser mayores o menores según tu servicio, tu zona y el canal que elijamos." : "Approximate: the real average of Google, Facebook, Instagram and YouTube in the US (2025–2026). Your results may be higher or lower depending on your service, your area and the channel we pick."}</p>
            <details className="mk-calc">
              <summary>{es ? `Ver cómo lo calculamos (por día: $${num(shownDaily)}, de los que $${num(Math.round(shownDaily * (100 - fee)) / 100)} van a anuncios)` : `See how we work it out (a day: $${num(shownDaily)}, of which $${num(Math.round(shownDaily * (100 - fee)) / 100)} goes to ads)`}</summary>
              <div className="mk-calc-table" role="table">
                <div className="mk-calc-row head" role="row">
                  <span>{es ? "Canal" : "Channel"}</span>
                  <span>{es ? "Se muestra" : "Shown"}</span>
                  <span>{es ? "Visitas" : "Visits"}</span>
                  <span>{es ? "Contactos" : "Contacts"}</span>
                </div>
                {CHANNEL_RATES.map((c) => {
                  const ads = shownDaily * (1 - fee / 100);
                  return (
                    <div key={c.id} className="mk-calc-row" role="row">
                      <span>{c.name}</span>
                      <span>{num(Math.round(ads * c.views))}</span>
                      <span>{(ads * c.visits).toFixed(1)}</span>
                      <span>{(ads * c.contacts).toFixed(2)}</span>
                    </div>
                  );
                })}
                <div className="mk-calc-row avg" role="row">
                  <span>{es ? "Promedio" : "Average"}</span>
                  <span>{num(Math.round(shownDaily * (1 - fee / 100) * PER_DOLLAR.views))}</span>
                  <span>{(shownDaily * (1 - fee / 100) * PER_DOLLAR.visits).toFixed(1)}</span>
                  <span>{(shownDaily * (1 - fee / 100) * PER_DOLLAR.contacts).toFixed(2)}</span>
                </div>
              </div>
              <small>{es ? "Fuentes: WordStream y LocaliQ 2026 (Google y Facebook), WebFX 2025 (Instagram), StoreGrowers y WebFX 2026 (YouTube). Promedios de todas las industrias en EE. UU." : "Sources: WordStream and LocaliQ 2026 (Google and Facebook), WebFX 2025 (Instagram), StoreGrowers and WebFX 2026 (YouTube). All-industry US averages."}</small>
            </details>
            {blocked ? (
              <div className="mk-blocked">
                {blocked === "plan" ? (
                  <>
                    {es ? "La publicidad con Sevrii viene con el plan Starter." : "Advertising with Sevrii comes with the Starter plan."}{" "}
                    <button type="button" onClick={onPlans}>{es ? "Ver planes" : "See plans"}</button>
                  </>
                ) : blocked === "unpublished" ? (
                  <>
                    {es ? "Primero publica tu página: ahí llega la gente de tus anuncios." : "Publish your page first: that's where people from your ads land."}{" "}
                    <button type="button" onClick={onPublish}>{es ? "Ir a mi página" : "Go to my page"}</button>
                  </>
                ) : es ? (
                  "La publicidad no está disponible en este momento."
                ) : (
                  "Advertising isn't available right now."
                )}
              </div>
            ) : (
              <button type="button" className="mk-pay" disabled={!valid || busy} onClick={pay}>
                <span>
                  {busy
                    ? es ? "Abriendo el pago…" : "Opening payment…"
                    : mode === "daily"
                      ? es ? `Empezar: $${num(shownDaily)} al día` : `Start: $${num(shownDaily)} a day`
                      : es ? `Invertir ${valid ? `$${num(total)}` : ""}` : `Invest ${valid ? `$${num(total)}` : ""}`}
                </span>
                <span className="mk-pay-arrow" aria-hidden="true">→</span>
              </button>
            )}
            {error && <p className="mk-error">{error}</p>}
            <p className="mk-fine">
              {mode === "daily"
                ? es
                  ? `Pago seguro con tarjeta: se cobran $${num(shownDaily)} cada día${noEnd ? " hasta que la detengas" : nDays ? ` durante ${nDays} ${nDays === 1 ? "día" : "días"}` : ""}. Puedes detenerla cuando quieras: no se cobran más días y lo ya cobrado se usa en tu campaña. La gestión de Sevrii está incluida. `
                  : `Secure card payment: $${num(shownDaily)} is charged every day${noEnd ? " until you stop it" : nDays ? ` for ${nDays} ${nDays === 1 ? "day" : "days"}` : ""}. Stop it whenever you want: no more days are charged and what's been charged is used in your campaign. Sevrii's management is included. `
                : es
                  ? "Pago seguro con tarjeta. Sevrii elige el canal, crea el anuncio y lo maneja por ti; la gestión está incluida. Una vez pagada, la campaña se ejecuta y no se puede cancelar. "
                  : "Secure card payment. Sevrii picks the channel, makes the ad and runs it for you; management is included. Once paid, the campaign runs and can't be canceled. "}
              <a href="/terminos#s7" target="_blank" rel="noopener">{es ? "Términos" : "Terms"}</a>
            </p>
          </div>
        </section>

        <section className="mk-howwrap">
          <h2 className="mk-h2">{es ? "Cómo funciona" : "How it works"}</h2>
              <ul className="mk-how mk-how-row">
                {(es
                  ? [
                      ["Analizamos tu servicio y tu zona", "Para saber dónde están tus clientes."],
                      ["Elegimos el canal", "Google si te buscan; YouTube, Instagram o Facebook si te tienen que ver."],
                      ["Creamos y lanzamos tu anuncio", noEnd ? "Corre cada día hasta que la detengas y lleva a la gente a tu página de Sevrii." : `Corre ${span} ${span === 1 ? "día" : "días"} y lleva a la gente a tu página de Sevrii.`],
                      ["Te mostramos los resultados", "Cuántos lo vieron, visitaron tu página, te escribieron y te pagaron."],
                    ]
                  : [
                      ["We study your service and your area", "To know where your customers are."],
                      ["We pick the channel", "Google if they search for you; YouTube, Instagram or Facebook if they need to see you."],
                      ["We make and launch your ad", noEnd ? "It runs every day until you stop it and brings people to your Sevrii page." : `It runs ${span} ${span === 1 ? "day" : "days"} and brings people to your Sevrii page.`],
                      ["We show you the results", "How many saw it, visited your page, wrote to you and paid."],
                    ]
                ).map(([b, s], i) => (
                  <li key={b}>
                    <span>{i + 1}</span>
                    <div>
                      <b>{b}</b>
                      <small>{s}</small>
                    </div>
                  </li>
                ))}
              </ul>
        </section>

        {ran.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="mk-h2">{es ? "Tus resultados" : "Your results"}</h2>
            <div className="mk-totals">
              <div>
                <small>{es ? "Invertiste" : "You invested"}</small>
                <b>{usd(invested)}</b>
              </div>
              <div>
                <small>{es ? "Vieron tus anuncios" : "Saw your ads"}</small>
                <b>{num(reached)}</b>
              </div>
              <div>
                <small>{es ? "Visitaron tu página" : "Visited your page"}</small>
                <b>{num(visits)}</b>
              </div>
              <div className="hot">
                <small>{es ? "Te escribieron" : "Wrote to you"}</small>
                <b>{num(wrote)}</b>
              </div>
              <div className="hot">
                <small>{es ? "Te pagaron" : "Paid you"}</small>
                <b>
                  {num(sales)}
                  {salesCents > 0 && <em> · {usd(salesCents)}</em>}
                </b>
              </div>
              <div>
                <small>{es ? "Costo por persona que te escribió" : "Cost per person who wrote"}</small>
                <b>{wrote > 0 ? usd(Math.round(invested / wrote)) : "—"}</b>
              </div>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="mk-h2">{es ? "Tus campañas" : "Your campaigns"}</h2>
          {campaigns.length === 0 ? (
            <div className="mk-empty">{es ? "Todavía no tienes campañas. Cuando inviertas en la primera, aquí verás en qué canal corre, cuántas personas la vieron, cuántas visitaron tu página y cuántas te escribieron." : "No campaigns yet. Once you invest in the first one, you'll see here which channel it runs on, how many saw it, visited your page and wrote to you."}</div>
          ) : (
            <div className="mk-list">
              {campaigns.map((c) => (
                <CampaignCard key={c.id} c={c} es={es} onStopped={() => loadView(key, simpleMarketingAction).then((d) => d && (setData(d), putView(key, d))).catch(() => {})} />
              ))}
            </div>
          )}
        </section>

        {videos.length === 0 && (
          <button type="button" className="mk-nudge" onClick={() => onSection("videos")}>
            <span aria-hidden="true">🎥</span>
            <span>
              <b>{es ? "¿Tienes videos de tu trabajo?" : "Do you have videos of your work?"}</b>
              <small>{es ? "Súbelos en Videos: si tu campaña va por Instagram, Facebook o YouTube, los usamos." : "Upload them in Videos: if your campaign runs on Instagram, Facebook or YouTube, we use them."}</small>
            </span>
            <span className="mk-nudge-go">→</span>
          </button>
        )}
        </>
        )}

        {section === "videos" && (
        <section className="mk-videos">
          <div className="mk-videos-head">
            <div>
              <h2 className="mk-h2">{es ? "Tus videos para anuncios" : "Your videos for ads"}</h2>
              <p>
                {es
                  ? "Opcional. Si tu campaña va por Instagram, Facebook o YouTube, usamos tus videos; en Google no hacen falta. Si no subes ninguno, usamos las fotos de tu página."
                  : "Optional. If your campaign runs on Instagram, Facebook or YouTube, we use your videos; Google doesn't need them. If you upload none, we use your page's photos."}
              </p>
            </div>
            <button type="button" className="mk-up-btn" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? (es ? "Subiendo…" : "Uploading…") : es ? "＋ Subir video" : "＋ Upload video"}
            </button>
            <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={(e) => { sendVideo(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {videoError && <p className="mk-error dark">{videoError}</p>}
          {videos.length > 0 ? (
            <div className="mk-vgrid">
              {videos.map((v) => (
                <div key={v.id} className="mk-vid">
                  <video src={v.url} muted playsInline preload="metadata" controls />
                  <button type="button" onClick={() => removeVideo(v.id)}>{es ? "Quitar" : "Remove"}</button>
                </div>
              ))}
            </div>
          ) : (
            <ul className="mk-tips">
              {(es
                ? [
                    ["Tu trabajo terminado", "10 a 20 segundos mostrando el resultado, con buena luz."],
                    ["Tú trabajando", "Explica en una frase qué haces y para quién."],
                    ["Un cliente contento", "Que cuente en sus palabras cómo le fue contigo."],
                  ]
                : [
                    ["Your finished work", "10 to 20 seconds showing the result, in good light."],
                    ["You at work", "Say in one sentence what you do and for whom."],
                    ["A happy customer", "Telling in their own words how it went."],
                  ]
              ).map(([b, s]) => (
                <li key={b}>
                  <b>{b}</b>
                  <small>{s}</small>
                </li>
              ))}
              <li className="mk-tip-note">{es ? "Graba en vertical, con el celular, sin música con derechos de autor." : "Shoot vertical, on your phone, without copyrighted music."}</li>
            </ul>
          )}
        </section>
        )}

        {section === "invoices" && (
          <section className="mk-inv">
            <div className="mk-inv-head">
              <h2 className="mk-h2">{es ? "Facturas" : "Invoices"}</h2>
              <p>{es ? "Cada inversión en publicidad tiene su factura. Ábrela para verla o descargarla en PDF." : "Every advertising investment has its invoice. Open it to see it or download it as a PDF."}</p>
            </div>
            {campaigns.filter((c) => c.paidAt).length === 0 ? (
              <div className="mk-empty">{es ? "Todavía no tienes facturas. Aparecen aquí cuando inviertes en tu primera campaña." : "No invoices yet. They show up here once you invest in your first campaign."}</div>
            ) : (
              <div className="mk-inv-table" role="table">
                <div className="mk-inv-row head" role="row">
                  <span>{es ? "Fecha" : "Date"}</span>
                  <span>{es ? "Concepto" : "Description"}</span>
                  <span>{es ? "Monto" : "Amount"}</span>
                  <span>{es ? "Estado" : "Status"}</span>
                  <span />
                </div>
                {campaigns
                  .filter((c) => c.paidAt)
                  .map((c) => (
                    <div key={c.id} className="mk-inv-row" role="row">
                      <span>{new Date(c.paidAt as string).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric" })}</span>
                      <span>
                        {es ? "Campaña de publicidad" : "Advertising campaign"} · {c.daily ? c.daily.paidDays : c.days} {es ? "días" : "days"}
                        <small>SV-{c.id.replace(/^ad_/, "").toUpperCase().slice(0, 10)}</small>
                      </span>
                      <span className="mk-inv-amt">{usd(c.paidCents)}</span>
                      <span>
                        <span className={`mk-chip ${c.status === "refunded" || c.status === "rejected" ? "bad" : "ok"}`}>{c.status === "refunded" || c.status === "rejected" ? (es ? "Reembolsada" : "Refunded") : es ? "Pagada" : "Paid"}</span>
                      </span>
                      <span>
                        <a href={`/factura/${c.id}`} target="_blank" rel="noopener" className="mk-link-btn ghost">
                          {es ? "Ver / descargar" : "View / download"}
                        </a>
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

const STEPS = ["paid", "making", "active", "done"] as const;

function stepOf(status: string): number {
  if (status === "awaiting_payment") return -1;
  if (status === "in_review") return 1;
  if (status === "active" || status === "paused") return 2;
  return 3;
}

function CampaignCard({ c, es, onStopped }: { c: SimpleCampaign; es: boolean; onStopped: () => void }) {
  const [asking, setAsking] = useState(false);
  const [stopping, setStopping] = useState(false);
  async function stop() {
    setStopping(true);
    const ok = await stopDailyMarketingAction(c.id).catch(() => false);
    setStopping(false);
    setAsking(false);
    if (ok) onStopped();
  }
  const d = c.daily;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric" }) : "");
  const step = stepOf(c.status);
  const label: Record<string, string> = es
    ? { awaiting_payment: "Falta pagar", in_review: "Sevrii está armando tu campaña", active: "Activa", paused: "En pausa", completed: "Terminada", stopped: "Terminada", rejected: "Reembolsada", refunded: "Reembolsada", failed: "No se pudo lanzar" }
    : { awaiting_payment: "Not paid yet", in_review: "Sevrii is building your campaign", active: "Live", paused: "Paused", completed: "Finished", stopped: "Finished", rejected: "Refunded", refunded: "Refunded", failed: "Couldn't launch" };
  const tone = c.status === "active" ? "ok" : c.status === "in_review" || c.status === "awaiting_payment" ? "wait" : c.status === "refunded" || c.status === "rejected" || c.status === "failed" ? "bad" : "";
  const channel =
    c.channel === "google" ? (es ? "Google (búsquedas)" : "Google (search)") : c.channel === "youtube" ? "YouTube" : c.channel === "meta" ? "Instagram y Facebook" : es ? "Sevrii lo está eligiendo" : "Sevrii is choosing it";
  // How far along the money is (without showing Sevrii's part).
  const progress = c.stats && c.adsCents ? Math.min(100, Math.round(((c.stats.spend * 100) / c.adsCents) * 100)) : 0;
  const stepNames = es ? ["Pagada", "Armando", "Activa", "Terminada"] : ["Paid", "Building", "Live", "Finished"];
  return (
    <article className="mk-camp">
      <div className="mk-camp-head">
        <div>
          <small>{es ? "Inversión" : "Investment"}</small>
          <b>{usd(c.paidCents)}</b>
          <small>
            {d
              ? es
                ? `$${num(d.dailyCents / 100)} al día · ${d.paidDays} ${d.paidDays === 1 ? "día pagado" : "días pagados"}${d.planDays ? ` de ${d.planDays}` : ""}`
                : `$${num(d.dailyCents / 100)} a day · ${d.paidDays} of ${d.planDays || "∞"} days paid`
              : `${date(c.paidAt || c.createdAt)} · ${c.days} ${es ? "días" : "days"}`}
          </small>
        </div>
        <span className={`mk-chip ${tone}`}>{label[c.status] || c.status}</span>
      </div>

      {step >= 0 && c.status !== "refunded" && c.status !== "rejected" && (
        <ol className="mk-track">
          {STEPS.map((s, i) => (
            <li key={s} className={i <= step ? "on" : ""}>
              <span />
              {stepNames[i]}
            </li>
          ))}
        </ol>
      )}

      <div className="mk-camp-grid">
        <div>
          <small>{es ? "Canal" : "Channel"}</small>
          <b>{channel}</b>
        </div>
        <div>
          <small>{es ? "Avance de la campaña" : "Campaign progress"}</small>
          <b>{c.stats ? `${progress}%` : "—"}</b>
          {c.stats && (
            <span className="mk-bar">
              <span style={{ width: `${progress}%` }} />
            </span>
          )}
        </div>
        <div>
          <small>{es ? "Vieron tu anuncio" : "Saw your ad"}</small>
          <b>{c.stats ? num(c.stats.reach || c.stats.impressions) : "—"}</b>
        </div>
        <div>
          <small>{es ? "Visitaron tu página" : "Visited your page"}</small>
          <b>{num(c.results.views)}</b>
        </div>
        <div>
          <small>{es ? "Te escribieron" : "Wrote to you"}</small>
          <b>{num(c.results.chats + c.results.contacts)}</b>
        </div>
        <div>
          <small>{es ? "Te pagaron" : "Paid you"}</small>
          <b>
            {num(c.results.sales)}
            {c.results.salesCents > 0 && <em> · {usd(c.results.salesCents)}</em>}
          </b>
        </div>
      </div>

      <div className="mk-camp-foot">
        {c.status === "awaiting_payment" && c.checkoutUrl ? (
          <a href={c.checkoutUrl} className="mk-link-btn">{es ? "Terminar el pago" : "Finish payment"} →</a>
        ) : c.paidAt ? (
          <a href={`/factura/${c.id}`} target="_blank" rel="noopener" className="mk-link-btn ghost">
            {es ? "Ver factura" : "See invoice"}
          </a>
        ) : null}
        {d?.charging && c.status !== "awaiting_payment" &&
          (asking ? (
            <span className="mk-stop-ask">
              {es ? "¿Detener? Ya no se cobran más días." : "Stop it? No more days will be charged."}
              <button type="button" className="mk-link-btn" disabled={stopping} onClick={stop}>{stopping ? "…" : es ? "Sí, detener" : "Yes, stop"}</button>
              <button type="button" className="mk-link-btn ghost" onClick={() => setAsking(false)}>No</button>
            </span>
          ) : (
            <button type="button" className="mk-link-btn ghost" onClick={() => setAsking(true)}>{es ? "Detener cobro diario" : "Stop daily charge"}</button>
          ))}
        {d?.stopping && <span className="mk-foot-note">{es ? "Detenida: no se cobran más días. El último día pagado se usa en tu campaña." : "Stopped: no more days are charged. The last paid day is used in your campaign."}</span>}
        {c.status === "in_review" && <span className="mk-foot-note">{es ? "Normalmente queda activa en menos de 24 horas." : "It's usually live in less than 24 hours."}</span>}
      </div>
    </article>
  );
}
