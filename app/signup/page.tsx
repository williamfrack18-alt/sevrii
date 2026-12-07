import Link from "next/link";
import SignupForm from "./SignupForm";
import BrandMark from "@/components/BrandMark";
import LangToggle from "@/components/LangToggle";
import { getLang } from "@/lib/lang";
import { getDict } from "@/lib/i18n";
import { ACCENT } from "@/lib/brand";
import GoogleButton, { OrDivider } from "@/components/GoogleButton";
import RotatingHeadline from "@/components/RotatingHeadline";
import { googleReady } from "@/lib/google";
import { cookies } from "next/headers";
import { BUY_COOKIE, readBuy, readBuyCode } from "@/lib/buyIntent";
import { validCode } from "@/lib/billing";
import { priceFor, usd } from "@/lib/plans";


// Not for search results (search engines can still follow its links).
export const metadata = { robots: { index: false, follow: true } };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = getDict(await getLang());
  const sp = (await searchParams) ?? {};
  const err = sp.error === "google_cancel" ? t.auth.errGoogleCancel : sp.error ? t.auth.errGoogle : null;
  const google = googleReady();
  // Came from a button that already chose a path ("Crear mi agente"): say where they'll land.
  const jar = await cookies();
  const path = jar.get("sevrii_path")?.value ?? "";
  // Chose Starter on sevrii.com/precios: they pay right after creating the account.
  const buying = readBuy(jar.get(BUY_COOKIE)?.value);
  const coded = validCode(readBuyCode(jar.get(BUY_COOKIE)?.value));
  const lang = await getLang();
  const subtitle = buying
    ? lang === "es"
      ? `Crea tu cuenta y pasas directo a pagar el plan Starter (${usd(priceFor(buying, coded).total)} ${buying === "year" ? "al año" : buying === "semester" ? "cada 6 meses" : "cada 3 meses"}). Cancelas cuando quieras.`
      : `Create your account and go straight to paying for the Starter plan (${usd(priceFor(buying, coded).total)} ${buying === "year" ? "a year" : buying === "semester" ? "every 6 months" : "every 3 months"}). Cancel any time.`
    : t.auth.signupSubtitleFor[path] ?? t.auth.signupSubtitle;
  return (
    <div className="theme-dark auth-night flex">
      <div className="auth-stars hidden md:flex w-[44%] p-14 flex-col justify-between">
        <BrandMark />
        <RotatingHeadline items={t.auth.signupSlides} />
        <div className="text-[13px]" style={{ color: "rgba(255,255,255,.55)" }}>
          © Sevrii 2026
        </div>
      </div>
      <div className="flex-1 flex flex-col">
        <header className="h-[78px] px-6 sm:px-10 flex items-center justify-between md:justify-end">
          <div className="md:hidden">
            <BrandMark />
          </div>
          <LangToggle />
        </header>
        <main className="flex-1 flex items-center justify-center px-6 pb-16">
          <div className="w-full max-w-[420px] flex flex-col gap-8">
            <div className="flex flex-col gap-3">
              <span className="text-[14px] font-medium" style={{ color: ACCENT }}>
                {t.auth.signupEyebrow}
              </span>
              <h2 className="font-serif text-[40px] leading-[1.08]">{t.auth.signupTitle}</h2>
              <p className="text-muted text-[16px]">{subtitle}</p>
            </div>
            {err && <p className="text-[13px] text-red-600">{err}</p>}
            {google && (
              <div className="flex flex-col gap-5">
                <GoogleButton from="signup" label={t.auth.google} />
                <OrDivider label={t.auth.or} />
              </div>
            )}
            <SignupForm />
            <p className="text-[14px] text-muted">
              {t.auth.haveAccount}{" "}
              <Link href="/login" className="text-ink font-semibold underline">
                {t.auth.loginLink}
              </Link>
            </p>
            {/* Accounts here are for selling; someone who only wants to hire signs in as a customer. */}
            <p className="text-[13.5px] text-muted -mt-4">
              {lang === "en" ? "Only want to hire a service?" : "¿Solo quieres contratar un servicio?"}{" "}
              <Link href="/perfil" className="text-ink underline">
                {lang === "en" ? "Sign in as a customer" : "Entra como cliente"}
              </Link>
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
