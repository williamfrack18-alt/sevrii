"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { openClaimAction } from "@/app/customerActions";

// Sevrii Guarantee on one purchase: "Tengo un problema" → a short claim.
const T = {
  es: {
    open: "Tengo un problema",
    title: "Garantía Sevrii",
    sub: "Cuéntanos qué pasó. Sevrii revisa tu caso y, si corresponde, te devuelve el dinero a tu tarjeta.",
    reasons: { not_done: "No me hicieron el servicio", different: "No es lo que acordamos", no_show: "No llegaron o no respondieron", other: "Otro" },
    details: "Detalles (qué pasó, fechas…)",
    send: "Enviar reclamo",
    cancel: "Cancelar",
    busy: "Enviando…",
    done: "Recibimos tu reclamo. Te escribimos a tu correo cuando lo revisemos.",
    errReason: "Cuéntanos un poco más.",
    errLate: "Pasaron más de 30 días desde tu compra.",
    errOpen: "Ya tienes un reclamo abierto para esta compra.",
    errRate: "Demasiados reclamos hoy. Escríbenos a sevrii@sevrii.com.",
    errFailed: "No se pudo enviar. Inténtalo de nuevo.",
  },
  en: {
    open: "I have a problem",
    title: "Sevrii Guarantee",
    sub: "Tell us what happened. Sevrii reviews your case and, if it applies, refunds you to your card.",
    reasons: { not_done: "The service wasn't done", different: "It's not what we agreed", no_show: "They didn't show up or reply", other: "Other" },
    details: "Details (what happened, dates…)",
    send: "Send claim",
    cancel: "Cancel",
    busy: "Sending…",
    done: "We got your claim. We'll email you once we review it.",
    errReason: "Tell us a bit more.",
    errLate: "It's been more than 30 days since your purchase.",
    errOpen: "You already have an open claim for this purchase.",
    errRate: "Too many claims today. Write to sevrii@sevrii.com.",
    errFailed: "It couldn't be sent. Try again.",
  },
};

export default function ClaimButton({ sessionId, lang }: { sessionId: string; lang: "es" | "en" }) {
  const t = T[lang];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<keyof typeof t.reasons>("not_done");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  if (!open)
    return (
      <button type="button" className="pf-link" onClick={() => setOpen(true)}>
        {t.open}
      </button>
    );
  return (
    <form
      className="pf-claim"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setMsg("");
          const r = await openClaimAction({ sessionId, reason, details }).catch(() => ({ ok: false, error: "failed" as const }));
          if (r.ok) {
            setSent(true);
            setMsg(t.done);
            router.refresh();
            return;
          }
          setSent(false);
          setMsg(r.error === "reason" ? t.errReason : r.error === "late" ? t.errLate : r.error === "open" ? t.errOpen : r.error === "rate" ? t.errRate : t.errFailed);
        });
      }}
    >
      <strong>🛡️ {t.title}</strong>
      <p>{t.sub}</p>
      <select className="pay-input" value={reason} onChange={(e) => setReason(e.target.value as keyof typeof t.reasons)}>
        {Object.entries(t.reasons).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <textarea className="pay-input" value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t.details} maxLength={2000} rows={3} />
      {msg && <p className={`pf-claim-msg${sent ? "" : " err"}`}>{msg}</p>}
      <div className="pf-claim-actions">
        <button type="submit" className="pf-solid" disabled={pending}>
          {pending ? t.busy : t.send}
        </button>
        <button type="button" className="pf-link" onClick={() => setOpen(false)}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
