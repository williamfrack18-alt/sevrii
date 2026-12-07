import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/session";
import { syncCheckoutSession } from "@/lib/billing";
import { isStartPath } from "@/lib/startPath";

// Not for search results (search engines can still follow its links).
export const metadata = { robots: { index: false, follow: true } };

// Every road into a new project goes through here (sign-up, "Nuevo negocio",
// the buttons on sevrii.com) and lands on /perfiles/nuevo: first the profile's
// name, then what it is.
export default async function StartPage({ searchParams }: { searchParams: Promise<{ new?: string; path?: string; checkout?: string; session_id?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = (await searchParams) ?? {};
  // Paid right after signing up (sevrii.com/precios → Stripe): turn the plan on
  // now, the webhook may arrive a bit later.
  if (sp.checkout === "success" && sp.session_id) await syncCheckoutSession(user, sp.session_id);
  // Came from "Quiero ser afiliado" and has no business: straight to the affiliate panel.
  if (!user.business && (await cookies()).get("sevrii_path")?.value === "affiliate") redirect("/panel-afiliado");
  if (user.business && sp.new !== "1") redirect("/dashboard");
  const path = isStartPath(sp.path) && sp.path !== "agent" ? sp.path : null;
  redirect(`/perfiles/nuevo${path ? `?path=${path}` : ""}`);
}
