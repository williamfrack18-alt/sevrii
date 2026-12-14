"use server";

import { allow, clientIp } from "@/lib/guard";
import { cleanEmail, currentCustomer, signInCustomer, signOutCustomer } from "@/lib/customers";
import { addToCart, checkSignInCode, newSignInCode, removeFromCart, setCustomerName } from "@/lib/customerAccount";
import { getPaymentLink } from "@/lib/db";
import { emailReady, sendEmail, simpleEmail } from "@/lib/email";
import { getLang } from "@/lib/lang";
import { siteUrl } from "@/lib/billing";
import { CLAIM_REASONS, openClaim, type ClaimReason } from "@/lib/offPlatform";
import { notifyAdmins, notifyUser } from "@/lib/notify";
import { getBusinessById, getUserById } from "@/lib/db";
import { after } from "next/server";

// The customer (the person hiring a service) signs in with a 6-digit code sent
// to their email: no password. What they tapped "Pagar" on goes to their cart.

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const linkIdOf = (v: unknown) => {
  const id = String(v ?? "");
  return /^[a-z0-9]{6,40}$/.test(id) ? id : "";
};

async function putInCart(customerId: string, linkId: string) {
  if (!linkId) return;
  const link = await getPaymentLink(linkId).catch(() => undefined);
  if (link && link.active) await addToCart(customerId, link.id, link.businessId).catch(() => {});
}

export type CodeResult = { ok: boolean; signedIn?: boolean; error?: "email" | "rate" | "send" };

// Step 1: their email → a code by email. Without email set up on the server
// (RESEND_API_KEY), they're signed in straight away, as before.
export async function sendCustomerCodeAction(input: { email: string; linkId?: string }): Promise<CodeResult> {
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "email" };
  const ip = await clientIp();
  if (!(await allow(`custcode:ip:${ip}`, 12, 60 * 60)) || !(await allow(`custcode:mail:${email}`, 5, 15 * 60))) return { ok: false, error: "rate" };

  if (!emailReady()) {
    const c = await signInCustomer(email, "");
    await putInCart(c.id, linkIdOf(input.linkId));
    return { ok: true, signedIn: true };
  }

  const code = await newSignInCode(email);
  const es = (await getLang()) !== "en";
  const id = linkIdOf(input.linkId);
  const { html, text } = simpleEmail({
    title: es ? "Tu código para entrar a Sevrii" : "Your code to sign in to Sevrii",
    highlight: code,
    intro: es ? "Escribe este código en la página para entrar. Vence en 10 minutos." : "Type this code on the page to sign in. It expires in 10 minutes.",
    button: es ? (id ? "Volver a mi pago" : "Ir a mi perfil") : id ? "Back to my payment" : "Go to my profile",
    url: `${siteUrl()}${id ? `/pay/${id}` : "/perfil"}`,
    outro: es ? "Si no fuiste tú, ignora este correo: nadie puede entrar sin el código." : "If this wasn't you, ignore this email: nobody can sign in without the code.",
  });
  const sent = await sendEmail(email, es ? `${code} es tu código de Sevrii` : `${code} is your Sevrii code`, html, text);
  return sent ? { ok: true } : { ok: false, error: "send" };
}

export type VerifyResult = { ok: boolean; error?: "code" | "expired" | "rate" };

// Step 2: the code → signed in on this device, and the service in their cart.
export async function verifyCustomerCodeAction(input: { email: string; code: string; linkId?: string }): Promise<VerifyResult> {
  const email = cleanEmail(input.email);
  const code = String(input.code ?? "").replace(/\D/g, "");
  if (!email || code.length !== 6) return { ok: false, error: "code" };
  if (!(await allow(`custverify:ip:${await clientIp()}`, 30, 15 * 60))) return { ok: false, error: "rate" };
  const r = await checkSignInCode(email, code);
  if (r !== "ok") return { ok: false, error: r === "expired" ? "expired" : "code" };
  const c = await signInCustomer(email, "");
  await putInCart(c.id, linkIdOf(input.linkId));
  return { ok: true };
}

// Their name (asked once, before the first payment; editable in the profile).
export async function setCustomerNameAction(name: string): Promise<{ ok: boolean }> {
  const c = await currentCustomer();
  const n = clip(name, 40);
  if (!c || n.length < 2) return { ok: false };
  await setCustomerName(c.id, n);
  return { ok: true };
}

