"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { customerLogoutAction, removeCartItemAction, setCustomerNameAction } from "@/app/customerActions";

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
