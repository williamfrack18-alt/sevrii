import { siteUrl } from "./billing";
import { replaceBusinessStripeAccount, setBusinessPayStatus, setBusinessStripeAccount, type BusinessRow, type PayStatus, type PaymentLinkRow } from "./db";

// Sevrii Payments: each business connects its own Stripe account (Stripe
// Connect) and charges its clients with "direct charges". The money lands in
// the business's Stripe account; Stripe charges its normal processing fee to
// the business, and Sevrii keeps a small application fee.
//
// Pricing rule (decided by the founder): the business pays 5% in total,
// INCLUDING Stripe's fee. So Sevrii's part is whatever is left after Stripe's
// standard US card fee (2.9% + 30¢), and never below zero.

export const TOTAL_FEE_RATE = 0.05;
const STRIPE_RATE = 0.029;
const STRIPE_FIXED_CENTS = 30;

// Below ~$14.29 Stripe's 2.9% + 30¢ alone is more than 5%, so "5% all
// included" would not hold. Keep the PaymentsView minimum and texts in sync.
export const MIN_AMOUNT_CENTS = 1500; // $15
export const MAX_AMOUNT_CENTS = 1_000_000; // $10,000

export function sevriiFeeCents(amountCents: number): number {
  const total = Math.round(amountCents * TOTAL_FEE_RATE);
  const stripe = Math.round(amountCents * STRIPE_RATE) + STRIPE_FIXED_CENTS;
  return Math.max(0, total - stripe);
}

// Everything taken from a payment (Stripe's standard fee + Sevrii's part).
export function totalFeeCents(amountCents: number): number {
  if (!amountCents) return 0;
  return Math.round(amountCents * STRIPE_RATE) + STRIPE_FIXED_CENTS + sevriiFeeCents(amountCents);
}

export function paymentsReady(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

// Stripe's publishable key, for its screens embedded in the panel (Payments
// like Shopify Payments). Public by design; without it the panel falls back to
// sending the owner to Stripe's own pages.
export function stripePublishableKey(): string {
  const k = (process.env.STRIPE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "").trim();
  return /^pk_(live|test)_[A-Za-z0-9]+$/.test(k) ? k : "";
}

export function payLinkUrl(id: string): string {
  return `${siteUrl()}/pay/${id}`;
}

// ---------- Stripe REST (with optional connected account) ----------
function form(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

export async function stripe<T = Record<string, unknown>>(
  method: "GET" | "POST",
  path: string,
  params: Record<string, string> = {},
  opts: { account?: string; idempotencyKey?: string } = {}
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" };
  if (opts.account) headers["Stripe-Account"] = opts.account;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const qs = method === "GET" && Object.keys(params).length ? `?${form(params)}` : "";
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    method,
    headers,
    body: method === "POST" ? form(params) : undefined,
    cache: "no-store",
  });
  const data = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`stripe ${path}: ${res.status} ${data?.error?.message ?? ""}`);
  return data;
}

// ---------- Connected accounts (Stripe Accounts v2) ----------
// Sevrii's Connect platform is set up with Stripe's Accounts v2: each business
// gets a full Stripe account (their own Stripe Dashboard). Stripe collects its
// processing fees from them and covers losses, so the platform pays no Connect
// fees. Payments still use v1 Checkout with the Stripe-Account header.
const V2_VERSION = process.env.STRIPE_V2_VERSION || "2026-09-30.preview";

