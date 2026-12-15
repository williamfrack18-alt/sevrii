import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";

// Notifications for each Sevrii client (the business owner), shown in their
// panel (Notificaciones, with the bell): messages from Sevrii's team and
// automatic notices (claims, refunds, payments, plan, ads).

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export type NoticeKind = "message" | "claim" | "refund" | "payment" | "plan" | "ad" | "review" | "account" | "interview";
export type UserNotice = { id: string; kind: NoticeKind; title: string; body: string; link: string; fromSevrii: boolean; createdAt: string; read: boolean };

const KINDS = new Set<NoticeKind>(["message", "claim", "refund", "payment", "plan", "ad", "review", "account", "interview"]);

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS user_notices (
      id TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'account',
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      "fromSevrii" BOOLEAN NOT NULL DEFAULT false,
      key TEXT UNIQUE,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "readAt" TIMESTAMPTZ
    )`;
    await sql`CREATE INDEX IF NOT EXISTS user_notices_user_idx ON user_notices ("userId", "createdAt" DESC)`;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

// Best-effort: never throws. `key` keeps a notice from repeating (webhook retries).
export async function addUserNotice(
  userId: string | null | undefined,
  n: { kind: NoticeKind; title: string; body?: string; link?: string; fromSevrii?: boolean; key?: string }
): Promise<boolean> {
  if (!userId) return false;
  try {
    await ensure();
    const rows = (await sql`INSERT INTO user_notices (id, "userId", kind, title, body, link, "fromSevrii", key)
      VALUES (${randomBytes(9).toString("base64url")}, ${userId}, ${KINDS.has(n.kind) ? n.kind : "account"}, ${n.title.slice(0, 200)},
        ${(n.body || "").slice(0, 4000)}, ${(n.link || "").slice(0, 300)}, ${Boolean(n.fromSevrii)}, ${n.key ? n.key.slice(0, 200) : null})
      ON CONFLICT (key) DO NOTHING RETURNING id`) as unknown[];
    return rows.length > 0;
  } catch (err) {
    console.error("[notices] add", (err as Error)?.message);
    return false;
  }
}

function row(r: Record<string, unknown>): UserNotice {
  return {
    id: String(r.id),
    kind: (KINDS.has(r.kind as NoticeKind) ? r.kind : "account") as NoticeKind,
    title: String(r.title || ""),
    body: String(r.body || ""),
    link: String(r.link || ""),
    fromSevrii: Boolean(r.fromSevrii),
    createdAt: new Date(r.createdAt as string).toISOString(),
    read: Boolean(r.readAt),
  };
}

export async function listUserNotices(userId: string, limit = 100): Promise<UserNotice[]> {
  try {
    await ensure();
    const rows = (await sql`SELECT * FROM user_notices WHERE "userId" = ${userId} ORDER BY "createdAt" DESC LIMIT ${Math.min(300, limit)}`) as Record<string, unknown>[];
    return rows.map(row);
  } catch (err) {
    console.error("[notices] list", (err as Error)?.message);
    return [];
  }
}

export async function unreadUserNotices(userId: string): Promise<number> {
  try {
    await ensure();
    const rows = (await sql`SELECT COUNT(*)::int AS n FROM user_notices WHERE "userId" = ${userId} AND "readAt" IS NULL`) as { n: number }[];
    return Number(rows[0]?.n) || 0;
  } catch {
    return 0;
  }
}

export async function markUserNoticesRead(userId: string): Promise<void> {
  try {
    await ensure();
    await sql`UPDATE user_notices SET "readAt" = now() WHERE "userId" = ${userId} AND "readAt" IS NULL`;
  } catch (err) {
    console.error("[notices] mark read", (err as Error)?.message);
  }
}
