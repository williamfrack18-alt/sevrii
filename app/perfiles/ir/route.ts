import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getCurrentUser, setActiveProject } from "@/lib/session";
import { getBusinessForUser } from "@/lib/db";
import { siteUrl } from "@/lib/billing";
import { rememberSpace, spaceOfKind } from "@/lib/space";

export const dynamic = "force-dynamic";

// /perfiles/ir?id=<project> — open one profile (a tile on /perfiles).
export async function GET(req: NextRequest) {
  const base = siteUrl();
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.redirect(`${base}/login`, 303);
  const id = req.nextUrl.searchParams.get("id") || "";
  const target = id && id.length <= 64 ? await getBusinessForUser(user.id, id) : undefined;
  if (!target) return NextResponse.redirect(`${base}/perfiles`, 303);
  await setActiveProject(target.id);
  await rememberSpace(spaceOfKind(target.site.kind));
  return NextResponse.redirect(`${base}/dashboard`, 303);
}
