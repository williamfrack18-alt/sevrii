import type { Metadata } from "next";
import { after } from "next/server";
import { allow, clientIp } from "@/lib/guard";
import { notifyPaymentReceived } from "@/lib/notify";
import { randomBytes } from "node:crypto";
import { getBusinessById, getCustomerById, getPaymentLink, getUserById, recordPurchase, setPurchaseReviewToken } from "@/lib/db";
import { currentCustomer, hashToken } from "@/lib/customers";
import { emailReviewLink } from "@/lib/notify";
import ReviewForm from "@/app/reviews/ReviewForm";
import CustomerLogin from "@/components/CustomerLogin";
import CustomerName from "@/components/CustomerName";
import { googleReady } from "@/lib/google";
import { PAY_INSIDE } from "@/lib/payInside";
import { addToCart, removeFromCart } from "@/lib/customerAccount";
import PayWho from "./PayWho";
import "@/app/reviews/reviews.css";
import { limitsFor } from "@/lib/billing";
import { paySessionInfo } from "@/lib/payments";
import { recordAffiliateSessionById } from "@/lib/affiliates";
import AffRef from "@/app/site/[slug]/AffRef";
import MetaPixel from "@/app/site/[slug]/MetaPixel";
import Script from "next/script";
import { payAction } from "./actions";
import "./pay.css";
// The owners' own Meta pixel is off (Sevrii runs the marketing outside the page).
const OWNER_PIXEL = false;

const TEXT = {
  es: {
    title: "Pagar",
    secure: "Pago seguro con tarjeta, Apple Pay o Google Pay. Procesado por Stripe.",
    pay: (amt: string) => `Pagar ${amt}`,
    paidTitle: "¡Pago recibido!",
    paidText: (biz: string) => `Gracias. ${biz} ya recibió tu pago. Stripe te envió el recibo a tu correo.`,
    payAgain: "Volver",
    processingTitle: "Tu pago se está procesando",
    processingText: (biz: string) => `Stripe está confirmando tu pago. Te llegará el recibo a tu correo cuando se complete, y ${biz} recibirá el aviso.`,
    offTitle: "Este link de pago no está disponible",
    offText: "Puede que el negocio lo haya desactivado. Escríbele directamente para pagar.",
    error: "No pudimos abrir el pago. Inténtalo de nuevo en un momento.",
    rate: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    by: "Pagos con",
    total: "Total a pagar",
    back: "Volver a la página",
    safe: "Pago seguro",
  },
  en: {
    title: "Pay",
    secure: "Secure payment by card, Apple Pay or Google Pay. Processed by Stripe.",
    pay: (amt: string) => `Pay ${amt}`,
    paidTitle: "Payment received!",
    paidText: (biz: string) => `Thank you. ${biz} has received your payment. Stripe emailed you the receipt.`,
    payAgain: "Back",
    processingTitle: "Your payment is processing",
    processingText: (biz: string) => `Stripe is confirming your payment. You'll get the receipt by email once it's done, and ${biz} will be notified.`,
    offTitle: "This payment link isn't available",
    offText: "The business may have turned it off. Contact them directly to pay.",
    error: "We couldn't open the payment. Please try again in a moment.",
    rate: "Too many attempts. Please wait a few minutes and try again.",
    by: "Payments by",
    total: "Total",
    back: "Back to the page",
    safe: "Secure payment",
  },
};

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function accentOf(hex: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== "#122118" ? hex : "#234f36";
}

