import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import type { BusinessRow, UserRow } from "./db";
import { graph, MetaError } from "./meta";
import { stripe } from "./payments";
import { isOurBlob } from "./site";
import { detectSpecialCategory } from "./marketing";
import { detectOffPlatform } from "./offPlatform";

// "Publicidad con Sevrii": the owner (usually through Claude) orders an ad,
// pays Sevrii the budget plus Sevrii's fee, a Sevrii admin approves it, and
// Sevrii runs it from ITS OWN Meta ad account and page, sending the traffic to
// the owner's Sevrii page. Money goes to Sevrii's Stripe account.
//
// Needs, in Vercel (set by the founder, never typed by Claude):
//   SEVRII_META_AD_ACCOUNT_ID  (digits, without "act_")
//   SEVRII_META_PAGE_ID        (Sevrii's Facebook page)
//   SEVRII_META_TOKEN          (a system user token of Sevrii's Meta business)
//   META_APP_SECRET            (already used by the Meta connection)
//   optional SEVRII_META_IG_ID (Sevrii's Instagram account, to show on Instagram too)
// Sevrii keeps 10% of what the owner pays for marketing (the founder's rule):
// the owner pays $100, $90 goes to the ads and $10 to Sevrii.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export const MIN_BUDGET_CENTS = 1800; // $18 of ads at least (a $20 payment)
export const MIN_TOTAL_CENTS = 2000; // the smallest marketing payment: $20
export const MAX_BUDGET_CENTS = 500_000; // $5,000
export const MIN_DAILY_CENTS = 200; // Meta needs a few dollars a day to deliver
export const MAX_DAYS = 60;

export const ADS_FEE_PCT = 10;
export function feePct(): number {
  return ADS_FEE_PCT;
}
export const feeFor = (budgetCents: number) => Math.round((budgetCents * feePct()) / 100);
// From what the owner pays: Sevrii's 10% and the rest for the ads.
export function splitTotal(totalCents: number): { budgetCents: number; feeCents: number } {
  const feeCents = Math.round((totalCents * feePct()) / 100);
  return { budgetCents: totalCents - feeCents, feeCents };
}
// How long a campaign runs for what was paid (Meta needs a few dollars a day).
export function daysFor(totalCents: number): number {
  return totalCents <= 2000 ? 5 : totalCents <= 5000 ? 7 : totalCents <= 10000 ? 10 : totalCents <= 20000 ? 14 : totalCents <= 50000 ? 21 : 30;
}

export function adsReady(): boolean {
  return Boolean(process.env.SEVRII_META_AD_ACCOUNT_ID && process.env.SEVRII_META_PAGE_ID && process.env.SEVRII_META_TOKEN && process.env.META_APP_SECRET && process.env.STRIPE_SECRET_KEY);
}

// Clients can pay for ads as soon as Stripe works. With Sevrii's Meta keys an
// approval publishes the ad by API; without them (the usual way) Sevrii's team,
// or Sevrii's own Claude, creates the campaign in Meta Business by hand from the
// admin panel's details and records it and its numbers here.
export function adsOrderable(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

// Stripe test keys = Sevrii's test copy: ads are paid with test money, so they
// must never reach Meta (approving would spend real money on Sevrii's account).
export function adsTestMode(): boolean {
  return /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY || "");
}

