import "server-only";
import { createHash, randomInt } from "node:crypto";
import { neon } from "@neondatabase/serverless";

// The customer's side of Sevrii (the person who hires a service):
// - signing in with a 6-digit code sent to their email (no password),
// - the cart: tapping "Pagar" on a service puts it there, and it stays until
//   they pay it or remove it,
// - their profile: what's in the cart and what they bought, on every business.
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS customer_codes (
          email TEXT PRIMARY KEY,
          "codeHash" TEXT NOT NULL,
          "expiresAt" TIMESTAMPTZ NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0
        )`;
      await sql`
        CREATE TABLE IF NOT EXISTS customer_cart (
          "customerId" TEXT NOT NULL,
          "linkId" TEXT NOT NULL,
          "businessId" TEXT NOT NULL,
          "addedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY ("customerId", "linkId")
        )`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const codeHash = (email: string, code: string) => createHash("sha256").update(`${email}:${code}`).digest("hex");

// A new code for this email (the previous one stops working).
export async function newSignInCode(email: string): Promise<string> {
  await ensure();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expires = new Date(Date.now() + CODE_MINUTES * 60 * 1000);
  await sql`
    INSERT INTO customer_codes (email, "codeHash", "expiresAt", attempts) VALUES (${email}, ${codeHash(email, code)}, ${expires}, 0)
    ON CONFLICT (email) DO UPDATE SET "codeHash" = EXCLUDED."codeHash", "expiresAt" = EXCLUDED."expiresAt", attempts = 0`;
  return code;
}

// Right code, in time, within the attempts: used up (one sign-in per code).
export async function checkSignInCode(email: string, code: string): Promise<"ok" | "wrong" | "expired"> {
  await ensure();
  const rows = (await sql`SELECT "codeHash", "expiresAt", attempts FROM customer_codes WHERE email = ${email}`) as { codeHash: string; expiresAt: string; attempts: number }[];
  const r = rows[0];
  if (!r || new Date(r.expiresAt).getTime() < Date.now() || r.attempts >= MAX_ATTEMPTS) return "expired";
  if (r.codeHash !== codeHash(email, code)) {
    await sql`UPDATE customer_codes SET attempts = attempts + 1 WHERE email = ${email}`;
    return r.attempts + 1 >= MAX_ATTEMPTS ? "expired" : "wrong";
  }
  await sql`DELETE FROM customer_codes WHERE email = ${email}`;
  return "ok";
}

export async function addToCart(customerId: string, linkId: string, businessId: string): Promise<void> {
  await ensure();
  await sql`
    INSERT INTO customer_cart ("customerId", "linkId", "businessId") VALUES (${customerId}, ${linkId}, ${businessId})
    ON CONFLICT ("customerId", "linkId") DO NOTHING`;
}

export async function removeFromCart(customerId: string, linkId: string): Promise<void> {
  await ensure();
  await sql`DELETE FROM customer_cart WHERE "customerId" = ${customerId} AND "linkId" = ${linkId}`;
}

export async function cartCount(customerId: string): Promise<number> {
  await ensure();
  const rows = (await sql`
    SELECT COUNT(*)::int AS n FROM customer_cart c JOIN payment_links l ON l.id = c."linkId"
    WHERE c."customerId" = ${customerId} AND l.active = true`) as { n: number }[];
  return rows[0]?.n ?? 0;
}

export type CartItem = { linkId: string; title: string; amountCents: number; addedAt: string; business: ProfileBusiness };
export type Purchase = { id: string; title: string; amountCents: number; at: string; business: ProfileBusiness };
export type ProfileBusiness = { id: string; name: string; slug: string; logoUrl: string; accent: string };

type Row = { id: string; title: string; amountCents: number; at: string; bid: string; bname: string; slug: string; site: { logoUrl?: string } | null; accent: string };
const biz = (r: Row): ProfileBusiness => ({ id: r.bid, name: r.bname, slug: r.slug, logoUrl: String(r.site?.logoUrl || ""), accent: r.accent });

export async function customerProfile(customerId: string): Promise<{ cart: CartItem[]; purchases: Purchase[] }> {
  await ensure();
  const [cartRows, buyRows] = await Promise.all([
    sql`
      SELECT c."linkId" AS id, l.title, l."amountCents", c."addedAt" AS at, b.id AS bid, b.name AS bname, b.slug, b.site, b."accentColor" AS accent
      FROM customer_cart c
      JOIN payment_links l ON l.id = c."linkId"
      JOIN businesses b ON b.id = c."businessId"
      WHERE c."customerId" = ${customerId} AND l.active = true
      ORDER BY c."addedAt" DESC LIMIT 50`,
    sql`
      SELECT p."sessionId" AS id, p.title, p."amountCents", p."createdAt" AS at, b.id AS bid, b.name AS bname, b.slug, b.site, b."accentColor" AS accent
      FROM purchases p JOIN businesses b ON b.id = p."businessId"
      WHERE p."customerId" = ${customerId}
      ORDER BY p."createdAt" DESC LIMIT 100`.catch(() => []),
  ]);
  return {
    cart: (cartRows as Row[]).map((r) => ({ linkId: r.id, title: r.title, amountCents: Number(r.amountCents), addedAt: new Date(r.at).toISOString(), business: biz(r) })),
    purchases: (buyRows as Row[]).map((r) => ({ id: r.id, title: r.title, amountCents: Number(r.amountCents), at: new Date(r.at).toISOString(), business: biz(r) })),
  };
}

export async function setCustomerName(customerId: string, name: string): Promise<void> {
  await sql`UPDATE customers SET name = ${name} WHERE id = ${customerId}`;
}

// "Cerrar sesión": this device's session stops working on the server too.
export async function endCustomerSession(tokenHash: string): Promise<void> {
  await sql`DELETE FROM customer_sessions WHERE "tokenHash" = ${tokenHash}`;
}

// The customer's chats with businesses (the ones they wrote with this email)
// and their video calls in those chats.
export type CustomerChat = { id: string; lastMessage: string; at: string; business: ProfileBusiness };
export type CustomerCall = { id: string; status: string; startsAt: string | null; joinUrl: string | null; opensAt: number; mine: boolean; business: ProfileBusiness };

export async function customerChats(email: string): Promise<CustomerChat[]> {
  const rows = (await sql`
    SELECT c.id, c."lastMessage", c."lastMessageAt" AS at, b.id AS bid, b.name AS bname, b.slug, b.site, b."accentColor" AS accent
    FROM conversations c JOIN businesses b ON b.id = c."businessId"
    WHERE lower(c.email) = lower(${email})
    ORDER BY c."lastMessageAt" DESC LIMIT 40`.catch(() => [])) as (Row & { lastMessage: string })[];
  // One line per business: its latest chat.
  const seen = new Set<string>();
  return rows
    .filter((r) => (seen.has(r.bid) ? false : (seen.add(r.bid), true)))
    .map((r) => ({ id: r.id, lastMessage: String(r.lastMessage || "").replace(/\s*\[\[[^\]]+\]\]\s*$/, ""), at: new Date(r.at).toISOString(), business: biz(r) }));
}

export async function customerCalls(email: string): Promise<CustomerCall[]> {
  const { effectiveStatus, roomWindow } = await import("@/lib/interviews");
  const rows = (await sql`
    SELECT i.*, b.id AS bid, b.name AS bname, b.slug, b.site, b."accentColor" AS accent
    FROM interviews i JOIN conversations c ON c.id = i."conversationId" JOIN businesses b ON b.id = i."businessId"
    WHERE lower(c.email) = lower(${email})
    ORDER BY i."createdAt" DESC LIMIT 30`.catch(() => [])) as (Row & Record<string, unknown>)[];
  return rows.map((r) => {
    const iv = {
      id: String(r.id),
      businessId: String(r.businessId),
      conversationId: String(r.conversationId),
      status: String(r.status) as "proposed" | "accepted" | "declined" | "canceled",
      startsAt: r.startsAt ? new Date(r.startsAt as string).toISOString() : null,
      proposedBy: (r.proposedBy === "candidate" ? "candidate" : "employer") as "candidate" | "employer",
      visitorKey: String(r.visitorKey),
      acceptedAt: r.acceptedAt ? new Date(r.acceptedAt as string).toISOString() : null,
      createdAt: new Date(r.createdAt as string).toISOString(),
    };
    const status = effectiveStatus(iv);
    return {
      id: iv.id,
      status,
      startsAt: iv.startsAt,
      joinUrl: status === "accepted" ? `/entrevista/${iv.id}?k=${iv.visitorKey}` : null,
      opensAt: roomWindow(iv).opens,
      mine: iv.proposedBy === "employer",
      business: biz(r),
    };
  });
}
