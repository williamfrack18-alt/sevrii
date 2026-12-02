import { NextResponse } from "next/server";
import { NEXT_COOKIE, safeNext } from "@/lib/buyIntent";

// Not signed in on the "connect Claude to Sevrii" page: remember that page,
// then log in (email or Google) and come back to it.
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get("next"));
  const res = NextResponse.redirect(new URL(url.searchParams.get("signup") === "1" ? "/signup" : "/login", url.origin), 303);
  if (next) res.cookies.set(NEXT_COOKIE, next, { path: "/", maxAge: 30 * 60, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  return res;
}
