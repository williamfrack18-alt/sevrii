import Link from "next/link";
import { currentCustomer } from "@/lib/customers";
import { customerProfile, type ProfileBusiness } from "@/lib/customerAccount";
import { getLang } from "@/lib/lang";
import { googleReady } from "@/lib/google";
import CustomerLogin from "@/components/CustomerLogin";
import LangToggle from "@/components/LangToggle";
import { LogoutButton, NameEdit, RemoveButton } from "./ProfileBits";
import ClaimButton from "./ClaimButton";
import { CLAIM_DAYS, claimsForCustomer } from "@/lib/offPlatform";
import { PAY_INSIDE } from "@/lib/payInside";
import "@/app/pay/[id]/pay.css";
import "./perfil.css";

// The customer's profile (the person who hires services on Sevrii): their
// cart (what they tapped "Pagar" on and haven't paid yet) and their purchases,
// on every business. Signing in is a code sent to their email, or Google.
export const metadata = { title: "Mi perfil · Sevrii", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const T = {
  es: {
    title: "Mi perfil",
    hello: (n: string) => `Hola, ${n}`,
    inCart: "en tu carrito",
    bought: "compras",
    cart: "Tu carrito",
    cartEmpty: "Tu carrito está vacío. Cuando toques “Pagar” en un servicio, aparece aquí hasta que lo pagues.",
    pay: "Pagar",
    remove: "Quitar",
    added: "Agregado el",
    purchases: "Tus compras",
    noPurchases: "Todavía no has comprado nada.",
    paid: "Pagado",
    see: "Ver negocio",
    logout: "Cerrar sesión",
    discover: "Descubrir negocios",
  },
  en: {
    title: "My profile",
    hello: (n: string) => `Hi, ${n}`,
    inCart: "in your cart",
    bought: "purchases",
    cart: "Your cart",
    cartEmpty: "Your cart is empty. When you tap “Pay” on a service, it shows up here until you pay it.",
    pay: "Pay",
    remove: "Remove",
    added: "Added on",
    purchases: "Your purchases",
    noPurchases: "You haven't bought anything yet.",
    paid: "Paid",
    see: "See business",
    logout: "Sign out",
    discover: "Discover businesses",
  },
};

const money = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);

