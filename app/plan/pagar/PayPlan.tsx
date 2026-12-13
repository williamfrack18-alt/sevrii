"use client";

import "./pay.css";
import { useEffect, useRef, useState, useTransition } from "react";
import { BILLINGS, priceFor, savingFor, usd, type Billing } from "@/lib/plans";
import { startCheckoutAction, startEmbeddedCheckoutAction } from "@/app/billingActions";

type Lang = "es" | "en";

const T = {
  es: {
    back: "Volver a los planes",
    chip: "Plan Starter",
    title: "Activa tu plan Starter",
    sub: "Publica tu página y empieza a cobrarle a tus clientes hoy.",
    how: "¿Cada cuánto quieres pagar?",
    names: { quarter: "Trimestral", semester: "Semestral", year: "Anual" } as Record<Billing, string>,
    every: { quarter: "cada 3 meses", semester: "cada 6 meses", year: "al año" } as Record<Billing, string>,
    equals: (n: string) => `Equivale a ${n}/mes`,
    code: (c: string) => `Código ${c} aplicado`,
    includes: "Lo que activas hoy",
    features: [
      "Tu página publicada en sevrii.com, con chat para tus clientes",
      "Payments: cobra con links de pago (5% por pago, todo incluido)",
      "Anuncios en Facebook e Instagram con Sevrii",
      "Afiliados: otras personas venden tu servicio por una comisión",
      "Conteo de visitas, llamadas y mensajes",
    ],
    trust: [
      ["Cancelas cuando quieras", "Desde Planes, en tu panel. Sin llamadas ni preguntas."],
      ["Pago seguro con Stripe", "Stripe procesa tu tarjeta. Sevrii nunca la ve."],
      ["Mismo precio en cada renovación", "Se renueva solo con el periodo que elijas."],
    ],
    total: "Total hoy",
    loading: "Cargando el pago seguro…",
    failed: "No pudimos cargar el formulario de pago.",
    notReady: "Los pagos todavía no están listos. Inténtalo más tarde.",
    already: "Tu plan ya está activo.",
    rate: "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.",
    retry: "Intentar de nuevo",
    hosted: "Pagar en la página de Stripe",
    secure: "Pago cifrado · Stripe",
  },
  en: {
    back: "Back to plans",
    chip: "Starter plan",
    title: "Turn on your Starter plan",
    sub: "Publish your page and start charging your clients today.",
    how: "How often do you want to pay?",
    names: { quarter: "Quarterly", semester: "Half-yearly", year: "Yearly" } as Record<Billing, string>,
    every: { quarter: "every 3 months", semester: "every 6 months", year: "per year" } as Record<Billing, string>,
    equals: (n: string) => `Comes to ${n}/mo`,
    code: (c: string) => `Code ${c} applied`,
    includes: "What you turn on today",
    features: [
      "Your page published on sevrii.com, with chat for your clients",
      "Payments: charge with payment links (5% per payment, all included)",
      "Ads on Facebook and Instagram with Sevrii",
      "Affiliates: other people sell your service for a commission",
      "Visits, calls and messages count",
    ],
    trust: [
      ["Cancel any time", "From Plans, in your panel. No calls, no questions."],
      ["Secure payment with Stripe", "Stripe processes your card. Sevrii never sees it."],
      ["Same price on every renewal", "It renews on its own with the period you pick."],
    ],
    total: "Total today",
    loading: "Loading the secure payment…",
    failed: "We couldn't load the payment form.",
    notReady: "Payments aren't ready yet. Try again later.",
    already: "Your plan is already on.",
    rate: "Too many tries. Wait a while and try again.",
    retry: "Try again",
    hosted: "Pay on Stripe's page",
    secure: "Encrypted payment · Stripe",
  },
};

type EmbeddedPage = { mount: (el: string | HTMLElement) => void; destroy: () => void };
type StripeJs = {
  createEmbeddedCheckoutPage?: (o: { fetchClientSecret: () => Promise<string> }) => Promise<EmbeddedPage>;
  initEmbeddedCheckout?: (o: { fetchClientSecret: () => Promise<string> }) => Promise<EmbeddedPage>;
};
type StripeCtor = (pk: string) => StripeJs;

// Stripe.js must come from js.stripe.com (never bundled). The versioned build
// matches the account's API version; /v3 is the fallback.
let stripeJs: Promise<StripeCtor> | null = null;
function loadStripe(): Promise<StripeCtor> {
  const w = window as unknown as { Stripe?: StripeCtor };
  if (w.Stripe) return Promise.resolve(w.Stripe);
  if (stripeJs) return stripeJs;
  const add = (src: string) =>
    new Promise<StripeCtor>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => (w.Stripe ? resolve(w.Stripe) : reject(new Error("no Stripe")));
      s.onerror = () => reject(new Error("Stripe.js failed"));
      document.head.appendChild(s);
    });
  stripeJs = add("https://js.stripe.com/endive/stripe.js").catch(() => add("https://js.stripe.com/v3/"));
  stripeJs.catch(() => (stripeJs = null));
  return stripeJs;
}

const CHECK = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3ddc84" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
const ICONS = [
  <path key="a" d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />,
  <path key="b" d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" />,
  <path key="c" d="M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
];

