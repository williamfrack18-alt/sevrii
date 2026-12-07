import { NextResponse, type NextRequest } from "next/server";
import { currentCustomer, signOutCustomer } from "@/lib/customers";
import { cartCount } from "@/lib/customerAccount";
import { getCurrentUser } from "@/lib/session";
import { siteUrl } from "@/lib/billing";

export const dynamic = "force-dynamic";

// The account bar on Sevrii's marketplace pages (public/assets/account-bar.js):
// who's browsing as a customer (the one who hires), their cart, and whether
// they also have a seller panel. Signing in there is for customers only, like
// Amazon; sellers come in through "Ofrecer un servicio" / "Consigue trabajo".
export async function GET() {
  const [customer, seller] = await Promise.all([currentCustomer(), getCurrentUser().catch(() => null)]);
  const cart = customer ? await cartCount(customer.id).catch(() => 0) : 0;
  const first = customer ? (customer.name || customer.email).split(/[\s@]/)[0].slice(0, 14) : "";
  return NextResponse.json(
    { customer: customer ? { first } : null, cart, seller: Boolean(seller) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

// Sign the customer out (the "Cerrar sesión" in the bar's menu).
export async function POST(req: NextRequest) {
  // Only from Sevrii's own pages.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(siteUrl()).origin && origin !== req.nextUrl.origin) return NextResponse.json({ ok: false }, { status: 403 });
  await signOutCustomer();
  return NextResponse.json({ ok: true });
}