export type AdOrderStatus = "awaiting_payment" | "in_review" | "active" | "paused" | "completed" | "stopped" | "rejected" | "refunded" | "failed";
export type AdOrder = {
  id: string;
  businessId: string;
  userId: string;
  status: AdOrderStatus;
  budgetCents: number;
  feeCents: number;
  days: number;
  headline: string;
  primaryText: string;
  description: string;
  imageUrl: string;
  videoUrl: string;
  radiusMiles: number | null;
  flags: string[];
  special: string;
  checkoutUrl: string;
  sessionId: string;
  paymentIntent: string;
  meta: { campaignId?: string; adSetId?: string; adId?: string; creativeId?: string; videoId?: string; manual?: boolean; link?: string; channel?: "meta" | "google" | "youtube"; creditCents?: number;
    // Charged every day ("Cada día"): the daily amount, the Stripe subscription,
    // how many days are paid so far, the days chosen (null = until the owner
    // stops it), and whether the daily charge has ended.
    billing?: "daily"; dailyCents?: number; subscriptionId?: string; paidDays?: number; paidCents?: number; planDays?: number | null; chargeEnded?: boolean; stopRequested?: boolean; endNotified?: boolean; failNotified?: string };
  stats: { spend?: number; impressions?: number; reach?: number; clicks?: number; at?: string; review?: string };
  note: string;
  createdAt: string;
  paidAt: string | null;
  launchedAt: string | null;
  endsAt: string | null;
};

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS ad_orders (
          id TEXT PRIMARY KEY,
          "businessId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          status TEXT NOT NULL,
          "budgetCents" INTEGER NOT NULL,
          "feeCents" INTEGER NOT NULL,
          days INTEGER NOT NULL,
          headline TEXT NOT NULL,
          "primaryText" TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          "imageUrl" TEXT NOT NULL DEFAULT '',
          "radiusMiles" INTEGER,
          flags JSONB NOT NULL DEFAULT '[]'::jsonb,
          special TEXT NOT NULL DEFAULT 'none',
          "checkoutUrl" TEXT NOT NULL DEFAULT '',
          "sessionId" TEXT NOT NULL DEFAULT '',
          "paymentIntent" TEXT NOT NULL DEFAULT '',
          meta JSONB NOT NULL DEFAULT '{}'::jsonb,
          stats JSONB NOT NULL DEFAULT '{}'::jsonb,
          note TEXT NOT NULL DEFAULT '',
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "paidAt" TIMESTAMPTZ,
          "launchedAt" TIMESTAMPTZ,
          "endsAt" TIMESTAMPTZ
        )`;
      await sql`CREATE INDEX IF NOT EXISTS ad_orders_biz_idx ON ad_orders ("businessId", "createdAt")`;
      await sql`CREATE INDEX IF NOT EXISTS ad_orders_status_idx ON ad_orders (status)`;
      await sql`ALTER TABLE ad_orders ADD COLUMN IF NOT EXISTS "videoUrl" TEXT NOT NULL DEFAULT ''`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
function row(r: Record<string, unknown>): AdOrder {
  return {
    id: String(r.id),
    businessId: String(r.businessId),
    userId: String(r.userId),
    status: String(r.status) as AdOrderStatus,
    budgetCents: Number(r.budgetCents) || 0,
    feeCents: Number(r.feeCents) || 0,
    days: Number(r.days) || 0,
    headline: String(r.headline ?? ""),
    primaryText: String(r.primaryText ?? ""),
    description: String(r.description ?? ""),
    imageUrl: String(r.imageUrl ?? ""),
    videoUrl: String(r.videoUrl ?? ""),
    radiusMiles: r.radiusMiles === null || r.radiusMiles === undefined ? null : Number(r.radiusMiles),
    flags: Array.isArray(r.flags) ? (r.flags as string[]) : [],
    special: String(r.special ?? "none"),
    checkoutUrl: String(r.checkoutUrl ?? ""),
    sessionId: String(r.sessionId ?? ""),
    paymentIntent: String(r.paymentIntent ?? ""),
    meta: (r.meta as AdOrder["meta"]) ?? {},
    stats: (r.stats as AdOrder["stats"]) ?? {},
    note: String(r.note ?? ""),
    createdAt: iso(r.createdAt) ?? "",
    paidAt: iso(r.paidAt),
    launchedAt: iso(r.launchedAt),
    endsAt: iso(r.endsAt),
  };
}

// ---------- Automatic check before anything reaches a human or Meta ----------
// Meta bans ads that promise results, talk about personal attributes, or sell
// restricted things; one bad ad can block Sevrii's whole ad account. These are
// warnings for the admin, who approves every ad.
const RULES: [RegExp, string][] = [
  [/\b(garantizad[oa]s?|garantiza(mos)?|guaranteed?|100\s?%)\b/i, "Promete resultados garantizados"],
  [/\b(cura|curar|sana|cure[sd]?|heal)\b/i, "Promesa de salud"],
  [/\b(baja(r)? de peso|perder peso|adelgaza|weight loss|lose weight|keto)\b/i, "Pérdida de peso"],
  [/\b(antes y despu[eé]s|before (and|&) after)\b/i, "Antes y después"],
  [/\b(bitcoin|cripto|crypto|forex|trading|invierte|invest(ment)?s?)\b/i, "Inversiones o cripto"],
  [/\b(casino|apuestas?|gambling|bet(ting)?|loter[ií]a|lottery)\b/i, "Apuestas"],
  [/\b(armas?|pistolas?|guns?|firearms?|munici[oó]n|ammo)\b/i, "Armas"],
  [/\b(cannabis|marihuana|marijuana|cbd|thc|vape)\b/i, "Cannabis o vapeo"],
  [/\b(alcohol|cerveza|beer|vino|wine|licor|liquor)\b/i, "Alcohol"],
  [/\b(sexy|sexo|sex|adult[oa]s?|escort|xxx)\b/i, "Contenido adulto"],
  [/\b(gana dinero desde casa|ingresos pasivos|make money (fast|from home)|get rich)\b/i, "Dinero fácil"],
  [/\b(tienes deudas|est[aá]s gordo|are you (fat|in debt|depressed|sick)|eres (gay|diab[eé]tico))\b/i, "Atributos personales (\"¿Tienes…?\")"],
  [/\b(gratis|free)\b.*\b(iphone|regalo|gift card)\b/i, "Regalos engañosos"],
];

export function screenAd(text: string): { flags: string[]; special: string } {
  const flags = RULES.filter(([re]) => re.test(text)).map(([, why]) => why);
  const special = detectSpecialCategory(text);
  if (special !== "none") flags.push(`Categoría especial de Meta: ${special}`);
  if (/[A-ZÁÉÍÓÚÑ]{12,}/.test(text)) flags.push("Muchas mayúsculas");
  if ((text.match(/!/g) || []).length > 4) flags.push("Demasiados signos de exclamación");
  // Sevrii's rule: customers pay only through Sevrii's links, never outside.
  if (detectOffPlatform(text)) flags.push("Pide pagar o contactar fuera de Sevrii (Zelle, efectivo, transferencia…): en Sevrii todos los pagos van por sus links");
  return { flags, special };
}

// The photos of the owner's page (the only images an ad may use).
export function businessPhotos(b: BusinessRow, serviceImages: string[] = []): string[] {
  const all = [b.site.coverUrl, ...(b.site.gallery || []), ...serviceImages].filter((u): u is string => typeof u === "string" && isOurBlob(u));
  return Array.from(new Set(all)).slice(0, 30);
}

export function adLink(b: BusinessRow, orderId: string): string {
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  // ?c= counts the visits, chats and contacts this campaign brings (Marketing → Tus campañas).
  return `${root}/site/${encodeURIComponent(b.slug)}?c=${encodeURIComponent(orderId)}&utm_source=sevrii_ads&utm_medium=meta&utm_campaign=${encodeURIComponent(orderId)}`;
}

// ---------- Orders ----------
export async function createAdOrder(input: {
  business: BusinessRow;
  user: UserRow;
  customerId: string;
  budgetCents: number;
  days: number;
  headline: string;
  primaryText: string;
  description: string;
  imageUrl: string;
  videoUrl?: string;
  radiusMiles: number | null;
  successPath?: string;
  // Marketing in the panel: the owner picks what they pay (ads + Sevrii's 10%).
  totalCents?: number;
  // Money left from earlier campaigns, added to this one's ads (not charged again).
  creditCents?: number;
  // "Cada día": charged this much every day (days: how many, null = until stopped).
  daily?: { dailyCents: number; days: number | null };
}): Promise<AdOrder> {
  await ensure();
  const id = `ad_${randomBytes(9).toString("base64url")}`;
  if (input.daily) return createDailyAdOrder(id, input as Parameters<typeof createAdOrder>[0] & { daily: { dailyCents: number; days: number | null } });
  const feeCents = input.totalCents ? input.totalCents - input.budgetCents : feeFor(input.budgetCents);
  const creditCents = Math.max(0, Math.round(input.creditCents || 0));
  const { flags, special } = screenAd(`${input.headline}\n${input.primaryText}\n${input.description}`);
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  const session = await stripe<{ id: string; url: string }>(
    "POST",
    "checkout/sessions",
    {
      mode: "payment",
      customer: input.customerId,
      client_reference_id: id,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(input.budgetCents + feeCents),
      "line_items[0][price_data][product_data][name]": `Publicidad con Sevrii · ${input.business.name}`.slice(0, 250),
      "line_items[0][price_data][product_data][description]": input.totalCents
        ? `Campaña de ${input.days} días. Sevrii elige el canal y la maneja por ti.`
        : `${input.days} días · $${(input.budgetCents / 100).toFixed(2)} de anuncios + $${(feeCents / 100).toFixed(2)} de Sevrii (${feePct()}%)`,
      "metadata[kind]": "ad_order",
      "metadata[orderId]": id,
      "metadata[businessId]": input.business.id,
      "payment_intent_data[metadata][kind]": "ad_order",
      "payment_intent_data[metadata][orderId]": id,
      success_url: `${root}${input.successPath || "/dashboard?view=claude"}&anuncio=pagado`,
      cancel_url: `${root}${input.successPath || "/dashboard?view=claude"}`,
      expires_at: String(Math.floor(Date.now() / 1000) + 23 * 3600),
    },
    { idempotencyKey: `ad-order-${id}` }
  );
  const rows = (await sql`
    INSERT INTO ad_orders (id, "businessId", "userId", status, "budgetCents", "feeCents", days, headline, "primaryText", description, "imageUrl", "videoUrl", "radiusMiles", flags, special, "checkoutUrl", "sessionId", meta)
    VALUES (${id}, ${input.business.id}, ${input.user.id}, 'awaiting_payment', ${input.budgetCents + creditCents}, ${feeCents}, ${input.days}, ${input.headline}, ${input.primaryText}, ${input.description}, ${input.imageUrl}, ${input.videoUrl || ""}, ${input.radiusMiles}, ${JSON.stringify(flags)}::jsonb, ${special}, ${session.url}, ${session.id}, ${JSON.stringify(creditCents ? { creditCents } : {})}::jsonb)
    RETURNING *`) as Record<string, unknown>[];
  return row(rows[0]);
}

// Money left over from finished campaigns (ads budget the platforms didn't
// spend): it goes into the next campaign. Only counts once the final spend is in.
export async function adCreditCents(businessId: string): Promise<number> {
  await ensure();
  const rows = (await sql`
    SELECT "budgetCents", stats, meta, status FROM ad_orders
    WHERE "businessId" = ${businessId}
      AND (status IN ('completed', 'in_review', 'active', 'paused') OR (status = 'awaiting_payment' AND "createdAt" > now() - interval '1 day'))`) as Record<string, unknown>[];
  let left = 0;
  let used = 0;
  for (const r of rows) {
    const st = (r.stats as AdOrder["stats"]) ?? {};
    const meta = (r.meta as AdOrder["meta"]) ?? {};
    if (r.status === "completed" && st.at) left += Math.max(0, Number(r.budgetCents) - Math.round((st.spend ?? 0) * 100));
    // Credit already put into a campaign (paid, or being paid right now).
    used += meta.creditCents || 0;
  }
  return Math.max(0, left - used);
}

// "Cada día": a Stripe subscription on Sevrii's account that charges the daily
// amount every day (the first day right away). With a number of days it ends
// on its own; without one it runs until the owner stops it. Each paid day adds
// 90% to the ads and 10% to Sevrii, like a one-time payment.
async function createDailyAdOrder(id: string, input: Parameters<typeof createAdOrder>[0] & { daily: { dailyCents: number; days: number | null } }): Promise<AdOrder> {
  const creditCents = Math.max(0, Math.round(input.creditCents || 0));
  const { flags, special } = screenAd(`${input.headline}\n${input.primaryText}\n${input.description}`);
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  const { dailyCents, days } = input.daily;
  const back = input.successPath || "/dashboard?view=marketing";
  const session = await stripe<{ id: string; url: string }>(
    "POST",
    "checkout/sessions",
    {
      mode: "subscription",
      customer: input.customerId,
      client_reference_id: id,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(dailyCents),
      "line_items[0][price_data][recurring][interval]": "day",
      "line_items[0][price_data][product_data][name]": `Publicidad con Sevrii · ${input.business.name} (por día)`.slice(0, 250),
      "metadata[kind]": "ad_order",
      "metadata[orderId]": id,
      "metadata[businessId]": input.business.id,
      "subscription_data[metadata][kind]": "ad_order",
      "subscription_data[metadata][orderId]": id,
      "subscription_data[metadata][businessId]": input.business.id,
      "subscription_data[description]": days ? `Publicidad con Sevrii: $${(dailyCents / 100).toFixed(2)} al día por ${days} días` : `Publicidad con Sevrii: $${(dailyCents / 100).toFixed(2)} al día hasta que la detengas`,
      success_url: `${root}${back}&anuncio=pagado`,
      cancel_url: `${root}${back}`,
      expires_at: String(Math.floor(Date.now() / 1000) + 23 * 3600),
    },
    { idempotencyKey: `ad-order-${id}` }
  );
  const meta: AdOrder["meta"] = { billing: "daily", dailyCents, planDays: days, paidDays: 0, paidCents: 0, ...(creditCents ? { creditCents } : {}) };
  const rows = (await sql`
    INSERT INTO ad_orders (id, "businessId", "userId", status, "budgetCents", "feeCents", days, headline, "primaryText", description, "imageUrl", "videoUrl", "radiusMiles", flags, special, "checkoutUrl", "sessionId", meta)
    VALUES (${id}, ${input.business.id}, ${input.user.id}, 'awaiting_payment', ${creditCents}, 0, ${days ?? 0}, ${input.headline}, ${input.primaryText}, ${input.description}, ${input.imageUrl}, ${input.videoUrl || ""}, ${input.radiusMiles}, ${JSON.stringify(flags)}::jsonb, ${special}, ${session.url}, ${session.id}, ${JSON.stringify(meta)}::jsonb)
    RETURNING *`) as Record<string, unknown>[];
  return row(rows[0]);
}

type AdSub = { id: string; status: string; created: number; cancel_at?: number | null; cancel_at_period_end?: boolean; latest_invoice?: string | null; metadata?: Record<string, string> };

// The daily order's checkout was completed: tie the subscription to the order,
// make it end after the chosen days, and count what's paid.
export async function startDailyAdOrder(session: Record<string, unknown>): Promise<void> {
  await ensure();
  const id = String((session.metadata as Record<string, string> | undefined)?.orderId || session.client_reference_id || "");
  const subId = typeof session.subscription === "string" ? session.subscription : "";
  const order = await getAdOrder(id);
  if (!order || order.meta.billing !== "daily" || !subId) return;
  if (!order.meta.subscriptionId) {
    await sql`UPDATE ad_orders SET meta = meta || ${JSON.stringify({ subscriptionId: subId })}::jsonb WHERE id = ${id}`;
    const days = order.meta.planDays;
    if (days) {
      const sub = await stripe<AdSub>("GET", `subscriptions/${encodeURIComponent(subId)}`);
      // Ends an hour before the next charge after the last day: exactly N charges.
      await stripe("POST", `subscriptions/${encodeURIComponent(subId)}`, { cancel_at: String(sub.created + days * 86400 - 3600), proration_behavior: "none" }).catch((err) =>
        console.error("[ads] could not set the end of a daily order", (err as Error)?.message)
      );
    }
  }
  await syncDailyAdOrder(subId);
}

// Reads the subscription and its paid invoices and updates the order: paid
// days, money for the ads and Sevrii's part. Safe to run any number of times
// (webhooks, and every time the owner opens Marketing).
export async function syncDailyAdOrder(subId: string): Promise<AdOrder | null> {
  await ensure();
  const sub = await stripe<AdSub>("GET", `subscriptions/${encodeURIComponent(subId)}`);
  const order = await getAdOrder(sub.metadata?.orderId || "");
  if (!order || order.meta.billing !== "daily") return null;
  if (order.meta.subscriptionId && order.meta.subscriptionId !== sub.id) return order;
  const inv = await stripe<{ data: { amount_paid: number; currency: string }[] }>("GET", "invoices", { subscription: sub.id, status: "paid", limit: "100" });
  const paid = inv.data.filter((x) => x.currency === "usd" && x.amount_paid > 0);
  const paidCents = paid.reduce((n, x) => n + x.amount_paid, 0);
  const feeCents = paid.reduce((n, x) => n + Math.round((x.amount_paid * feePct()) / 100), 0);
  const credit = order.meta.creditCents || 0;
  const ended = ["canceled", "incomplete_expired", "unpaid"].includes(sub.status);
  const patch: AdOrder["meta"] = { subscriptionId: sub.id, paidDays: paid.length, paidCents, chargeEnded: ended };
  const endsAt = sub.cancel_at ? new Date(sub.cancel_at * 1000).toISOString() : null;
  await sql`
    UPDATE ad_orders SET "budgetCents" = ${paidCents - feeCents + credit}, "feeCents" = ${feeCents},
      meta = meta || ${JSON.stringify(patch)}::jsonb,
      "endsAt" = COALESCE(${endsAt}::timestamptz, "endsAt")
    WHERE id = ${order.id}`;
  const { notifyAdmins } = await import("./notify");
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  const daily = `$${((order.meta.dailyCents || 0) / 100).toFixed(2)}`;
  // First day paid: to review, and the admins create the campaign.
  if (order.status === "awaiting_payment" && paid.length > 0) {
    const done = (await sql`UPDATE ad_orders SET status = 'in_review', "paidAt" = now() WHERE id = ${order.id} AND status = 'awaiting_payment' RETURNING id`) as { id: string }[];
    if (done.length) {
      if (order.videoUrl && adsReady() && !adsTestMode()) await ensureMetaVideo(order).catch(() => {});
      const ads = ((order.meta.dailyCents || 0) * (100 - feePct())) / 100;
      await notifyAdmins(
        "Sevrii · Pagaron publicidad diaria: crea la campaña",
        `Un cliente empezó publicidad de ${daily} al día (${order.meta.planDays ? `${order.meta.planDays} días` : "hasta que la detenga"}): $${(ads / 100).toFixed(2)} al día para anuncios y el ${feePct()}% de comisión. Pon la campaña con presupuesto diario de $${(ads / 100).toFixed(2)}${credit ? ` (tiene $${(credit / 100).toFixed(2)} a favor de campañas anteriores)` : ""}.\n${order.videoUrl ? "Tiene un video subido.\n" : ""}${order.flags.length ? `Avisos: ${order.flags.join(", ")}\n` : ""}Crea su campaña (pídeselo al Claude de Sevrii) y regístrala en ${root}/admin/anuncios`,
        { kind: "ad", userId: order.userId, link: "/admin/anuncios" }
      );
    }
  }
  // A daily charge failed: the admins decide whether to pause the ads.
  if (sub.status === "past_due" && sub.latest_invoice && order.meta.failNotified !== sub.latest_invoice) {
    await sql`UPDATE ad_orders SET meta = meta || ${JSON.stringify({ failNotified: sub.latest_invoice })}::jsonb WHERE id = ${order.id}`;
    await notifyAdmins("Sevrii · Falló el cobro diario de publicidad", `No se pudo cobrar el día de publicidad (${daily}) de la campaña ${order.id}. Stripe lo vuelve a intentar; si no paga, pausa la campaña en ${root}/admin/anuncios`, { kind: "ad", userId: order.userId, link: "/admin/anuncios" });
  }
  // No more charges: the campaign has to stop when the paid days are used.
  if (ended && !order.meta.endNotified && order.status !== "awaiting_payment") {
    await sql`UPDATE ad_orders SET meta = meta || ${JSON.stringify({ endNotified: true })}::jsonb WHERE id = ${order.id}`;
    await notifyAdmins("Sevrii · Terminó una publicidad diaria", `La campaña ${order.id} ya no se cobra (${paid.length} días pagados, $${(paidCents / 100).toFixed(2)}). Termínala cuando se usen los $${((paidCents - feeCents + credit) / 100).toFixed(2)} de anuncios, en ${root}/admin/anuncios`, { kind: "ad", userId: order.userId, link: "/admin/anuncios" });
  }
  return getAdOrder(order.id);
}

// The owner stops a daily campaign: no more charges; the day already paid runs.
export async function stopDailyAdOrder(order: AdOrder): Promise<AdOrder> {
  if (order.meta.billing !== "daily" || !order.meta.subscriptionId || order.meta.chargeEnded) return order;
  await stripe("POST", `subscriptions/${encodeURIComponent(order.meta.subscriptionId)}`, { cancel_at_period_end: "true" });
  await sql`UPDATE ad_orders SET meta = meta || ${JSON.stringify({ stopRequested: true })}::jsonb WHERE id = ${order.id}`;
  const { notifyAdmins } = await import("./notify");
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  await notifyAdmins("Sevrii · Un cliente detuvo su publicidad diaria", `La campaña ${order.id} no se cobrará más desde mañana. Termínala cuando se use el último día pagado, en ${root}/admin/anuncios`, { kind: "ad", userId: order.userId, link: "/admin/anuncios" });
  return (await syncDailyAdOrder(order.meta.subscriptionId)) ?? order;
}

export async function getAdOrder(id: string): Promise<AdOrder | null> {
  if (!id || id.length > 40) return null;
  await ensure();
  const rows = (await sql`SELECT * FROM ad_orders WHERE id = ${id}`) as Record<string, unknown>[];
  return rows[0] ? row(rows[0]) : null;
}

export async function listAdOrders(businessId: string, limit = 20): Promise<AdOrder[]> {
  await ensure();
  const rows = (await sql`SELECT * FROM ad_orders WHERE "businessId" = ${businessId} AND (status <> 'awaiting_payment' OR "createdAt" > now() - interval '1 day') ORDER BY "createdAt" DESC LIMIT ${limit}`) as Record<string, unknown>[];
  return rows.map(row);
}

export async function listAdOrdersByStatus(statuses: AdOrderStatus[], limit = 50): Promise<AdOrder[]> {
  await ensure();
  const rows = (await sql`SELECT * FROM ad_orders WHERE status = ANY(${statuses}) ORDER BY "createdAt" DESC LIMIT ${limit}`) as Record<string, unknown>[];
  return rows.map(row);
}

export async function countOrdersToday(businessId: string): Promise<number> {
  await ensure();
  const rows = (await sql`SELECT COUNT(*)::int AS n FROM ad_orders WHERE "businessId" = ${businessId} AND "createdAt" > now() - interval '1 day'`) as { n: number }[];
  return Number(rows[0]?.n) || 0;
}

// Stripe says the checkout was paid: only then does the order go to review.
// The amount must be exactly what the order costs.
export async function markAdOrderPaid(session: Record<string, unknown>): Promise<void> {
  await ensure();
  const id = String((session.metadata as Record<string, string> | undefined)?.orderId || session.client_reference_id || "");
  const order = await getAdOrder(id);
  if (!order || order.status !== "awaiting_payment") return;
  // What was charged: the ads and Sevrii's part, minus any credit from earlier campaigns.
  const charged = order.budgetCents + order.feeCents - (order.meta.creditCents || 0);
  if (session.payment_status !== "paid" || Number(session.amount_total) !== charged || String(session.currency) !== "usd") return;
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : "";
  const done = (await sql`
    UPDATE ad_orders SET status = 'in_review', "paidAt" = now(), "paymentIntent" = ${pi}
    WHERE id = ${id} AND status = 'awaiting_payment' RETURNING id`) as { id: string }[];
  if (!done.length) return;
  // Meta takes a while to process a video: hand it over now, so it's ready by review time.
  if (order.videoUrl && adsReady() && !adsTestMode()) await ensureMetaVideo(order).catch(() => {});
  const { notifyAdmins } = await import("./notify");
  const root = (process.env.SEVRII_SITE_URL || "https://sevrii.com").replace(/\/$/, "");
  await notifyAdmins(
    "Sevrii · Pagaron publicidad: crea la campaña",
    `Un cliente pagó $${(charged / 100).toFixed(2)} de publicidad: $${(order.budgetCents / 100).toFixed(2)} para anuncios${order.meta.creditCents ? ` (incluye $${(order.meta.creditCents / 100).toFixed(2)} a favor de campañas anteriores)` : ""} y $${(order.feeCents / 100).toFixed(2)} de comisión, por ${order.days} días.\n${order.videoUrl ? "Tiene un video subido.\n" : ""}${order.flags.length ? `Avisos: ${order.flags.join(", ")}\n` : ""}Crea su campaña (pídeselo al Claude de Sevrii) y regístrala en ${root}/admin/anuncios`,
    { kind: "ad", userId: order.userId, link: "/admin/anuncios" }
  );
}

// ---------- Running it on Sevrii's Meta account ----------
function sevriiToken(): string {
  const t = process.env.SEVRII_META_TOKEN || "";
  if (!t) throw new MetaError("Sevrii's Meta account isn't set up.");
  return t;
}
const act = () => `act_${(process.env.SEVRII_META_AD_ACCOUNT_ID || "").replace(/^act_/, "")}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const SPECIAL_META: Record<string, string> = { credit: "FINANCIAL_PRODUCTS_SERVICES", financial: "FINANCIAL_PRODUCTS_SERVICES", employment: "EMPLOYMENT", housing: "HOUSING" };

