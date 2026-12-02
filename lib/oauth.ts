import "server-only";
import { neon } from "@neondatabase/serverless";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Sevrii as an OAuth 2.1 authorization server for its MCP connector, so an
// owner can add Sevrii to Claude (or another AI app) and work on their
// business from there. Public clients only (Dynamic Client Registration,
// RFC 7591), authorization code + PKCE S256, rotating refresh tokens. Codes
// and tokens are stored only as SHA-256 hashes.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export const ACCESS_TTL_S = 60 * 60; // 1 hour
const REFRESH_TTL_S = 60 * 24 * 60 * 60; // 60 days
const CODE_TTL_S = 10 * 60; // 10 minutes
export const MCP_SCOPE = "sevrii";

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS oauth_clients (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL DEFAULT '',
          "redirectUris" JSONB NOT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`
        CREATE TABLE IF NOT EXISTS oauth_codes (
          "codeHash" TEXT PRIMARY KEY,
          "clientId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "redirectUri" TEXT NOT NULL,
          "codeChallenge" TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT '',
          used BOOLEAN NOT NULL DEFAULT false,
          "expiresAt" TIMESTAMPTZ NOT NULL
        )`;
      await sql`
        CREATE TABLE IF NOT EXISTS oauth_tokens (
          "tokenHash" TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          "clientId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT '',
          "expiresAt" TIMESTAMPTZ NOT NULL,
          "revokedAt" TIMESTAMPTZ,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`CREATE INDEX IF NOT EXISTS oauth_tokens_user_idx ON oauth_tokens ("userId", "clientId")`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export type OAuthClient = { id: string; name: string; redirectUris: string[] };

// A redirect URI a client may register: https anywhere, or a loopback address
// (Claude Code and other desktop tools).
export function validRedirectUri(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  try {
    const u = new URL(raw);
    if (u.hash) return null;
    if (u.protocol === "https:") return u.toString();
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u.toString();
  } catch {
    // not a URL
  }
  return null;
}

// Is this redirect one the client registered? Exact match, except that the
// port of a loopback address doesn't count (RFC 8252).
export function redirectAllowed(client: OAuthClient, raw: string): boolean {
  let asked: URL;
  try {
    asked = new URL(raw);
  } catch {
    return false;
  }
  return client.redirectUris.some((r) => {
    if (r === asked.toString()) return true;
    try {
      const reg = new URL(r);
      const loop = (h: string) => h === "localhost" || h === "127.0.0.1";
      return reg.protocol === "http:" && asked.protocol === "http:" && loop(reg.hostname) && reg.hostname === asked.hostname && reg.pathname === asked.pathname && reg.search === asked.search;
    } catch {
      return false;
    }
  });
}

export async function registerClient(name: string, redirectUris: string[]): Promise<OAuthClient> {
  await ensure();
  const id = `sv_${randomBytes(16).toString("hex")}`;
  const clean = name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
  await sql`INSERT INTO oauth_clients (id, name, "redirectUris") VALUES (${id}, ${clean}, ${JSON.stringify(redirectUris)}::jsonb)`;
  return { id, name: clean, redirectUris };
}

export async function getClient(id: string): Promise<OAuthClient | null> {
  if (!id || id.length > 80) return null;
  await ensure();
  const rows = (await sql`SELECT id, name, "redirectUris" FROM oauth_clients WHERE id = ${id}`) as { id: string; name: string; redirectUris: string[] }[];
  const r = rows[0];
  return r ? { id: r.id, name: r.name, redirectUris: Array.isArray(r.redirectUris) ? r.redirectUris : [] } : null;
}

export async function createCode(input: { clientId: string; userId: string; redirectUri: string; codeChallenge: string; scope: string }): Promise<string> {
  await ensure();
  const code = secret("svc");
  await sql`
    INSERT INTO oauth_codes ("codeHash", "clientId", "userId", "redirectUri", "codeChallenge", scope, "expiresAt")
    VALUES (${hash(code)}, ${input.clientId}, ${input.userId}, ${input.redirectUri}, ${input.codeChallenge}, ${input.scope}, now() + make_interval(secs => ${CODE_TTL_S}))`;
  return code;
}

export type TokenPair = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

async function issue(clientId: string, userId: string, scope: string): Promise<TokenPair> {
  const access = secret("sva");
  const refresh = secret("svr");
  await sql`
    INSERT INTO oauth_tokens ("tokenHash", kind, "clientId", "userId", scope, "expiresAt") VALUES
      (${hash(access)}, 'access', ${clientId}, ${userId}, ${scope}, now() + make_interval(secs => ${ACCESS_TTL_S})),
      (${hash(refresh)}, 'refresh', ${clientId}, ${userId}, ${scope}, now() + make_interval(secs => ${REFRESH_TTL_S}))`;
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope };
}

// PKCE S256: base64url(sha256(verifier)) must equal the challenge.
function pkceOk(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

// authorization_code → tokens. The code works once, for the same client and
// redirect, within 10 minutes, and only with the right PKCE verifier.
export async function exchangeCode(input: { code: string; clientId: string; redirectUri: string; verifier: string }): Promise<TokenPair | null> {
  await ensure();
  const rows = (await sql`
    UPDATE oauth_codes SET used = true
    WHERE "codeHash" = ${hash(input.code)} AND used = false AND "expiresAt" > now()
    RETURNING "clientId", "userId", "redirectUri", "codeChallenge", scope`) as { clientId: string; userId: string; redirectUri: string; codeChallenge: string; scope: string }[];
  const c = rows[0];
  if (!c || c.clientId !== input.clientId || c.redirectUri !== input.redirectUri || !pkceOk(input.verifier, c.codeChallenge)) return null;
  return issue(c.clientId, c.userId, c.scope);
}

// refresh_token → new tokens; the old refresh token stops working (rotation).
export async function refreshTokens(input: { refreshToken: string; clientId: string }): Promise<TokenPair | null> {
  await ensure();
  const rows = (await sql`
    UPDATE oauth_tokens SET "revokedAt" = now()
    WHERE "tokenHash" = ${hash(input.refreshToken)} AND kind = 'refresh' AND "revokedAt" IS NULL AND "expiresAt" > now()
    RETURNING "clientId", "userId", scope`) as { clientId: string; userId: string; scope: string }[];
  const t = rows[0];
  if (!t || (input.clientId && t.clientId !== input.clientId)) return null;
  return issue(t.clientId, t.userId, t.scope);
}

// The user behind a Bearer access token (null when missing, expired or revoked).
export async function userForAccessToken(token: string): Promise<{ userId: string; clientId: string } | null> {
  if (!token || token.length > 200) return null;
  await ensure();
  const rows = (await sql`
    SELECT "userId", "clientId" FROM oauth_tokens
    WHERE "tokenHash" = ${hash(token)} AND kind = 'access' AND "revokedAt" IS NULL AND "expiresAt" > now()`) as { userId: string; clientId: string }[];
  return rows[0] ?? null;
}

// The AI apps an owner connected (for "Desconectar" in the panel).
export async function listConnections(userId: string): Promise<{ clientId: string; name: string; since: string }[]> {
  await ensure();
  const rows = (await sql`
    SELECT t."clientId", COALESCE(c.name, '') AS name, MIN(t."createdAt") AS since
    FROM oauth_tokens t LEFT JOIN oauth_clients c ON c.id = t."clientId"
    WHERE t."userId" = ${userId} AND t."revokedAt" IS NULL AND t."expiresAt" > now()
    GROUP BY t."clientId", c.name ORDER BY since DESC`) as { clientId: string; name: string; since: string }[];
  return rows.map((r) => ({ clientId: r.clientId, name: r.name, since: new Date(r.since).toISOString() }));
}

export async function revokeConnection(userId: string, clientId: string): Promise<void> {
  await ensure();
  await sql`UPDATE oauth_tokens SET "revokedAt" = now() WHERE "userId" = ${userId} AND "clientId" = ${clientId} AND "revokedAt" IS NULL`;
}

// Where this server lives, as the client reached it (sevrii.com or www).
export function originOf(req: Request): string {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || u.host;
  const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
  return `${proto}://${host}`;
}
