import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getCurrentUser, setActiveProject } from "@/lib/session";
import { listProjects } from "@/lib/db";
import { siteUrl } from "@/lib/billing";
import { rememberSpace, spaceOfKind, type Space } from "@/lib/space";

export const dynamic = "force-dynamic";

// /espacios/ir?space=services|work — enter one space (a card on /espacios).
// Opens that space's project (the open one when it's already there), or
// starts creating the first one when the person has none yet.
export async function GET(req: NextRequest) {
  const base = siteUrl();
  const raw = req.nextUrl.searchParams.get("space");
  const space: Space | null = raw === "work" || raw === "services" ? raw : null;
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.redirect(`${base}/login`, 303);
  if (!space) return NextResponse.redirect(`${base}/espacios`, 303);
  const mine = (await listProjects(user.id)).filter((p) => spaceOfKind(p.kind) === space);
  if (!mine.length) return NextResponse.redirect(`${base}${space === "work" ? "/empezar?path=job" : "/start?new=1&path=existing"}`, 303);
  const open = user.business && spaceOfKind(user.business.site.kind) === space ? user.business.id : mine[0].id;
  await setActiveProject(open);
  await rememberSpace(space);
  return NextResponse.redirect(`${base}/dashboard`, 303);
}
