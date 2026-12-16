"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { customerLogoutAction } from "@/app/customerActions";

// The customer's corner of Sevrii's top bar, like a big store: their account
// (with a menu), their orders and their cart. Signing in and creating an
// account are the same step (an email code or Google).

type Lang = "es" | "en";
const T = {
  es: {
    hello: (n: string) => `Hola, ${n}`,
    helloGuest: "Hola, identifícate",
    account: "Cuenta",
    myAccount: "Mi cuenta",
    signIn: "Identifícate",
    newHere: "¿Eres cliente nuevo?",
    start: "Empieza aquí",
    yourAccount: "Tu cuenta",
    orders: "Mis pedidos",
    cart: "Mi carrito",
    chats: "Mis mensajes",
    calls: "Mis videollamadas",
    guarantee: "Garantía Sevrii",
    sell: "¿Ofreces servicios?",
    sellLink: "Publica tu página en Sevrii",
    sellJob: "¿Buscas trabajo?",
    sellJobLink: "Consigue trabajo con Sevrii Work",
    logout: "Cerrar sesión",
    ordersTop: "Mis",
    ordersBottom: "pedidos",
    cartLabel: "Carrito",
  },
  en: {
    hello: (n: string) => `Hello, ${n}`,
    helloGuest: "Hello, sign in",
    account: "Account",
    myAccount: "My account",
    signIn: "Sign in",
    newHere: "New customer?",
    start: "Start here",
    yourAccount: "Your account",
    orders: "My orders",
    cart: "My cart",
    chats: "My messages",
    calls: "My video calls",
    guarantee: "Sevrii Guarantee",
    sell: "Do you offer services?",
    sellLink: "Publish your page on Sevrii",
    sellJob: "Looking for work?",
    sellJobLink: "Get hired with Sevrii Work",
    logout: "Sign out",
    ordersTop: "My",
    ordersBottom: "orders",
    cartLabel: "Cart",
  },
};

export default function AccountMenu({ lang, shopper, inCart, offerHref, job = false }: { lang: Lang; shopper: { name: string; email: string } | null; inCart: number; offerHref: string; job?: boolean }) {
  const t = T[lang];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  // Hover opens it on a computer; a click right after the hover keeps it open
  // (it doesn't close it again), and on a phone a tap opens and closes it.
  const hoveredAt = useRef(0);
  const first = shopper ? (shopper.name || shopper.email).split(/[\s@]/)[0].slice(0, 14) : "";

  // Closes when tapping outside or pressing Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="acct">
      <div ref={box} className={`acct-box${open ? " open" : ""}`} onPointerEnter={(e) => { if (e.pointerType !== "mouse") return; hoveredAt.current = Date.now(); setOpen(true); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(false); }}>
        <button type="button" className="acct-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => (Date.now() - hoveredAt.current < 600 ? true : !v))}>
          <span className="acct-icon" aria-hidden="true">
            {shopper ? (
              first.charAt(0).toUpperCase()
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
            )}
          </span>
          <span className="acct-label">{shopper ? t.hello(first) : t.account}</span>
          <span className="acct-caret" aria-hidden="true">▾</span>
        </button>
        {open && (
          <div className="acct-menu" role="menu">
            {!shopper && (
              <div className="acct-signin">
                <a href="/perfil" className="acct-cta" role="menuitem">
                  {t.signIn}
                </a>
                <span>
                  {t.newHere} <a href="/perfil">{t.start}</a>
                </span>
              </div>
            )}
            <div className="acct-col">
              <strong>{t.yourAccount}</strong>
              <a href="/perfil" role="menuitem">{t.myAccount}</a>
              <a href="/perfil?tab=pedidos" role="menuitem">{t.orders}</a>
              <a href="/perfil?tab=carrito" role="menuitem">
                {t.cart}
                {inCart > 0 ? ` (${inCart})` : ""}
              </a>
              <a href="/perfil?tab=mensajes" role="menuitem">{t.chats}</a>
              <a href="/perfil?tab=videollamadas" role="menuitem">{t.calls}</a>
              <a href="/perfil?tab=garantia" role="menuitem">{t.guarantee}</a>
              {shopper && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      await customerLogoutAction().catch(() => {});
                      setOpen(false);
                      router.refresh();
                    })
                  }
                >
                  {t.logout}
                </button>
              )}
            </div>
            <div className="acct-sell">
              {job ? t.sellJob : t.sell} <a href={offerHref}>{job ? t.sellJobLink : t.sellLink}</a>
            </div>
          </div>
        )}
      </div>

      <a href="/perfil?tab=pedidos" className="acct-orders">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" /></svg>
        <span className="acct-label">{t.orders}</span>
      </a>

      <a href="/perfil?tab=carrito" className="acct-cart" aria-label={`${t.cartLabel}${inCart ? ` (${inCart})` : ""}`}>
        <span className="acct-cart-icon">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.7a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2" /></svg>
          {inCart > 0 && <span className="acct-cart-n">{inCart}</span>}
        </span>
        <span className="acct-label acct-cart-label">{t.cartLabel}</span>
      </a>
    </div>
  );
}
