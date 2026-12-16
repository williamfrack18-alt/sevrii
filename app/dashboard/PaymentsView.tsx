"use client";

import SevriiLoader from "@/components/SevriiLoader";
import { InPersonQR, PayInsideCard } from "./PayInside";
import { useEffect, useMemo, useState } from "react";
import { cachedView, loadView, putView } from "./viewCache";
import { useLang } from "@/components/LangProvider";
import { PAYMENTS_TEXT } from "@/lib/paymentsI18n";
import { STARTER_PRICES } from "@/lib/plans";
import { ACCENT, BRAND_BTN, TINT } from "@/lib/panel";
import {
  createPayLinkAction,
  loadPaymentsAction,
  setPayLinkActiveAction,
  startOnboardingAction,
  type ClientPayLink,
  type PaymentsState,
} from "@/app/paymentsActions";
import type { ClientBusiness, ClientService } from "./types";
import { offerTarget } from "@/lib/serviceAgentConfig";
import { activeOffer } from "@/lib/site";
import { StripeBanner, StripeMoney, StripeOnboarding } from "./StripeEmbedded";
import { PAY_PHOTO } from "./ComingSoonView";
import { packagesWithoutPayLink } from "@/lib/payMatch";

// Same minimum as the server (MIN_AMOUNT_CENTS in lib/payments.ts).
const MIN_CENTS = 1500;

// Same rule as the server (lib/payments.ts): 5% in total, Stripe's fee included.
function netCents(amount: number): number {
  const stripe = Math.round(amount * 0.029) + 30;
  const sevrii = Math.max(0, Math.round(amount * 0.05) - stripe);
  return amount - stripe - sevrii;
}

function usd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

// "$120", "Desde $80", "120.50" → "120" / "120.50"
function priceFromService(p: string | null): string {
  const m = (p || "").replace(/,/g, "").match(/\d+(\.\d{1,2})?/);
  return m ? m[0] : "";
}

