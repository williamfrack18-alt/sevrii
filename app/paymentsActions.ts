"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { limitsFor } from "@/lib/billing";
import { countPaymentLinks, createPaymentLink, getBusinessById, listPaymentLinks, listServices, setPaymentLinkActive, setPaymentLinkOnPage, type PayStatus } from "@/lib/db";
import { notifyPaymentsReady } from "@/lib/notify";
import { packagesWithoutPayLink } from "@/lib/payMatch";
import { allow } from "@/lib/guard";
import {
  listReceivedPayments,
  moneyFlow,
  payoutDestinations,
  type MoneyFlow,
  type PayoutDestination,
  MAX_AMOUNT_CENTS,
  MIN_AMOUNT_CENTS,
  connectSessionSecret,
  onboardingUrl,
  paymentsReady,
  stripePublishableKey,
  payLinkUrl,
  refreshPayState,
  type ReceivedPayment,
} from "@/lib/payments";

export type ClientPayLink = { id: string; title: string; amountCents: number; description: string | null; active: boolean; url: string; onPage: boolean };
export type PaymentsState = {
  ready: boolean; // Stripe keys are set on Sevrii
  status: PayStatus;
  blocked?: boolean; // Stripe restricted card payments and asks for nothing (see refreshPayState)
  links: ClientPayLink[];
  payments: ReceivedPayment[];
  error?: "stripe";
  // Payments is part of the paid plan (Starter): the free plan sees what it does.
  allowed: boolean;
  // Stripe's screens inside the panel (empty: send the owner to Stripe instead).
  publishableKey?: string;
  // "Tu dinero": on its way to the bank and already deposited.
  money?: MoneyFlow | null;
  // "Banco": where deposits go (bank name or card brand and last 4 digits).
  destinations?: PayoutDestination[] | null;
};

async function requireBusiness() {
  const user = await getCurrentUser();
  if (!user || !user.business) redirect("/login");
  return { user, business: user.business };
}

function toClient(l: { id: string; title: string; amountCents: number; description: string | null; active: boolean; onPage: boolean }): ClientPayLink {
  return { id: l.id, title: l.title, amountCents: l.amountCents, description: l.description, active: l.active, url: payLinkUrl(l.id), onPage: l.onPage };
}

// Everything the Payments screen needs. Reads the account status and the
// latest payments from Stripe each time the screen opens.
export async function loadPaymentsAction(): Promise<PaymentsState> {
  const { user, business } = await requireBusiness();
  const links = (await listPaymentLinks(business.id)).map(toClient);
  const allowed = limitsFor(user).payments;
  const base: PaymentsState = { ready: paymentsReady(), status: (business.payStatus as PayStatus) || "none", links, payments: [], allowed, publishableKey: allowed && paymentsReady() ? stripePublishableKey() : "" };
  if (!base.ready || !business.stripeAccountId) return base;
  try {
    const { status, blocked } = await refreshPayState(business);
    if (status === "ready" && business.payStatus !== "ready") await notifyPaymentsReady(business);
    const fresh = (await getBusinessById(business.id)) ?? business;
    const [payments, money, destinations] =
      status === "ready"
        ? await Promise.all([
            listReceivedPayments(fresh),
            moneyFlow(fresh).catch((err) => {
              console.error("[payments] money flow failed", (err as Error)?.message);
              return null;
            }),
            payoutDestinations(fresh),
          ])
        : [[], null, null];
    return { ...base, status, blocked, payments, money, destinations };
  } catch (err) {
    console.error("[payments] load failed", (err as Error)?.message);
    return { ...base, error: "stripe" };
  }
}

