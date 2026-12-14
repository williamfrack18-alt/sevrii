"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { claimOwnerInfo, closeClaim, refundClaim, reactivateUser, suspendUser } from "@/lib/offPlatform";
import { notifyUser } from "@/lib/notify";

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

async function staff() {
  const u = await getCurrentUser();
  if (!u || !isStaffAdmin(u)) throw new Error("not allowed");
  return u;
}

// Sevrii Guarantee: refund the customer from the business's Stripe account.
export async function refundClaimAction(form: FormData): Promise<void> {
  await staff();
  const id = String(form.get("id") || "").slice(0, 40);
  const r = await refundClaim(id);
  if (r.ok) {
    const c = await claimOwnerInfo(id).catch(() => null);
    if (c) await notifyUser(c.userId, {
      kind: "refund",
      key: `claim-refund:${id}`,
      title: `Reembolso por reclamo: ${c.title || "un pago"}`,
      body: `Sevrii revisó el reclamo de tu cliente por “${c.title}” y le devolvió ${usd(c.amountCents)} desde tu cuenta de Stripe (Garantía Sevrii). Si tienes dudas, responde a este correo.`,
      link: "/dashboard?view=payments",
      email: true,
    });
  }
  revalidatePath("/admin/confianza");
}

export async function closeClaimAction(form: FormData): Promise<void> {
  await staff();
  const id = String(form.get("id") || "").slice(0, 40);
  const c = await claimOwnerInfo(id).catch(() => null);
  await closeClaim(id);
  if (c?.status === "open") await notifyUser(c.userId, {
    kind: "claim",
    key: `claim-close:${id}`,
    title: `Reclamo cerrado: ${c.title || "un pago"}`,
    body: `Sevrii revisó el reclamo de tu cliente por “${c.title}” y lo cerró sin reembolso. No tienes que hacer nada.`,
    link: "/dashboard?view=notices",
  });
  revalidatePath("/admin/confianza");
}

// Charging outside Sevrii: the account is suspended (pages offline, no
// payments, no panel). Reversible from here.
export async function suspendAction(form: FormData): Promise<void> {
  const me = await staff();
  const id = String(form.get("userId") || "").slice(0, 64);
  if (!id || id === me.id) return;
  const reason = String(form.get("reason") || "").trim().slice(0, 300) || "Cobrar a clientes por fuera de Sevrii.";
  await suspendUser(id, reason);
  revalidatePath("/admin/confianza");
}

export async function reactivateAction(form: FormData): Promise<void> {
  await staff();
  const id = String(form.get("userId") || "").slice(0, 64);
  await reactivateUser(id);
  await notifyUser(id, {
    kind: "account",
    title: "Tu cuenta está activa de nuevo",
    body: "Sevrii reactivó tu cuenta: tu página vuelve a estar en línea y puedes cobrar con tus links de pago. Recuerda cobrar siempre por Sevrii.",
    link: "/dashboard",
    email: true,
  });
  revalidatePath("/admin/confianza");
}