export async function removeCartItemAction(linkId: string): Promise<{ ok: boolean }> {
  const c = await currentCustomer();
  const id = linkIdOf(linkId);
  if (!c || !id) return { ok: false };
  await removeFromCart(c.id, id);
  return { ok: true };
}

export async function customerLogoutAction(): Promise<void> {
  await signOutCustomer();
}

export type ClaimResult = { ok: boolean; error?: "signin" | "reason" | "late" | "open" | "rate" | "failed" };

// Sevrii Guarantee: the customer opens a claim on a purchase (within 30 days).
// Sevrii reviews it in its internal panel and can refund them; the business is
// told by email.
export async function openClaimAction(input: { sessionId: string; reason: string; details: string }): Promise<ClaimResult> {
  const c = await currentCustomer();
  if (!c) return { ok: false, error: "signin" };
  const reason = String(input.reason || "") as ClaimReason;
  if (!(CLAIM_REASONS as readonly string[]).includes(reason)) return { ok: false, error: "reason" };
  const details = String(input.details ?? "").replace(/\u0000/g, "").trim().slice(0, 2000);
  if (reason === "other" && details.length < 5) return { ok: false, error: "reason" };
  if (!(await allow(`claim:${c.id}`, 5, 24 * 60 * 60))) return { ok: false, error: "rate" };
  const sessionId = String(input.sessionId || "").slice(0, 255);
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return { ok: false, error: "failed" };
  const r = await openClaim({ sessionId, customerId: c.id, reason, details }).catch(() => null);
  if (!r) return { ok: false, error: "failed" };
  if (!r.ok) return { ok: false, error: r.error === "late" ? "late" : r.error === "open" ? "open" : "failed" };
  const amount = `$${(r.amountCents / 100).toFixed(2)}`;
  const who = `${c.name || c.email} (${c.email})`;
  after(async () => {
    const b = await getBusinessById(r.businessId).catch(() => undefined);
    await notifyAdmins(`Garantía Sevrii: reclamo nuevo · ${b?.name || r.businessId}`, `${who} abrió un reclamo por "${r.title}" (${amount}).\nMotivo: ${reason}\n${details}\n\nRevísalo en ${siteUrl()}/admin/confianza`, { kind: "claim", userId: b?.userId ?? null, link: "/admin/confianza" });
    if (b) await notifyUser(b.userId, {
      kind: "claim",
      title: `Reclamo de Garantía Sevrii: ${r.title}`,
      body: `${c.name || "Tu cliente"} abrió un reclamo por “${r.title}” (${amount}). Motivo: ${({ not_done: "el servicio no se hizo", different: "fue distinto a lo ofrecido", no_show: "no se presentó", other: "otro" } as Record<string, string>)[reason] || reason}.${details ? ` “${details.slice(0, 300)}”` : ""} Sevrii lo va a revisar. Si ya lo resolviste con tu cliente o quieres darnos tu versión, responde al correo que te enviamos o escríbenos a sevrii@sevrii.com.`,
      link: "/dashboard?view=notices",
    });
    const owner = b ? await getUserById(b.userId).catch(() => undefined) : undefined;
    if (b && owner?.email) {
      const es = b.site.lang !== "en";
      const { html, text } = simpleEmail({
        title: es ? "Un cliente abrió un reclamo de Garantía Sevrii" : "A customer opened a Sevrii Guarantee claim",
        intro: es
          ? `${c.name || "Tu cliente"} abrió un reclamo por “${r.title}” (${amount}). Sevrii lo va a revisar. Si quieres darnos tu versión o ya lo resolviste con tu cliente, responde este correo.`
          : `${c.name || "Your customer"} opened a claim for “${r.title}” (${amount}). Sevrii will review it. To give us your side, or if you already solved it with your customer, reply to this email.`,
        button: es ? "Ver tus conversaciones" : "See your conversations",
        url: `${siteUrl()}/dashboard?view=chats`,
        outro: es ? "Si Sevrii aprueba el reembolso, sale de tu cuenta de Stripe (la comisión de Sevrii también se devuelve)." : "If Sevrii approves the refund, it comes from your Stripe account (Sevrii's fee is returned too).",
      });
      await sendEmail(owner.email, es ? `Reclamo de un cliente · ${r.title}` : `Customer claim · ${r.title}`, html, text);
    }
  });
  return { ok: true };
}