async function load(id: string) {
  const link = /^[a-z0-9]{6,40}$/.test(id) ? await getPaymentLink(id) : undefined;
  const business = link ? await getBusinessById(link.businessId) : undefined;
  // Payments is part of the paid plan: a link of an account without it takes no payments.
  const owner = business ? await getUserById(business.userId) : undefined;
  const planOk = Boolean(owner && limitsFor(owner).payments);
  return { link, business, planOk };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { link, business } = await load(id);
  if (!link || !business || !link.active) return { title: "Sevrii", robots: { index: false } };
  const t = TEXT[business.site.lang];
  return {
    title: `${t.title} · ${link.title} · ${business.name}`,
    description: `${link.title} — ${money(link.amountCents)}`,
    robots: { index: false },
  };
}

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; error?: string; s?: string; login?: string }>;
}) {
  const { id } = await params;
  const sp = (await searchParams) ?? {};
  const { link, business, planOk } = await load(id);
  const lang = business?.site.lang ?? "es";
  const t = TEXT[lang];
  const available = Boolean(link && business && link.active && business.payStatus === "ready" && planOk);
  const accent = accentOf(business?.accentColor || "");
  const logo = business?.site.logoUrl || "";

  // Back from Stripe: "received" only when Stripe confirms this payment for
  // this link. Then email the owner (once per payment).
  const sessionId = String(sp.s || "");
  const customer = available ? await currentCustomer() : null;
  // Tapping "Pagar" puts the service in the customer's cart (signed in now, or
  // as soon as they sign in): it waits there until they pay it.
  if (customer && link && business && sp.paid !== "1") await addToCart(customer.id, link.id, business.id).catch(() => {});
  let state: "paid" | "processing" | null = null;
  if (sp.paid === "1" && business && link && /^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) {
    if (await allow(`paynotice:ip:${await clientIp()}`, 30, 60 * 60)) {
      const info = await paySessionInfo(business, sessionId, link.id);
      state = info.state;
      if (state === "paid") {
        const biz = business;
        after(() => notifyPaymentReceived(biz, sessionId));
        after(() => recordAffiliateSessionById(biz, sessionId));
        // The purchase (once): it lets the customer review this business. The
        // review link goes to their email too, for any device.
        const fresh = await recordPurchase({
          sessionId,
          businessId: biz.id,
          customerId: info.customerId,
          linkId: link.id,
          conversationId: link.conversationId,
          amountCents: info.amountCents || link.amountCents,
          title: link.title,
        }).catch(() => false);
        // Paid: out of the cart.
        if (info.customerId) await removeFromCart(info.customerId, link.id).catch(() => {});
        if (fresh && info.customerId) {
          const cid = info.customerId;
          after(async () => {
            const c = await getCustomerById(cid);
            if (!c) return;
            const token = randomBytes(32).toString("hex");
            await setPurchaseReviewToken(sessionId, hashToken(token));
            await emailReviewLink(biz, c.email, c.name, token);
          });
        }
      }
    }
  }

  return (
    <div className="pay" lang={lang} style={{ ["--accent" as string]: accent } as React.CSSProperties}>
      {business?.affiliate.enabled && <AffRef businessId={business.id} slug={business.slug} />}
      {/* The owner's Meta pixel counts the purchase (once per payment). */}
      {OWNER_PIXEL && state === "paid" && business?.site.metaPixelId && link && (
        <>
          <MetaPixel id={business.site.metaPixelId} />
          <Script id="meta-purchase" strategy="afterInteractive">
            {`window.fbq&&fbq('track','Purchase',{value:${(link.amountCents / 100).toFixed(2)},currency:'USD'},{eventID:'${sessionId}'});`}
          </Script>
        </>
      )}
      {/* Sevrii's black bar, like the business pages */}
      <header className="pay-top">
        <a href={lang === "en" ? "/en" : "/"} className="pay-brand" aria-label="Sevrii">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/sevrii-logo.png" alt="" />
          <span>Sevrii</span>
        </a>
        <span className="pay-safe-tag">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
          {t.safe}
        </span>
      </header>
      <main className="pay-card">
        {business && (
          <div className="pay-biz">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="" className="pay-logo" />
            ) : (
              <span className="pay-initial">{business.name.trim().charAt(0).toUpperCase()}</span>
            )}
            <span className="pay-biz-txt">
              <span className="pay-biz-name">{business.name}</span>
              <a href={`/site/${business.slug}`} className="pay-back">
                ← {t.back}
              </a>
            </span>
          </div>
        )}

        {state && link && business ? (
          <div className="pay-done">
            {state === "paid" && <div className="pay-check">✓</div>}
            <h1>{state === "paid" ? t.paidTitle : t.processingTitle}</h1>
            <p>{state === "paid" ? t.paidText(business.name) : t.processingText(business.name)}</p>
            <div className="pay-amount small">
              {link.title} · {money(link.amountCents)}
            </div>
            {state === "paid" && <ReviewForm businessId={business.id} businessName={business.name} lang={lang} />}
            <a href="/perfil" className="pay-profile">
              {lang === "en" ? "See my purchases" : "Ver mis compras"} →
            </a>
          </div>
        ) : available && link ? (
          <>
            <h1 className="pay-title">{link.title}</h1>
            {link.description && <p className="pay-desc">{link.description}</p>}
            <div className="pay-total">
              <span>{t.total}</span>
              <strong className="pay-amount">{money(link.amountCents)}</strong>
            </div>
            {sp.error && <p className="pay-error">{sp.error === "rate" ? t.rate : t.error}</p>}
            {customer && !customer.name ? (
              <CustomerName lang={lang} email={customer.email} />
            ) : customer ? (
              <>
                <PayWho name={customer.name} email={customer.email} lang={lang} />
                <form action={payAction}>
                  <input type="hidden" name="id" value={link.id} />
                  <button type="submit" className="pay-btn">
                    <span>{t.pay(money(link.amountCents))}</span>
                    <span className="pay-btn-ar" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </span>
                  </button>
                </form>
              </>
            ) : (
              <CustomerLogin
                lang={lang}
                linkId={link.id}
                google={googleReady()}
                next={`/pay/${link.id}`}
                notice={sp.login ? (lang === "en" ? "Google sign-in didn't finish. Try again or use your email." : "No se pudo entrar con Google. Inténtalo de nuevo o usa tu correo.") : undefined}
              />
            )}
            <p className="pay-secure">{t.secure}</p>
            {/* Paying here (and only here) is what protects the customer. */}
            <div className="pay-protect">
              <strong>
                <span className="pay-shield" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.3-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></svg>
                </span>
                {PAY_INSIDE[lang].customerBadge}
              </strong>
              <ul>
                {PAY_INSIDE[lang].customer.slice(0, 3).map(([b, d]) => (
                  <li key={b}>
                    <b>{b}.</b> {d}
                  </li>
                ))}
              </ul>
              <p>
                {PAY_INSIDE[lang].customerWarn}{" "}
                {business && <a href={`/report/${business.slug}?motivo=pago`}>{lang === "en" ? "Report" : "Reportar"}</a>}
              </p>
            </div>
          </>
        ) : (
          <div className="pay-done">
            <h1>{t.offTitle}</h1>
            <p>{t.offText}</p>
          </div>
        )}
      </main>
      <footer className="pay-foot">
        {t.by}{" "}
        <a href={lang === "en" ? "/en" : "/"} target="_blank" rel="noreferrer">
          Sevrii
        </a>
      </footer>
    </div>
  );
}
