import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { stripe } from "./payments";

// Every payment on Sevrii goes through Sevrii (5% all included). This file:
// - spots a chat message that tries to take the payment outside (Zelle, Cash
//   App, cash, "pay me directly"…),
// - keeps those signals and customers' reports for Sevrii's internal panel,
// - the Sevrii Guarantee: a customer who paid on Sevrii opens a claim and
//   Sevrii can refund them from the business's Stripe account,
// - suspending an account (pages offline, no payments, no panel).
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS offplatform_flags (
          id TEXT PRIMARY KEY,
          "businessId" TEXT NOT NULL,
          "conversationId" TEXT,
          source TEXT NOT NULL,
          term TEXT NOT NULL DEFAULT '',
          snippet TEXT NOT NULL DEFAULT '',
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`CREATE INDEX IF NOT EXISTS offplatform_flags_biz_idx ON offplatform_flags ("businessId", "createdAt")`;
      await sql`
        CREATE TABLE IF NOT EXISTS purchase_claims (
          id TEXT PRIMARY KEY,
          "sessionId" TEXT NOT NULL,
          "customerId" TEXT NOT NULL,
          "businessId" TEXT NOT NULL,
          reason TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open',
          "refundId" TEXT,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "closedAt" TIMESTAMPTZ
        )`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS purchase_claims_open_idx ON purchase_claims ("sessionId") WHERE status = 'open'`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const newId = () => randomBytes(10).toString("hex");

// ---------- Spotting a payment outside Sevrii ----------
// Payment apps are a clear sign; "cash", "transfer"… only next to paying words.
const APPS = /\b(zelle|venmo|cash\s?app|cashapp|paypal|apple\s?cash|western\s?union|moneygram|remitly|binance|usdt|bizum|nequi|daviplata|yape|plin|sinpe|pago\s?m[oó]vil|chime)\b|\$[a-z][a-z0-9_]{2,19}\b/i;
const CASH = /\b(efectivo|cash|en\s+mano|transferencia|transferir|wire|cheque)\b/i;
const BANK = /\b(cuenta\s+bancaria|bank\s+account|routing\s+number|n[uú]mero\s+de\s+cuenta|account\s+number)\b/i;
const NEGATION = /\b(no|sin|nunca|never|not|don'?t|solo\s+(?:con\s+)?(?:el\s+)?link|only\s+(?:with\s+)?(?:the\s+)?link)\b/i;
const PAYWORD = /\b(pag|pay|cobr|charge|send|env[ií]a|manda|transf)/i;
const DIRECT = /\b(fuera\s+de\s+(?:sevrii|la\s+(?:p[aá]gina|plataforma|app))|sin\s+(?:sevrii|la\s+(?:p[aá]gina|plataforma))|outside\s+(?:of\s+)?(?:sevrii|the\s+(?:app|platform|page))|p[aá]game\s+(?:directo|directamente|a\s+m[ií])|pay\s+me\s+direct(?:ly)?|sin\s+comisi[oó]n)\b/i;

// "app" and "direct" are clear: the owner's message isn't sent. "cash" too,
// unless it's said as a no ("no cash, pay with the link").
export type OffPlatformHit = { term: string; kind: "app" | "cash" | "direct" };
export const blocks = (h: OffPlatformHit | null, text: string) => Boolean(h && (h.kind !== "cash" || !NEGATION.test(text)));

export function detectOffPlatform(text: string): OffPlatformHit | null {
  const t = String(text || "").slice(0, 4000);
  // Sevrii's own payment links are the right way.
  const clean = t.replace(/https?:\/\/(?:www\.)?sevrii\.com\/\S*/gi, " ");
  const app = APPS.exec(clean);
  if (app) return { term: app[0].toLowerCase(), kind: "app" };
  const direct = DIRECT.exec(clean) || BANK.exec(clean);
  if (direct) return { term: direct[0].toLowerCase(), kind: "direct" };
  const cash = CASH.exec(clean);
  if (cash && PAYWORD.test(clean)) return { term: cash[0].toLowerCase(), kind: "cash" };
  return null;
}

export type FlagSource = "owner" | "owner_claude" | "customer" | "report";

export async function recordFlag(f: { businessId: string; conversationId?: string | null; source: FlagSource; term: string; snippet: string }): Promise<void> {
  await ensure();
  await sql`
    INSERT INTO offplatform_flags (id, "businessId", "conversationId", source, term, snippet)
    VALUES (${newId()}, ${f.businessId}, ${f.conversationId ?? null}, ${f.source}, ${f.term.slice(0, 60)}, ${f.snippet.slice(0, 400)})`;
}

// ---------- Sevrii Guarantee ----------
export const CLAIM_DAYS = 30;
export const CLAIM_REASONS = ["not_done", "different", "no_show", "other"] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];
export type ClaimRow = { id: string; sessionId: string; customerId: string; businessId: string; reason: string; details: string; status: string; createdAt: string; closedAt: string | null };

export async function claimsForCustomer(customerId: string): Promise<ClaimRow[]> {
  await ensure();
  return (await sql`SELECT * FROM purchase_claims WHERE "customerId" = ${customerId} ORDER BY "createdAt" DESC LIMIT 100`) as ClaimRow[];
}

export async function openClaim(c: { sessionId: string; customerId: string; reason: ClaimReason; details: string }): Promise<{ ok: true; businessId: string; title: string; amountCents: number } | { ok: false; error: "not_yours" | "late" | "open" }> {
  await ensure();
  const rows = (await sql`SELECT "businessId", title, "amountCents", "createdAt" FROM purchases WHERE "sessionId" = ${c.sessionId} AND "customerId" = ${c.customerId}`) as { businessId: string; title: string; amountCents: number; createdAt: string }[];
  const p = rows[0];
  if (!p) return { ok: false, error: "not_yours" };
  if (Date.now() - new Date(p.createdAt).getTime() > CLAIM_DAYS * 86400000) return { ok: false, error: "late" };
  try {
    await sql`
      INSERT INTO purchase_claims (id, "sessionId", "customerId", "businessId", reason, details)
      VALUES (${newId()}, ${c.sessionId}, ${c.customerId}, ${p.businessId}, ${c.reason}, ${c.details.slice(0, 2000)})`;
  } catch {
    return { ok: false, error: "open" };
  }
  return { ok: true, businessId: p.businessId, title: p.title, amountCents: Number(p.amountCents) };
}

// Sevrii refunds the customer from the business's Stripe account (direct
// charge), Sevrii's fee included. Stripe's own processing fee isn't returned.
export async function refundClaim(claimId: string): Promise<{ ok: boolean; error?: string }> {
  await ensure();
  const rows = (await sql`
    SELECT c.id, c."sessionId", c.status, b."stripeAccountId" AS account
    FROM purchase_claims c JOIN businesses b ON b.id = c."businessId" WHERE c.id = ${claimId}`) as { id: string; sessionId: string; status: string; account: string | null }[];
  const c = rows[0];
  if (!c || c.status !== "open") return { ok: false, error: "Este reclamo ya no está abierto." };
  if (!c.account) return { ok: false, error: "El negocio no tiene cuenta de Stripe." };
  try {
    const s = await stripe<{ payment_intent?: string | null }>("GET", `checkout/sessions/${encodeURIComponent(c.sessionId)}`, {}, { account: c.account });
    if (!s.payment_intent) return { ok: false, error: "Stripe no encontró el pago." };
    const r = await stripe<{ id: string }>("POST", "refunds", { payment_intent: s.payment_intent, refund_application_fee: "true", "metadata[sevriiClaim]": c.id }, { account: c.account, idempotencyKey: `claim-refund-${c.id}` });
    await sql`UPDATE purchase_claims SET status = 'refunded', "refundId" = ${r.id}, "closedAt" = now() WHERE id = ${c.id}`;
    return { ok: true };
  } catch (err) {
    console.error("[claims] refund failed", (err as Error)?.message);
    return { ok: false, error: (err as Error)?.message?.slice(0, 200) || "Stripe no pudo hacer el reembolso." };
  }
}

// A business with a claim still under review can't be deleted.
export async function hasOpenClaim(businessId: string): Promise<boolean> {
  await ensure();
  const rows = (await sql`SELECT 1 FROM purchase_claims WHERE "businessId" = ${businessId} AND status = 'open' LIMIT 1`) as unknown[];
  return rows.length > 0;
}

// Who to tell about a claim (the business owner) and what it was about.
export async function claimOwnerInfo(claimId: string): Promise<{ userId: string; title: string; amountCents: number; status: string } | null> {
  await ensure();
  const rows = (await sql`
    SELECT b."userId", c.status, p.title, p."amountCents"
    FROM purchase_claims c JOIN businesses b ON b.id = c."businessId" LEFT JOIN purchases p ON p."sessionId" = c."sessionId"
    WHERE c.id = ${claimId}`) as { userId: string; status: string; title: string | null; amountCents: number | null }[];
  const r = rows[0];
  return r ? { userId: r.userId, status: r.status, title: r.title || "", amountCents: Number(r.amountCents) || 0 } : null;
}

export async function closeClaim(claimId: string): Promise<void> {
  await ensure();
  await sql`UPDATE purchase_claims SET status = 'closed', "closedAt" = now() WHERE id = ${claimId} AND status = 'open'`;
}

// ---------- Suspension ----------
export async function suspendUser(userId: string, reason: string): Promise<void> {
  await sql`UPDATE users SET "suspendedAt" = now(), "suspendReason" = ${reason.slice(0, 300)} WHERE id = ${userId}`;
}

export async function reactivateUser(userId: string): Promise<void> {
  await sql`UPDATE users SET "suspendedAt" = NULL, "suspendReason" = NULL WHERE id = ${userId}`;
}

// ---------- Sevrii's internal panel ----------
export type FlaggedBusiness = {
  businessId: string;
  name: string;
  slug: string;
  userId: string;
  email: string;
  suspendedAt: string | null;
  owner: number;
  customer: number;
  reports: number;
  chats: number;
  purchases: number;
  last: string;
  snippets: { source: string; term: string; snippet: string; at: string }[];
};

export async function flaggedBusinesses(): Promise<FlaggedBusiness[]> {
  await ensure();
  const rows = (await sql`
    SELECT f."businessId", b.name, b.slug, b."userId", u.email, u."suspendedAt",
      COUNT(*) FILTER (WHERE f.source IN ('owner', 'owner_claude'))::int AS owner,
      COUNT(*) FILTER (WHERE f.source = 'customer')::int AS customer,
      COUNT(*) FILTER (WHERE f.source = 'report')::int AS reports,
      MAX(f."createdAt") AS last,
      (SELECT COUNT(*)::int FROM conversations c WHERE c."businessId" = f."businessId") AS chats,
      (SELECT COUNT(*)::int FROM purchases p WHERE p."businessId" = f."businessId") AS purchases,
      (SELECT COALESCE(json_agg(x ORDER BY x.at DESC), '[]'::json) FROM (
        SELECT source, term, snippet, "createdAt" AS at FROM offplatform_flags g WHERE g."businessId" = f."businessId" ORDER BY "createdAt" DESC LIMIT 6
      ) x) AS snippets
    FROM offplatform_flags f
    JOIN businesses b ON b.id = f."businessId"
    JOIN users u ON u.id = b."userId"
    GROUP BY f."businessId", b.name, b.slug, b."userId", u.email, u."suspendedAt"
    ORDER BY COUNT(*) FILTER (WHERE f.source IN ('owner', 'owner_claude', 'report')) DESC, MAX(f."createdAt") DESC
    LIMIT 100`.catch(() => [])) as (Omit<FlaggedBusiness, "snippets" | "last"> & { last: string; snippets: unknown })[];
  return rows.map((r) => ({
    ...r,
    last: new Date(r.last).toISOString(),
    snippets: (Array.isArray(r.snippets) ? r.snippets : typeof r.snippets === "string" ? JSON.parse(r.snippets) : []) as FlaggedBusiness["snippets"],
  }));
}

export type AdminClaim = ClaimRow & { title: string; amountCents: number; businessName: string; slug: string; customerName: string; customerEmail: string; ownerEmail: string };

export async function adminClaims(): Promise<AdminClaim[]> {
  await ensure();
  return (await sql`
    SELECT c.*, p.title, p."amountCents", b.name AS "businessName", b.slug, cu.name AS "customerName", cu.email AS "customerEmail", u.email AS "ownerEmail"
    FROM purchase_claims c
    JOIN purchases p ON p."sessionId" = c."sessionId"
    JOIN businesses b ON b.id = c."businessId"
    JOIN users u ON u.id = b."userId"
    LEFT JOIN customers cu ON cu.id = c."customerId"
    ORDER BY (c.status = 'open') DESC, c."createdAt" DESC
    LIMIT 100`.catch(() => [])) as AdminClaim[];
}

export async function suspendedAccounts(): Promise<{ id: string; email: string; suspendedAt: string; suspendReason: string | null }[]> {
  return (await sql`SELECT id, email, "suspendedAt", "suspendReason" FROM users WHERE "suspendedAt" IS NOT NULL ORDER BY "suspendedAt" DESC LIMIT 100`.catch(() => [])) as { id: string; email: string; suspendedAt: string; suspendReason: string | null }[];
}