function Logo({ b }: { b: ProfileBusiness }) {
  const accent = /^#[0-9a-f]{6}$/i.test(b.accent) && b.accent.toLowerCase() !== "#122118" ? b.accent : "#15803D";
  return b.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={b.logoUrl} alt="" className="pf-logo" />
  ) : (
    <span className="pf-logo pf-initial" style={{ background: accent }}>
      {b.name.trim().charAt(0).toUpperCase() || "S"}
    </span>
  );
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  const lang = (await getLang()) === "en" ? "en" : "es";
  const t = T[lang];
  const sp = (await searchParams) ?? {};
  const customer = await currentCustomer();
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "es" ? "es" : "en-US", { day: "numeric", month: "short", year: "numeric" });

  const header = (
    <header className="pf-header">
      <Link href={lang === "en" ? "/en" : "/"} className="pf-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/sevrii-logo.png" alt="" />
        <span>Sevrii</span>
      </Link>
      <LangToggle />
    </header>
  );

  if (!customer) {
    return (
      <div className="pf pf-night" style={{ ["--accent" as string]: "#15803D" } as React.CSSProperties}>
        {header}
        <main className="pf-main pf-center">
          <div className="pay-card">
            <CustomerLogin
              lang={lang}
              google={googleReady()}
              next="/perfil"
              notice={sp.login ? (lang === "en" ? "Google sign-in didn't finish. Try again or use your email." : "No se pudo entrar con Google. Inténtalo de nuevo o usa tu correo.") : undefined}
            />
            {/* The other door: sellers have their own log in. */}
            <p className="pf-seller">
              {lang === "en" ? "Do you offer services or are you looking for work?" : "¿Ofreces servicios o buscas trabajo?"}{" "}
              <Link href="/login">{lang === "en" ? "Go to your panel" : "Entra a tu panel"}</Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  const [{ cart, purchases }, claims] = await Promise.all([customerProfile(customer.id), claimsForCustomer(customer.id).catch(() => [])]);
  // The latest claim on each purchase (Sevrii Guarantee).
  const claimOf = new Map<string, string>();
  for (const c of claims) if (!claimOf.has(c.sessionId)) claimOf.set(c.sessionId, c.status);
  const claimLabel = (s: string) =>
    lang === "en" ? (s === "open" ? "Claim under review" : s === "refunded" ? "Refunded by Sevrii" : "Claim closed") : s === "open" ? "Reclamo en revisión" : s === "refunded" ? "Reembolsado por Sevrii" : "Reclamo cerrado";
  const inTime = (iso: string) => Date.now() - new Date(iso).getTime() <= CLAIM_DAYS * 86400000;
  const P = PAY_INSIDE[lang];
  const shown = customer.name || customer.email.split("@")[0];

  return (
    <div className="pf" style={{ ["--accent" as string]: "#15803D" } as React.CSSProperties}>
      {header}
      <main className="pf-main">
        <section className="glow-card pf-hero">
          <span className="pf-avatar">{shown.trim().charAt(0).toUpperCase()}</span>
          <div className="pf-who">
            <span className="glow-n !text-[13.5px]">{t.title}</span>
            <h1 className="pf-hello">{t.hello(shown)}</h1>
            <span className="pf-email">{customer.email}</span>
            <div className="pf-stats">
              <span>
                <b>{cart.length}</b> {t.inCart}
              </span>
              <span>
                <b>{purchases.length}</b> {t.bought}
              </span>
            </div>
          </div>
          <div className="pf-hero-actions">
            <NameEdit name={customer.name} lang={lang} />
            <LogoutButton label={t.logout} />
          </div>
        </section>

        {/* Every payment inside Sevrii: what it gives the customer. */}
        <section className="pf-card pf-guarantee" id="garantia">
          <h2>🛡️ {P.customerTitle}</h2>
          <ul className="pf-benefits">
            {P.customer.map(([b, d]) => (
              <li key={b}>
                <b>{b}</b>
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <p className="pf-warn">{P.customerWarn}</p>
        </section>

        <section className="pf-card" id="carrito">
          <h2>
            {t.cart}
            {cart.length > 0 && <span className="pf-count">{cart.length}</span>}
          </h2>
          {cart.length === 0 ? (
            <p className="pf-empty">{t.cartEmpty}</p>
          ) : (
            <ul className="pf-list">
              {cart.map((c) => (
                <li key={c.linkId} className="pf-row">
                  <Logo b={c.business} />
                  <div className="pf-row-main">
                    <a href={`/site/${c.business.slug}`} className="pf-biz">
                      {c.business.name}
                    </a>
                    <span className="pf-item">{c.title}</span>
                    <span className="pf-meta">
                      {t.added} {date(c.addedAt)}
                    </span>
                  </div>
                  <div className="pf-row-end">
                    <span className="pf-amount">{money(c.amountCents)}</span>
                    <a href={`/pay/${c.linkId}`} className="pf-solid">
                      {t.pay}
                    </a>
                    <RemoveButton linkId={c.linkId} label={t.remove} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pf-card" id="pedidos">
          <h2>{t.purchases}</h2>
          {purchases.length === 0 ? (
            <p className="pf-empty">{t.noPurchases}</p>
          ) : (
            <ul className="pf-list">
              {purchases.map((p) => (
                <li key={p.id} className="pf-row">
                  <Logo b={p.business} />
                  <div className="pf-row-main">
                    <a href={`/site/${p.business.slug}`} className="pf-biz">
                      {p.business.name}
                    </a>
                    <span className="pf-item">{p.title}</span>
                    <span className="pf-meta">
                      <span className="pf-paid">✓ {t.paid}</span> · {date(p.at)}
                    </span>
                  </div>
                  <div className="pf-row-end">
                    <span className="pf-amount">{money(p.amountCents)}</span>
                    <a href={`/site/${p.business.slug}`} className="pf-link">
                      {t.see}
                    </a>
                    {claimOf.has(p.id) ? (
                      <span className={`pf-claim-state ${claimOf.get(p.id)}`}>{claimLabel(claimOf.get(p.id) || "")}</span>
                    ) : inTime(p.at) ? (
                      <ClaimButton sessionId={p.id} lang={lang} />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