export async function stripeV2<T = Record<string, unknown>>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
  idempotencyKey?: string
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Stripe-Version": V2_VERSION };
  if (body) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch(`https://api.stripe.com/v2/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json()) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) throw new Error(`stripe v2 ${path}: ${res.status} ${data?.error?.code ?? ""} ${data?.error?.message ?? ""}`);
  return data;
}

// True when Stripe's answer means "this account doesn't exist for these keys"
// (e.g. after switching from test to live keys), not a passing error.
function isMissingAccount(err: unknown): boolean {
  const msg = (err as Error)?.message || "";
  return /: 404 /.test(msg) || /No such account|resource_missing|does not exist/i.test(msg);
}

async function accountMissing(accountId: string): Promise<boolean> {
  try {
    const a = await stripeV2<{ closed?: boolean }>("GET", `core/accounts/${encodeURIComponent(accountId)}`);
    return Boolean(a.closed);
  } catch (err) {
    return isMissingAccount(err);
  }
}

async function createAccount(business: BusinessRow, email: string, idempotencyKey: string): Promise<string> {
  const acct = await stripeV2<{ id: string }>(
    "POST",
    "core/accounts",
    {
      contact_email: email,
      display_name: business.name.slice(0, 100),
      dashboard: "full",
      identity: { country: "us" },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: { currency: "usd", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      metadata: { sevriiBusinessId: business.id },
    },
    idempotencyKey
  );
  return acct.id;
}

async function ensureAccount(business: BusinessRow, email: string): Promise<string> {
  const saved = business.stripeAccountId;
  if (saved) {
    // The saved account must exist for the keys in use (it won't after
    // switching Stripe keys or platforms). If it's gone, make a new one.
    if (!(await accountMissing(saved))) return saved;
    const fresh = await createAccount(business, email, `connect-account-v2-${business.id}-${saved}`);
    return await replaceBusinessStripeAccount(business.id, saved, fresh);
  }
  const id = await createAccount(business, email, `connect-account-v2-${business.id}`);
  return await setBusinessStripeAccount(business.id, id);
}

// Where the business goes to finish (or continue) Stripe's sign-up.
export async function onboardingUrl(business: BusinessRow, email: string): Promise<string> {
  const account = await ensureAccount(business, email);
  const base = `${siteUrl()}/dashboard?view=payments`;
  const link = await stripeV2<{ url: string }>("POST", "core/account_links", {
    account,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        refresh_url: `${base}&connect=refresh`,
        return_url: `${base}&connect=return`,
      },
    },
  });
  return link.url;
}

// A short-lived session for Stripe's screens inside the panel: sign-up and
// what Stripe still asks, the alerts banner, payments (refunds, disputes),
// deposits and balance, and the account (bank account, details). The account
// is the same full Stripe account as before: Stripe keeps the money and covers
// fraud and chargebacks.
export async function connectSessionSecret(business: BusinessRow, email: string): Promise<string> {
  const account = await ensureAccount(business, email);
  // The instant payout button only when Stripe already offers it to this
  // account (otherwise Stripe shows it but it can't be used).
  const instant = await stripe<{ instant_available?: unknown[] }>("GET", "balance", {}, { account })
    .then((b) => Array.isArray(b.instant_available))
    .catch(() => false);
  const session = await stripe<{ client_secret: string }>("POST", "account_sessions", {
    account,
    "components[account_onboarding][enabled]": "true",
    "components[notification_banner][enabled]": "true",
    "components[account_management][enabled]": "true",
    "components[payments][enabled]": "true",
    "components[payments][features][refund_management]": "true",
    "components[payments][features][dispute_management]": "true",
    "components[payments][features][capture_payments]": "true",
    "components[payouts][enabled]": "true",
    // "Retiro instantáneo", only for eligible accounts (a debit card on file,
    // some payment history). Sevrii's 1% fee is set in Stripe (Connect →
    // Platform pricing → Instant Payouts).
    "components[payouts][features][instant_payouts]": instant ? "true" : "false",
  });
  return session.client_secret;
}

type V2Account = {
  closed?: boolean;
  configuration?: { merchant?: { capabilities?: { card_payments?: { status?: string } } } | null } | null;
  requirements?: {
    entries?: { awaiting_action_from?: string | { type?: string } | null; minimum_deadline?: { status?: string } }[];
  } | null;
};

export type PayState = {
  status: PayStatus;
  // Stripe restricted card payments (or doesn't support them) and asks for
  // nothing: the owner has to look in their Stripe to see why.
  blocked: boolean;
};

// Reads the account from Stripe and stores where the business is:
// ready = can take card payments; review = Stripe is checking; pending = the
// owner has to act (info missing, or blocked by Stripe); none = no account
// (the saved one doesn't exist for these keys, so setting up starts over).
export async function refreshPayState(business: BusinessRow): Promise<PayState> {
  if (!business.stripeAccountId) return { status: "none", blocked: false };
  const id = encodeURIComponent(business.stripeAccountId);
  let a: V2Account | null = null;
  try {
    a = await stripeV2<V2Account>("GET", `core/accounts/${id}?include=configuration.merchant&include=requirements`);
  } catch (err) {
    if (!isMissingAccount(err)) throw err;
  }
  let state: PayState;
  if (!a || a.closed) {
    state = { status: "none", blocked: false };
  } else {
    const card = a.configuration?.merchant?.capabilities?.card_payments?.status;
    const entries = a.requirements?.entries || [];
    const fromStripe = (e: (typeof entries)[number]) => {
      const from = e.awaiting_action_from;
      return (typeof from === "string" ? from : from?.type) === "stripe";
    };
    // Due only counts what the owner still has to give: details Stripe is
    // verifying right after the owner confirms are Stripe's, not the owner's
    // (they used to send the owner back to "Continuar la activación").
    const due = entries.some((e) => ["currently_due", "past_due"].includes(e.minimum_deadline?.status || "") && !fromStripe(e));
    const stripeChecking = entries.some(fromStripe);
    if (card === "active") state = { status: "ready", blocked: false };
    else if (due) state = { status: "pending", blocked: false };
    else if (card === "unsupported" || (card === "restricted" && !stripeChecking)) state = { status: "pending", blocked: true };
    else state = { status: "review", blocked: false };
  }
  if (state.status !== business.payStatus) await setBusinessPayStatus(business.id, state.status);
  return state;
}

export async function refreshPayStatus(business: BusinessRow): Promise<PayStatus> {
  return (await refreshPayState(business)).status;
}

// ---------- Charging a client ----------
// An affiliate who brought the customer: their commission is collected with
// Sevrii's fee and paid to them later (see lib/affiliates.ts).
export type CheckoutAffiliate = { userId: string; percent: number };

export async function checkoutForLink(business: BusinessRow, link: PaymentLinkRow, aff: CheckoutAffiliate | null = null, customer: { id: string; email: string } | null = null): Promise<string> {
  if (!business.stripeAccountId) throw new Error("business has no Stripe account");
  const commission = aff ? Math.floor((link.amountCents * aff.percent) / 100) : 0;
  const fee = sevriiFeeCents(link.amountCents) + commission;
  const back = `${siteUrl()}/pay/${link.id}`;
  const params: Record<string, string> = {
    mode: "payment",
    // Cards only (Apple Pay / Google Pay go through card): other methods have
    // other Stripe fees, which breaks "5% all included", and bank debits settle days later.
    "allowed_payment_method_types[0]": "card",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(link.amountCents),
    "line_items[0][price_data][product_data][name]": link.title.slice(0, 120),
    "payment_intent_data[description]": `${link.title} · ${business.name}`.slice(0, 200),
    "payment_intent_data[metadata][sevriiLinkId]": link.id,
    "metadata[sevriiLinkId]": link.id,
    "metadata[sevriiBusinessId]": business.id,
    "metadata[sevriiTitle]": link.title.slice(0, 120),
    ...(aff ? { "metadata[sevriiAff]": aff.userId, "metadata[sevriiAffPct]": String(aff.percent) } : {}),
    // The customer's account: their purchase lets them leave a review.
    ...(customer ? { customer_email: customer.email, "metadata[sevriiCustomer]": customer.id } : {}),
    success_url: `${back}?paid=1&s={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  };
  if (link.description) params["line_items[0][price_data][product_data][description]"] = link.description.slice(0, 300);
  if (fee > 0) params["payment_intent_data[application_fee_amount]"] = String(fee);
  const s = await stripe<{ url: string }>("POST", "checkout/sessions", params, { account: business.stripeAccountId });
  return s.url;
}

