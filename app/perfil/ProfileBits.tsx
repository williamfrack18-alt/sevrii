"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { customerLogoutAction, removeCartItemAction, setCustomerNameAction } from "@/app/customerActions";
import ReviewForm from "@/app/reviews/ReviewForm";

// The small actions on the customer's profile.
export function RemoveButton({ linkId, label }: { linkId: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="pf-link"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await removeCartItemAction(linkId).catch(() => {});
          router.refresh();
        })
      }
    >
      {label}
    </button>
  );
}

export function LogoutButton({ label }: { label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="pf-ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await customerLogoutAction().catch(() => {});
          router.refresh();
        })
      }
    >
      {label}
    </button>
  );
}

export function NameEdit({ name, lang }: { name: string; lang: "es" | "en" }) {
  const es = lang !== "en";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="pf-ghost" onClick={() => setOpen(true)}>
        {es ? "Editar nombre" : "Edit name"}
      </button>
    );
  return (
    <form
      className="pf-name-form"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setCustomerNameAction(value).catch(() => ({ ok: false }));
          if (r.ok) {
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <input className="pay-input" value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} autoFocus aria-label={es ? "Tu nombre" : "Your name"} />
      <button type="submit" className="pf-solid" disabled={pending || value.trim().length < 2}>
        {es ? "Guardar" : "Save"}
      </button>
      <button type="button" className="pf-link" onClick={() => setOpen(false)}>
        {es ? "Cancelar" : "Cancel"}
      </button>
    </form>
  );
}

// Old links (/perfil#pedidos, #carrito, #garantia) open the matching tab.
export function HashTab() {
  const router = useRouter();
  useEffect(() => {
    const h = window.location.hash.replace("#", "");
    const map: Record<string, string> = { pedidos: "pedidos", carrito: "carrito", garantia: "garantia" };
    if (map[h] && !window.location.search.includes("tab=")) router.replace(`/perfil?tab=${map[h]}`);
  }, [router]);
  return null;
}

// Under a paid order with no review yet: "¿Cómo te fue?" with the five stars.
// Tapping a star (or the button) opens the review form right there.
export function ReviewStrip({ businessId, businessName, lang, open = false }: { businessId: string; businessName: string; lang: "es" | "en"; open?: boolean }) {
  const es = lang !== "en";
  const [start, setStart] = useState(open ? 5 : 0);
  const [show, setShow] = useState(open);
  const [hover, setHover] = useState(0);
  if (show) {
    return (
      <div className="pf-rv-form" id={`resena-${businessId}`}>
        <ReviewForm businessId={businessId} businessName={businessName} lang={lang} start={start} />
      </div>
    );
  }
  return (
    <div className="pf-rv-strip" id={`resena-${businessId}`}>
      <div className="pf-rv-txt">
        <b>{es ? `¿Cómo te fue con ${businessName}?` : `How did it go with ${businessName}?`}</b>
        <small>{es ? "Tu reseña ayuda a otros a decidir. Toma menos de un minuto." : "Your review helps others decide. It takes less than a minute."}</small>
      </div>
      <div className="pf-rv-stars" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={es ? `${n} de 5 estrellas` : `${n} out of 5 stars`}
            className={n <= hover ? "on" : ""}
            onMouseEnter={() => setHover(n)}
            onClick={() => {
              setStart(n);
              setShow(true);
            }}
          >
            ★
          </button>
        ))}
      </div>
      <button type="button" className="pf-btn" onClick={() => setShow(true)}>
        {es ? "Dejar reseña" : "Leave a review"}
      </button>
    </div>
  );
}
