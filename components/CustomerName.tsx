"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setCustomerNameAction } from "@/app/customerActions";

// Asked once, before the first payment: the name their purchase goes under.
export default function CustomerName({ lang, email }: { lang: "es" | "en"; email: string }) {
  const es = lang !== "en";
  const router = useRouter();
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="pay-account"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setErr("");
          const r = await setCustomerNameAction(name).catch(() => ({ ok: false }));
          if (!r.ok) {
            setErr(es ? "Escribe tu nombre." : "Write your name.");
            return;
          }
          router.refresh();
        });
      }}
    >
      <strong className="pay-account-title">{es ? "¿Cómo te llamas?" : "What's your name?"}</strong>
      <p className="pay-account-sub">{es ? `Entraste como ${email}. Tu compra queda a tu nombre.` : `Signed in as ${email}. Your purchase goes under your name.`}</p>
      <input className="pay-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={es ? "Tu nombre" : "Your name"} autoComplete="name" maxLength={40} autoFocus required />
      {err && <p className="pay-error">{err}</p>}
      <button type="submit" className="pay-btn" disabled={pending}>
        {pending ? (es ? "Un momento…" : "One moment…") : es ? "Continuar al pago" : "Continue to payment"}
      </button>
    </form>
  );
}