export type ReceivedPayment = {
  id: string;
  title: string;
  amountCents: number;
  feeCents: number;
  email: string | null;
  name: string | null;
  createdAt: string;
};

type Charge = { refunded?: boolean; amount_refunded?: number; disputed?: boolean };

type Session = {
  id: string;
  created: number;
  amount_total: number | null;
  payment_status: string;
  status?: string;
  metadata?: Record<string, string>;
  customer_details?: { email?: string | null; name?: string | null } | null;
  // Only an object when expanded (see listReceivedPayments).
  payment_intent?: string | { latest_charge?: string | Charge | null } | null;
};

// The latest paid Sevrii payments, read straight from the business's Stripe account.
// Fully refunded or disputed payments are left out, and partial refunds are
// taken off the amount, so the totals show money really kept.
export async function listReceivedPayments(business: BusinessRow): Promise<ReceivedPayment[]> {
  if (!business.stripeAccountId) return [];
  const account = business.stripeAccountId;
  const params = { limit: "50", status: "complete" };
  let list: { data: Session[] };
  try {
    list = await stripe<{ data: Session[] }>("GET", "checkout/sessions", { ...params, "expand[]": "data.payment_intent.latest_charge" }, { account });
  } catch (err) {
    console.error("[payments] expanded list failed; listing without refunds", (err as Error)?.message);
    list = await stripe<{ data: Session[] }>("GET", "checkout/sessions", params, { account });
  }
  const out: ReceivedPayment[] = [];
  for (const s of list.data) {
    if (s.payment_status !== "paid" || s.metadata?.sevriiBusinessId !== business.id) continue;
    const pi = s.payment_intent;
    const charge = pi && typeof pi === "object" && pi.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    if (charge?.refunded || charge?.disputed) continue;
    const amount = s.amount_total ?? 0;
    const refunded = Math.min(amount, Math.max(0, charge?.amount_refunded ?? 0));
    out.push({
      id: s.id,
      title: s.metadata?.sevriiTitle || "",
      amountCents: amount - refunded,
      // Approximate total taken (Stripe's standard fee + Sevrii's part), on
      // the original amount: those fees aren't given back on a refund.
      feeCents: Math.min(amount - refunded, totalFeeCents(amount) + Math.floor((amount * (Number(s.metadata?.sevriiAffPct) || 0)) / 100)),
      email: s.customer_details?.email ?? null,
      name: s.customer_details?.name ?? null,
      createdAt: new Date(s.created * 1000).toISOString(),
    });
  }
  return out;
}

