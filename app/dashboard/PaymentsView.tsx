"use client";

import SevriiLoader from "@/components/SevriiLoader";
import { InPersonQR, PayInsideCard } from "./PayInside";
import { useEffect, useMemo, useState } from "react";
import { cachedView, loadView, putView } from "./viewCache";
import { useLang } from "@/components/LangProvider";
import { PAYMENTS_TEXT } from "@/lib/paymentsI18n";
import { STARTER_PRICES } from "@/lib/plans";
import { ACCENT, TINT } from "@/lib/panel";
import {
  createPayLinkAction,
  loadPaymentsAction,
  setPayLinkActiveAction,
  setPayLinkOnPageAction,
  startOnboardingAction,
  type ClientPayLink,
  type PaymentsState,
} from "@/app/paymentsActions";
import type { ClientBusiness, ClientService } from "./types";
import { offerTarget } from "@/lib/serviceAgentConfig";
import { activeOffer } from "@/lib/site";
import { StripeBanner, StripeMoney, StripeOnboarding } from "./StripeEmbedded";
import { PAY_PHOTO } from "./ComingSoonView";
import { hasPayLink, packagesWithoutPayLink } from "@/lib/payMatch";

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
  if (ready) return <ReadyView state={state} setState={setState} services={services} business={business} />;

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

// Payments once it's on. One question per tab, like Shopify Payments:
// Cobrar (the links that put a Pay button on the page), Pagos (every payment,
// refunds, disputes), Tu dinero (balance and deposits) and Cuenta (bank).
type PayTab = "cobrar" | "pagos" | "dinero" | "cuenta";

const PAY_ICON: Record<PayTab, string> = {
  cobrar: "M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1",
  pagos: "M4 6h16v12H4zM4 10h16M8 15h3",
  dinero: "M12 3v18M16.5 7.5c-.8-1-2.4-1.5-4.5-1.5-2.5 0-4 1.2-4 2.8 0 4 8.5 2 8.5 6.2 0 1.7-1.7 3-4.5 3-2.2 0-3.9-.6-4.8-1.8",
  cuenta: "M3 10l9-6 9 6M5 10v8M19 10v8M9.5 10v8M14.5 10v8M3 20h18",
};