async function uploadImage(token: string, imageUrl: string): Promise<string | null> {
  if (!isOurBlob(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)/i.test(res.headers.get("content-type") || "")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return null;
    const r = await graph<{ images?: Record<string, { hash?: string }> }>("POST", `${act()}/adimages`, { bytes: buf.toString("base64") }, token);
    return Object.values(r.images ?? {})[0]?.hash || null;
  } catch {
    return null;
  }
}

// The order's video on Sevrii's ad account (Meta downloads it from our Blob URL).
async function ensureMetaVideo(order: AdOrder): Promise<string> {
  if (order.meta.videoId) return order.meta.videoId;
  if (!isOurBlob(order.videoUrl)) throw new MetaError("The video isn't one of ours.");
  const v = await graph<{ id: string }>("POST", `${act()}/advideos`, { file_url: order.videoUrl, name: `Sevrii · ${order.id}` }, sevriiToken());
  order.meta = { ...order.meta, videoId: v.id };
  await sql`UPDATE ad_orders SET meta = meta || ${JSON.stringify({ videoId: v.id })}::jsonb WHERE id = ${order.id}`;
  return v.id;
}

// Waits a little for Meta to finish processing the video; "processing" if it isn't ready yet.
async function videoReady(videoId: string, token: string, waitMs: number): Promise<"ready" | "processing" | "error"> {
  const until = Date.now() + waitMs;
  for (;;) {
    const r = await graph<{ status?: { video_status?: string } }>("GET", videoId, { fields: "status" }, token).catch(() => ({ status: undefined }));
    const st = r.status?.video_status;
    if (st === "ready") return "ready";
    if (st === "error") return "error";
    if (Date.now() > until) return "processing";
    await new Promise((res) => setTimeout(res, 3000));
  }
}