// One paid Sevrii session, read from the business's own Stripe account.
// Returns null unless it is really paid and really belongs to this business.
// With throwOnError, a failed Stripe call throws instead of returning null
// (so a caller can tell "not paid" from "couldn't check" and retry).
export async function getPaidSession(business: BusinessRow, sessionId: string, opts: { throwOnError?: boolean } = {}): Promise<ReceivedPayment | null> {
  if (!business.stripeAccountId || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return null;
  try {
    const s = await stripe<Session>("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, {}, { account: business.stripeAccountId });
    if (s.payment_status !== "paid" || s.metadata?.sevriiBusinessId !== business.id) return null;
    const amount = s.amount_total ?? 0;
    return {
      id: s.id,
      title: s.metadata?.sevriiTitle || "",
      amountCents: amount,
      feeCents: totalFeeCents(amount),
      email: s.customer_details?.email ?? null,
      name: s.customer_details?.name ?? null,
      createdAt: new Date(s.created * 1000).toISOString(),
    };
  } catch (err) {
    if (opts.throwOnError) throw err;
    return null;
  }
}

// What the "back from Stripe" page may say: only what Stripe itself confirms
// for this exact link (a "?paid=1" typed into the address bar proves nothing).
export async function paySessionState(business: BusinessRow, sessionId: string, linkId: string): Promise<"paid" | "processing" | null> {
  return (await paySessionInfo(business, sessionId, linkId)).state;
}

// The same check, with who paid (their account) and how much.
export async function paySessionInfo(business: BusinessRow, sessionId: string, linkId: string): Promise<{ state: "paid" | "processing" | null; customerId: string | null; amountCents: number }> {
  const none = { state: null, customerId: null, amountCents: 0 };
  if (!business.stripeAccountId || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return none;
  try {
    const s = await stripe<Session>("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, {}, { account: business.stripeAccountId });
    if (s.metadata?.sevriiBusinessId !== business.id || s.metadata?.sevriiLinkId !== linkId) return none;
    const customerId = s.metadata?.sevriiCustomer || null;
    const amountCents = s.amount_total ?? 0;
    if (s.payment_status === "paid" || s.payment_status === "no_payment_required") return { state: "paid", customerId, amountCents };
    if (s.status === "complete") return { state: "processing", customerId, amountCents }; // bank payments settle later
    return none;
  } catch {
    return none;
  }
}

// ---------- Service agents: customers pay for access ----------
// The same direct charges as payment links (5% all included): a one-time
// access, or a monthly subscription on the business's own Stripe account.
export async function checkoutForAgentOffer(
  business: BusinessRow,
  offer: { id: string; title: string; detail: string; priceCents: number; billing: "once" | "monthly" },
  agentName: string,
  conversationId: string,
  welcomePct = 0, // a new customer's first purchase (already capped at the $15 minimum)
  aff: CheckoutAffiliate | null = null
): Promise<string> {
  if (!business.stripeAccountId) throw new Error("business has no Stripe account");
  const account = business.stripeAccountId;
  // Back to the agent's room, where the paid service happens.
  const back = `${siteUrl()}/site/${encodeURIComponent(business.slug)}/agente`;
  const name = `${offer.title} · ${agentName || business.name}`.slice(0, 120);
  const pct = Math.max(0, Math.min(50, Math.round(welcomePct)));
  // One-time: the lower price is the charge. Monthly: the full price, with a
  // coupon on the first month only.
  const firstCents = offer.billing === "once" && pct ? Math.round(offer.priceCents * (1 - pct / 100)) : offer.priceCents;
  const fee = sevriiFeeCents(firstCents);
  const affPct = aff ? Math.max(0, Math.min(50, aff.percent)) : 0;
  const params: Record<string, string> = {
    mode: offer.billing === "monthly" ? "subscription" : "payment",
    "allowed_payment_method_types[0]": "card",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(firstCents),
    "line_items[0][price_data][product_data][name]": name,
    "metadata[sevriiBusinessId]": business.id,
    "metadata[sevriiKind]": "agent",
    "metadata[sevriiWelcome]": String(pct),
    ...(aff ? { "metadata[sevriiAff]": aff.userId, "metadata[sevriiAffPct]": String(affPct) } : {}),
    "metadata[sevriiOffer]": offer.id,
    "metadata[sevriiConv]": conversationId,
    "metadata[sevriiTitle]": name,
    success_url: `${back}?agent_paid={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  };
  if (offer.detail) params["line_items[0][price_data][product_data][description]"] = offer.detail.slice(0, 300);
  if (offer.billing === "monthly") {
    params["line_items[0][price_data][recurring][interval]"] = "month";
    params["subscription_data[metadata][sevriiBusinessId]"] = business.id;
    params["subscription_data[metadata][sevriiConv]"] = conversationId;
    // Subscriptions take a percent: the same share as a one-time charge.
    // Every month: Sevrii's share plus the affiliate's commission.
    const feePct = Math.floor((fee / offer.priceCents) * 10000) / 100 + affPct;
    if (feePct > 0) params["subscription_data[application_fee_percent]"] = String(Math.min(feePct, 60));
    if (aff) {
      params["subscription_data[metadata][sevriiAff]"] = aff.userId;
      params["subscription_data[metadata][sevriiAffPct]"] = String(affPct);
    }
    if (pct) params["discounts[0][coupon]"] = await welcomeCoupon(account, pct);
  } else {
    params["payment_intent_data[description]"] = name.slice(0, 200);
    const total = fee + Math.floor((firstCents * affPct) / 100);
    if (total > 0) params["payment_intent_data[application_fee_amount]"] = String(total);
  }
  const s = await stripe<{ url: string }>("POST", "checkout/sessions", params, { account });
  return s.url;
}

// "% off the first month" lives as one coupon per percent on the owner's account.
async function welcomeCoupon(account: string, pct: number): Promise<string> {
  const id = `sevrii-welcome-${pct}`;
  try {
    await stripe("GET", `coupons/${id}`, {}, { account });
  } catch {
    await stripe("POST", "coupons", { id, percent_off: String(pct), duration: "once", name: `Bienvenida ${pct}%` }, { account, idempotencyKey: `coupon-${account}-${id}` });
  }
  return id;
}

type SubLike = {
  id?: string;
  status?: string;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number }[] };
};
const periodEnd = (sub: SubLike | null | undefined): number => sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? 0;

export type AgentPaid = {
  offerId: string;
  conversationId: string;
  amountCents: number;
  email: string | null;
  subscriptionId: string | null;
  periodEnd: number | null; // monthly: unix seconds
};

// A paid agent checkout, read straight from the business's Stripe account
// (never trusted from the address bar). Null unless paid and theirs.
export async function getPaidAgentSession(business: BusinessRow, sessionId: string): Promise<AgentPaid | null> {
  if (!business.stripeAccountId || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return null;
  try {
    const s = await stripe<Session & { subscription?: string | SubLike | null }>(
      "GET",
      `checkout/sessions/${encodeURIComponent(sessionId)}`,
      { "expand[]": "subscription" },
      { account: business.stripeAccountId }
    );
    if (s.metadata?.sevriiBusinessId !== business.id || s.metadata?.sevriiKind !== "agent") return null;
    if (s.payment_status !== "paid" || s.status !== "complete") return null;
    const sub = s.subscription && typeof s.subscription === "object" ? s.subscription : null;
    return {
      offerId: s.metadata?.sevriiOffer || "",
      conversationId: s.metadata?.sevriiConv || "",
      amountCents: s.amount_total ?? 0,
      email: s.customer_details?.email ?? null,
      subscriptionId: sub?.id ?? (typeof s.subscription === "string" ? s.subscription : null),
      periodEnd: sub ? periodEnd(sub) || null : null,
    };
  } catch (err) {
    console.error("[payments] agent session check failed", (err as Error)?.message);
    return null;
  }
}

// A monthly access: still paid? Returns the end of the current period, or 0
// when the subscription ended (null when Stripe couldn't be reached).
export async function agentSubscriptionEnd(business: BusinessRow, subscriptionId: string): Promise<number | null> {
  if (!business.stripeAccountId || !/^sub_[A-Za-z0-9]{6,200}$/.test(subscriptionId)) return 0;
  try {
    const sub = await stripe<SubLike>("GET", `subscriptions/${encodeURIComponent(subscriptionId)}`, {}, { account: business.stripeAccountId });
    return sub.status === "active" || sub.status === "trialing" ? periodEnd(sub) : 0;
  } catch (err) {
    console.error("[payments] subscription check failed", (err as Error)?.message);
    return null;
  }
}

// Where the owner's money is: on its way to the bank (Stripe balance plus
// payouts not yet arrived) and already deposited, with the estimated arrival
// date of the next deposit.
// instantCents: what can be paid out instantly right now (null: Stripe doesn't
// offer it to this account yet).
export type MoneyFlow = { comingCents: number; nextArrival: string | null; depositedCents: number; instantCents: number | null };
export async function moneyFlow(business: BusinessRow): Promise<MoneyFlow | null> {
  if (!business.stripeAccountId) return null;
  const account = business.stripeAccountId;
  type Amt = { amount: number; currency: string }[];
  const [balance, payouts, txns] = await Promise.all([
    stripe<{ available: Amt; pending: Amt; instant_available?: Amt }>("GET", "balance", {}, { account }),
    stripe<{ data: { amount: number; status: string; arrival_date: number; currency: string }[] }>("GET", "payouts", { limit: "100" }, { account }),
    stripe<{ data: { status: string; available_on: number; currency: string }[] }>("GET", "balance_transactions", { limit: "100" }, { account }),
  ]);
  const usdSum = (a: Amt) => a.filter((x) => x.currency === "usd").reduce((n, x) => n + x.amount, 0);
  const onTheWay = payouts.data.filter((p) => p.currency === "usd" && (p.status === "pending" || p.status === "in_transit"));
  const deposited = payouts.data.filter((p) => p.currency === "usd" && p.status === "paid").reduce((n, p) => n + p.amount, 0);
  const comingCents = Math.max(0, usdSum(balance.available) + usdSum(balance.pending)) + onTheWay.reduce((n, p) => n + p.amount, 0);
  // Next date: a payout already sent, else the day the newest pending money
  // becomes available (automatic payouts go out then).
  let next = onTheWay.length ? Math.min(...onTheWay.map((p) => p.arrival_date)) : 0;
  if (!next) {
    const pend = txns.data.filter((t) => t.currency === "usd" && t.status === "pending").map((t) => t.available_on);
    if (pend.length) next = Math.max(...pend);
  }
  const instantCents = balance.instant_available ? usdSum(balance.instant_available) : null;
  return { comingCents, nextArrival: comingCents > 0 && next ? new Date(next * 1000).toISOString() : null, depositedCents: deposited, instantCents };
}

// Where the deposits go: the account's bank accounts and debit cards on file
// (only the bank's name or card brand and the last 4 digits; Sevrii never
// sees the full numbers). null when Stripe can't tell us.
export type PayoutDestination = { kind: "bank" | "card"; name: string; last4: string; isDefault: boolean };
export async function payoutDestinations(business: BusinessRow): Promise<PayoutDestination[] | null> {
  if (!business.stripeAccountId) return null;
  try {
    const list = await stripe<{
      data: { object: string; bank_name?: string | null; brand?: string | null; last4?: string; default_for_currency?: boolean; currency?: string }[];
    }>("GET", `accounts/${encodeURIComponent(business.stripeAccountId)}/external_accounts`, { limit: "10" });
    return list.data.map((x) => ({
      kind: x.object === "card" ? "card" : "bank",
      name: (x.object === "card" ? x.brand : x.bank_name) || "",
      last4: x.last4 || "",
      isDefault: Boolean(x.default_for_currency),
    }));
  } catch (err) {
    console.error("[payments] destinations failed", (err as Error)?.message);
    return null;
  }
}

