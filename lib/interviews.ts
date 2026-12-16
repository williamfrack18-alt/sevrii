import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";

// Video interviews on Sevrii Work: a company that writes to a job profile asks
// for a video interview (a day and time, or right now), the person accepts or
// proposes another time, and both meet in a room inside Sevrii. The video runs
// on Daily (daily.co, key DAILY_API_KEY); Sevrii keeps the room private and
// gives each side its own token.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export type InterviewStatus = "proposed" | "accepted" | "declined" | "canceled";
export type InterviewSide = "employer" | "candidate";
export type Interview = {
  id: string;
  businessId: string;
  conversationId: string;
  status: InterviewStatus;
  startsAt: string | null; // null = right now
  proposedBy: InterviewSide;
  visitorKey: string;
  acceptedAt: string | null;
  createdAt: string;
};

// The room opens 10 minutes before and stays open 3 hours.
export const EARLY_MS = 10 * 60 * 1000;
export const ROOM_MS = 3 * 60 * 60 * 1000;
// A "right now" invitation that nobody accepts expires after 2 hours.
const NOW_EXPIRES_MS = 2 * 60 * 60 * 1000;

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS interviews (
      id TEXT PRIMARY KEY,
      "businessId" TEXT NOT NULL,
      "conversationId" TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'proposed',
      "startsAt" TIMESTAMPTZ,
      "proposedBy" TEXT NOT NULL DEFAULT 'employer',
      "visitorKey" TEXT NOT NULL,
      "acceptedAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS interviews_conv_idx ON interviews ("conversationId", "createdAt" DESC)`;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

function row(r: Record<string, unknown>): Interview {
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    id: String(r.id),
    businessId: String(r.businessId),
    conversationId: String(r.conversationId),
    status: String(r.status) as InterviewStatus,
    startsAt: iso(r.startsAt),
    proposedBy: r.proposedBy === "candidate" ? "candidate" : "employer",
    visitorKey: String(r.visitorKey),
    acceptedAt: iso(r.acceptedAt),
    createdAt: iso(r.createdAt) as string,
  };
}

export async function getInterview(id: string): Promise<Interview | null> {
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
  await ensure();
  const rows = (await sql`SELECT * FROM interviews WHERE id = ${id}`) as Record<string, unknown>[];
  return rows[0] ? row(rows[0]) : null;
}

// A new invitation replaces any earlier one still open in the same chat.
export async function createInterview(i: { businessId: string; conversationId: string; startsAt: string | null; by: InterviewSide }): Promise<Interview> {
  await ensure();
  await sql`UPDATE interviews SET status = 'canceled', "updatedAt" = now() WHERE "conversationId" = ${i.conversationId} AND status IN ('proposed', 'accepted')`;
  const rows = (await sql`INSERT INTO interviews (id, "businessId", "conversationId", "startsAt", "proposedBy", "visitorKey")
    VALUES (${randomBytes(9).toString("base64url")}, ${i.businessId}, ${i.conversationId}, ${i.startsAt}, ${i.by}, ${randomBytes(18).toString("base64url")})
    RETURNING *`) as Record<string, unknown>[];
  return row(rows[0]);
}

// The owner's list (Store → Videollamadas): newest first, with who it's with.
export async function listInterviews(businessId: string, limit = 80): Promise<(Interview & { name: string; email: string })[]> {
  await ensure();
  const rows = (await sql`SELECT i.*, c.name AS "convName", c.email AS "convEmail" FROM interviews i
    LEFT JOIN conversations c ON c.id = i."conversationId"
    WHERE i."businessId" = ${businessId}
    ORDER BY i."createdAt" DESC LIMIT ${limit}`) as Record<string, unknown>[];
  return rows.map((r) => ({ ...row(r), name: String(r.convName || ""), email: String(r.convEmail || "") }));
}