async function videoThumb(videoId: string, token: string): Promise<string> {
  const r = await graph<{ data?: { uri?: string; is_preferred?: boolean }[] }>("GET", `${videoId}/thumbnails`, {}, token).catch(() => ({ data: [] as { uri?: string; is_preferred?: boolean }[] }));
  const list = r.data ?? [];
  return (list.find((t) => t.is_preferred) ?? list[0])?.uri || "";
}

// Approved by a Sevrii admin: create the campaign, ad set, creative and ad on
// Sevrii's account and turn them on. Undoes everything if a step fails.
export async function launchAdOrder(order: AdOrder, business: BusinessRow): Promise<AdOrder> {
  if (!adsReady()) throw new MetaError("Sevrii's Meta account isn't set up.");
  if (adsTestMode()) throw new MetaError("Modo prueba: este anuncio se pagó con dinero de prueba y no se publica en Facebook. Recházalo para probar el reembolso.");
  if (order.status !== "in_review") throw new MetaError("This ad isn't waiting for approval.");
  const token = sevriiToken();
  const acct = await graph<{ currency?: string; account_status?: number }>("GET", act(), { fields: "currency,account_status" }, token);
  if (Number(acct.account_status) !== 1) throw new MetaError("Sevrii's ad account isn't active.");
  if (acct.currency && acct.currency !== "USD") throw new MetaError("Sevrii's ad account must be in USD.");
  // A video ad needs the video processed on Meta first (nothing else is created until it is).
  let videoId = "";
  if (order.videoUrl) {
    videoId = await ensureMetaVideo(order);
    const st = await videoReady(videoId, token, 18_000);
    if (st === "error") throw new MetaError("Meta couldn't process the video (format or length). Ask the owner for another one.");
    if (st === "processing") throw new MetaError("Meta is still processing the video. Try again in a few minutes.");
  }

  const days = clamp(order.days, 1, MAX_DAYS);
  const special = SPECIAL_META[order.special] ? [SPECIAL_META[order.special]] : [];
  const site = business.site;
  let geo: Record<string, unknown> = { countries: ["US"] };
  if (site.reachMode === "local" && site.baseLat !== null && site.baseLon !== null) {
    const radius = clamp(Math.round(order.radiusMiles || site.reachRadius || 10), special.length ? 15 : 1, 50);
    geo = { custom_locations: [{ latitude: site.baseLat, longitude: site.baseLon, radius, distance_unit: "mile" }] };
  }
  const name = `${business.name} · ${order.id}`.slice(0, 200);
  const link = adLink(business, order.id);
  const now = Math.floor(Date.now() / 1000);
  const created: string[] = [];
  let creativeId = "";
  try {
    const c = await graph<{ id: string }>("POST", `${act()}/campaigns`, {
      name,
      objective: "OUTCOME_TRAFFIC",
      status: "PAUSED",
      special_ad_categories: special,
      special_ad_category_country: special.length ? ["US"] : undefined,
      is_adset_budget_sharing_enabled: false,
    }, token);
    created.push(c.id);
    const s = await graph<{ id: string }>("POST", `${act()}/adsets`, {
      name: `${name} · Ad set`,
      campaign_id: c.id,
      lifetime_budget: order.budgetCents,
      billing_event: "IMPRESSIONS",
      optimization_goal: "LINK_CLICKS",
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      destination_type: "WEBSITE",
      targeting: {
        geo_locations: geo,
        age_min: 18,
        age_max: 65,
        targeting_automation: { advantage_audience: 0 },
      },
      start_time: now,
      end_time: now + days * 86400,
      status: "PAUSED",
    }, token);
    const spec: Record<string, unknown> = { page_id: process.env.SEVRII_META_PAGE_ID };
    if (videoId) {
      // Video ad: Meta needs a cover image (its own frame, or a photo of the page).
      const thumb = (await videoThumb(videoId, token)) || (isOurBlob(order.imageUrl) ? order.imageUrl : "");
      spec.video_data = {
        video_id: videoId,
        image_url: thumb || undefined,
        message: order.primaryText.slice(0, 600),
        title: order.headline.slice(0, 80),
        link_description: order.description ? order.description.slice(0, 120) : undefined,
        call_to_action: { type: "LEARN_MORE", value: { link } },
      };
    } else {
      const hash = order.imageUrl ? await uploadImage(token, order.imageUrl) : null;
      const linkData: Record<string, unknown> = {
        link,
        message: order.primaryText.slice(0, 600),
        name: order.headline.slice(0, 80),
        description: order.description ? order.description.slice(0, 120) : undefined,
        call_to_action: { type: "LEARN_MORE", value: { link } },
      };
      if (hash) linkData.image_hash = hash;
      spec.link_data = linkData;
    }
    if (process.env.SEVRII_META_IG_ID) spec.instagram_user_id = process.env.SEVRII_META_IG_ID;
    const cr = await graph<{ id: string }>("POST", `${act()}/adcreatives`, { name: `${name} · Creative`, object_story_spec: spec }, token);
    creativeId = cr.id;
    const a = await graph<{ id: string }>("POST", `${act()}/ads`, { name: `${name} · Ad`, adset_id: s.id, creative: { creative_id: creativeId }, status: "PAUSED" }, token);
    // Paid and approved: turn it on, inside out.
    for (const id of [a.id, s.id, c.id]) await graph("POST", id, { status: "ACTIVE" }, token);
    const meta = { campaignId: c.id, adSetId: s.id, adId: a.id, creativeId, ...(videoId ? { videoId } : {}) };
    const rows = (await sql`
      UPDATE ad_orders SET status = 'active', meta = ${JSON.stringify(meta)}::jsonb, "launchedAt" = now(), "endsAt" = now() + make_interval(days => ${days}), note = ''
      WHERE id = ${order.id} AND status = 'in_review' RETURNING *`) as Record<string, unknown>[];
    if (rows[0]) await tellAdOwner(order, "live");
    return rows[0] ? row(rows[0]) : order;
  } catch (err) {
    for (const id of [...created, creativeId].filter(Boolean)) await graph("DELETE", id, {}, token).catch(() => {});
    throw err instanceof MetaError ? err : new MetaError("Couldn't create the ad on Meta.");
  }
}

