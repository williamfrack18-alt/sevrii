import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";

// The internal panel's notifications (/admin/avisos): every alert Sevrii sends
// its owner by email is also kept here, with the client it's about.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export type AdminEventKind = "signup" | "plan" | "cancel" | "payment" | "affiliate" | "claim" | "ad" | "review" | "system";
export type AdminEvent = { id: string; kind: AdminEventKind; title: string; body: string; link: string; userId: string | null; createdAt: string; read: boolean };

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS admin_events (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'system',
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      "userId" TEXT,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "readAt" TIMESTAMPTZ
    )`;
    await sql`CREATE INDEX IF NOT EXISTS admin_events_at_idx ON admin_events ("createdAt" DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS admin_events_user_idx ON admin_events ("userId", "createdAt" DESC)`;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

const KINDS = new Set<AdminEventKind>(["signup", "plan", "cancel", "payment", "affiliate", "claim", "ad", "review", "system"]);

export async function addAdminEvent(e: { kind?: AdminEventKind; title: string; body?: string; link?: string; userId?: string | null }): Promise<void> {
  await ensure();
  const kind = e.kind && KINDS.has(e.kind) ? e.kind : "system";
  await sql`INSERT INTO admin_events (id, kind, title, body, link, "userId")
    VALUES (${randomBytes(9).toString("base64url")}, ${kind}, ${e.title.slice(0, 200)}, ${(e.body || "").slice(0, 2000)}, ${(e.link || "").slice(0, 300)}, ${e.userId || null})`;
}

function row(r: Record<string, unknown>): AdminEvent {
  return {
    id: String(r.id),
    kind: (KINDS.has(r.kind as AdminEventKind) ? r.kind : "system") as AdminEventKind,
    title: String(r.title || ""),
    body: String(r.body || ""),
    link: String(r.link || ""),
    userId: r.userId ? String(r.userId) : null,
    createdAt: new Date(r.createdAt as string).toISOString(),
    read: Boolean(r.readAt),
  };
}

export async function listAdminEvents(opts: { limit?: number; userId?: string; kind?: AdminEventKind } = {}): Promise<AdminEvent[]> {
  try {
    await ensure();
    const limit = Math.min(500, opts.limit ?? 100);
    const rows = (opts.userId
      ? await sql`SELECT * FROM admin_events WHERE "userId" = ${opts.userId} ORDER BY "createdAt" DESC LIMIT ${limit}`
      : opts.kind
        ? await sql`SELECT * FROM admin_events WHERE kind = ${opts.kind} ORDER BY "createdAt" DESC LIMIT ${limit}`
        : await sql`SELECT * FROM admin_events ORDER BY "createdAt" DESC LIMIT ${limit}`) as Record<string, unknown>[];
    return rows.map(row);
  } catch (err) {
    console.error("[admin-events] list", (err as Error)?.message);
    return [];
  }
}

export async function unreadAdminEvents(): Promise<number> {
  try {
    await ensure();
    const rows = (await sql`SELECT COUNT(*)::int AS n FROM admin_events WHERE "readAt" IS NULL`) as { n: number }[];
    return Number(rows[0]?.n) || 0;
  } catch {
    return 0;
  }
}

export async function markAdminEventsRead(): Promise<void> {
  try {
    await ensure();
    await sql`UPDATE admin_events SET "readAt" = now() WHERE "readAt" IS NULL`;
  } catch (err) {
    console.error("[admin-events] mark read", (err as Error)?.message);
  }
}
