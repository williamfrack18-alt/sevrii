import { cookies } from "next/headers";
import { afterAuthPath, BUY_COOKIE, NEXT_COOKIE } from "@/lib/buyIntent";
import { NextResponse, after } from "next/server";
import { getLang } from "@/lib/lang";
import { alertOwner, sendWelcomeEmail } from "@/lib/notify";
import { customerNext, exchangeGoogleCode, googleReady, GOOGLE_STATE_COOKIE, type GoogleState } from "@/lib/google";
import { signInCustomer } from "@/lib/customers";
import { createUser, getUserByEmail, getUserByGoogleSub, setUserGoogleSub } from "@/lib/db";
import { startSession } from "@/lib/startSession";

export const dynamic = "force-dynamic";

// Step 2: Google sends the person back here with a one-time code.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get(GOOGLE_STATE_COOKIE)?.value;
  jar.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });

  let saved: GoogleState | null = null;
  try {
    saved = raw ? (JSON.parse(raw) as GoogleState) : null;
  } catch {
    saved = null;
  }
  // A customer (hiring a service) signs in to their own account, apart from
  // business owners, and goes back to where they were paying.
  if (saved?.from === "customer") {
    const next = customerNext(saved.next);
    const failC = (why = "google") => NextResponse.redirect(new URL(`${next}?login=${why}`, url.origin));
    if (url.searchParams.get("error")) return failC("google_cancel");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!googleReady() || !code || !state || state !== saved.state || code.length > 2048) return failC();
    const who = await exchangeGoogleCode(code, saved.verifier, url.origin);
    if (!who) return failC();
    try {
      await signInCustomer(who.email, who.name);
    } catch (err) {
      console.error("[google] customer sign-in failed", (err as Error)?.message);
      return failC();
    }
    return NextResponse.redirect(new URL(next, url.origin));
  }

  const from = saved?.from === "signup" ? "signup" : "login";
  const fail = (why = "google") => NextResponse.redirect(new URL(`/${from}?error=${why}`, url.origin));

  // The person closed the Google window or said no.
  if (url.searchParams.get("error")) return fail("google_cancel");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!googleReady() || !saved || !code || !state || state !== saved.state || code.length > 2048) return fail();

  const who = await exchangeGoogleCode(code, saved.verifier, url.origin);
  if (!who) return fail();

  try {
    let user = await getUserByGoogleSub(who.sub);
    let isNew = false;
    if (!user) {
      user = await getUserByEmail(who.email);
      if (!user) {
        // No password: this account signs in with Google (password login stays closed).
        user = await createUser(who.email, "", "");
        isNew = true;
      }
      await setUserGoogleSub(user.id, who.sub);
    }
    await startSession(user.id);
    if (isNew) {
      const email = user.email;
      const lang = await getLang();
      after(() => sendWelcomeEmail(email, lang));
      after(() => alertOwner(`signup:${user.id}`, "Cuenta nueva", [`Se registró ${email} (con Google).`], { kind: "signup", userId: user.id }));
    }
    // Chose to pay on sevrii.com/precios: straight to paying.
    const res = NextResponse.redirect(new URL(afterAuthPath(jar.get(BUY_COOKIE)?.value, isNew ? "/start" : "/dashboard", jar.get(NEXT_COOKIE)?.value), url.origin));
    if (jar.get(NEXT_COOKIE)) res.cookies.delete(NEXT_COOKIE);
    return res;
  } catch (err) {
    console.error("[google] sign-in failed", (err as Error)?.message);
    return fail();
  }
}