// The owner sees what happened to their ad in their panel (Notificaciones).
async function tellAdOwner(o: AdOrder, kind: "live" | "refunded" | "stopped", extra = ""): Promise<void> {
  try {
    const { notifyUser } = await import("./notify");
    const name = o.headline ? `“${o.headline.slice(0, 80)}”` : "tu anuncio";
    const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
    const t =
      kind === "live"
        ? { title: "Tu anuncio ya está activo", body: `Sevrii aprobó ${name} y ya se muestra en Facebook e Instagram durante ${o.days} días. Mira los resultados en Marketing.`, email: true }
        : kind === "refunded"
          ? { title: "Tu anuncio no fue aprobado", body: `Sevrii no pudo publicar ${name}. Motivo: ${extra || "no cumple las reglas de publicidad"}. Te devolvimos todo tu dinero (${usd(o.budgetCents + o.feeCents)}); puede tardar de 5 a 10 días en verse en tu tarjeta.`, email: true }
          : { title: "Tu anuncio se detuvo", body: `${name} se detuvo. ${extra}`.trim(), email: true };
    await notifyUser(o.userId, { kind: "ad", key: `ad-${kind}:${o.id}`, link: "/dashboard?view=marketing", ...t });
  } catch {}
}

// Where the ad should show, in words, for whoever creates it in Ads Manager.
export function adArea(b: BusinessRow, radiusMiles: number | null): string {
  const s = b.site;
  const place = [s.baseCity || b.city || "", s.baseState].filter(Boolean).join(", ");
  if (s.reachMode === "local") return `${place || "Alrededor del negocio"} · ${radiusMiles || s.reachRadius || 10} millas`;
  if (s.reachMode === "remote") return s.reachScope === "state" && s.baseState ? `Todo ${s.baseState} (en línea)` : s.reachScope === "world" ? "EE. UU. y otros países (en línea)" : "Todo EE. UU. (en línea)";
  return place || "Todo EE. UU.";
}

