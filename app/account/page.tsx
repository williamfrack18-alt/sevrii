import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import BrandMark from "@/components/BrandMark";
import LangToggle from "@/components/LangToggle";
import { getCurrentUser } from "@/lib/session";
import { getUserById } from "@/lib/db";
import { getLang } from "@/lib/lang";
import { ACCOUNT_TEXT } from "@/lib/accountI18n";
import { PLANS_TEXT } from "@/lib/plansI18n";
import { effectivePlan, siteUrl } from "@/lib/billing";
import { AccountActions } from "./AccountActions";
import { ClaudeConnect } from "./ClaudeConnect";
import { listConnections } from "@/lib/oauth";

export const metadata = { title: "Sevrii", robots: { index: false } };

export default async function AccountPage() {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  const user = (await getUserById(current.id)) ?? current;
  const lang = await getLang();
  const a = ACCOUNT_TEXT[lang];
  const planName = PLANS_TEXT[lang].plans[effectivePlan(user)].name;
  const connections = await listConnections(user.id).catch(() => []);
  // The connector link uses the address the owner is on (sevrii.com redirects
  // to www), so it matches what Sevrii announces to Claude exactly.
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "";
  const mcpUrl = /^(www\.)?sevrii\.com$/.test(host) ? `https://${host}/mcp` : `${siteUrl()}/mcp`;

  return (
    <div className="theme-dark min-h-dvh">
      <header className="h-[78px] px-6 sm:px-10 flex items-center justify-between">
        <BrandMark />
        <LangToggle />
      </header>
      <main className="px-6 pb-24">
        <div className="mx-auto w-full max-w-[560px]">
          <Link href="/dashboard" className="text-[13.5px] text-muted hover:text-ink">
            ← {a.back}
          </Link>
          <h1 className="font-serif text-[38px] leading-[1.08] mt-6 mb-8">{a.accountTitle}</h1>

          <div className="card p-5 mb-6">
            <div className="flex items-center justify-between gap-4 py-2">
              <span className="text-[13.5px] text-muted">{a.accountEmail}</span>
              <span className="text-[15px] truncate">{user.email}</span>
            </div>
            <div className="flex items-center justify-between gap-4 py-2 border-t border-border">
              <span className="text-[13.5px] text-muted">{a.accountPlan}</span>
              <span className="flex items-center gap-3">
                <span className="text-[15px]">{planName}</span>
                <Link href="/dashboard?view=plans" className="text-[13px] underline underline-offset-4 text-muted hover:text-ink">
                  {a.seePlans}
                </Link>
              </span>
            </div>
          </div>

          <ClaudeConnect url={mcpUrl} initial={connections} />

          <AccountActions hasPassword={Boolean(user.passwordHash)} />

          <p className="mt-8 text-[13.5px] text-muted text-center">
            {lang === "es" ? "¿Necesitas ayuda? Escríbenos a " : "Need help? Write to us at "}
            <a href="mailto:sevrii@sevrii.com" className="underline underline-offset-4 hover:text-ink">
              sevrii@sevrii.com
            </a>
          </p>
        </div>
      </main>
    </div>
  );
}
