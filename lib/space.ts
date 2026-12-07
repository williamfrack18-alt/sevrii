import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./auth";

// One account, two spaces that never mix (like Netflix profiles):
//  - "services": the person's businesses on Sevrii (several).
//  - "work": their one Sevrii Work profile (looking for a job).
// A project's space comes from its page kind. Opening a profile on /perfiles
// is remembered in a cookie tied to the session, so every new sign-in of
// someone with several profiles shows "¿Con qué perfil quieres entrar?" again.

export type Space = "services" | "work";
export const SPACE_COOKIE = "sevrii_space";

export const spaceOfKind = (kind: string | null | undefined): Space => (kind === "job" ? "work" : "services");

function sessionTag(token: string) {
  return createHash("sha256").update(`space:${token}`).digest("hex").slice(0, 16);
}

// The space picked in this sign-in, or null when none was picked yet.
export async function pickedSpace(): Promise<Space | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const raw = jar.get(SPACE_COOKIE)?.value || "";
  if (!token) return null;
  const [space, tag] = raw.split(":");
  if ((space !== "services" && space !== "work") || tag !== sessionTag(token)) return null;
  return space;
}

// Remembers the space for this sign-in (a route handler or server action only).
export async function rememberSpace(space: Space) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return;
  jar.set(SPACE_COOKIE, `${space}:${sessionTag(token)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}