// Created by hand in Sevrii's Meta Business: the ad is live from now for its days.
export async function markAdOrderLive(order: AdOrder, link: string, channel: "meta" | "google" = "meta"): Promise<AdOrder> {
  await ensure();
  if (order.status !== "in_review") throw new Error("This ad isn't waiting for approval.");
  const clean = /^https:\/\/([a-z0-9-]+\.)*(facebook|meta|fb|google)\.com\//i.test(link.trim()) ? link.trim().slice(0, 500) : "";
  const meta = { manual: true, channel, ...(clean ? { link: clean } : {}) };
  const rows = (await sql`
    UPDATE ad_orders SET status = 'active', meta = ${JSON.stringify(meta)}::jsonb, "launchedAt" = now(), "endsAt" = now() + make_interval(days => ${order.days}), note = ''
    WHERE id = ${order.id} AND status = 'in_review' RETURNING *`) as Record<string, unknown>[];
  if (!rows[0]) throw new Error("This ad isn't waiting for approval.");
  await tellAdOwner(order, "live");
  return row(rows[0]);
}

// The numbers copied from Meta Ads Manager for a campaign made by hand; the
// owner sees them in Marketing.
export async function recordAdStats(order: AdOrder, input: { spend: number; impressions: number; reach: number; clicks: number }): Promise<AdOrder> {
  await ensure();
  if (!order.meta.manual) throw new Error("This ad's numbers come from Meta automatically.");
  if (!["active", "paused", "completed", "stopped"].includes(order.status)) throw new Error("This ad isn't running.");
  const whole = (x: number) => Math.min(1e9, Math.max(0, Math.round(Number(x) || 0)));
  const spend = Math.min(order.budgetCents / 100, Math.max(0, Math.round((Number(input.spend) || 0) * 100) / 100));
  const stats = { ...order.stats, spend, impressions: whole(input.impressions), reach: whole(input.reach), clicks: whole(input.clicks), at: new Date().toISOString() };
  const ended = order.endsAt && Date.now() > Date.parse(order.endsAt);
  const status = order.status === "active" && ended ? "completed" : order.status;
  const rows = (await sql`UPDATE ad_orders SET stats = ${JSON.stringify(stats)}::jsonb, status = ${status} WHERE id = ${order.id} RETURNING *`) as Record<string, unknown>[];
  return rows[0] ? row(rows[0]) : order;
}