function toCents(v: string): number | null {
  const s = v.replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

// The sample payment link uses this project's own service and price (or its
// agent's first access option); with neither, a generic one without a brand.
function sampleLink(business: ClientBusiness, services: ClientService[], es: boolean): { label: string; title: string; amount: string } {
  const fmt = (n: number) => `$${n.toFixed(2)}`;
  const svc = services.find((x) => priceFromService(x.price));
  if (svc) return { label: business.name, title: svc.name, amount: fmt(Number(priceFromService(svc.price))) };
  const offer = business.serviceAgent?.offers?.find((o) => o.priceCents > 0);
  if (offer) return { label: business.name, title: offer.title, amount: fmt(offer.priceCents / 100) };
  return { label: es ? "Tu negocio" : "Your business", title: es ? "Tu servicio" : "Your service", amount: "$100.00" };
}

export default function PaymentsView({ business, services, onPlans }: { business: ClientBusiness; services: ClientService[]; onPlans?: () => void }) {
  const lang = useLang();
  const t = PAYMENTS_TEXT[lang];
  const example = sampleLink(business, services, lang === "es");
  const cacheKey = `payments:${business.id}`;
  const [state, setState] = useState<PaymentsState | null>(() => cachedView<PaymentsState>(cacheKey));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Stripe's sign-up open right here, inside Sevrii (like Shopify Payments).
  const [embedOpen, setEmbedOpen] = useState(false);
  // Just sent the details to Stripe: Stripe takes a moment to process them, so
  // the screen says it's reviewing (not "continue") and checks again shortly.
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (state) putView(cacheKey, state);
  }, [state, cacheKey]);

  async function reload() {
    try {
      setState(await loadPaymentsAction());
    } catch {}
  }

  useEffect(() => {
    let alive = true;
    loadView(`payments:${business.id}`, loadPaymentsAction)
      .then((s) => alive && setState(s))
      .catch(() => alive && setState({ ready: false, status: "none", links: [], payments: [], error: "stripe", allowed: true }));
    // Coming back from Stripe: clean the URL so a refresh doesn't look like a new return.
    if (window.location.search.includes("connect=")) window.history.replaceState(null, "", "/dashboard?view=payments");
    return () => {
      alive = false;
    };
  }, [business.id]);

  async function goStripe() {
    // With Stripe's screens available, the sign-up opens inside the panel.
    if (state?.publishableKey) {
      setErr(null);
      setEmbedOpen(true);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await startOnboardingAction();
      if (res.url) {
        window.location.href = res.url;
        return;
      }
      setErr(res.error === "plan" ? t.needPlanTitle : res.error === "not_ready" ? t.errNotReady : res.error === "connect" ? t.errConnect : res.error === "rate" ? t.errRate : t.errFailed);
    } catch {
      setErr(t.errFailed);
    }
    setBusy(false);
  }

  if (!state) {
    return (
      <div className="px-4 md:px-10 pt-24 md:pt-40 flex justify-center">
        <SevriiLoader label={t.loading} />
      </div>
    );
  }

  // Payments is part of the paid plan: without it the screen explains it and
  // points to Plans (a downgraded account's links stop taking payments too).
  const ready = state.status === "ready" && state.allowed;

  return (
    <div className="px-4 md:px-10 pb-6 md:pb-12 max-w-[1180px]">
      {ready && (
      <div className="dash-head flex flex-wrap items-center gap-3 mb-5">
        <span className="dash-title text-[15px] font-medium" style={{ color: ACCENT }}>
          03 · Payments
        </span>
        {ready && (
          <span className="text-[12px] font-medium px-3 py-1 rounded-full" style={{ background: TINT, color: ACCENT }}>
            ✓ {t.active}
          </span>
        )}
      </div>
      )}

      <div className={ready ? "dash-panel p-5 md:p-8" : "pt-6 md:pt-12 lg:pt-5"}>
      {state.error && <p className="mb-6 text-[14px] text-red-600">{t.errLoad}</p>}

      {!ready && embedOpen && state.publishableKey ? (
        // Same card as the intro: photo on the left, Stripe's form in a white box on the right.
        <div className="glow-card pay-hero p-5 md:p-10 lg:px-9 lg:py-7 grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-10 lg:gap-11 items-center lg:items-stretch">
          <div className="min-w-0 lg:order-2 lg:self-center">
            <div className="flex items-center justify-between gap-3 mb-5 lg:mb-3.5">
              <div className="glow-n">03 · Payments</div>
              <button type="button" onClick={() => setEmbedOpen(false)} className="glow-ghost pay-back">
                {lang === "es" ? "← Volver" : "← Back"}
              </button>
            </div>
            <h1 className="glow-h mb-4 lg:mb-3">{lang === "es" ? "Activa tus cobros" : "Turn on payments"}</h1>
            <p className="glow-lead">
              {lang === "es"
                ? "Lo haces aquí mismo, sin salir de Sevrii. Stripe pide tus datos y tu cuenta de banco para enviarte el dinero. Toma unos 5 minutos."
                : "Right here, without leaving Sevrii. Stripe asks for your details and bank account to send you the money. It takes about 5 minutes."}
            </p>
            <div className="pay-steps">
              {(lang === "es" ? ["Tus datos", "Tu banco", "Empieza a cobrar"] : ["Your details", "Your bank", "Start charging"]).map((x, i) => (
                <span key={x}>
                  <em>{i + 1}</em>
                  {x}
                </span>
              ))}
            </div>
            <div className="pay-embed">
              <StripeOnboarding
                publishableKey={state.publishableKey}
                businessId={business.id}
                lang={lang}
                onExit={() => {
                  setEmbedOpen(false);
                  setSent(true);
                  reload();
                  [5000, 15000, 40000].forEach((ms) => setTimeout(reload, ms));
                }}
              />
            </div>
          </div>
          <div className="soon-stage photo hidden lg:flex lg:self-start lg:h-[560px] lg:min-h-0 lg:order-1" style={{ backgroundImage: `url(${PAY_PHOTO})` }}>
            <div className="pay-safe">
              <i aria-hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </i>
              <div>
                <b>{lang === "es" ? "Tus datos bancarios quedan en Stripe" : "Your bank details stay with Stripe"}</b>
                <span>{lang === "es" ? "Sevrii nunca los ve" : "Sevrii never sees them"}</span>
              </div>
            </div>
          </div>
        </div>
      ) : ready ? (
        <ReadyView state={state} setState={setState} services={services} business={business} />
      ) : (
        <div className="glow-card pay-hero p-5 md:p-10 lg:px-9 lg:py-7 grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-10 lg:gap-11 items-center lg:items-stretch">
          <div className="min-w-0 lg:order-2 lg:self-center">
            <div className="glow-n mb-5 lg:mb-3.5">03 · Payments</div>
            {state.publishableKey && state.status !== "none" && (
              <div className="mb-6">
                <StripeBanner publishableKey={state.publishableKey} businessId={business.id} lang={lang} />
              </div>
            )}
            <h1 className="glow-h mb-4 lg:mb-3">{t.title}</h1>
            <p className="glow-lead">{t.lead}</p>

            {state.blocked ? (
              <div className="mt-8 card p-5">
                <div className="text-[16px] font-[500] mb-1">{t.blockedTitle}</div>
                <p className="text-[14px] text-muted mb-4">{t.blockedNote}</p>
                <div className="flex flex-wrap gap-2">
                  <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer" className="btn-ghost">
                    {t.openStripe} ↗
                  </a>
                  <button type="button" onClick={goStripe} disabled={busy} className="btn-ghost">
                    {busy ? t.opening : t.reviewBtn}
                  </button>
                </div>
              </div>
            ) : state.status === "review" || (sent && state.status === "pending") ? (
              <div className="mt-8 card p-5">
                <div className="text-[16px] font-[500] mb-1">{t.reviewTitle}</div>
                <p className="text-[14px] text-muted mb-4">{t.reviewNote}</p>
                <button type="button" onClick={goStripe} disabled={busy} className="btn-ghost">
                  {busy ? t.opening : t.reviewBtn}
                </button>
              </div>
            ) : (
              <>
                <ol className="mt-8 lg:mt-5 border-t border-border">
                  {t.steps.map(([title, text], i) => (
                    <li key={title} className="py-4 lg:py-[11px] border-b border-border flex gap-4">
                      <span className="text-[14px] font-medium w-5 shrink-0" style={{ color: "#3ddc84" }}>
                        {i + 1}
                      </span>
                      <div>
                        <div className="text-[16px] lg:text-[15px] font-[450] mb-1 lg:mb-0.5">{title}</div>
                        <div className="text-[14px] lg:text-[13.5px] text-muted">
                          {/* The example uses this project's own service and price. */}
                          {i === 1 && example.title
                            ? lang === "es"
                              ? `Por ejemplo: "${example.title} — ${example.amount.replace(/\.00$/, "")}". Cada link se puede compartir y también aparece en tu página.`
                              : `For example: "${example.title} — ${example.amount.replace(/\.00$/, "")}". Every link can be shared and also shows on your page.`
                            : text}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
                {state.allowed && state.status === "pending" && <p className="mt-6 text-[14px] text-muted">{t.pendingNote}</p>}
                {state.allowed ? (
                  <button
                    type="button"
                    onClick={goStripe}
                    disabled={busy}
                    className="glow-btn mt-6 lg:mt-5"
                  >
                    {busy ? t.opening : state.status === "pending" ? t.continue : t.start}
                  </button>
                ) : (
                  <div className="glow-box mt-6 p-5 flex flex-col gap-3">
                    <div className="text-[16px] font-[500]">{t.needPlanTitle}</div>
                    <p className="text-[14px] text-muted leading-relaxed">{t.needPlanText(STARTER_PRICES.quarter.total)}</p>
                    {onPlans && (
                      <button type="button" onClick={onPlans} className="glow-btn self-start">
                        {t.seePlans} →
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {err && <p className="mt-4 text-[14px] text-red-600">{err}</p>}

            <div className="glow-box mt-8 lg:mt-[18px] p-4 lg:py-3">
              <div className="text-[14px] font-medium mb-1">{t.feeTitle}</div>
              <div className="text-[13.5px] text-muted leading-relaxed">{t.feeText}</div>
            </div>
          </div>

          <div className="soon-stage photo min-h-[420px] lg:min-h-0 lg:order-1" style={{ backgroundImage: `url(${PAY_PHOTO})` }}>
            <div className="soon-mock">
              <div className="soon-toast">
                <b>✓</b>
                {lang === "es" ? `Pago recibido · ${example.amount}` : `Payment received · ${example.amount}`}
              </div>
              <div className="soon-card">
                <div className="lbl">{example.label}</div>
                <div className="svc">{example.title}</div>
                <div className="amt">{example.amount}</div>
                <div className="pay">{lang === "es" ? `Pagar ${example.amount}` : `Pay ${example.amount}`}</div>
                <div className="url">sevrii.com/pay</div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Every charge inside Sevrii: the rule and its benefits. */}
      {!ready && !embedOpen && (
        <div className="mt-6">
          <PayInsideCard lang={lang} />
        </div>
      )}
      </div>
    </div>
  );
}

type Suggestion = { key: string; title: string; amount: string; desc: string; offer?: boolean };

// The links the owner will want: one per approved package (the page's
// services with a price) and the welcome offer on the package it names (or
// on each package when it names none), with the discount already applied.
function suggestedLinks(business: ClientBusiness, services: ClientService[], es: boolean): Suggestion[] {
  const priced = services.filter((s) => priceFromService(s.price)).slice(0, 6);
  const out: Suggestion[] = priced.map((s) => ({ key: s.id, title: s.name.slice(0, 80), amount: priceFromService(s.price), desc: (s.description || "").slice(0, 240) }));
  const offer = activeOffer(business.site);
  const planOffer = business.plan.offer && !business.plan.noOffer ? business.plan.offer : null;
  const text = `${offer?.label ?? ""} ${planOffer?.label ?? ""} ${planOffer?.detail ?? ""}`;
  const pct = Number(/(\d{1,2})\s*%/.exec(text)?.[1] ?? 0);
  if (offer && pct > 0 && pct < 100) {
    const target = offerTarget(text, priced.map((s) => ({ id: s.id, name: s.name })));
    for (const s of priced.filter((x) => !target || x.id === target).slice(0, 3)) {
      const amount = (Math.round(Number(priceFromService(s.price)) * (100 - pct)) / 100).toFixed(2).replace(/\.00$/, "");
      const name = `${s.name} · ${es ? `${pct}% primera vez` : `${pct}% first time`}`.slice(0, 80);
      out.push({ key: `offer-${s.id}`, title: name, amount, desc: offer.label.slice(0, 240), offer: true });
    }
  }
  return out;
}

function ReadyView({
  state,
  setState,
  services,
  business,
}: {
  state: PaymentsState;
  setState: (s: PaymentsState) => void;
  services: ClientService[];
  business: ClientBusiness;
}) {
  const lang = useLang();
  const t = PAYMENTS_TEXT[lang];
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const cents = toCents(amount);
  const total = useMemo(() => state.payments.reduce((s, p) => s + p.amountCents, 0), [state.payments]);
  const quick = useMemo(() => suggestedLinks(business, services, lang === "es"), [business, services, lang]);
  const have = new Set(state.links.map((l) => l.title.trim().toLowerCase()));
  const origin = (() => {
    try {
      return state.links[0] ? new URL(state.links[0].url).origin : "https://www.sevrii.com";
    } catch {
      return "https://www.sevrii.com";
    }
  })();
  const toMake = quick.filter((q) => !have.has(q.title.trim().toLowerCase()));
  const [makingAll, setMakingAll] = useState(false);
  // The page's packages with no payment link: they show no Pay button, so
  // customers can't pay. The alert at the top says so until they're made.
  const unpaid = packagesWithoutPayLink(services, state.links);
  const unpaidPriced = unpaid.filter((s) => priceFromService(s.price));
  const unpaidNoPrice = unpaid.filter((s) => !priceFromService(s.price));

  // With no links yet, the form starts with the first approved package
  // (not an empty example): the owner only checks it and creates it.
  useEffect(() => {
    if (state.links.length === 0 && quick[0] && !title && !amount) {
      setTitle(quick[0].title);
      setAmount(quick[0].amount);
      setDesc(quick[0].desc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick]);

  async function createAll(list: Suggestion[] = toMake) {
    setMakingAll(true);
    setErr(null);
    let links = state.links;
    for (const q of list) {
      try {
        const res = await createPayLinkAction({ title: q.title, amount: q.amount, description: q.desc });
        if (res.ok) links = res.links;
        else {
          setErr(res.error === "amount" ? t.errAmount : res.error === "limit" ? t.errLimit : t.errGeneric);
          break;
        }
      } catch {
        setErr(t.errGeneric);
        break;
      }
    }
    setState({ ...state, links });
    setMakingAll(false);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await createPayLinkAction({ title, amount, description: desc });
      if (res.ok) {
        setState({ ...state, links: res.links });
        setTitle("");
        setAmount("");
        setDesc("");
      } else {
        setErr(res.error === "title" ? t.errTitle : res.error === "amount" ? t.errAmount : res.error === "limit" ? t.errLimit : t.errGeneric);
      }
    } catch {
      setErr(t.errGeneric);
    }
    setBusy(false);
  }

  async function toggle(l: ClientPayLink) {
    try {
      const links = await setPayLinkActiveAction(l.id, !l.active);
      setState({ ...state, links });
    } catch {}
  }

  async function copy(l: ClientPayLink) {
    try {
      await navigator.clipboard.writeText(l.url);
      setCopied(l.id);
      setTimeout(() => setCopied(null), 1600);
    } catch {}
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <h1 className="text-[32px] md:text-[44px] leading-[1.05] font-light tracking-[-0.035em] text-pfg">{t.title}</h1>
        {state.publishableKey ? (
          <a href="#tu-dinero" className="btn-ghost">
            {lang === "es" ? "Tu dinero ↓" : "Your money ↓"}
          </a>
        ) : (
          <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer" className="btn-ghost">
            {t.openStripe} ↗
          </a>
        )}
      </div>
      {unpaid.length > 0 && (
        <section className="pay-alert mb-6" role="alert">
          <span className="pay-alert-ic" aria-hidden="true">!</span>
          <div className="min-w-0 grow">
            <div className="pay-alert-k">{lang === "es" ? "Importante · Falta un paso" : "Important · One step left"}</div>
            <h2 className="pay-alert-h">
              {lang === "es"
                ? unpaid.length === 1 ? "Tu paquete todavía no se puede pagar" : `Tus ${unpaid.length} paquetes todavía no se pueden pagar`
                : unpaid.length === 1 ? "Your package can't be paid yet" : `Your ${unpaid.length} packages can't be paid yet`}
            </h2>
            <p className="pay-alert-p">
              {lang === "es"
                ? "Tus cobros ya están activos, pero tu página no muestra el botón Pagar hasta que crees un link de pago para cada paquete, con el mismo nombre y precio. Sin esto tus clientes no te pueden pagar."
                : "Payments are on, but your page shows no Pay button until you create a payment link for each package, with the same name and price. Without it customers can't pay you."}
            </p>
            <ul className="pay-alert-list">
              {unpaid.map((s) => (
                <li key={s.id}>
                  <span className="truncate">{s.name}</span>
                  <b>{priceFromService(s.price) ? `$${priceFromService(s.price)}` : lang === "es" ? "Sin precio" : "No price"}</b>
                </li>
              ))}
            </ul>
            {unpaidNoPrice.length > 0 && (
              <p className="pay-alert-note">
                {lang === "es"
                  ? "Los paquetes sin precio necesitan uno antes: ponlo en Store → Editar."
                  : "Packages without a price need one first: add it in Store → Edit."}
              </p>
            )}
            {unpaidPriced.length > 0 && (
              <button
                type="button"
                disabled={makingAll}
                onClick={() => createAll(quick.filter((q) => !q.offer && unpaidPriced.some((s) => s.id === q.key)))}
                className="pay-alert-btn"
              >
                {makingAll
                  ? t.creating
                  : lang === "es"
                    ? unpaidPriced.length === 1 ? "Crear el pago de mi paquete" : `Crear los ${unpaidPriced.length} pagos de mi página`
                    : unpaidPriced.length === 1 ? "Create my package's payment" : `Create my page's ${unpaidPriced.length} payments`}
                <span aria-hidden="true">→</span>
              </button>
            )}
            {err && <p className="mt-3 text-[13.5px] text-red-600">{err}</p>}
          </div>
        </section>
      )}
      {state.publishableKey && (
        <div className="mb-6 empty:hidden">
          <StripeBanner publishableKey={state.publishableKey} businessId={business.id} lang={lang} />
        </div>
      )}
      <div className="mb-8">
        <PayInsideCard lang={lang} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-8">
        {/* New link */}
        <form onSubmit={create} className="card p-5 md:p-6 self-start">
          <div className="text-[17px] font-[500] mb-4">{t.newLink}</div>
          {quick.length > 0 && (
            <div className="mb-4">
              <div className="text-[12.5px] text-muted mb-2">{t.fromServices}</div>
              <div className="flex flex-wrap gap-2">
                {quick.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => {
                      setTitle(s.title);
                      setAmount(s.amount);
                      setDesc(s.desc);
                    }}
                    className="text-[12.5px] px-3 py-1.5 max-md:min-h-[40px] max-md:max-w-full max-md:truncate rounded-full border border-border hover:border-borderStrong"
                    style={s.offer ? { borderColor: ACCENT, color: ACCENT } : undefined}
                  >
                    {s.title} · ${s.amount}
                  </button>
                ))}
              </div>
              {toMake.length > 1 && (
                <button type="button" disabled={makingAll} onClick={() => createAll()} className="mt-3 text-[13px] font-semibold underline underline-offset-2 disabled:opacity-60" style={{ color: ACCENT }}>
                  {makingAll
                    ? t.creating
                    : lang === "es"
                      ? `Crear los ${toMake.length} links de tus paquetes${quick.some((q) => q.offer) ? " y tu oferta" : ""}`
                      : `Create the ${toMake.length} links for your packages${quick.some((q) => q.offer) ? " and your offer" : ""}`}
                </button>
              )}
            </div>
          )}
          <label className="block text-[13px] text-muted mb-1.5">{t.concept}</label>
          <input className="input w-full mb-4" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={t.conceptPh} />
          <label className="block text-[13px] text-muted mb-1.5">{t.amount}</label>
          <div className="relative mb-1.5">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
            <input
              className="input w-full pl-7"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={t.amountPh}
            />
          </div>
          <div className="text-[12.5px] mb-4" style={{ color: ACCENT, minHeight: 18 }}>
            {cents ? (cents >= MIN_CENTS ? t.youGet(usd(netCents(cents))) : t.minAmount) : ""}
          </div>
          <label className="block text-[13px] text-muted mb-1.5">{t.desc}</label>
          <textarea className="input w-full mb-4 min-h-[72px]" value={desc} maxLength={240} onChange={(e) => setDesc(e.target.value)} placeholder={t.descPh} />
          {err && <p className="mb-3 text-[13.5px] text-red-600">{err}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-full px-5 py-3 text-[15px] font-semibold disabled:opacity-60" style={BRAND_BTN}>
            {busy ? t.creating : t.create}
          </button>
          <p className="mt-3 text-[12px] text-mutedLight leading-relaxed">{t.feeTitle}. {t.onPage}</p>
        </form>

        <div className="min-w-0">
          {/* Links */}
          <div className="text-[17px] font-[500] mb-3">{t.links}</div>
          {state.links.length === 0 ? (
            <p className="text-[14px] text-muted mb-10">{t.noLinks}</p>
          ) : (
            <ul className="border-t border-border mb-10">
              {state.links.map((l) => (
                <li key={l.id} className="py-4 border-b border-border">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="min-w-0 max-w-full">
                      <div className={`text-[15.5px] font-[450] break-words ${l.active ? "" : "text-muted line-through"}`}>{l.title}</div>
                      <div className="text-[12.5px] text-mutedLight truncate">{l.url.replace(/^https?:\/\//, "")}</div>
                    </div>
                    <div className="text-[16px] font-medium">{usd(l.amountCents)}</div>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {l.active ? (
                      <>
                        <button type="button" onClick={() => copy(l)} className="dash-chip-btn">
                          {copied === l.id ? `✓ ${t.copied}` : t.copy}
                        </button>
                        <a
                          className="dash-chip-btn"
                          target="_blank"
                          rel="noreferrer"
                          href={`https://wa.me/?text=${encodeURIComponent(t.waMsg(l.title, usd(l.amountCents), l.url))}`}
                        >
                          {t.whatsapp}
                        </a>
                        <a className="dash-chip-btn" href={l.url} target="_blank" rel="noreferrer">
                          {t.open} ↗
                        </a>
                        <button type="button" onClick={() => toggle(l)} className="dash-chip-btn muted">
                          {t.turnOff}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[12.5px] text-mutedLight self-center">{t.off}</span>
                        <button type="button" onClick={() => toggle(l)} className="dash-chip-btn">
                          {t.turnOn}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* In person: a QR to pay inside Sevrii (the page, or one link). */}
          <div className="mb-10">
            <InPersonQR
              lang={lang}
              items={[
                { key: "page", label: lang === "es" ? "Mi página" : "My page", url: `${origin}/site/${business.slug}` },
                ...state.links.filter((l) => l.active).slice(0, 8).map((l) => ({ key: l.id, label: `${l.title} · ${usd(l.amountCents)}`, url: l.url })),
              ]}
            />
          </div>

          {/* Payments */}
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <div className="text-[17px] font-[500]">{t.received}</div>
            {state.payments.length > 0 && (
              <div className="text-[13px] text-muted">
                {t.total}: <span className="text-ink font-medium">{usd(total)}</span>
              </div>
            )}
          </div>
          {state.payments.length === 0 ? (
            <p className="text-[14px] text-muted">{t.noPayments}</p>
          ) : (
            <ul className="border-t border-border">
              {state.payments.map((p) => (
                <li key={p.id} className="py-3 border-b border-border flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14.5px] truncate">{p.title || "—"}</div>
                    <div className="text-[12.5px] text-mutedLight truncate">
                      {new Date(p.createdAt).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" })}
                      {p.name || p.email ? ` · ${p.name || p.email}` : ""}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[15px] font-medium">{usd(p.amountCents)}</div>
                    <div className="text-[12px] text-mutedLight">
                      {t.net} {usd(p.amountCents - p.feeCents)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Like Shopify Payments: deposits, every payment and the bank account, inside Sevrii */}
      {state.publishableKey && (
        <div id="tu-dinero" className="mt-10 pt-8 border-t border-border scroll-mt-6">
          <StripeMoney publishableKey={state.publishableKey} businessId={business.id} lang={lang} />
        </div>
      )}
    </div>
  );
}

// Hovering "Payments" in the menu starts loading it.
export function warmPayments(businessId: string): void {
  if (!cachedView(`payments:${businessId}`)) loadView(`payments:${businessId}`, loadPaymentsAction).catch(() => {});
}
