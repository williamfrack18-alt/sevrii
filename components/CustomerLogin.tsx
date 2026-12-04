"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendCustomerCodeAction, verifyCustomerCodeAction } from "@/app/customerActions";

// The customer signs in to pay: their email → a 6-digit code (no password), or
// Google. What they tapped "Pagar" on stays in their cart.
const TEXT = {
  es: {
    title: "Inicia sesión para pagar",
    sub: "Tu servicio ya está en tu carrito. Entra con tu correo: te mandamos un código, sin contraseña.",
    titleProfile: "Entra a tu perfil",
    subProfile: "Tus compras y tu carrito en todos los negocios de Sevrii. Te mandamos un código a tu correo, sin contraseña.",
    email: "Tu correo",
    send: "Enviarme el código",
    google: "Continuar con Google",
    or: "o",
    codeTitle: "Revisa tu correo",
    codeSub: (e: string) => `Te mandamos un código de 6 números a ${e}.`,
    code: "Código de 6 números",
    verify: "Entrar",
    resend: "Mandar otro código",
    change: "Usar otro correo",
    busy: "Un momento…",
    errEmail: "Revisa tu correo.",
    errRate: "Demasiados intentos. Espera unos minutos.",
    errSend: "No pudimos mandar el código. Inténtalo de nuevo.",
    errCode: "Ese código no es correcto.",
    errExpired: "El código venció. Pide uno nuevo.",
    errFailed: "No se pudo. Inténtalo de nuevo.",
    terms: "Al continuar aceptas los Términos y la Política de privacidad de Sevrii.",
  },
  en: {
    title: "Sign in to pay",
    sub: "Your service is already in your cart. Sign in with your email: we'll send you a code, no password.",
    titleProfile: "Sign in to your profile",
    subProfile: "Your purchases and your cart across every business on Sevrii. We'll email you a code, no password.",
    email: "Your email",
    send: "Send me the code",
    google: "Continue with Google",
    or: "or",
    codeTitle: "Check your email",
    codeSub: (e: string) => `We sent a 6-digit code to ${e}.`,
    code: "6-digit code",
    verify: "Sign in",
    resend: "Send another code",
    change: "Use another email",
    busy: "One moment…",
    errEmail: "Check your email.",
    errRate: "Too many attempts. Wait a few minutes.",
    errSend: "We couldn't send the code. Try again.",
    errCode: "That code isn't right.",
    errExpired: "The code expired. Ask for a new one.",
    errFailed: "That didn't work. Try again.",
    terms: "By continuing you accept Sevrii's Terms and Privacy Policy.",
  },
};

export default function CustomerLogin({ lang, linkId, google, next, notice }: { lang: "es" | "en"; linkId?: string; google: boolean; next: string; notice?: string }) {
  const t = TEXT[lang];
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState(notice || "");
  const [sentAgain, setSentAgain] = useState(false);
  const [pending, start] = useTransition();

  const send = (again = false) =>
    start(async () => {
      setErr("");
      try {
        const r = await sendCustomerCodeAction({ email, linkId });
        if (!r.ok) {
          setErr(r.error === "email" ? t.errEmail : r.error === "rate" ? t.errRate : t.errSend);
          return;
        }
        if (r.signedIn) {
          router.refresh();
          return;
        }
        setStep("code");
        setSentAgain(again);
      } catch {
        setErr(t.errFailed);
      }
    });

  const verify = () =>
    start(async () => {
      setErr("");
      try {
        const r = await verifyCustomerCodeAction({ email, code, linkId });
        if (!r.ok) {
          setErr(r.error === "expired" ? t.errExpired : r.error === "rate" ? t.errRate : t.errCode);
          return;
        }
        router.refresh();
      } catch {
        setErr(t.errFailed);
      }
    });

  const terms = (
    <p className="pay-account-terms">
      {t.terms.split(/(Términos|Terms|Política de privacidad|Privacy Policy)/).map((part, i) =>
        /^(Términos|Terms)$/.test(part) ? (
          <a key={i} href={lang === "en" ? "/en/terminos" : "/terminos"} target="_blank" rel="noreferrer">{part}</a>
        ) : /^(Política de privacidad|Privacy Policy)$/.test(part) ? (
          <a key={i} href={lang === "en" ? "/en/privacidad" : "/privacidad"} target="_blank" rel="noreferrer">{part}</a>
        ) : (
          part
        )
      )}
    </p>
  );

  if (step === "code") {
    return (
      <form
        className="pay-account"
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <strong className="pay-account-title">{t.codeTitle}</strong>
        <p className="pay-account-sub">{t.codeSub(email)}</p>
        <input
          className="pay-input pay-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder={t.code}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          aria-label={t.code}
          required
        />
        {err && <p className="pay-error">{err}</p>}
        <button type="submit" className="pay-btn" disabled={pending || code.length !== 6}>
          {pending ? t.busy : t.verify}
        </button>
        <div className="pay-login-links">
          <button type="button" disabled={pending || sentAgain} onClick={() => send(true)}>
            {t.resend}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setStep("email");
              setCode("");
              setErr("");
            }}
          >
            {t.change}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="pay-account"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <strong className="pay-account-title">{linkId ? t.title : t.titleProfile}</strong>
      <p className="pay-account-sub">{linkId ? t.sub : t.subProfile}</p>
      {google && (
        <>
          <a className="pay-google" href={`/api/auth/google?from=customer&next=${encodeURIComponent(next)}`}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
            </svg>
            {t.google}
          </a>
          <div className="pay-or">
            <span>{t.or}</span>
          </div>
        </>
      )}
      <input className="pay-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t.email} autoComplete="email" maxLength={160} required />
      {err && <p className="pay-error">{err}</p>}
      <button type="submit" className="pay-btn" disabled={pending}>
        {pending ? t.busy : t.send}
      </button>
      {terms}
    </form>
  );
}