// Not approved (or Meta can't run it): the owner gets all their money back.
export async function refundAdOrder(order: AdOrder, note: string): Promise<AdOrder> {
  if (!["in_review", "failed"].includes(order.status)) throw new Error("Only an ad waiting for approval can be refunded here.");
  if (order.paymentIntent) {
    await stripe("POST", "refunds", { payment_intent: order.paymentIntent, "metadata[orderId]": order.id }, { idempotencyKey: `ad-refund-${order.id}` });
  }
  const rows = (await sql`
    UPDATE ad_orders SET status = 'refunded', note = ${note.slice(0, 500)}
    WHERE id = ${order.id} AND status IN ('in_review', 'failed') RETURNING *`) as Record<string, unknown>[];
  if (rows[0]) await tellAdOwner(order, "refunded", note);
  return rows[0] ? row(rows[0]) : order;
}

// Numbers from Meta (cached for 30 minutes); marks it finished once its days are over.
export async function refreshAdStats(order: AdOrder, force = false): Promise<AdOrder> {
  if (order.meta.manual && order.status === "active" && order.endsAt && Date.now() > Date.parse(order.endsAt)) {
    const rows = (await sql`UPDATE ad_orders SET status = 'completed' WHERE id = ${order.id} AND status = 'active' RETURNING *`) as Record<string, unknown>[];
    return rows[0] ? row(rows[0]) : order;
  }
  if (!order.meta.campaignId || !adsReady()) return order;
  if (!force && order.stats.at && Date.now() - Date.parse(order.stats.at) < 30 * 60 * 1000) return order;
  try {
    const token = sevriiToken();
    const r = await graph<{ data?: Record<string, unknown>[] }>("GET", `${order.meta.campaignId}/insights`, { fields: "spend,impressions,reach,clicks", date_preset: "maximum" }, token);
    const d = r.data?.[0] ?? {};
    let review: string | undefined;
    if (order.meta.adId) {
      const a = await graph<{ effective_status?: string }>("GET", order.meta.adId, { fields: "effective_status" }, token).catch(() => ({ effective_status: undefined }));
      review = a.effective_status;
    }
    const stats = {
      spend: Math.round((Number(d.spend) || 0) * 100) / 100,
      impressions: Math.round(Number(d.impressions) || 0),
      reach: Math.round(Number(d.reach) || 0),
      clicks: Math.round(Number(d.clicks) || 0),
      at: new Date().toISOString(),
      review,
    };
    const ended = order.endsAt && Date.now() > Date.parse(order.endsAt);
    const status = order.status === "active" && ended ? "completed" : order.status;
    const rows = (await sql`UPDATE ad_orders SET stats = ${JSON.stringify(stats)}::jsonb, status = ${status} WHERE id = ${order.id} RETURNING *`) as Record<string, unknown>[];
    return rows[0] ? row(rows[0]) : order;
  } catch {
    return order;
  }
}

