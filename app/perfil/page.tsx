import Link from "next/link";
import { currentCustomer } from "@/lib/customers";
import { customerCalls, customerChats, customerProfile, type ProfileBusiness } from "@/lib/customerAccount";
import { storeTheme } from "@/lib/site";
import AccountMenu from "@/app/site/[slug]/AccountMenu";
import HeaderNet from "@/app/site/[slug]/HeaderNet";
import { getLang } from "@/lib/lang";
import { googleReady } from "@/lib/google";
import CustomerLogin from "@/components/CustomerLogin";
import LangToggle from "@/components/LangToggle";
import { HashTab, LogoutButton, NameEdit, RemoveButton, ReviewStrip } from "./ProfileBits";
import { reviewedBusinessIds } from "@/lib/db";
import ClaimButton from "./ClaimButton";
import { CLAIM_DAYS, claimsForCustomer } from "@/lib/offPlatform";
import { PAY_INSIDE } from "@/lib/payInside";
import "@/app/pay/[id]/pay.css";
import "@/app/site/[slug]/store.css";
import "@/app/reviews/reviews.css";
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

type Tab = "inicio" | "pedidos" | "carrito" | "mensajes" | "videollamadas" | "garantia" | "cuenta";
const TABS: Tab[] = ["inicio", "pedidos", "carrito", "mensajes", "videollamadas", "garantia", "cuenta"];

