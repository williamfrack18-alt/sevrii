import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { billingReady, effectivePlan, validCode } from "@/lib/billing";
import { stripePublishableKey } from "@/lib/payments";
import { getLang } from "@/lib/lang";
import { cleanCode, readBilling } from "@/lib/plans";
import PayPlan from "./PayPlan";

// Paying for Starter without leaving Sevrii: the plan on the left, Stripe's
// payment form (embedded) on the right. Opened from Plans and from "Elegir" on
// sevrii.com/precios (through /comprar).

export const metadata = { robots: { index: false, follow: false }, title: "Sevrii · Activa tu plan" };
export const dynamic = "force-dynamic";

export default async function PayPlanPage({ searchParams }: { searchParams: Promise<{ billing?: string; code?: string }> }) {
  const sp = await searchParams;
  const billing = readBilling(sp.billing) ?? "quarter";
  const typed = cleanCode(sp.code);
  const user = await getCurrentUser();
  if (!user) redirect(`/comprar?billing=${billing}${typed ? `&code=${encodeURIComponent(typed)}` : ""}`);
  const home = user.business ? "/dashboard?view=plans" : "/start";
  if (effectivePlan(user) !== "free" || !billingReady()) redirect(home);
  const lang = (await getLang()) === "en" ? "en" : "es";
  return (
    <PayPlan
      lang={lang}
      initial={billing}
      code={typed && validCode(typed) ? typed : ""}
      pk={stripePublishableKey()}
      after={user.business ? "" : "start"}
      backHref={home}
    />
  );
}