export async function setAdOrderNote(id: string, note: string): Promise<void> {
  await ensure();
  await sql`UPDATE ad_orders SET note = ${note.slice(0, 500)} WHERE id = ${id}`;
}

// Stop a running ad early: it's paused on Meta and the owner gets back the part
// of the ad budget that wasn't spent (Sevrii's fee isn't refunded, Terms §7).
// For an ad made by hand, pause it in Meta first and pass what it spent.
export async function stopAdOrder(order: AdOrder, reason: string, spentUsd?: number): Promise<{ order: AdOrder; refundedCents: number }> {
  if (!["active", "paused"].includes(order.status) || !(order.meta.campaignId || order.meta.manual)) throw new Error("Only a running ad can be stopped.");
  let spentCents: number;
  if (order.meta.manual) {
    const spent = spentUsd ?? order.stats.spend ?? 0;
    spentCents = Math.min(order.budgetCents, Math.max(0, Math.round((Number(spent) || 0) * 100)));
  } else {
    const token = sevriiToken();
    await graph("POST", order.meta.campaignId as string, { status: "PAUSED" }, token);
    const r = await graph<{ data?: Record<string, unknown>[] }>("GET", `${order.meta.campaignId}/insights`, { fields: "spend", date_preset: "maximum" }, token).catch(() => ({ data: [] as Record<string, unknown>[] }));
    spentCents = Math.round((Number(r.data?.[0]?.spend) || 0) * 100);
  }
  const refundCents = Math.max(0, order.budgetCents - spentCents);
  if (refundCents > 0 && order.paymentIntent) {
    await stripe("POST", "refunds", { payment_intent: order.paymentIntent, amount: String(refundCents), "metadata[orderId]": order.id, "metadata[kind]": "ad_unspent" }, { idempotencyKey: `ad-stop-${order.id}` });
  }
  const note = `${reason.slice(0, 300)} · Devuelto $${(refundCents / 100).toFixed(2)} sin gastar.`;
  const rows = (await sql`
    UPDATE ad_orders SET status = 'stopped', note = ${note}, stats = stats || ${JSON.stringify({ spend: spentCents / 100, at: new Date().toISOString() })}::jsonb
    WHERE id = ${order.id} AND status IN ('active', 'paused') RETURNING *`) as Record<string, unknown>[];
  if (rows[0]) await tellAdOwner(order, "stopped", `${reason.slice(0, 300).replace(/\.?$/, ".")} Te devolvimos $${(refundCents / 100).toFixed(2)} del presupuesto que no se gastó.`);
  return { order: rows[0] ? row(rows[0]) : order, refundedCents: refundCents };
}