export default function PayPlan({ lang, initial, code, pk, after, backHref }: { lang: Lang; initial: Billing; code: string; pk: string; after: string; backHref: string }) {
  const t = T[lang];
  const [billing, setBilling] = useState<Billing>(initial);
  const [state, setState] = useState<"loading" | "ready" | "error">(pk ? "loading" : "error");
  const [err, setErr] = useState(pk ? "" : t.failed);
  const [attempt, setAttempt] = useState(0);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const coded = Boolean(code);
  const price = priceFor(billing, coded);
  const saving = savingFor(billing, coded, lang);

  // One Stripe form at a time: a new period (or a retry) replaces the old one.
  useEffect(() => {
    if (!pk) return;
    let page: EmbeddedPage | null = null;
    let gone = false;
    setState("loading");
    setErr("");
    const fetchClientSecret = async () => {
      const r = await startEmbeddedCheckoutAction(billing, code, after);
      if (r.clientSecret) return r.clientSecret;
      if (r.error === "already") window.location.href = backHref;
      throw new Error(r.error === "not_ready" ? t.notReady : r.error === "rate" ? t.rate : r.error === "already" ? t.already : t.failed);
    };
    (async () => {
      try {
        const Stripe = await loadStripe();
        const stripe = Stripe(pk);
        const make = stripe.createEmbeddedCheckoutPage ?? stripe.initEmbeddedCheckout;
        if (!make) throw new Error(t.failed);
        const p = await make.call(stripe, { fetchClientSecret });
        if (gone || !box.current) {
          p.destroy();
          return;
        }
        page = p;
        p.mount(box.current);
        setState("ready");
      } catch (e) {
        if (gone) return;
        const m = (e as Error)?.message || "";
        setErr([t.notReady, t.rate, t.already, t.failed].includes(m) ? m : t.failed);
        setState("error");
      }
    })();
    return () => {
      gone = true;
      page?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billing, attempt, pk]);

  function hosted() {
    start(async () => {
      const r = await startCheckoutAction(billing, code, after);
      if (r.url) window.location.href = r.url;
      else setErr(r.error === "not_ready" ? t.notReady : r.error === "already" ? t.already : r.error === "rate" ? t.rate : t.failed);
    });
  }

  return (
    <div className="payplan plans-page">
      <header className="payplan-top">
        <a href="/" className="payplan-logo" aria-label="Sevrii">
          <img src="/assets/sevrii-logo.png" alt="" width={30} height={30} />
          Sevrii
        </a>
        <a href={backHref} className="payplan-back">
          ← {t.back}
        </a>
      </header>

      <main className="payplan-grid">
        {/* The plan */}
        <section className="payplan-left">
          <span className="plans-chip">{t.chip}</span>
          <h1 className="payplan-title">{t.title}</h1>
          <p className="payplan-sub">{t.sub}</p>

          <div className="payplan-how">{t.how}</div>
          <div className="payplan-periods" role="radiogroup" aria-label={t.how}>
            {BILLINGS.map((b) => {
              const p = priceFor(b, coded);
              const on = b === billing;
              return (
                <button key={b} type="button" role="radio" aria-checked={on} disabled={state === "loading" && !on} onClick={() => setBilling(b)} className={`payplan-period ${on ? "on" : ""}`}>
                  <span className="payplan-period-name">{t.names[b]}</span>
                  <span className="payplan-period-price">{usd(p.total)}</span>
                  <span className="payplan-period-eq">{t.equals(usd(p.perMonth))}</span>
                </button>
              );
            })}
          </div>

          <div className="payplan-total">
            <div>
              <div className="payplan-total-label">{t.total}</div>
              <div className="payplan-total-row">
                <span className="payplan-total-price">{usd(price.total)}</span>
                <span className="payplan-total-every">{t.every[billing]}</span>
              </div>
              <div className="payplan-total-eq">{t.equals(usd(price.perMonth))}</div>
            </div>
            <div className="payplan-tags">
              {saving && <span className="payplan-tag hot">{saving}</span>}
              {coded && <span className="payplan-tag">{t.code(code)}</span>}
            </div>
          </div>
        </section>

        <section className="payplan-more">
          <div className="payplan-includes">{t.includes}</div>
          <ul className="payplan-features">
            {t.features.map((f) => (
              <li key={f}>
                {CHECK}
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <div className="payplan-trust">
            {t.trust.map(([h, d], i) => (
              <div key={h} className="payplan-trust-item">
                <span className="payplan-trust-ic">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {ICONS[i]}
                  </svg>
                </span>
                <span>
                  <b>{h}</b>
                  <small>{d}</small>
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Stripe's form, inside Sevrii */}
        <section className="payplan-right">
          <div className="payplan-card">
            {state === "loading" && (
              <div className="payplan-loading" aria-live="polite">
                <span className="payplan-spin" />
                {t.loading}
              </div>
            )}
            {state === "error" && (
              <div className="payplan-error" role="alert">
                <p>{err || t.failed}</p>
                <div className="payplan-error-btns">
                  {pk && (
                    <button type="button" className="payplan-btn" onClick={() => setAttempt((n) => n + 1)}>
                      {t.retry}
                    </button>
                  )}
                  <button type="button" className="payplan-btn ghost" disabled={pending} onClick={hosted}>
                    {pending ? "…" : t.hosted}
                  </button>
                </div>
              </div>
            )}
            <div ref={box} key={`${billing}-${attempt}`} className={state === "ready" ? "" : "payplan-hide"} />
          </div>
          <div className="payplan-secure">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            {t.secure}
          </div>
        </section>
      </main>
    </div>
  );
}