// The other side answers: accept, propose another time, or (either side) cancel.
export async function answerInterview(
  iv: Interview,
  by: InterviewSide,
  act: "accept" | "propose" | "cancel",
  startsAt: string | null = null
): Promise<Interview | null> {
  await ensure();
  const live = effectiveStatus(iv);
  let rows: Record<string, unknown>[] = [];
  if (act === "accept") {
    if (live !== "proposed" || iv.proposedBy === by) return null;
    rows = (await sql`UPDATE interviews SET status = 'accepted', "acceptedAt" = now(), "updatedAt" = now()
      WHERE id = ${iv.id} AND status = 'proposed' RETURNING *`) as Record<string, unknown>[];
  } else if (act === "propose") {
    if (live !== "proposed" && live !== "accepted") return null;
    rows = (await sql`UPDATE interviews SET status = 'proposed', "startsAt" = ${startsAt}, "proposedBy" = ${by}, "acceptedAt" = NULL, "updatedAt" = now(), "createdAt" = now()
      WHERE id = ${iv.id} AND status IN ('proposed', 'accepted') RETURNING *`) as Record<string, unknown>[];
  } else {
    if (live !== "proposed" && live !== "accepted") return null;
    rows = (await sql`UPDATE interviews SET status = ${iv.proposedBy === by || live === "accepted" ? "canceled" : "declined"}, "updatedAt" = now()
      WHERE id = ${iv.id} AND status IN ('proposed', 'accepted') RETURNING *`) as Record<string, unknown>[];
  }
  return rows[0] ? row(rows[0]) : null;
}

// When the room is open: from 10 minutes before until 3 hours after the start
// ("right now" interviews: from when they're accepted).
export function roomWindow(iv: Interview): { opens: number; closes: number } {
  const start = iv.startsAt ? Date.parse(iv.startsAt) : iv.acceptedAt ? Date.parse(iv.acceptedAt) : Date.now();
  return { opens: start - EARLY_MS, closes: start + ROOM_MS };
}

// "expired": a time that already passed without being accepted, or a room whose 3 hours are over.
export function effectiveStatus(iv: Interview): InterviewStatus | "expired" | "over" {
  if (iv.status === "proposed") {
    if (iv.startsAt ? Date.parse(iv.startsAt) + 30 * 60 * 1000 < Date.now() : Date.parse(iv.createdAt) + NOW_EXPIRES_MS < Date.now()) return "expired";
  }
  if (iv.status === "accepted" && roomWindow(iv).closes < Date.now()) return "over";
  return iv.status;
}

// ---------- Daily (the video) ----------
export function dailyReady(): boolean {
  return Boolean(process.env.DAILY_API_KEY);
}

const DAILY_API = (process.env.DAILY_API_URL || "https://api.daily.co/v1").replace(/\/$/, "");

async function daily<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(`${DAILY_API}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.DAILY_API_KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

const roomName = (iv: Interview) => `sevrii-${iv.id.toLowerCase().replace(/[^a-z0-9-]/g, "x")}`;

// A private room for this interview (made the first time someone enters).
export async function interviewRoomUrl(iv: Interview, lang: "es" | "en"): Promise<string> {
  const name = roomName(iv);
  const exp = Math.floor(roomWindow(iv).closes / 1000);
  const made = await daily<{ url?: string; error?: string; info?: string }>("POST", "rooms", {
    name,
    privacy: "private",
    properties: { exp, eject_at_room_exp: true, max_participants: 6, enable_prejoin_ui: true, enable_chat: true, enable_screenshare: true, enable_knocking: false, lang },
  });
  if (made.ok && made.data.url) return made.data.url;
  const got = await daily<{ url?: string }>("GET", `rooms/${name}`);
  if (got.ok && got.data.url) return got.data.url;
  throw new Error(`Daily room: ${made.status} ${made.data.info || made.data.error || ""}`.trim());
}

// Each person enters with their own token (their name on screen; the person
// being interviewed doesn't need an account at Daily).
export async function interviewToken(iv: Interview, userName: string, isOwner: boolean): Promise<string> {
  const r = await daily<{ token?: string }>("POST", "meeting-tokens", {
    properties: { room_name: roomName(iv), user_name: userName.slice(0, 60), is_owner: isOwner, exp: Math.floor(roomWindow(iv).closes / 1000) },
  });
  if (!r.ok || !r.data.token) throw new Error(`Daily token: ${r.status}`);
  return r.data.token;
}

// The token marking an interview card inside a chat message.
export const INTERVIEW_TOKEN = /\s*\[\[iv:([A-Za-z0-9_-]{6,40})\]\]\s*$/;