// Sends the owner to Stripe to create or finish their account.
export async function startOnboardingAction(): Promise<{ url?: string; error?: "not_ready" | "rate" | "connect" | "failed" | "plan" }> {
  const { user, business } = await requireBusiness();
  // Payments is part of the paid plan.
  if (!limitsFor(user).payments) return { error: "plan" };
  if (!paymentsReady()) return { error: "not_ready" };
  if (!(await allow(`payments:onboard:${business.id}`, 12, 60 * 60))) return { error: "rate" };
  try {
    return { url: await onboardingUrl(business, user.email) };
  } catch (err) {
    const msg = (err as Error)?.message || "";
    console.error("[payments] onboarding failed", msg);
    // The platform hasn't finished turning on Stripe Connect yet.
    if (/connect/i.test(msg) && /sign(ed)? up|platform|review|activate/i.test(msg)) return { error: "connect" };
    return { error: "failed" };
  }
}

// A session for Stripe's screens inside the panel (sign-up, payments,
// deposits, account). Stripe's script asks again whenever one runs out.
export async function connectSessionAction(): Promise<{ secret?: string; error?: "not_ready" | "rate" | "connect" | "failed" | "plan" }> {
  const { user, business } = await requireBusiness();
  if (!limitsFor(user).payments) return { error: "plan" };
  if (!paymentsReady() || !stripePublishableKey()) return { error: "not_ready" };
  if (!(await allow(`payments:session:${business.id}`, 60, 60 * 60))) return { error: "rate" };
  try {
    return { secret: await connectSessionSecret(business, user.email) };
  } catch (err) {
    const msg = (err as Error)?.message || "";
    console.error("[payments] account session failed", msg);
    if (/connect/i.test(msg) && /sign(ed)? up|platform|review|activate/i.test(msg)) return { error: "connect" };
    return { error: "failed" };
  }
}

function clip(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

// "120", "120.50", "$1,200" → cents. Anything else → null.
function toCents(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export async function createPayLinkAction(input: {
  title: string;
  amount: string;
  description?: string;
  // Show it on the page as its own card (only matters when it isn't a package).
  onPage?: boolean;
}): Promise<{ ok: true; links: ClientPayLink[] } | { ok: false; error: "title" | "amount" | "limit" | "rate" | "not_ready" | "plan" }> {
  const { user, business } = await requireBusiness();
  if (!limitsFor(user).payments) return { ok: false, error: "plan" };
  if (business.payStatus !== "ready") return { ok: false, error: "not_ready" };
  const title = clip(input.title, 80);
  if (title.length < 2) return { ok: false, error: "title" };
  const cents = toCents(input.amount);
  if (cents === null || cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) return { ok: false, error: "amount" };
  if (!(await allow(`payments:link:${business.id}`, 40, 60 * 60))) return { ok: false, error: "rate" };
  if ((await countPaymentLinks(business.id)) >= 100) return { ok: false, error: "limit" };
  const description = clip(input.description, 240) || null;
  await createPaymentLink(business.id, title, cents, description, null, Boolean(input?.onPage));
  return { ok: true, links: (await listPaymentLinks(business.id)).map(toClient) };
}

export async function setPayLinkActiveAction(id: string, active: boolean): Promise<ClientPayLink[]> {
  const { business } = await requireBusiness();
  await setPaymentLinkActive(String(id), business.id, Boolean(active));
  return (await listPaymentLinks(business.id)).map(toClient);
}

// The packages on the page that still have no payment link (so no Pay button),
// once Payments is on. Drives the alerts in Payments, Inicio and the menu.
export async function missingPayLinksAction(): Promise<{ name: string; price: string | null }[]> {
  const user = await getCurrentUser();
  const business = user?.business;
  if (!business || business.site.kind === "job" || business.payStatus !== "ready" || !business.stripeAccountId) return [];
  const [services, links] = await Promise.all([listServices(business.id), listPaymentLinks(business.id)]);
  return packagesWithoutPayLink(services, links).map((s) => ({ name: s.name, price: s.price }));
}

// A link that isn't a package: on the page as its own card, or private.
export async function setPayLinkOnPageAction(id: string, onPage: boolean): Promise<ClientPayLink[]> {
  const { business } = await requireBusiness();
  await setPaymentLinkOnPage(String(id), business.id, Boolean(onPage));
  return (await listPaymentLinks(business.id)).map(toClient);
}
