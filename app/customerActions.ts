"use server";

import { allow, clientIp } from "@/lib/guard";
import { cleanEmail, currentCustomer, signInCustomer, signOutCustomer } from "@/lib/customers";
import { addToCart, checkSignInCode, newSignInCode, removeFromCart, setCustomerName } from "@/lib/customerAccount";
import { getPaymentLink } from "@/lib/db";
import { emailReady, sendEmail, simpleEmail } from "@/lib/email";
import { getLang } from "@/lib/lang";
import { siteUrl } from "@/lib/billing";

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