function Ico({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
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
  const es = lang === "es";
  const t = PAYMENTS_TEXT[lang];
  const [tab, setTab] = useState<PayTab>("cobrar");
  const [formOpen, setFormOpen] = useState(false);
  const [qrFor, setQrFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showOff, setShowOff] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [makingAll, setMakingAll] = useState(false);

  const cents = toCents(amount);
  const total = useMemo(() => state.payments.reduce((s, p) => s + p.amountCents, 0), [state.payments]);
  const quick = useMemo(() => suggestedLinks(business, services, es), [business, services, es]);
  // Escape closes the windows and the ⋯ menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setFormOpen(false);
      setQrFor(null);
      setMenuFor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const have = new Set(state.links.map((l) => l.title.trim().toLowerCase()));
  const toMake = quick.filter((q) => !have.has(q.title.trim().toLowerCase()));
  const origin = (() => {
    try {
      return state.links[0] ? new URL(state.links[0].url).origin : "https://www.sevrii.com";
    } catch {
      return "https://www.sevrii.com";
    }
  })();
  const activeLinks = state.links.filter((l) => l.active);
  const offLinks = state.links.filter((l) => !l.active);
  // A link whose name is a package shows as that package's Pay button on the
  // page; any other link is private unless the owner puts it on the page.
  const isPkg = (l: { title: string; active: boolean }) => services.some((s) => hasPayLink(s.name, [l]));
  const onPage = (l: ClientPayLink) => isPkg(l) || l.onPage;
  const onPageCount = activeLinks.filter(onPage).length;
  const [newOnPage, setNewOnPage] = useState(false);
  const newIsPkg = title.trim() !== "" && isPkg({ title, active: true });
  const newPkgName = newIsPkg ? services.find((s) => hasPayLink(s.name, [{ title, active: true }]))?.name ?? "" : "";
  // Packages with no payment link: no Pay button on the page yet.
  const unpaid = packagesWithoutPayLink(services, state.links);
  const unpaidPriced = unpaid.filter((s) => priceFromService(s.price));
  const unpaidNoPrice = unpaid.filter((s) => !priceFromService(s.price));
  const hasStripe = Boolean(state.publishableKey);
  const qrItems = [
    { key: "page", label: es ? "Mi página" : "My page", url: `${origin}/site/${business.slug}` },
    ...activeLinks.slice(0, 8).map((l) => ({ key: l.id, label: `${l.title} · ${usd(l.amountCents)}`, url: l.url })),
  ];

  function openForm(prefill?: Suggestion) {
    setErr(null);
    // Starts empty, or with a package that still has no link (never with the
    // offer's discounted variant: typing a new price over it made a "$15 ·
    // 30% primera vez" link that showed as an extra card on the page).
    const first = prefill ?? toMake.find((q) => !q.offer);
    setTitle(first?.title ?? "");
    setAmount(first?.amount ?? "");
    setDesc(first?.desc ?? "");
    setNewOnPage(false);
    setFormOpen(true);
  }

  async function createAll(list: Suggestion[]) {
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
      const res = await createPayLinkAction({ title, amount, description: desc, onPage: !newIsPkg && newOnPage });
      if (res.ok) {
        setState({ ...state, links: res.links });
        setFormOpen(false);
      } else {
        setErr(res.error === "title" ? t.errTitle : res.error === "amount" ? t.errAmount : res.error === "limit" ? t.errLimit : t.errGeneric);
      }
    } catch {
      setErr(t.errGeneric);
    }
    setBusy(false);
  }

  async function toggle(l: ClientPayLink) {
    setMenuFor(null);
    try {
      const links = await setPayLinkActiveAction(l.id, !l.active);
      setState({ ...state, links });
    } catch {}
  }

  async function togglePage(l: ClientPayLink) {
    setMenuFor(null);
    try {
      const links = await setPayLinkOnPageAction(l.id, !l.onPage);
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

  const tabs: [PayTab, string][] = [
    ["cobrar", es ? "Cobrar" : "Get paid"],
    ...(hasStripe
      ? ([
          ["pagos", es ? "Pagos" : "Payments"],
          ["dinero", es ? "Tu dinero" : "Your money"],
          ["cuenta", es ? "Cuenta y banco" : "Account and bank"],
        ] as [PayTab, string][])
      : []),
  ];

  const row = (l: ClientPayLink) => (
    <li key={l.id} className={`pay-row ${l.active ? "" : "off"}`}>
      <div className="pay-row-main">
        <div className="pay-row-t">
          <span className="truncate">{l.title}</span>
          {l.active && onPage(l) && <span className="pay-tag">{es ? "En tu página" : "On your page"}</span>}
          {l.active && !onPage(l) && <span className="pay-tag private">{es ? "Privado" : "Private"}</span>}
          {!l.active && <span className="pay-tag muted">{t.off}</span>}
        </div>
        <div className="pay-row-u">{l.url.replace(/^https?:\/\//, "")}</div>
      </div>
      <div className="pay-row-amt">
        <b>{usd(l.amountCents)}</b>
        <span>
          {t.net} {usd(netCents(l.amountCents))}
        </span>
      </div>
      <div className="pay-row-act">
        {l.active ? (
          <>
            <button type="button" onClick={() => copy(l)} className="pay-btn-sm primary">
              {copied === l.id ? `✓ ${t.copied}` : es ? "Copiar link" : "Copy link"}
            </button>
            <a className="pay-btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(t.waMsg(l.title, usd(l.amountCents), l.url))}`}>
              WhatsApp
            </a>
            <button type="button" onClick={() => setQrFor(l.id)} className="pay-btn-sm">
              QR
            </button>
            <div className="relative">
              <button type="button" onClick={() => setMenuFor(menuFor === l.id ? null : l.id)} className="pay-btn-sm icon" aria-label={es ? "Más opciones" : "More options"} aria-expanded={menuFor === l.id}>
                ⋯
              </button>
              {menuFor === l.id && (
                <div className="pay-menu" role="menu">
                  <a href={l.url} target="_blank" rel="noreferrer" role="menuitem" onClick={() => setMenuFor(null)}>
                    {es ? "Abrir el link" : "Open the link"} ↗
                  </a>
                  {!isPkg(l) && (
                    <button type="button" role="menuitem" onClick={() => togglePage(l)}>
                      {l.onPage ? (es ? "Quitar de mi página" : "Remove from my page") : es ? "Mostrar en mi página" : "Show on my page"}
                    </button>
                  )}
                  <button type="button" role="menuitem" onClick={() => toggle(l)} className="danger">
                    {es ? "Desactivar" : "Turn off"}
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <button type="button" onClick={() => toggle(l)} className="pay-btn-sm">
            {t.turnOn}
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      {/* The same dark tab bar as Store and Marketing */}
      <div className="store-tabs-bar flex items-center gap-3">
        <div className="store-tabs" role="tablist" aria-label="Payments">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              <Ico d={PAY_ICON[id]} size={15} />
              {label}
            </button>
          ))}
        </div>
        <span className="pay-live hidden sm:inline-flex">
          <i aria-hidden="true" />
          {t.active}
        </span>
      </div>

      <div className="max-w-[1080px] mx-auto px-4 md:px-10 pt-6 md:pt-10 pb-12 md:pb-20 flex flex-col gap-5">
        {state.error && <p className="text-[14px] text-red-600">{t.errLoad}</p>}

        {tab === "cobrar" && (
          <>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-[30px] md:text-[40px] leading-[1.05] font-medium tracking-[-0.03em] text-pfg">{es ? "Cobra a tus clientes" : "Get paid by your customers"}</h1>
                <p className="mt-2 text-[14.5px] text-pmuted max-w-[560px]">
                  {es
                    ? "Cada link de pago es un botón Pagar en tu página y un link que mandas por WhatsApp. Tus clientes pagan con tarjeta, Apple Pay o Google Pay."
                    : "Each payment link is a Pay button on your page and a link you send by WhatsApp. Customers pay by card, Apple Pay or Google Pay."}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button type="button" onClick={() => setQrFor("page")} className="pay-btn ghost max-md:flex-1 max-md:justify-center">
                  <Ico d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2" />
                  <span className="md:hidden">{es ? "QR en persona" : "QR in person"}</span>
                  <span className="max-md:hidden">{es ? "QR para cobrar en persona" : "QR to charge in person"}</span>
                </button>
                <button type="button" onClick={() => openForm()} className="pay-btn max-md:flex-1 max-md:justify-center">
                  <span aria-hidden="true">+</span> {es ? "Nuevo link" : "New link"}
                  {es && <span className="max-md:hidden">de pago</span>}
                </button>
              </div>
            </div>

            {/* The numbers that matter, in one line */}
            <div className="grid grid-cols-3 gap-2 md:gap-3">
              <div className="pay-kpi">
                <span>{es ? "Cobrado" : "Collected"}</span>
                <b>{usd(total)}</b>
                <small>{state.payments.length === 1 ? (es ? "1 pago recibido" : "1 payment") : es ? `${state.payments.length} pagos recibidos` : `${state.payments.length} payments`}</small>
              </div>
              <div className="pay-kpi">
                <span>{es ? "Links activos" : "Active links"}</span>
                <b>{activeLinks.length}</b>
                <small>{es ? `${onPageCount} con botón Pagar en tu página` : `${onPageCount} with a Pay button on your page`}</small>
              </div>
              <div className="pay-kpi">
                <span>{es ? "Comisión" : "Fee"}</span>
                <b>5%</b>
                <small>{es ? "Todo incluido · llega a tu banco en ~2 días hábiles" : "All included · reaches your bank in ~2 business days"}</small>
              </div>
            </div>

            {/* What needs the owner, first */}
            {unpaid.length > 0 && (
              <section className="pay-alert" role="alert">
                <span className="pay-alert-ic" aria-hidden="true">!</span>
                <div className="min-w-0 grow">
                  <div className="pay-alert-k">{es ? "Importante · Falta un paso" : "Important · One step left"}</div>
                  <h2 className="pay-alert-h">
                    {es
                      ? unpaid.length === 1 ? "Tu paquete todavía no se puede pagar" : `Tus ${unpaid.length} paquetes todavía no se pueden pagar`
                      : unpaid.length === 1 ? "Your package can't be paid yet" : `Your ${unpaid.length} packages can't be paid yet`}
                  </h2>
                  <p className="pay-alert-p">
                    {es
                      ? "Tu página no muestra el botón Pagar hasta que crees un link de pago para cada paquete, con el mismo nombre y precio."
                      : "Your page shows no Pay button until you create a payment link for each package, with the same name and price."}
                  </p>
                  <ul className="pay-alert-list">
                    {unpaid.map((s) => (
                      <li key={s.id}>
                        <span className="truncate">{s.name}</span>
                        <b>{priceFromService(s.price) ? `$${priceFromService(s.price)}` : es ? "Sin precio" : "No price"}</b>
                      </li>
                    ))}
                  </ul>
                  {unpaidNoPrice.length > 0 && (
                    <p className="pay-alert-note">{es ? "Los paquetes sin precio necesitan uno antes: ponlo en Store → Editar." : "Packages without a price need one first: add it in Store → Edit."}</p>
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
                        : es
                          ? unpaidPriced.length === 1 ? "Crear el pago de mi paquete" : `Crear los ${unpaidPriced.length} pagos de mi página`
                          : unpaidPriced.length === 1 ? "Create my package's payment" : `Create my page's ${unpaidPriced.length} payments`}
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                  {err && !formOpen && <p className="mt-3 text-[13.5px] text-red-600">{err}</p>}
                </div>
              </section>
            )}
            {hasStripe && (
              <div className="empty:hidden">
                <StripeBanner publishableKey={state.publishableKey!} businessId={business.id} lang={lang} />
              </div>
            )}

            {/* The links */}
            <section className="p-card p-5 md:p-7">
              <div className="flex items-center justify-between gap-3 mb-1">
                <h2 className="text-[19px] font-medium text-pfg">{t.links}</h2>
                {activeLinks.length > 0 && <span className="text-[13px] text-pmuted">{es ? `${activeLinks.length} activos` : `${activeLinks.length} active`}</span>}
              </div>
              {state.links.length === 0 ? (
                <div className="py-8 flex flex-col items-center text-center gap-3">
                  <span className="pay-empty-ic">
                    <Ico d={PAY_ICON.cobrar} size={22} />
                  </span>
                  <p className="text-[15px] text-pfg font-medium">{es ? "Todavía no tienes links de pago" : "No payment links yet"}</p>
                  <p className="text-[14px] text-pmuted max-w-[380px]">{es ? "Crea uno por cada paquete de tu página para que tus clientes puedan pagarte." : "Create one for each package on your page so customers can pay you."}</p>
                  <button type="button" onClick={() => openForm()} className="pay-btn mt-1">
                    <span aria-hidden="true">+</span> {es ? "Crear mi primer link" : "Create my first link"}
                  </button>
                </div>
              ) : (
                <>
                  <ul className="pay-list">{activeLinks.map(row)}</ul>
                  {offLinks.length > 0 && (
                    <>
                      <button type="button" onClick={() => setShowOff((v) => !v)} className="mt-3 text-[13px] text-pmuted hover:text-pfg">
                        {showOff ? "▾" : "▸"} {es ? `Desactivados (${offLinks.length})` : `Turned off (${offLinks.length})`}
                      </button>
                      {showOff && <ul className="pay-list mt-2">{offLinks.map(row)}</ul>}
                    </>
                  )}
                </>
              )}
            </section>

            {/* The latest payments; all of them in Pagos */}
            <section className="p-card p-5 md:p-7">
              <div className="flex items-center justify-between gap-3 mb-1">
                <h2 className="text-[19px] font-medium text-pfg">{es ? "Últimos pagos" : "Latest payments"}</h2>
                {hasStripe && state.payments.length > 0 && (
                  <button type="button" onClick={() => setTab("pagos")} className="text-[13.5px] font-medium" style={{ color: "#14532d" }}>
                    {es ? "Ver todos →" : "See all →"}
                  </button>
                )}
              </div>
              {state.payments.length === 0 ? (
                <p className="py-4 text-[14px] text-pmuted">{t.noPayments}</p>
              ) : (
                <ul className="pay-list">
                  {state.payments.slice(0, 5).map((p) => (
                    <li key={p.id} className="pay-pay">
                      <span className="pay-pay-dot" aria-hidden="true">✓</span>
                      <div className="min-w-0 grow">
                        <div className="text-[14.5px] text-pfg truncate">{p.title || "—"}</div>
                        <div className="text-[12.5px] text-pmuted truncate">
                          {new Date(p.createdAt).toLocaleDateString(es ? "es-US" : "en-US", { month: "short", day: "numeric" })}
                          {p.name || p.email ? ` · ${p.name || p.email}` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[15px] font-medium text-pfg">{usd(p.amountCents)}</div>
                        <div className="text-[12px] text-pmuted">
                          {t.net} {usd(p.amountCents - p.feeCents)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Sevrii's rule, short; the details on demand */}
            <section className="pay-rule">
              <span className="pay-rule-ic" aria-hidden="true">
                <Ico d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6zM9 12l2 2 4-4" size={18} />
              </span>
              <div className="min-w-0 grow">
                <b>{es ? "Todos tus cobros van dentro de Sevrii" : "Every charge goes through Sevrii"}</b>
                <p>
                  {es
                    ? "A los clientes que te llegan por Sevrii les cobras solo con tus links de pago. Pedir Zelle, Cash App o efectivo no está permitido."
                    : "Customers who come through Sevrii pay only with your payment links. Asking for Zelle, Cash App or cash isn't allowed."}
                </p>
              </div>
              <button type="button" onClick={() => setRuleOpen((v) => !v)} className="pay-btn-sm shrink-0">
                {ruleOpen ? (es ? "Cerrar" : "Close") : es ? "Por qué" : "Why"}
              </button>
            </section>
            {ruleOpen && <PayInsideCard lang={lang} />}
          </>
        )}

        {tab !== "cobrar" && hasStripe && (
          <>
            <div>
              <h1 className="text-[30px] md:text-[40px] leading-[1.05] font-medium tracking-[-0.03em] text-pfg">
                {tab === "pagos" ? (es ? "Pagos" : "Payments") : tab === "dinero" ? (es ? "Tu dinero" : "Your money") : es ? "Cuenta y banco" : "Account and bank"}
              </h1>
              <p className="mt-2 text-[14.5px] text-pmuted max-w-[620px]">
                {tab === "pagos"
                  ? es ? "Cada pago que recibiste. Toca uno para ver el detalle, hacer un reembolso o responder una disputa." : "Every payment you received. Tap one to see it, refund it or answer a dispute."
                  : tab === "dinero"
                    ? es ? "Tu saldo y cuándo te llega cada depósito al banco." : "Your balance and when each deposit reaches your bank."
                    : es ? "La cuenta de banco donde te llega el dinero y tus datos. Sevrii nunca ve tus datos bancarios." : "The bank account where your money arrives and your details. Sevrii never sees your bank details."}
              </p>
            </div>
            {tab === "dinero" && <MoneyCard es={es} payments={state.payments} money={state.money} />}
            {tab === "dinero" && <h2 className="-mb-2 text-[17px] font-medium text-pfg">{es ? "Detalle de cada depósito" : "Every deposit in detail"}</h2>}
            <section className="p-card p-4 md:p-6 min-w-0">
              <StripeMoney publishableKey={state.publishableKey!} businessId={business.id} lang={lang} only={tab === "pagos" ? "payments" : tab === "dinero" ? "payouts" : "account"} />
            </section>
          </>
        )}
      </div>

      {/* New link: a small window instead of a form always on screen */}
      {formOpen && (
        <div className="pay-modal" role="dialog" aria-modal="true" aria-label={t.newLink}>
          <button type="button" className="pay-modal-bg" aria-label={es ? "Cerrar" : "Close"} onClick={() => setFormOpen(false)} />
          <form onSubmit={create} className="pay-modal-card">
            <div className="flex items-start justify-between gap-3 mb-4">
              <h2 className="text-[20px] font-medium text-pfg">{t.newLink}</h2>
              <button type="button" onClick={() => setFormOpen(false)} className="pay-btn-sm icon" aria-label={es ? "Cerrar" : "Close"}>
                ✕
              </button>
            </div>
            {quick.length > 0 && (
              <div className="mb-4">
                <div className="text-[12.5px] text-pmuted mb-2">{t.fromServices}</div>
                <div className="flex flex-wrap gap-2">
                  {quick.map((s) => (
                    <button key={s.key} type="button" onClick={() => openForm(s)} className={`pay-chip ${title === s.title ? "on" : ""} ${s.offer ? "offer" : ""}`}>
                      {s.title} · ${s.amount}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="block text-[13px] text-pmuted mb-1.5">{t.concept}</label>
            <input className="input w-full mb-4" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={t.conceptPh} />
            <label className="block text-[13px] text-pmuted mb-1.5">{t.amount}</label>
            <div className="relative mb-1.5">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-pmuted">$</span>
              <input className="input w-full" style={{ paddingLeft: 28 }} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t.amountPh} />
            </div>
            <div className="text-[12.5px] mb-4" style={{ color: "#14532d", minHeight: 18 }}>
              {cents ? (cents >= MIN_CENTS ? t.youGet(usd(netCents(cents))) : t.minAmount) : ""}
            </div>
            <label className="block text-[13px] text-pmuted mb-1.5">{t.desc}</label>
            <textarea className="input w-full mb-4 min-h-[72px]" value={desc} maxLength={240} onChange={(e) => setDesc(e.target.value)} placeholder={t.descPh} />
            {!newIsPkg && (
              <label className="pay-switch">
                <input type="checkbox" checked={newOnPage} onChange={(e) => setNewOnPage(e.target.checked)} />
                <span className="pay-switch-ui" aria-hidden="true" />
                <span className="min-w-0">
                  <b>{es ? "Mostrar en mi página" : "Show on my page"}</b>
                  <small>
                    {newOnPage
                      ? es ? "Sale en tu página, en «Paga en línea»." : "It shows on your page, in «Pay online»."
                      : es ? "Privado: solo lo ve quien recibe el link (ideal para cotizaciones, cobros especiales o pruebas)." : "Private: only whoever gets the link sees it (great for quotes, one-off charges or tests)."}
                  </small>
                </span>
              </label>
            )}
            {err && <p className="mb-3 text-[13.5px] text-red-600">{err}</p>}
            <button type="submit" disabled={busy} className="pay-btn w-full justify-center">
              {busy ? t.creating : t.create}
            </button>
            <p className="mt-3 text-[12px] text-pmuted leading-relaxed">
              {newIsPkg
                ? es
                  ? `Este link será el botón Pagar de «${newPkgName}» en tu página.`
                  : `This link will be the Pay button of “${newPkgName}” on your page.`
                : es
                  ? "Si el nombre es igual al de un paquete, será el botón Pagar de ese paquete en tu página."
                  : "If the name matches a package, it becomes that package's Pay button on your page."}
            </p>
          </form>
        </div>
      )}

      {/* QR to charge in person: the page or one link */}
      {qrFor && (
        <div className="pay-modal" role="dialog" aria-modal="true" aria-label="QR">
          <button type="button" className="pay-modal-bg" aria-label={es ? "Cerrar" : "Close"} onClick={() => setQrFor(null)} />
          <div className="pay-modal-card wide">
            <div className="flex justify-end -mb-2">
              <button type="button" onClick={() => setQrFor(null)} className="pay-btn-sm icon" aria-label={es ? "Cerrar" : "Close"}>
                ✕
              </button>
            </div>
            <InPersonQR lang={lang} items={qrItems} initial={qrFor} bare />
          </div>
        </div>
      )}
    </div>
  );
}

// Hovering "Payments" in the menu starts loading it.
export function warmPayments(businessId: string): void {
  if (!cachedView(`payments:${businessId}`)) loadView(`payments:${businessId}`, loadPaymentsAction).catch(() => {});
}

// "Tu dinero" in Sevrii's words: what customers paid, what Sevrii kept, and
// where the rest is (on its way to the bank or already there). Stripe's own
// screen stays below for the full detail.
function MoneyCard({ es, payments, money }: { es: boolean; payments: PaymentsState["payments"]; money: PaymentsState["money"] }) {
  const gross = payments.reduce((n, p) => n + p.amountCents, 0);
  const fees = payments.reduce((n, p) => n + p.feeCents, 0);
  const net = gross - fees;
  const date = money?.nextArrival
    ? new Date(money.nextArrival).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" })
    : null;
  const tile = (label: string, value: string, note: string | null, strong: boolean) => (
    <div className="min-w-0 rounded-2xl p-3.5 md:p-4 flex flex-col gap-1" style={strong ? { background: "#14532d", color: "#fff" } : { background: "#f4f4f1" }}>
      <span className="text-[12.5px] leading-tight" style={{ opacity: strong ? 0.8 : 0.65 }}>{label}</span>
      <span className="text-[22px] md:text-[26px] font-semibold tracking-[-0.02em] leading-none">{value}</span>
      {note && <span className="text-[12.5px] leading-tight" style={{ opacity: strong ? 0.85 : 0.65 }}>{note}</span>}
    </div>
  );
  const points = es
    ? ["Sevrii te deposita solo en tu banco. No tienes que pedir nada.", "Tu primer depósito tarda de 7 a 14 días: por seguridad revisamos cada cuenta nueva. Después llegan más rápido."]
    : ["Sevrii deposits it to your bank automatically. You don't have to request anything.", "Your first deposit takes 7 to 14 days: for security we review every new account. After that they arrive faster."];
  return (
    <section className="p-card p-5 md:p-6 flex flex-col gap-5 min-w-0">
      <div className="flex flex-col gap-1">
        <span className="text-[13.5px] text-pmuted">{es ? "Has cobrado" : "You've been paid"}</span>
        <span className="text-[40px] md:text-[48px] font-semibold tracking-[-0.03em] leading-none text-pfg">{usd(gross)}</span>
        <span className="text-[13.5px] text-pmuted">
          {payments.length} {es ? (payments.length === 1 ? "venta" : "ventas") : payments.length === 1 ? "sale" : "sales"}
        </span>
      </div>
      <div className="flex flex-col gap-2 text-[14.5px]">
        <div className="flex justify-between gap-3">
          <span className="text-pmuted">{es ? "Comisión Sevrii (5%, todo incluido)" : "Sevrii fee (5%, all included)"}</span>
          <span className="text-pmuted shrink-0">−{usd(fees)}</span>
        </div>
        <div className="h-px bg-black/[0.07]" />
        <div className="flex justify-between gap-3 font-semibold text-pfg">
          <span>{es ? "Tu ganancia" : "Your earnings"}</span>
          <span className="shrink-0">{usd(net)}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {tile(es ? "En camino a tu banco" : "On its way to your bank", money ? usd(money.comingCents) : "—", date ? (es ? `Llega aprox. ${date}` : `Arrives around ${date}`) : null, true)}
        {tile(es ? "Ya en tu banco" : "Already in your bank", money ? usd(money.depositedCents) : "—", null, false)}
      </div>
      <ul className="flex flex-col gap-2">
        {points.map((p, i) => (
          <li key={i} className="flex gap-2.5 text-[13.5px] text-pmuted leading-snug">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#14532d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="mt-[2px] shrink-0" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            <span>{p}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