const NAV: Record<Tab, { es: string; en: string; d: string }> = {
  inicio: { es: "Inicio", en: "Overview", d: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  pedidos: { es: "Mis pedidos", en: "My orders", d: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8" },
  carrito: { es: "Carrito", en: "Cart", d: "M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.7a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2M9 20h.01M18 20h.01" },
  mensajes: { es: "Mensajes", en: "Messages", d: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" },
  videollamadas: { es: "Videollamadas", en: "Video calls", d: "M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5zM16 10.5l5-3v9l-5-3" },
  garantia: { es: "Garantía Sevrii", en: "Sevrii Guarantee", d: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5" },
  cuenta: { es: "Mi cuenta", en: "My account", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" },
};

function Ico({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ login?: string; tab?: string; resena?: string }> }) {
  const lang = (await getLang()) === "en" ? "en" : "es";
  const es = lang === "es";
  const t = T[lang];
  const sp = (await searchParams) ?? {};
  const customer = await currentCustomer();
  const loc = es ? "es" : "en-US";
  const date = (iso: string) => new Date(iso).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });
  const ago = (iso: string) => {
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 60) return es ? `hace ${Math.max(1, m)} min` : `${Math.max(1, m)} min ago`;
    if (m < 1440) return es ? `hace ${Math.round(m / 60)} h` : `${Math.round(m / 60)} h ago`;
    return date(iso);
  };
  const theme = storeTheme("#15803D") as React.CSSProperties;

  // Sevrii's black top bar, the same as on every business page.
  const topBar = (inCart: number) => (
    <header className="mt-header">
      <HeaderNet />
      <div className="wrap header-row">
        <a href={es ? "/" : "/en"} className="brand" aria-label={es ? "Sevrii · todos los servicios" : "Sevrii · all services"}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/sevrii-logo.png" alt="" className="brand-logo" />
          <span className="brand-name">Sevrii</span>
        </a>
        <form action={es ? "/" : "/en"} method="get" className="top-search" role="search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input name="q" type="search" maxLength={80} placeholder={es ? "Busca un servicio…" : "Search a service…"} aria-label={es ? "Buscar servicios en Sevrii" : "Search services on Sevrii"} />
          <button type="submit">{es ? "Buscar" : "Search"}</button>
        </form>
        <div className="header-end">
          <AccountMenu lang={lang} shopper={customer ? { name: customer.name || "", email: customer.email } : null} inCart={inCart} offerHref={es ? "/ofrecerservicios" : "/en/ofrecerservicios"} />
        </div>
      </div>
    </header>
  );

  if (!customer) {
    return (
      <div className="mt pf pf-out" style={theme}>
        {topBar(0)}
        <main className="pf-login">
          <section className="pf-login-card">
            <CustomerLogin
              lang={lang}
              google={googleReady()}
              next={`/perfil${sp.tab && TABS.includes(sp.tab as Tab) ? `?tab=${sp.tab}` : ""}`}
              notice={sp.login ? (lang === "en" ? "Google sign-in didn't finish. Try again or use your email." : "No se pudo entrar con Google. Inténtalo de nuevo o usa tu correo.") : undefined}
            />
          </section>
          <aside className="pf-login-why">
            <h2>{es ? "Tu cuenta de cliente en Sevrii" : "Your customer account on Sevrii"}</h2>
            <ul>
              {(es
                ? [
                    ["Tus pedidos y recibos", "Todo lo que pagaste, en todos los negocios, en un solo lugar."],
                    ["Tus chats y videollamadas", "Retoma la conversación con cada negocio y entra a tus llamadas."],
                    ["Garantía Sevrii", "Si algo sale mal, reclamas desde aquí y Sevrii revisa tu caso."],
                  ]
                : [
                    ["Your orders and receipts", "Everything you paid, on every business, in one place."],
                    ["Your chats and video calls", "Pick up the conversation with each business and join your calls."],
                    ["Sevrii Guarantee", "If something goes wrong, file a claim here and Sevrii reviews it."],
                  ]
              ).map(([b, d]) => (
                <li key={b}>
                  <span className="pf-check" aria-hidden="true">✓</span>
                  <div>
                    <b>{b}</b>
                    <small>{d}</small>
                  </div>
                </li>
              ))}
            </ul>
            <p className="pf-login-seller">
              {es ? "¿Ofreces servicios o buscas trabajo?" : "Do you offer services or are you looking for work?"} <Link href="/login">{es ? "Entra a tu panel" : "Go to your panel"}</Link>
            </p>
          </aside>
        </main>
      </div>
    );
  }

  const [{ cart, purchases }, claims, chats, calls, reviewedIds] = await Promise.all([
    customerProfile(customer.id),
    claimsForCustomer(customer.id).catch(() => []),
    customerChats(customer.email).catch(() => []),
    customerCalls(customer.email).catch(() => []),
    reviewedBusinessIds(customer.id).catch(() => [] as string[]),
  ]);
  // Reviews: one per business. The newest purchase of each business not yet
  // reviewed carries the "¿Cómo te fue?" strip.
  const reviewed = new Set(reviewedIds);
  const askReview = new Set<string>();
  const toReview: ProfileBusiness[] = [];
  for (const p of purchases)
    if (!reviewed.has(p.business.id) && !toReview.some((b) => b.id === p.business.id)) {
      toReview.push(p.business);
      askReview.add(p.id);
    }
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "inicio";
  // The latest claim on each purchase (Sevrii Guarantee).
  const claimOf = new Map<string, string>();
  for (const c of claims) if (!claimOf.has(c.sessionId)) claimOf.set(c.sessionId, c.status);
  const claimLabel = (s: string) =>
    lang === "en" ? (s === "open" ? "Claim under review" : s === "refunded" ? "Refunded by Sevrii" : "Claim closed") : s === "open" ? "Reclamo en revisión" : s === "refunded" ? "Reembolsado por Sevrii" : "Reclamo cerrado";
  const inTime = (iso: string) => Date.now() - new Date(iso).getTime() <= CLAIM_DAYS * 86400000;
  const P = PAY_INSIDE[lang];
  const full = customer.name || customer.email.split("@")[0];
  const first = full.trim().split(/\s+/)[0];
  const cartTotal = cart.reduce((a, c) => a + c.amountCents, 0);
  const liveCalls = calls.filter((c) => c.status === "proposed" || c.status === "accepted");
  const pastCalls = calls.filter((c) => !liveCalls.includes(c));
  const count: Partial<Record<Tab, number>> = { pedidos: purchases.length, carrito: cart.length, mensajes: chats.length, videollamadas: liveCalls.length };
  // The badge in the menu: what needs the customer (to pay, to review, calls).
  const badge: Partial<Record<Tab, number>> = { pedidos: toReview.length, carrito: cart.length, videollamadas: liveCalls.length };
  // Every business this customer has talked to or bought from, newest first.
  const seen = new Set<string>();
  const businesses: ProfileBusiness[] = [];
  for (const b of [...chats.map((c) => c.business), ...purchases.map((p) => p.business), ...cart.map((c) => c.business)]) {
    if (!seen.has(b.id)) {
      seen.add(b.id);
      businesses.push(b);
    }
  }
  const brandNew = !cart.length && !purchases.length && !chats.length && !calls.length;
  const whenCall = (c: (typeof calls)[number]) =>
    c.startsAt ? new Date(c.startsAt).toLocaleString(loc, { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).replace(/^\p{L}/u, (x) => x.toUpperCase()) : es ? "Ahora mismo" : "Right now";
  const callState = (c: (typeof calls)[number]) =>
    c.status === "accepted"
      ? es ? "Confirmada" : "Confirmed"
      : c.status === "proposed"
        ? c.mine ? (es ? "Esperando respuesta" : "Waiting for an answer") : es ? "Te invitaron · responde en el chat" : "You're invited · answer in the chat"
        : c.status === "over"
          ? es ? "Terminó" : "Over"
          : c.status === "expired"
            ? es ? "Venció" : "Expired"
            : es ? "Cancelada" : "Canceled";

  // ---------- pieces ----------
  const empty = (title: string, text: string, cta = true) => (
    <div className="pf-empty-box">
      <b>{title}</b>
      <p>{text}</p>
      {cta && (
        <a href={es ? "/" : "/en"} className="pf-btn">
          {es ? "Buscar un servicio" : "Find a service"}
        </a>
      )}
    </div>
  );

  const cartList = (
    <ul className="pf-list">
      {cart.map((c) => (
        <li key={c.linkId} className="pf-row">
          <Logo b={c.business} />
          <div className="pf-row-main">
            <a href={`/site/${c.business.slug}`} className="pf-biz">{c.business.name}</a>
            <span className="pf-item">{c.title}</span>
            <span className="pf-meta">{t.added} {date(c.addedAt)}</span>
          </div>
          <div className="pf-row-end">
            <span className="pf-amount">{money(c.amountCents)}</span>
            <a href={`/pay/${c.linkId}`} className="pf-btn">{t.pay}</a>
            <RemoveButton linkId={c.linkId} label={t.remove} />
          </div>
        </li>
      ))}
    </ul>
  );

  const orderList = (list: typeof purchases) => (
    <ul className="pf-list">
      {list.map((p) => (
        <li key={p.id} className="pf-order">
        <div className="pf-row">
          <Logo b={p.business} />
          <div className="pf-row-main">
            <a href={`/site/${p.business.slug}`} className="pf-biz">{p.business.name}</a>
            <span className="pf-item">{p.title}</span>
            <span className="pf-meta">
              <span className="pf-chip ok">✓ {t.paid}</span> {date(p.at)}
              {reviewed.has(p.business.id) && <span className="pf-chip star">★ {es ? "Reseña publicada" : "Review posted"}</span>}
            </span>
          </div>
          <div className="pf-row-end">
            <span className="pf-amount">{money(p.amountCents)}</span>
            <a href={`/site/${p.business.slug}?chat=1`} className="pf-btn ghost">{es ? "Escribir al negocio" : "Message the business"}</a>
            {claimOf.has(p.id) ? (
              <span className={`pf-claim-state ${claimOf.get(p.id)}`}>{claimLabel(claimOf.get(p.id) || "")}</span>
            ) : inTime(p.at) ? (
              <ClaimButton sessionId={p.id} lang={lang} />
            ) : null}
          </div>
        </div>
          {askReview.has(p.id) && <ReviewStrip businessId={p.business.id} businessName={p.business.name} lang={lang} open={sp.resena === p.business.id} />}
        </li>
      ))}
    </ul>
  );

  const chatList = (list: typeof chats) => (
    <ul className="pf-list">
      {list.map((c) => (
        <li key={c.id} className="pf-row">
          <Logo b={c.business} />
          <div className="pf-row-main">
            <span className="pf-item">{c.business.name}</span>
            <span className="pf-last">{c.lastMessage || (es ? "Conversación" : "Conversation")}</span>
            <span className="pf-meta">{ago(c.at)}</span>
          </div>
          <div className="pf-row-end">
            <a href={`/site/${c.business.slug}?chat=1`} className="pf-btn ghost">{es ? "Abrir chat" : "Open chat"}</a>
          </div>
        </li>
      ))}
    </ul>
  );

  const callList = (list: typeof calls) => (
    <ul className="pf-list">
      {list.map((c) => {
        const open = c.status === "accepted" && Date.now() >= c.opensAt;
        return (
          <li key={c.id} className="pf-row">
            <span className="pf-call-ico" aria-hidden="true">
              <Ico d={NAV.videollamadas.d} />
            </span>
            <div className="pf-row-main">
              <a href={`/site/${c.business.slug}`} className="pf-biz">{c.business.name}</a>
              <span className="pf-item">{whenCall(c)}</span>
              <span className="pf-meta">
                <span className={`pf-chip ${c.status === "accepted" ? "ok" : c.status === "proposed" ? "wait" : ""}`}>{callState(c)}</span>
              </span>
            </div>
            <div className="pf-row-end">
              {c.joinUrl && open ? (
                <a href={c.joinUrl} className="pf-btn live" target="_blank" rel="noopener">
                  <Ico d={NAV.videollamadas.d} size={16} /> {es ? "Entrar" : "Join"}
                </a>
              ) : c.status === "accepted" ? (
                <span className="pf-note">{es ? "La sala se abre 10 min antes" : "The room opens 10 min before"}</span>
              ) : null}
              <a href={`/site/${c.business.slug}?chat=1`} className="pf-btn ghost">{es ? "Ir al chat" : "Go to chat"}</a>
            </div>
          </li>
        );
      })}
    </ul>
  );

  const guarantee = (compact: boolean) => (
    <section className={`pf-card pf-guarantee${compact ? " compact" : ""}`}>
      <div className="pf-g-head">
        <span className="pf-g-ico"><Ico d={NAV.garantia.d} size={22} /></span>
        <div>
          <h2>{P.customerTitle}</h2>
          {compact && <p>{es ? "Pagando con el link de Sevrii tienes garantía, recibo y reseña verificada." : "Paying with the Sevrii link gives you the guarantee, a receipt and a verified review."}</p>}
        </div>
        {compact && <a href="/perfil?tab=garantia" className="pf-more">{es ? "Cómo funciona" : "How it works"} →</a>}
      </div>
      {!compact && (
        <>
          <ul className="pf-benefits">
            {P.customer.map(([b, d]) => (
              <li key={b}>
                <b>{b}</b>
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <p className="pf-warn">{P.customerWarn}</p>
        </>
      )}
    </section>
  );

  const section = (title: string, children: React.ReactNode, more?: { href: string; label: string }) => (
    <section className="pf-card">
      <div className="pf-card-head">
        <h2>{title}</h2>
        {more && <a href={more.href} className="pf-more">{more.label} →</a>}
      </div>
      {children}
    </section>
  );

  // ---------- tabs ----------
  let body: React.ReactNode = null;
  if (tab === "inicio") {
    const todo: React.ReactNode[] = [];
    if (cart.length)
      todo.push(
        <a key="cart" href="/perfil?tab=carrito" className="pf-todo">
          <span className="pf-todo-ico"><Ico d={NAV.carrito.d} /></span>
          <span>
            <b>{es ? `${cart.length} ${cart.length === 1 ? "servicio" : "servicios"} sin pagar` : `${cart.length} unpaid ${cart.length === 1 ? "service" : "services"}`}</b>
            <small>{money(cartTotal)} · {es ? "Termina tu pago" : "Finish your payment"}</small>
          </span>
          <span className="pf-todo-go">→</span>
        </a>
      );
    for (const b of toReview.slice(0, 2))
      todo.push(
        <a key={`rv-${b.id}`} href={`/perfil?tab=pedidos&resena=${encodeURIComponent(b.id)}#resena-${b.id}`} className="pf-todo">
          <span className="pf-todo-ico star">★</span>
          <span>
            <b>{es ? `Deja tu reseña de ${b.name}` : `Leave your review of ${b.name}`}</b>
            <small>{es ? "¿Cómo te fue? Es muy importante para otros clientes y para el negocio." : "How did it go? It matters a lot to other customers and to the business."}</small>
          </span>
          <span className="pf-todo-go">→</span>
        </a>
      );
    for (const c of liveCalls.slice(0, 2))
      todo.push(
        <a key={c.id} href="/perfil?tab=videollamadas" className="pf-todo">
          <span className="pf-todo-ico live"><Ico d={NAV.videollamadas.d} /></span>
          <span>
            <b>{es ? "Videollamada con" : "Video call with"} {c.business.name}</b>
            <small>{whenCall(c)} · {callState(c)}</small>
          </span>
          <span className="pf-todo-go">→</span>
        </a>
      );
    body = (
      <>
        <div className="pf-hi">
          <h1>{t.hello(first)}</h1>
          <p>{es ? "Tus pedidos, tus chats y tus videollamadas con los negocios de Sevrii, en un solo lugar." : "Your orders, chats and video calls with Sevrii businesses, in one place."}</p>
        </div>
        {brandNew ? (
          <section className="pf-welcome">
            <h2>{es ? "Bienvenido a Sevrii" : "Welcome to Sevrii"}</h2>
            <p>{es ? "Encuentra un servicio, habla con el negocio por chat o videollamada y paga protegido." : "Find a service, talk to the business by chat or video call and pay protected."}</p>
            <form action={es ? "/" : "/en"} method="get" className="pf-search" role="search">
              <input name="q" type="search" maxLength={80} placeholder={es ? "¿Qué servicio necesitas?" : "What service do you need?"} />
              <button type="submit">{es ? "Buscar" : "Search"}</button>
            </form>
            <ol className="pf-steps">
              {(es
                ? [["Encuentra", "Busca el servicio y mira la página del negocio."], ["Habla", "Escríbele por chat o haz una videollamada."], ["Paga protegido", "Con el link de Sevrii tienes la Garantía Sevrii."]]
                : [["Find", "Search the service and see the business's page."], ["Talk", "Message them or make a video call."], ["Pay protected", "The Sevrii link gives you the Sevrii Guarantee."]]
              ).map(([b, d], i) => (
                <li key={b}>
                  <span>{i + 1}</span>
                  <div>
                    <b>{b}</b>
                    <small>{d}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <>
            {todo.length > 0 && <div className="pf-todos">{todo}</div>}
            <div className="pf-kpis">
              {(["pedidos", "carrito", "mensajes", "videollamadas"] as Tab[]).map((k) => (
                <a key={k} href={`/perfil?tab=${k}`} className="pf-kpi">
                  <span className="pf-kpi-ico"><Ico d={NAV[k].d} /></span>
                  <b>{count[k] || 0}</b>
                  <small>{NAV[k][lang]}</small>
                </a>
              ))}
            </div>
            {purchases.length > 0 && section(es ? "Tus últimos pedidos" : "Your latest orders", orderList(purchases.slice(0, 3)), purchases.length > 3 ? { href: "/perfil?tab=pedidos", label: es ? "Ver todos" : "See all" } : undefined)}
            {chats.length > 0 && section(es ? "Tus últimos mensajes" : "Your latest messages", chatList(chats.slice(0, 3)), chats.length > 3 ? { href: "/perfil?tab=mensajes", label: es ? "Ver todos" : "See all" } : undefined)}
            {businesses.length > 0 &&
              section(
                es ? "Tus negocios" : "Your businesses",
                <div className="pf-bizgrid">
                  {businesses.slice(0, 8).map((b) => (
                    <a key={b.id} href={`/site/${b.slug}`} className="pf-bizcard">
                      <Logo b={b} />
                      <span>{b.name}</span>
                    </a>
                  ))}
                </div>
              )}
          </>
        )}
        {guarantee(true)}
      </>
    );
  } else if (tab === "pedidos") {
    body = (
      <>
        <div className="pf-hi"><h1>{NAV.pedidos[lang]}</h1><p>{es ? "Todo lo que pagaste dentro de Sevrii, con tu garantía." : "Everything you paid inside Sevrii, with your guarantee."}</p></div>
        <section className="pf-card">{purchases.length ? orderList(purchases) : empty(t.noPurchases, es ? "Cuando pagues un servicio, aparece aquí con su recibo y tu Garantía Sevrii." : "When you pay for a service, it shows up here with your Sevrii Guarantee.")}</section>
        {guarantee(true)}
      </>
    );
  } else if (tab === "carrito") {
    body = (
      <>
        <div className="pf-hi"><h1>{t.cart}</h1><p>{es ? "Los servicios en los que tocaste “Pagar” y todavía no pagaste." : "The services you tapped “Pay” on and haven't paid yet."}</p></div>
        <section className="pf-card">
          {cart.length ? (
            <>
              {cartList}
              <div className="pf-total"><span>{es ? "Total" : "Total"}</span><b>{money(cartTotal)}</b></div>
            </>
          ) : (
            empty(es ? "Tu carrito está vacío" : "Your cart is empty", es ? "Cuando toques “Pagar” en un servicio, aparece aquí hasta que lo pagues." : "When you tap “Pay” on a service, it shows up here until you pay it.")
          )}
        </section>
      </>
    );
  } else if (tab === "mensajes") {
    body = (
      <>
        <div className="pf-hi"><h1>{NAV.mensajes[lang]}</h1><p>{es ? "Tus conversaciones con cada negocio. Ábrela para seguir hablando." : "Your conversations with each business. Open one to keep talking."}</p></div>
        <section className="pf-card">{chats.length ? chatList(chats) : empty(es ? "Todavía no tienes mensajes" : "No messages yet", es ? "En la página de cada negocio hay un chat: escríbele y la conversación aparece aquí." : "Every business page has a chat: write to them and the conversation shows up here.")}</section>
      </>
    );
  } else if (tab === "videollamadas") {
    body = (
      <>
        <div className="pf-hi"><h1>{NAV.videollamadas[lang]}</h1><p>{es ? "Habla cara a cara con el negocio, aquí mismo en Sevrii. Sin instalar nada." : "Talk face to face with the business, right here on Sevrii. Nothing to install."}</p></div>
        {liveCalls.length > 0 && section(es ? "Próximas" : "Coming up", callList(liveCalls))}
        {pastCalls.length > 0 && section(es ? "Anteriores" : "Earlier", callList(pastCalls.slice(0, 15)))}
        {!calls.length && <section className="pf-card">{empty(es ? "Todavía no tienes videollamadas" : "No video calls yet", es ? "En el chat de cada negocio puedes tocar “Videollamada ahora” o “Agendar”." : "In each business's chat you can tap “Video call now” or “Schedule”.")}</section>}
      </>
    );
  } else if (tab === "garantia") {
    body = (
      <>
        <div className="pf-hi"><h1>{NAV.garantia[lang]}</h1><p>{es ? "Lo que te protege cuando pagas dentro de Sevrii." : "What protects you when you pay inside Sevrii."}</p></div>
        {guarantee(false)}
      </>
    );
  } else {
    body = (
      <>
        <div className="pf-hi"><h1>{NAV.cuenta[lang]}</h1><p>{es ? "Tus datos y tu sesión." : "Your details and your session."}</p></div>
        <section className="pf-card pf-settings">
          <div className="pf-set-row">
            <div><small>{es ? "Nombre" : "Name"}</small><b>{full}</b></div>
            <NameEdit name={customer.name} lang={lang} />
          </div>
          <div className="pf-set-row">
            <div><small>{es ? "Correo" : "Email"}</small><b>{customer.email}</b></div>
            <span className="pf-note">{es ? "Entras con un código a este correo, sin contraseña." : "You sign in with a code sent to this email, no password."}</span>
          </div>
          <div className="pf-set-row">
            <div><small>{es ? "Idioma" : "Language"}</small><b>{es ? "Español" : "English"}</b></div>
            <LangToggle />
          </div>
          <div className="pf-set-row">
            <div><small>{es ? "Sesión" : "Session"}</small><b>{es ? "Abierta en este dispositivo" : "Open on this device"}</b></div>
            <LogoutButton label={t.logout} />
          </div>
        </section>
        <p className="pf-seller-line">
          {es ? "¿Ofreces servicios o buscas trabajo?" : "Do you offer services or are you looking for work?"} <Link href="/login">{es ? "Entra a tu panel" : "Go to your panel"}</Link>
        </p>
      </>
    );
  }

  return (
    <div className="mt pf" style={theme}>
      {topBar(cart.length)}
      <HashTab />
      <main className="pf-shell">
        <aside className="pf-side">
          <div className="pf-me">
            <span className="pf-avatar">{first.charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <b>{full}</b>
              <small>{customer.email}</small>
            </div>
          </div>
          <nav className="pf-nav" aria-label={es ? "Tu cuenta" : "Your account"}>
            {TABS.map((k) => (
              <a key={k} href={k === "inicio" ? "/perfil" : `/perfil?tab=${k}`} className={k === tab ? "on" : ""} aria-current={k === tab ? "page" : undefined}>
                <Ico d={NAV[k].d} />
                <span>{NAV[k][lang]}</span>
                {(badge[k] || 0) > 0 && <em className={k === "pedidos" ? "star" : ""}>{k === "pedidos" ? `★ ${badge[k]}` : badge[k]}</em>}
              </a>
            ))}
          </nav>
        </aside>
        <div className="pf-content">{body}</div>
      </main>
    </div>
  );
}
